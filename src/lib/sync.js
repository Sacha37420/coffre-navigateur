// Cache local des enveloppes et synchronisation avec storage (docs/FORMAT.md §3-4).
// storage.local ne contient que des enveloppes chiffrées et de l'état de suivi, jamais de clair.
import {
  CoffreError, decryptEntry, encryptEntry, openPrevious, parseDescriptor, parsePassage, passageOpen, verifyDescriptor,
} from './crypto.js';

export const DIR = 'coffre/v1';
export const ENTRIES_PREFIX = `${DIR}/entrees/`;
export const DESCRIPTOR_PATH = `${DIR}/coffre.json`;
export const PASSAGE_PATH = `${DIR}/passage.json`;
export const K_ENVELOPES = 'entrees';
export const K_TRACK = 'suivi';
const PATH_RE = /^coffre\/v1\/entrees\/([0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12})\.bin$/;

export const entryPath = (id) => `${ENTRIES_PREFIX}${id}.bin`;

/** Accès au cache local. `local` : { get, set, remove } (voir vault-state). */
export function createEntryStore(local) {
  async function load() {
    return {
      envelopes: (await local.get(K_ENVELOPES)) || {},
      track: (await local.get(K_TRACK)) || {},
    };
  }
  async function save({ envelopes, track }) {
    await local.set(K_ENVELOPES, envelopes);
    await local.set(K_TRACK, track);
  }
  return {
    load,
    save,

    /** Chiffre et range une entrée ; elle partira à la prochaine synchronisation. */
    async put(key, keyId, entry) {
      const st = await load();
      st.envelopes[entry.id] = await encryptEntry(key, keyId, entry);
      st.track[entry.id] = { ...(st.track[entry.id] || { seen: null }), dirty: true };
      await save(st);
    },

    /** Entrées lisibles (pierres tombales comprises) ; les illisibles sont comptées, jamais effacées. */
    async decryptAll(key, keyId) {
      const { envelopes } = await load();
      const entries = [];
      let unreadable = 0;
      for (const env of Object.values(envelopes)) {
        try { entries.push(await decryptEntry(key, keyId, env)); } catch { unreadable++; }
      }
      return { entries, unreadable };
    },

    /** Tout est à renvoyer (changement d'adresse du lab). */
    async markAllDirty() {
      const st = await load();
      for (const id of Object.keys(st.envelopes)) st.track[id] = { seen: null, dirty: true };
      await save(st);
    },

    async clear() {
      await local.remove(K_ENVELOPES);
      await local.remove(K_TRACK);
    },
  };
}

async function readEnvelope(text, keys, expectedId) {
  const env = JSON.parse(text);
  if (env?.id !== expectedId) throw new CoffreError('entree_alteree', 'Entrée illisible ou altérée.');
  const k = keys.find((x) => x && x.keyId === env.key_id);
  if (!k) throw new CoffreError('autre_cle', 'Cette entrée appartient à un autre coffre.');
  return { env, entry: await decryptEntry(k.key, k.keyId, env), current: k === keys[0] };
}

/** Génération retenue pour la clé de l'appareil (docs/FORMAT.md §8.5). */
export function localGeneration(keyId, lineage, descriptor) {
  return Math.max(
    lineage?.key_id === keyId ? lineage.generation : 0,
    descriptor?.key_id === keyId ? (descriptor.generation ?? 0) : 0,
  );
}

/**
 * Descripteur du serveur, confronté à la clé de l'appareil (docs/FORMAT.md §8.3). Rend
 * { descriptor } si l'appareil est à jour, { rotation: { descriptor, passage } } s'il est en retard (rien
 * n'a été écrit), ou lève une erreur.
 */
async function checkDescriptor({ client, ns, key, keyId, descriptor, generation, now }) {
  const text = await client.read(ns, DESCRIPTOR_PATH);
  if (text === null) {
    await client.write(ns, DESCRIPTOR_PATH, JSON.stringify(descriptor));
    return { descriptor: parseDescriptor(descriptor) };
  }
  const d = parseDescriptor(text);
  if (d.key_id !== keyId) {
    if (d.version === 2 && d.generation > generation) {
      // Coffre renouvelé depuis la clé de cet appareil : en retard d'une génération et passage valable ⇒ récupérable.
      let passage = null;
      if (d.mode === 'douce' && d.previous.key_id === keyId && d.generation === generation + 1) {
        const pt = await client.read(ns, PASSAGE_PATH);
        let p = null;
        try { p = pt === null ? null : parsePassage(pt); } catch { p = null; }
        if (p && p.from === keyId && p.to === d.key_id && p.generation === d.generation && passageOpen(p, now)) passage = p;
      }
      return { rotation: { descriptor: d, passage } };
    }
    throw new CoffreError('autre_cle', 'Le coffre enregistré sur le lab utilise une autre clé que cet appareil : '
      + 'réimportez le fichier de clé depuis un appareil à jour.');
  }
  await verifyDescriptor(key, d);
  if (d.generation < generation) {
    throw new CoffreError('serveur', 'Le lab présente une ancienne version du coffre : synchronisation refusée.');
  }
  return { descriptor: d };
}

/** Passage laissé sur le serveur, vu par un appareil à jour : supprimé à échéance, signalé s'il est inattendu. */
async function tidyPassage({ client, ns, keyId, d, now }) {
  if (d.version !== 2) return false;
  const pt = await client.read(ns, PASSAGE_PATH);
  if (pt === null) return false;
  let p = null;
  try { p = parsePassage(pt); } catch { p = null; }
  const expected = p && d.mode === 'douce' && p.to === keyId && p.from === d.previous.key_id && p.generation === d.generation;
  if (expected && passageOpen(p, now)) return false;
  await client.remove(ns, PASSAGE_PATH);
  return !expected;
}

/**
 * Un passage de synchronisation. Rend un compte rendu (nombres seulement), plus `descriptor` (vérifié, à retenir),
 * ou `rotation` si l'appareil n'est plus à jour : dans ce cas rien n'a été écrit sur le serveur.
 * @param {{ store, client, ns: string, key: CryptoKey, keyId: string, descriptor: object, lineage?: object, now?: Date }} p
 */
export async function synchronize({ store, client, ns, key, keyId, descriptor, lineage = null, now = new Date() }) {
  const report = { received: 0, sent: 0, restored: 0, ignored: 0 };
  const generation = localGeneration(keyId, lineage, descriptor);

  const checked = await checkDescriptor({ client, ns, key, keyId, descriptor, generation, now });
  if (checked.rotation) return { ...report, rotation: checked.rotation };
  const d = checked.descriptor;
  const previous = d.version === 2 ? await openPrevious(key, d) : null;
  if (await tidyPassage({ client, ns, keyId, d, now })) report.alert = 'passage_suspect';
  const keys = [{ key, keyId }, previous];

  const remote = new Map();
  for (const f of await client.list(ns, ENTRIES_PREFIX)) {
    const m = PATH_RE.exec(f.path);
    if (m) remote.set(m[1], f.updated);
  }

  const st = await store.load();
  try {
    // 1. Ce qui a changé sur le serveur.
    for (const [id, rUpdated] of remote) {
      const t = st.track[id];
      if (t && t.seen === rUpdated) continue;
      const text = await client.read(ns, entryPath(id));
      if (text === null) continue;
      let r;
      try { r = await readEnvelope(text, keys, id); } catch { report.ignored++; continue; }
      let l = null;
      if (st.envelopes[id]) {
        try { l = await decryptEntry(key, keyId, st.envelopes[id]); } catch { l = null; }
      }
      if (!l || r.entry.updated > l.updated) {
        // Restée sous la clé précédente : rechiffrée par la clé en service, et renvoyée.
        st.envelopes[id] = r.current ? r.env : await encryptEntry(key, keyId, r.entry);
        st.track[id] = { seen: rUpdated, dirty: !r.current };
        report.received++;
      } else {
        // Même version : rien à faire. Version locale plus récente, ou serveur sous l'ancienne clé : elle repart.
        st.track[id] = { seen: rUpdated, dirty: r.entry.updated !== l.updated || !r.current || !!t?.dirty };
      }
    }

    // 2. Ce qui a disparu du serveur sans pierre tombale : on redépose.
    for (const [id, env] of Object.entries(st.envelopes)) {
      if (env.key_id !== keyId) continue; // reste d'un autre coffre : jamais envoyé
      if (!remote.has(id) && !st.track[id]?.dirty) {
        st.track[id] = { seen: null, dirty: true };
        report.restored++;
      }
    }
    await store.save(st);

    // 3. Envoi des entrées locales nouvelles ou modifiées.
    for (const [id, t] of Object.entries(st.track)) {
      if (!t.dirty || !st.envelopes[id] || st.envelopes[id].key_id !== keyId) continue;
      const { updated } = await client.write(ns, entryPath(id), JSON.stringify(st.envelopes[id]));
      st.track[id] = { seen: updated, dirty: false };
      report.sent++;
    }
  } finally {
    await store.save(st);
  }
  return { ...report, descriptor: d };
}

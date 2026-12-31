// Rotation de la clé du coffre (docs/FORMAT.md §8) : la lancer, la déposer, la récupérer, réimporter la clé.
// Logique pure : la zone locale, l'état du coffre, le cache des entrées et le client storage sont injectés.
// Rien n'est jamais écrit sur le serveur par un appareil qui n'est pas à jour.
import {
  CoffreError, createRotation, decryptEntry, encryptEntry, importVaultKey, keyFileFor, openKeyFileRaw, openPassage,
  parseDescriptor, verifyDescriptor, vaultDescriptor,
} from './crypto.js';
import { DESCRIPTOR_PATH, K_ENVELOPES, K_TRACK, PASSAGE_PATH, localGeneration, synchronize } from './sync.js';

export const K_LINEAGE = 'lignee';
export const K_DESCRIPTOR = 'descripteur';
export const K_PENDING = 'rotation_en_cours';
export const K_RECEIVED = 'rotation_recue';
export const K_BACKUP = 'cle_a_sauvegarder';
/** Rotation douce automatique : au premier déverrouillage après ce délai depuis la précédente (décision du 2026-12-31). */
export const PERIOD_DAYS = 30;

const date = (iso) => new Date(iso).toLocaleDateString('fr-FR', { dateStyle: 'long' });

/** Message à l'utilisateur pour un appareil qui n'est plus à jour (texte fixe, dates seulement). */
export function lateMessage(rotation) {
  const when = date(rotation.descriptor.rotated);
  if (rotation.passage) {
    return `Cet appareil n'est plus à jour : la clé du coffre a été renouvelée le ${when} sur un autre appareil. `
      + `Saisissez votre phrase de passe pour récupérer la nouvelle clé (possible jusqu'au ${date(rotation.passage.expires)}).`;
  }
  return `Cet appareil n'est plus à jour : la clé du coffre a été remplacée le ${when}. La synchronisation est arrêtée. `
    + 'Sur un appareil à jour, enregistrez une copie du fichier de clé sur une clé USB, puis importez-la ici.';
}

/** Descripteur que l'appareil défend : le dernier vérifié, sinon celui de son fichier de clé (v1). */
export async function currentDescriptor(local, keyFile) {
  const d = await local.get(K_DESCRIPTOR);
  return d?.key_id === keyFile.key_id ? d : vaultDescriptor(keyFile);
}

/** Rechiffre un cache d'entrées d'une clé vers une autre ; les illisibles sont perdues (comptées). */
async function rekey(st, from, to) {
  const envelopes = {};
  const track = {};
  let lost = 0;
  for (const [id, env] of Object.entries(st.envelopes)) {
    let entry = null;
    for (const k of [to, from]) {
      if (!k || env.key_id !== k.keyId) continue;
      try { entry = await decryptEntry(k.key, k.keyId, env); } catch { entry = null; }
    }
    if (!entry) { lost++; continue; }
    envelopes[id] = env.key_id === to.keyId ? env : await encryptEntry(to.key, to.keyId, entry);
    const t = st.track[id] || { seen: null };
    track[id] = { seen: t.seen ?? null, dirty: env.key_id !== to.keyId || !!t.dirty };
  }
  return { envelopes, track, lost };
}

/**
 * @param {{ local: Area, vault: object, store: object, now?: () => Date }} deps
 * Area = { get, set, remove } ; vault = createVaultState ; store = createEntryStore.
 */
export function createRotationManager({ local, vault, store, now = () => new Date() }) {
  async function state() {
    return {
      pending: (await local.get(K_PENDING)) || null,
      received: (await local.get(K_RECEIVED)) || null,
      backup: !!(await local.get(K_BACKUP)),
    };
  }

  return {
    state,

    /**
     * Lance une rotation (§8.4, étapes 1 à 3). La synchronisation complète a été faite juste avant par l'appelant.
     * Rotation douce : même phrase. Rotation forcée : `newPassphrase` obligatoire et différente.
     */
    async start({ mode, passphrase, newPassphrase }) {
      const s = await state();
      if (s.pending) throw new CoffreError('reglage', 'Un renouvellement de la clé est déjà en cours : synchronisez pour le terminer.');
      if (s.received) throw new CoffreError('rotation_forcee', 'Cet appareil n\'est plus à jour : il ne peut pas renouveler la clé.');
      const kf = await vault.keyFile();
      if (!kf) throw new CoffreError('aucun_coffre', 'Aucun coffre dans ce navigateur.');
      if (mode === 'forcee' && (!newPassphrase || newPassphrase.normalize('NFC') === String(passphrase).normalize('NFC'))) {
        throw new CoffreError('phrase_courte', 'Après une fuite, choisissez une nouvelle phrase de passe, différente de l\'actuelle.');
      }
      const { raw: oldRaw } = await openKeyFileRaw(kf, passphrase); // vérifie la phrase
      let rot = null;
      try {
        const generation = localGeneration(kf.key_id, await local.get(K_LINEAGE), await local.get(K_DESCRIPTOR));
        rot = await createRotation({
          oldRaw, oldKeyId: kf.key_id, generation, mode, now: now(),
          passphrase: mode === 'forcee' ? newPassphrase : passphrase,
        });
        const oldKey = await importVaultKey(oldRaw);
        const { envelopes, track } = await rekey(await store.load(), { key: oldKey, keyId: kf.key_id }, { key: rot.key, keyId: rot.keyId });
        await vault.replaceKey(rot.keyFile, rot.raw, {
          [K_ENVELOPES]: envelopes,
          [K_TRACK]: track,
          [K_PENDING]: { descriptor: rot.descriptor, passage: rot.passage },
          [K_LINEAGE]: { key_id: rot.keyId, generation: rot.descriptor.generation },
          [K_DESCRIPTOR]: rot.descriptor,
          [K_BACKUP]: true,
        });
        return { keyFile: rot.keyFile, descriptor: rot.descriptor };
      } finally {
        oldRaw.fill(0);
        rot?.raw.fill(0);
      }
    },

    /** Dépose sur le serveur une rotation préparée (§8.4, étape 4) ; rejouable. Rend vrai si elle était en attente. */
    async finish({ client, ns }) {
      const p = await local.get(K_PENDING);
      if (!p) return false;
      const text = await client.read(ns, DESCRIPTOR_PATH);
      const cur = text === null ? null : parseDescriptor(text);
      if (!cur || cur.key_id !== p.descriptor.key_id) {
        if (cur && cur.key_id !== p.descriptor.previous.key_id) {
          throw new CoffreError('serveur', 'Le coffre du lab a changé pendant le renouvellement de la clé : '
            + 'réimportez le fichier de clé depuis l\'appareil qui l\'a renouvelée.');
        }
        if (p.passage) await client.write(ns, PASSAGE_PATH, JSON.stringify(p.passage));
        else await client.remove(ns, PASSAGE_PATH);
        await client.write(ns, DESCRIPTOR_PATH, JSON.stringify(p.descriptor));
      }
      await local.remove(K_PENDING);
      return true;
    },

    /** Retient le résultat d'une synchronisation : descripteur vérifié, ou appareil en retard. */
    async record(result, keyId) {
      if (result.rotation) {
        await local.set(K_RECEIVED, result.rotation);
        return;
      }
      await local.remove(K_RECEIVED);
      if (result.descriptor?.key_id === keyId) {
        await local.set(K_DESCRIPTOR, result.descriptor);
        await local.set(K_LINEAGE, { key_id: keyId, generation: result.descriptor.generation ?? 0 });
      }
    },

    /** Appareil en retard, période de transition : récupère la nouvelle clé avec la phrase de passe. */
    async adopt(passphrase) {
      const rec = await local.get(K_RECEIVED);
      if (!rec?.passage) throw new CoffreError('rotation_forcee', lateMessage(rec || { descriptor: { rotated: new Date(0).toISOString() } }));
      const kf = await vault.keyFile();
      const { raw: oldRaw } = await openKeyFileRaw(kf, passphrase);
      let newRaw = null;
      try {
        const d = parseDescriptor(rec.descriptor);
        if (rec.passage.to !== d.key_id) throw new CoffreError('serveur', 'Le fichier de passage du lab est illisible ou altéré.');
        const oldKey = await importVaultKey(oldRaw);
        newRaw = await openPassage(oldKey, kf.key_id, rec.passage, now());
        const newKey = await importVaultKey(newRaw);
        await verifyDescriptor(newKey, d);
        const keyFile = await keyFileFor(newRaw, d.key_id, passphrase, d.created, kf.kdf.iterations);
        const { envelopes, track } = await rekey(await store.load(), { key: oldKey, keyId: kf.key_id }, { key: newKey, keyId: d.key_id });
        await vault.replaceKey(keyFile, newRaw, {
          [K_ENVELOPES]: envelopes, [K_TRACK]: track, [K_RECEIVED]: null,
          [K_LINEAGE]: { key_id: d.key_id, generation: d.generation }, [K_DESCRIPTOR]: d, [K_BACKUP]: true,
        });
        return { keyFile, descriptor: d };
      } finally {
        oldRaw.fill(0);
        newRaw?.fill(0);
      }
    },

    /**
     * Appareil plus à jour : importe le fichier de clé en service (venu d'un appareil à jour). Les modifications
     * locales sont rechiffrées si l'ancienne clé est encore ouverte ; sinon elles sont perdues (comptées).
     */
    async importKey(keyFile, passphrase) {
      const rec = await local.get(K_RECEIVED);
      if (!rec) throw new CoffreError('reglage', 'Cet appareil est à jour : rien à réimporter.');
      const d = parseDescriptor(rec.descriptor);
      if (keyFile.key_id !== d.key_id) {
        throw new CoffreError('autre_cle', 'Ce fichier de clé n\'est pas celui en service sur le lab : prenez-le sur un appareil à jour.');
      }
      const { raw } = await openKeyFileRaw(keyFile, passphrase);
      try {
        const newKey = await importVaultKey(raw);
        await verifyDescriptor(newKey, d);
        const old = await vault.peekKey();
        const { envelopes, track, lost } = await rekey(await store.load(), old, { key: newKey, keyId: d.key_id });
        await vault.replaceKey(keyFile, raw, {
          [K_ENVELOPES]: envelopes, [K_TRACK]: track, [K_RECEIVED]: null,
          [K_LINEAGE]: { key_id: d.key_id, generation: d.generation }, [K_DESCRIPTOR]: d,
        });
        return { lost };
      } finally {
        raw.fill(0);
      }
    },

    /**
     * Un passage complet : rotation préparée déposée, puis synchronisation, puis résultat retenu. Rend le résultat
     * de `synchronize` (`rotation` présent : appareil plus à jour, rien n'a été écrit), ou { skipped }.
     */
    async sync({ client, ns }) {
      const k = await vault.peekKey();
      if (!k) return { skipped: 'verrouille' };
      await this.finish({ client, ns });
      const result = await synchronize({
        store, client, ns, key: k.key, keyId: k.keyId, now: now(),
        descriptor: await currentDescriptor(local, await vault.keyFile()),
        lineage: await local.get(K_LINEAGE),
      });
      await this.record(result, k.keyId);
      return result;
    },

    /** Le renouvellement mensuel est-il dû ? (Appareil à jour, rien en attente, 30 jours depuis le précédent.) */
    async due() {
      const s = await state();
      const kf = await vault.keyFile();
      if (s.pending || s.received || !kf) return false;
      const d = await currentDescriptor(local, kf);
      const since = Date.parse(d.version === 2 ? d.rotated : kf.created);
      return Number.isFinite(since) && now().getTime() - since >= PERIOD_DAYS * 86_400_000;
    },

    /** Le nouveau fichier de clé a été enregistré (sur USB) : l'avertissement disparaît. */
    async backedUp() {
      await local.remove(K_BACKUP);
    },
  };
}


// Rotation de la clé du coffre (docs/FORMAT.md §8) : douce, forcée, reprise, retard, altérations.
import { test } from 'node:test';
import assert from 'node:assert/strict';

import { CoffreError, createVault } from '../src/lib/crypto.js';
import { editEntry, newEntry } from '../src/lib/entries.js';
import { createRotationManager, lateMessage } from '../src/lib/rotation.js';
import { createEntryStore, DESCRIPTOR_PATH, ENTRIES_PREFIX, PASSAGE_PATH } from '../src/lib/sync.js';
import { createVaultState } from '../src/lib/vault-state.js';
import { fakeStorage, memArea } from './fakes.mjs';

const P = 'cheval agrafe batterie correcte';
const P2 = 'nouvelle phrase bien plus longue';
const DAY = 86_400_000;

function device(server, keyFile, clock) {
  const local = memArea();
  const vault = createVaultState({ local, session: memArea(), now: () => clock.t });
  const store = createEntryStore(local);
  const rot = createRotationManager({ local, vault, store, now: () => new Date(clock.t) });
  return {
    local, vault, store, rot,
    install: () => vault.install(keyFile, P),
    sync: () => rot.sync({ client: server, ns: 'moi' }),
    async put(e) { const k = await vault.key(); await store.put(k.key, k.keyId, e); },
    async all() {
      const k = await vault.peekKey();
      return (await store.decryptAll(k.key, k.keyId)).entries.sort((a, b) => a.id.localeCompare(b.id));
    },
    async keyId() { return (await vault.keyFile()).key_id; },
  };
}

async function setup() {
  const clock = { t: Date.UTC(2026, 11, 31, 10) };
  const server = fakeStorage();
  const { keyFile } = await createVault(P, { now: new Date(clock.t) }); // même horloge que les appareils
  const A = device(server, keyFile, clock);
  const B = device(server, keyFile, clock);
  await A.install();
  await B.install();
  const e1 = newEntry({ name: 'Banque', origins: ['https://banque.fr'], password: 'secret-1' }, clock.t);
  await A.put(e1);
  await A.sync();
  await B.sync();
  return { clock, server, keyFile, A, B, e1 };
}

const snapshot = (server) => JSON.stringify([...server.files].map(([k, v]) => [k, v.text]).sort());
const serverJson = (server, path) => JSON.parse(server.files.get(`moi/${path}`).text);
const remoteKeyIds = (server) => new Set([...server.files].filter(([k]) => k.startsWith(`moi/${ENTRIES_PREFIX}`))
  .map(([, v]) => JSON.parse(v.text).key_id));

test('rotation douce : nouvelle clé sur le serveur, passage déposé, entrées rechiffrées, rien en clair', async () => {
  const { server, A, keyFile } = await setup();
  const r = await A.rot.start({ mode: 'douce', passphrase: P });
  assert.notEqual(r.keyFile.key_id, keyFile.key_id);
  await A.sync();
  const d = serverJson(server, DESCRIPTOR_PATH);
  assert.equal(d.version, 2);
  assert.equal(d.generation, 1);
  assert.equal(d.key_id, r.keyFile.key_id);
  assert.equal(d.previous.key_id, keyFile.key_id);
  const p = serverJson(server, PASSAGE_PATH);
  assert.equal(p.from, keyFile.key_id);
  assert.equal(p.to, d.key_id);
  assert.deepEqual(remoteKeyIds(server), new Set([d.key_id]));
  for (const [, v] of server.files) assert.ok(!v.text.includes('secret-1') && !v.text.includes('Banque'));
  assert.ok((await A.rot.state()).backup, 'enregistrement du nouveau fichier demandé');
  assert.equal((await A.all())[0].password, 'secret-1');
});

test('appareil en retard pendant la période : averti, n\'écrit rien, récupère la clé avec sa phrase', async () => {
  const { server, A, B, e1 } = await setup();
  // B modifie hors ligne pendant que A renouvelle la clé.
  await B.put(editEntry(e1, { password: 'modifie-sur-B' }, Date.UTC(2026, 11, 31, 11)));
  await A.rot.start({ mode: 'douce', passphrase: P });
  await A.sync();
  const before = snapshot(server);
  const r = await B.sync();
  assert.ok(r.rotation?.passage, 'passage disponible');
  assert.equal(snapshot(server), before, 'un appareil en retard n\'écrit rien');
  assert.match(lateMessage(r.rotation), /plus à jour.*phrase de passe/);
  await assert.rejects(B.rot.adopt('mauvaise phrase de passe'), (e) => e.code === 'phrase_ou_fichier');
  await B.rot.adopt(P);
  assert.equal(await B.keyId(), await A.keyId());
  await B.sync();
  await A.sync();
  assert.equal((await A.all())[0].password, 'modifie-sur-B', 'modification hors ligne de B conservée');
  assert.deepEqual(remoteKeyIds(server), new Set([await A.keyId()]));
  // B a un fichier de clé ordinaire, ouvert par sa phrase.
  await B.vault.lock();
  await B.vault.unlock(P);
  assert.equal((await B.all())[0].password, 'modifie-sur-B');
});

test('après la période de transition : récupération refusée, réimport du fichier depuis un appareil à jour', async () => {
  const { clock, server, A, B, e1 } = await setup();
  await B.put(editEntry(e1, { notes: 'note de B' }, clock.t + 1000));
  await A.rot.start({ mode: 'douce', passphrase: P });
  await A.sync();
  clock.t += 31 * DAY;
  await A.vault.unlock(P); // verrouillés entre-temps
  await B.vault.unlock(P);
  const before = snapshot(server);
  const r = await B.sync();
  assert.equal(r.rotation.passage, null);
  assert.equal(snapshot(server), before);
  assert.match(lateMessage(r.rotation), /synchronisation est arrêtée/);
  await assert.rejects(B.rot.adopt(P), (e) => e.code === 'rotation_forcee');
  await B.rot.importKey(await A.vault.keyFile(), P);
  await B.sync();
  assert.equal((await B.all())[0].notes, 'note de B');
  await A.sync();
  assert.ok(!server.files.has(`moi/${PASSAGE_PATH}`), 'passage échu supprimé par un appareil à jour');
});

test('rotation forcée : nouvelle phrase exigée, aucun passage, l\'appareil en retard doit réimporter', async () => {
  const { server, A, B } = await setup();
  await assert.rejects(A.rot.start({ mode: 'forcee', passphrase: P }), (e) => e.code === 'phrase_courte');
  await assert.rejects(A.rot.start({ mode: 'forcee', passphrase: P, newPassphrase: P }), (e) => e.code === 'phrase_courte');
  const { keyFile } = await A.rot.start({ mode: 'forcee', passphrase: P, newPassphrase: P2 });
  await A.sync();
  assert.ok(!server.files.has(`moi/${PASSAGE_PATH}`));
  assert.equal(serverJson(server, DESCRIPTOR_PATH).mode, 'forcee');
  const before = snapshot(server);
  const r = await B.sync();
  assert.equal(r.rotation.passage, null);
  assert.equal(snapshot(server), before);
  await assert.rejects(B.rot.adopt(P), (e) => e.code === 'rotation_forcee');
  await assert.rejects(B.rot.start({ mode: 'douce', passphrase: P }), (e) => e.code === 'rotation_forcee');
  await assert.rejects(B.rot.importKey(keyFile, P), (e) => e.code === 'phrase_ou_fichier', 'ancienne phrase refusée');
  await B.rot.importKey(keyFile, P2);
  await B.sync();
  assert.equal((await B.all())[0].password, 'secret-1');
  // L'ancien fichier de clé n'ouvre plus rien d'utile : un appareil qui l'importe est refusé.
});

test('un faux passage déposé après une rotation forcée est supprimé et signalé', async () => {
  const { server, A, keyFile } = await setup();
  await A.rot.start({ mode: 'forcee', passphrase: P, newPassphrase: P2 });
  await A.sync();
  const d = serverJson(server, DESCRIPTOR_PATH);
  const fake = { format: 'coffre-navigateur/passage', version: 1, from: keyFile.key_id, to: 'AAAAAAAAAAAAAAAAAAAAAA',
    generation: 2, created: '2026-12-31T10:00:00.000Z', expires: '2027-02-01T10:00:00.000Z',
    iv: 'AAAAAAAAAAAAAAAA', wrapped: 'A'.repeat(64) };
  await server.write('moi', PASSAGE_PATH, JSON.stringify(fake));
  const r = await A.sync();
  assert.equal(r.alert, 'passage_suspect');
  assert.ok(!server.files.has(`moi/${PASSAGE_PATH}`));
  assert.equal(serverJson(server, DESCRIPTOR_PATH).key_id, d.key_id);
});

test('descripteur altéré, ou ancien descripteur servi : refus, rien n\'est écrit', async () => {
  const { server, A } = await setup();
  const v1 = server.files.get(`moi/${DESCRIPTOR_PATH}`).text;
  await A.rot.start({ mode: 'douce', passphrase: P });
  await A.sync();
  const d = serverJson(server, DESCRIPTOR_PATH);
  await server.write('moi', DESCRIPTOR_PATH, JSON.stringify({ ...d, mode: 'forcee' }));
  let before = snapshot(server);
  await assert.rejects(A.sync(), (e) => e instanceof CoffreError && e.code === 'serveur');
  assert.equal(snapshot(server), before);
  await server.write('moi', DESCRIPTOR_PATH, v1);
  before = snapshot(server);
  await assert.rejects(A.sync(), (e) => e.code === 'autre_cle');
  assert.equal(snapshot(server), before, 'jamais de second coffre ni de clé redéposée');
});

test('rotation interrompue : reprise à la synchronisation suivante ; entrées restées sous l\'ancienne clé rechiffrées', async () => {
  const { server, A, B, clock } = await setup();
  await A.rot.start({ mode: 'douce', passphrase: P });
  // Rien n'est encore parti. B, encore à jour pour le serveur, dépose une entrée sous l'ancienne clé.
  const e2 = newEntry({ name: 'Mail', password: 'secret-2' }, clock.t + 5000);
  await B.put(e2);
  await B.sync();
  assert.ok((await A.rot.state()).pending);
  // Premier essai de dépôt en échec (réseau).
  const broken = { ...server, write: async () => { throw new CoffreError('reseau', 'Le lab est injoignable.'); } };
  await assert.rejects(A.rot.sync({ client: broken, ns: 'moi' }), (e) => e.code === 'reseau');
  assert.ok((await A.rot.state()).pending, 'toujours en attente');
  await A.sync();
  assert.equal((await A.rot.state()).pending, null);
  assert.deepEqual(remoteKeyIds(server), new Set([await A.keyId()]), 'tout est sous la nouvelle clé');
  assert.deepEqual((await A.all()).map((e) => e.name).sort(), ['Banque', 'Mail']);
});

test('jamais deux clés : un appareil en retard qui se synchronise plusieurs fois ne dépose rien', async () => {
  const { server, A, B } = await setup();
  await A.rot.start({ mode: 'forcee', passphrase: P, newPassphrase: P2 });
  await A.sync();
  const before = snapshot(server);
  for (let i = 0; i < 3; i++) await B.sync();
  await B.put(newEntry({ name: 'Hors ligne', password: 'x' }));
  await B.sync();
  assert.equal(snapshot(server), before);
});

test('deux rotations douces de suite : l\'appareil resté deux générations en arrière doit réimporter', async () => {
  const { A, B } = await setup();
  await A.rot.start({ mode: 'douce', passphrase: P });
  await A.sync();
  await A.rot.start({ mode: 'douce', passphrase: P });
  await A.sync();
  const r = await B.sync();
  assert.equal(r.rotation.passage, null);
  assert.equal(r.rotation.descriptor.generation, 2);
  await B.rot.importKey(await A.vault.keyFile(), P);
  await B.sync();
  assert.equal((await B.all())[0].password, 'secret-1');
});

test('vecteur croisé v2 (rotation) vérifié par le code de l\'extension ; altéré, il est refusé', async () => {
  const { execFileSync } = await import('node:child_process');
  const { readFileSync, writeFileSync, mkdtempSync } = await import('node:fs');
  const { tmpdir } = await import('node:os');
  const { join } = await import('node:path');
  const script = new URL('../scripts/verifier-rotation.mjs', import.meta.url).pathname;
  const file = new URL('./vecteurs/v2.json', import.meta.url).pathname;
  assert.match(execFileSync('node', [script, file]).toString(), /^ok génération 1/);
  const v = JSON.parse(readFileSync(file, 'utf8'));
  const dir = mkdtempSync(join(tmpdir(), 'coffre-v2-'));
  for (const alter of [
    (x) => { x.descriptor.mode = 'forcee'; },
    (x) => { x.passage.expires = '2099-01-01T00:00:00.000Z'; },
    (x) => { x.now = '2027-03-01T00:00:00.000Z'; },
  ]) {
    const bad = structuredClone(v);
    alter(bad);
    writeFileSync(join(dir, 'v.json'), JSON.stringify(bad));
    assert.throws(() => execFileSync('node', [script, join(dir, 'v.json')], { stdio: 'pipe' }));
  }
});

test('rotation mensuelle : due 30 jours après la précédente ; transition de 7 jours', async () => {
  const { clock, server, A, B } = await setup();
  assert.equal(await A.rot.due(), false, 'coffre neuf : rien à faire');
  clock.t += 30 * DAY;
  await A.vault.unlock(P);
  await B.vault.unlock(P);
  assert.equal(await A.rot.due(), true);
  await A.rot.start({ mode: 'douce', passphrase: P });
  await A.sync();
  assert.equal(await A.rot.due(), false, 'vient d\'être renouvelée');
  const p = serverJson(server, PASSAGE_PATH);
  assert.equal(Date.parse(p.expires) - Date.parse(p.created), 7 * DAY);
  // B ne sait pas encore : c'est la synchronisation faite avant tout renouvellement qui le lui apprend.
  assert.equal(await B.rot.due(), true);
  await B.sync();
  assert.equal(await B.rot.due(), false, 'un appareil en retard ne renouvelle pas');
  clock.t += 8 * DAY;
  await B.vault.unlock(P);
  assert.equal((await B.sync()).rotation.passage, null, 'au-delà de 7 jours : réimport');
});

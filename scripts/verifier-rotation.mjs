// Vérifie, avec le code de l'extension, un vecteur de rotation (docs/FORMAT.md §8) produit ailleurs :
//   node scripts/verifier-rotation.mjs <fichier.json>
// Le fichier contient { passphrase, oldKeyFile, now, descriptor, passage, newKeyFile, envelope, entry }. Sortie 0 si
// le passage s'ouvre avec l'ancienne clé, mène à la clé du nouveau fichier, que le sceau et la clé précédente du
// descripteur se vérifient, et que l'enveloppe redonne exactement l'entrée attendue ; 1 sinon.
import { readFileSync } from 'node:fs';
import { isDeepStrictEqual } from 'node:util';
import {
  decryptEntry, importVaultKey, openKeyFile, openPassage, openPrevious, parseDescriptor, parseKeyFile, parsePassage,
  verifyDescriptor,
} from '../src/lib/crypto.js';

const v = JSON.parse(readFileSync(process.argv[2], 'utf8'));
try {
  const old = await openKeyFile(parseKeyFile(JSON.stringify(v.oldKeyFile)), v.passphrase);
  const d = parseDescriptor(JSON.stringify(v.descriptor));
  const p = parsePassage(JSON.stringify(v.passage));
  const raw = await openPassage(old.key, old.keyId, p, new Date(v.now));
  const fromPassage = await importVaultKey(raw);
  raw.fill(0);
  await verifyDescriptor(fromPassage, d);
  const prev = await openPrevious(fromPassage, d);
  if (prev.keyId !== old.keyId || p.to !== d.key_id) throw new Error('chaîne de clés incohérente');
  const next = await openKeyFile(parseKeyFile(JSON.stringify(v.newKeyFile)), v.passphrase);
  if (next.keyId !== d.key_id) throw new Error('nouveau fichier de clé : autre clé');
  for (const k of [fromPassage, next.key]) {
    if (!isDeepStrictEqual(await decryptEntry(k, d.key_id, v.envelope), v.entry)) throw new Error('entrée différente');
  }
  console.log(`ok génération ${d.generation}`);
} catch (e) {
  console.error(`refus : ${e.code ?? e.message}`);
  process.exit(1);
}

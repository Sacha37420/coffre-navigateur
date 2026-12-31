// Chiffrement du coffre — implémente docs/FORMAT.md (v1). WebCrypto seulement, aucune dépendance.
//
// Règles tenues ici, à ne pas assouplir :
//  - la clé de coffre importée pour l'usage n'est jamais extractible ;
//  - un IV neuf à chaque chiffrement ;
//  - les données associées lient chaque chiffré à son format, sa version, sa clé et son id ;
//  - les messages d'erreur sont fixes (jamais un secret, jamais un contenu).

import { fromB64u, toB64u } from './base64.js';

export const KEY_FORMAT = 'coffre-navigateur/cle';
export const ENTRY_FORMAT = 'coffre-navigateur/entree';
export const VAULT_FORMAT = 'coffre-navigateur/coffre';
export const VERSION = 1;
export const PASSAGE_FORMAT = 'coffre-navigateur/passage';
export const PREVIOUS_FORMAT = 'coffre-navigateur/precedente';
export const ROTATION_DAYS = 30;
export const ROTATION_MODES = Object.freeze(['douce', 'forcee']);
export const MIN_ITERATIONS = 600_000;
export const MIN_PASSPHRASE = 12;

const subtle = globalThis.crypto.subtle;
const enc = new TextEncoder();
const dec = new TextDecoder('utf-8', { fatal: true });

export class CoffreError extends Error {
  /** @param {'rotation_douce'|'rotation_forcee'|'format'|'phrase_courte'|'phrase_ou_fichier'|'autre_cle'|'entree_alteree'|'aucun_coffre'|'autre_coffre_installe'|'reglage'|'connexion'|'connexion_requise'|'acces_refuse'|'reseau'|'session'|'serveur'} code */
  constructor(code, message) {
    super(message);
    this.name = 'CoffreError';
    this.code = code;
  }
}

function random(n) {
  return globalThis.crypto.getRandomValues(new Uint8Array(n));
}

function bytesField(obj, name, len) {
  let v;
  try {
    v = fromB64u(obj[name]);
  } catch {
    throw new CoffreError('format', `Champ « ${name} » invalide.`);
  }
  if (len !== undefined && v.length !== len) {
    throw new CoffreError('format', `Champ « ${name} » de taille inattendue.`);
  }
  return v;
}

function checkHeader(obj, format) {
  if (!obj || typeof obj !== 'object' || obj.format !== format) {
    throw new CoffreError('format', 'Ce fichier n\'est pas au format attendu.');
  }
  if (obj.version !== VERSION) {
    throw new CoffreError('format', 'Version de format non prise en charge.');
  }
  bytesField(obj, 'key_id', 16);
}

async function deriveWrappingKey(passphrase, salt, iterations) {
  const base = await subtle.importKey(
    'raw', enc.encode(passphrase.normalize('NFC')), 'PBKDF2', false, ['deriveKey'],
  );
  return subtle.deriveKey(
    { name: 'PBKDF2', hash: 'SHA-256', salt, iterations },
    base,
    { name: 'AES-GCM', length: 256 },
    false,
    ['encrypt', 'decrypt'],
  );
}

/** Importe une clé brute (32 octets) en clé AES-GCM non extractible. */
export function importVaultKey(raw) {
  if (!(raw instanceof Uint8Array) || raw.length !== 32) {
    throw new CoffreError('format', 'Clé de coffre invalide.');
  }
  return subtle.importKey('raw', raw, { name: 'AES-GCM' }, false, ['encrypt', 'decrypt']);
}

async function wrap(raw, keyId, passphrase, iterations) {
  const salt = random(16);
  const iv = random(12);
  const wk = await deriveWrappingKey(passphrase, salt, iterations);
  const wrapped = await subtle.encrypt(
    { name: 'AES-GCM', iv, additionalData: enc.encode(`${KEY_FORMAT}|${VERSION}|${keyId}`) },
    wk,
    raw,
  );
  return {
    kdf: { name: 'PBKDF2-SHA256', iterations, salt: toB64u(salt) },
    iv: toB64u(iv),
    wrapped: toB64u(wrapped),
  };
}

async function unwrapRaw(keyFile, passphrase) {
  checkHeader(keyFile, KEY_FORMAT);
  const kdf = keyFile.kdf;
  if (!kdf || kdf.name !== 'PBKDF2-SHA256' || !Number.isInteger(kdf.iterations)
      || kdf.iterations < MIN_ITERATIONS || kdf.iterations > 10_000_000) {
    throw new CoffreError('format', 'Paramètres de dérivation refusés.');
  }
  const salt = bytesField(kdf, 'salt', 16);
  const iv = bytesField(keyFile, 'iv', 12);
  const wrapped = bytesField(keyFile, 'wrapped', 48);
  const wk = await deriveWrappingKey(String(passphrase ?? ''), salt, kdf.iterations);
  try {
    const raw = await subtle.decrypt(
      { name: 'AES-GCM', iv, additionalData: enc.encode(`${KEY_FORMAT}|${VERSION}|${keyFile.key_id}`) },
      wk,
      wrapped,
    );
    return new Uint8Array(raw);
  } catch {
    throw new CoffreError('phrase_ou_fichier', 'Phrase de passe incorrecte, ou fichier de clé abîmé.');
  }
}

function checkPassphrase(passphrase) {
  if (typeof passphrase !== 'string' || [...passphrase.normalize('NFC')].length < MIN_PASSPHRASE) {
    throw new CoffreError('phrase_courte', `La phrase de passe doit faire au moins ${MIN_PASSPHRASE} caractères.`);
  }
}

/**
 * Crée un nouveau coffre : tire la clé, rend le fichier de clé à enregistrer sur USB
 * et la clé utilisable (non extractible).
 */
export async function createVault(passphrase, { iterations = MIN_ITERATIONS, now = new Date() } = {}) {
  checkPassphrase(passphrase);
  if (!Number.isInteger(iterations) || iterations < MIN_ITERATIONS) {
    throw new CoffreError('format', 'Nombre d\'itérations insuffisant.');
  }
  const raw = random(32);
  const keyId = toB64u(random(16));
  try {
    const keyFile = {
      format: KEY_FORMAT,
      version: VERSION,
      key_id: keyId,
      created: now.toISOString(),
      ...(await wrap(raw, keyId, passphrase, iterations)),
    };
    return { keyFile, keyId, key: await importVaultKey(raw) };
  } finally {
    raw.fill(0);
  }
}

/** Ouvre un fichier de clé avec sa phrase de passe. */
export async function openKeyFile(keyFile, passphrase) {
  const raw = await unwrapRaw(keyFile, passphrase);
  try {
    return { keyId: keyFile.key_id, key: await importVaultKey(raw) };
  } finally {
    raw.fill(0);
  }
}

/**
 * Ouvre un fichier de clé et rend la clé brute : seulement pour la poser en storage.session
 * (docs/FORMAT.md §5). L'appelant efface `raw` dès qu'il l'a recopiée.
 */
export async function openKeyFileRaw(keyFile, passphrase) {
  return { keyId: keyFile.key_id, raw: await unwrapRaw(keyFile, passphrase) };
}

/** Rend un nouveau fichier de clé, même clé de coffre, autre phrase de passe. */
export async function changePassphrase(keyFile, oldPassphrase, newPassphrase) {
  checkPassphrase(newPassphrase);
  const raw = await unwrapRaw(keyFile, oldPassphrase);
  try {
    return {
      format: KEY_FORMAT,
      version: VERSION,
      key_id: keyFile.key_id,
      created: keyFile.created,
      ...(await wrap(raw, keyFile.key_id, newPassphrase, Math.max(keyFile.kdf.iterations, MIN_ITERATIONS))),
    };
  } finally {
    raw.fill(0);
  }
}

/** Lit un texte comme fichier de clé (JSON) — erreur fixe si ce n'en est pas un. */
export function parseKeyFile(text) {
  let obj;
  try {
    obj = JSON.parse(text);
  } catch {
    throw new CoffreError('format', 'Ce fichier n\'est pas un fichier de clé.');
  }
  checkHeader(obj, KEY_FORMAT);
  return obj;
}

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;

function entryAad(keyId, id) {
  return enc.encode(`${ENTRY_FORMAT}|${VERSION}|${keyId}|${id}`);
}

/** Chiffre une entrée (objet docs/FORMAT.md §3) en enveloppe. */
export async function encryptEntry(key, keyId, entry) {
  if (!entry || typeof entry.id !== 'string' || !UUID_RE.test(entry.id)) {
    throw new CoffreError('format', 'Identifiant d\'entrée invalide.');
  }
  const iv = random(12);
  const ct = await subtle.encrypt(
    { name: 'AES-GCM', iv, additionalData: entryAad(keyId, entry.id) },
    key,
    enc.encode(JSON.stringify(entry)),
  );
  return { format: ENTRY_FORMAT, version: VERSION, key_id: keyId, id: entry.id, iv: toB64u(iv), ct: toB64u(ct) };
}

/** Déchiffre une enveloppe ; refuse une autre clé, un autre id ou une altération. */
export async function decryptEntry(key, keyId, envelope) {
  checkHeader(envelope, ENTRY_FORMAT);
  if (typeof envelope.id !== 'string' || !UUID_RE.test(envelope.id)) {
    throw new CoffreError('format', 'Identifiant d\'entrée invalide.');
  }
  if (envelope.key_id !== keyId) {
    throw new CoffreError('autre_cle', 'Cette entrée appartient à un autre coffre.');
  }
  const iv = bytesField(envelope, 'iv', 12);
  const ct = bytesField(envelope, 'ct');
  let entry;
  try {
    const plain = await subtle.decrypt(
      { name: 'AES-GCM', iv, additionalData: entryAad(keyId, envelope.id) }, key, ct,
    );
    entry = JSON.parse(dec.decode(plain));
  } catch {
    throw new CoffreError('entree_alteree', 'Entrée illisible ou altérée.');
  }
  if (!entry || entry.id !== envelope.id) {
    throw new CoffreError('entree_alteree', 'Entrée illisible ou altérée.');
  }
  return entry;
}

/** Descripteur public déposé à côté des entrées (docs/FORMAT.md §4). */
export function vaultDescriptor(keyFile) {
  return { format: VAULT_FORMAT, version: VERSION, key_id: keyFile.key_id, created: keyFile.created };
}

// ---------- Rotation de la clé (docs/FORMAT.md §8) ----------

const ISO_RE = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d{3})?Z$/;
const B64U_RE = /^[A-Za-z0-9_-]+$/;

function isoField(obj, name) {
  if (typeof obj?.[name] !== 'string' || !ISO_RE.test(obj[name])) {
    throw new CoffreError('format', `Champ « ${name} » invalide.`);
  }
  return obj[name];
}

function idField(obj, name) {
  bytesField(obj, name, 16);
  if (!B64U_RE.test(obj[name])) throw new CoffreError('format', `Champ « ${name} » invalide.`);
  return obj[name];
}

function sealAad(d) {
  return enc.encode([VAULT_FORMAT, 2, d.key_id, d.created, d.generation, d.rotated, d.mode,
    d.previous.key_id, d.previous.iv, d.previous.wrapped].join('|'));
}

const previousAad = (keyId, prevId, generation) => enc.encode(`${PREVIOUS_FORMAT}|2|${keyId}|${prevId}|${generation}`);
const passageAad = (p) => enc.encode(`${PASSAGE_FORMAT}|1|${p.from}|${p.to}|${p.generation}|${p.expires}`);

/**
 * Lit un descripteur du serveur (§4 ou §8.1) ; erreur fixe s'il n'est pas conforme.
 * Rend l'objet tel quel, avec `generation` (0 pour un descripteur v1).
 */
export function parseDescriptor(text) {
  let d;
  try { d = typeof text === 'string' ? JSON.parse(text) : text; } catch { d = null; }
  if (!d || typeof d !== 'object' || d.format !== VAULT_FORMAT) {
    throw new CoffreError('serveur', 'Le dossier coffre/ du lab contient un fichier inattendu.');
  }
  try {
    if (d.version === 1) {
      idField(d, 'key_id');
      return { ...d, generation: 0 };
    }
    if (d.version !== 2) throw new CoffreError('format', 'Version de format non prise en charge.');
    idField(d, 'key_id');
    isoField(d, 'created');
    isoField(d, 'rotated');
    if (!Number.isInteger(d.generation) || d.generation < 1 || d.generation > 1_000_000) {
      throw new CoffreError('format', 'Champ « generation » invalide.');
    }
    if (!ROTATION_MODES.includes(d.mode)) throw new CoffreError('format', 'Champ « mode » invalide.');
    idField(d.previous ?? {}, 'key_id');
    bytesField(d.previous, 'iv', 12);
    bytesField(d.previous, 'wrapped', 48);
    bytesField(d.seal ?? {}, 'iv', 12);
    bytesField(d.seal, 'tag', 16);
    if (d.previous.key_id === d.key_id) throw new CoffreError('format', 'Descripteur incohérent.');
    return d;
  } catch {
    throw new CoffreError('serveur', 'Le descripteur du coffre sur le lab est illisible ou altéré.');
  }
}

/** Le sceau du descripteur v2 se vérifie-t-il avec cette clé ? (v1 : rien à vérifier.) */
export async function verifyDescriptor(key, d) {
  if (d.version === 1) return;
  try {
    await subtle.decrypt(
      { name: 'AES-GCM', iv: fromB64u(d.seal.iv), additionalData: sealAad(d) }, key, fromB64u(d.seal.tag),
    );
  } catch {
    throw new CoffreError('serveur', 'Le descripteur du coffre sur le lab est illisible ou altéré.');
  }
}

/** Clé précédente (non extractible) d'un descripteur v2, ouverte par la clé en service. */
export async function openPrevious(key, d) {
  try {
    const raw = new Uint8Array(await subtle.decrypt(
      { name: 'AES-GCM', iv: fromB64u(d.previous.iv), additionalData: previousAad(d.key_id, d.previous.key_id, d.generation) },
      key, fromB64u(d.previous.wrapped),
    ));
    try { return { keyId: d.previous.key_id, key: await importVaultKey(raw) }; } finally { raw.fill(0); }
  } catch {
    throw new CoffreError('serveur', 'Le descripteur du coffre sur le lab est illisible ou altéré.');
  }
}

/** Lit un passage (§8.2) ; erreur fixe s'il n'est pas conforme. */
export function parsePassage(text) {
  let p;
  try { p = typeof text === 'string' ? JSON.parse(text) : text; } catch { p = null; }
  try {
    if (!p || p.format !== PASSAGE_FORMAT || p.version !== 1) throw new Error();
    idField(p, 'from');
    idField(p, 'to');
    isoField(p, 'created');
    isoField(p, 'expires');
    if (!Number.isInteger(p.generation) || p.generation < 1) throw new Error();
    bytesField(p, 'iv', 12);
    bytesField(p, 'wrapped', 48);
    return p;
  } catch {
    throw new CoffreError('serveur', 'Le fichier de passage du lab est illisible ou altéré.');
  }
}

/** Le passage est-il encore valable à cette date ? */
export const passageOpen = (p, now = new Date()) => now.getTime() < Date.parse(p.expires);

/**
 * Ouvre un passage avec la clé précédente : rend la nouvelle clé **brute**, seulement pour en faire aussitôt un
 * fichier de clé (l'appelant l'efface). Refuse un passage échu ou qui ne part pas de cette clé.
 */
export async function openPassage(oldKey, oldKeyId, p, now = new Date()) {
  if (p.from !== oldKeyId) throw new CoffreError('rotation_forcee', 'Le passage ne part pas de la clé de cet appareil.');
  if (!passageOpen(p, now)) throw new CoffreError('rotation_forcee', 'La période de transition est terminée.');
  try {
    return new Uint8Array(await subtle.decrypt(
      { name: 'AES-GCM', iv: fromB64u(p.iv), additionalData: passageAad(p) }, oldKey, fromB64u(p.wrapped),
    ));
  } catch {
    throw new CoffreError('serveur', 'Le fichier de passage du lab est illisible ou altéré.');
  }
}

/** Fichier de clé v1 pour une clé brute donnée (rotation, récupération). */
export async function keyFileFor(raw, keyId, passphrase, created, iterations = MIN_ITERATIONS) {
  checkPassphrase(passphrase);
  return {
    format: KEY_FORMAT, version: VERSION, key_id: keyId, created, ...(await wrap(raw, keyId, passphrase, iterations)),
  };
}

/**
 * Prépare une rotation (§8.4, étape 2). `oldRaw` : clé actuelle brute (effacée par l'appelant).
 * Rend { keyFile, keyId, key, raw, descriptor, passage } ; `passage` est nul en rotation forcée. `raw` (nouvelle
 * clé brute) ne sert qu'à ouvrir la session : l'appelant l'efface.
 */
export async function createRotation({ oldRaw, oldKeyId, generation, mode, passphrase, now = new Date(), days = ROTATION_DAYS }) {
  if (!ROTATION_MODES.includes(mode)) throw new CoffreError('format', 'Mode de rotation inconnu.');
  if (!Number.isInteger(generation) || generation < 0) throw new CoffreError('format', 'Génération invalide.');
  checkPassphrase(passphrase);
  const raw = random(32);
  try {
    const keyId = toB64u(random(16));
    const key = await importVaultKey(raw);
    const created = now.toISOString();
    const keyFile = await keyFileFor(raw, keyId, passphrase, created);
    const next = generation + 1;
    const piv = random(12);
    const wrapped = await subtle.encrypt(
      { name: 'AES-GCM', iv: piv, additionalData: previousAad(keyId, oldKeyId, next) }, key, oldRaw,
    );
    const descriptor = {
      format: VAULT_FORMAT, version: 2, key_id: keyId, created, generation: next, rotated: created, mode,
      previous: { key_id: oldKeyId, iv: toB64u(piv), wrapped: toB64u(wrapped) },
    };
    const siv = random(12);
    const tag = await subtle.encrypt({ name: 'AES-GCM', iv: siv, additionalData: sealAad(descriptor) }, key, new Uint8Array(0));
    descriptor.seal = { iv: toB64u(siv), tag: toB64u(tag) };
    let passage = null;
    if (mode === 'douce') {
      const oldKey = await importVaultKey(oldRaw);
      passage = {
        format: PASSAGE_FORMAT, version: 1, from: oldKeyId, to: keyId, generation: next, created,
        expires: new Date(now.getTime() + days * 86_400_000).toISOString(),
      };
      const iv = random(12);
      passage.iv = toB64u(iv);
      passage.wrapped = toB64u(await subtle.encrypt({ name: 'AES-GCM', iv, additionalData: passageAad(passage) }, oldKey, raw));
    }
    return { keyFile, keyId, key, raw, descriptor, passage };
  } catch (e) {
    raw.fill(0);
    throw e;
  }
}

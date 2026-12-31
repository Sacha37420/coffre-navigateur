// Assistant de changement de mot de passe (lot 17) : réglages par site et états du changement, sans navigateur.
// Règle tenue ici : aucun état ne perd un mot de passe. Le nouveau est enregistré avant toute action sur le site,
// l'ancien n'est retiré qu'après une réussite nette, et reste alors dans `previous_passwords`.
import { CoffreError } from './crypto.js';
import { generatePassword } from './generator.js';

export const MAX_XPATHS = 5;
export const MAX_PREVIOUS = 5;
const FIELDS = ['old', 'new', 'submit', 'success', 'errors'];

function iso(now) {
  return new Date(now).toISOString();
}

function nextStamp(prev, now) {
  const t = iso(now);
  return t > prev ? t : iso(Date.parse(prev) + 1);
}

function list(v, name, required) {
  const a = (Array.isArray(v) ? v : String(v ?? '').split('\n')).map((x) => String(x).trim()).filter(Boolean);
  if (required && !a.length) throw new CoffreError('format', `Indiquez au moins un chemin pour « ${name} ».`);
  if (a.length > MAX_XPATHS || a.some((x) => x.length > 500)) throw new CoffreError('format', `Trop de chemins, ou chemin trop long, pour « ${name} ».`);
  return a;
}

/**
 * Valide des réglages de changement pour une entrée : la page est sur une origine **exacte** de l'entrée.
 * Rend { url, old, new, submit, success, errors, max_length, symbols }.
 */
export function cleanChange(entry, cfg) {
  let u;
  try { u = new URL(String(cfg?.url ?? '').trim()); } catch { throw new CoffreError('format', 'Adresse de la page de changement invalide.'); }
  if (!(entry.origins || []).includes(u.origin)) {
    throw new CoffreError('format', 'La page de changement doit être sur l\u2019un des sites exacts de cette entrée.');
  }
  const maxLength = cfg.max_length === '' || cfg.max_length == null ? null : Number(cfg.max_length);
  if (maxLength !== null && (!Number.isInteger(maxLength) || maxLength < 8 || maxLength > 128)) {
    throw new CoffreError('format', 'Longueur maximale : un nombre entre 8 et 128.');
  }
  return {
    url: u.href,
    old: list(cfg.old, 'ancien mot de passe', true),
    new: list(cfg.new, 'nouveau mot de passe', true),
    submit: list(cfg.submit, 'déclencheur', true),
    success: list(cfg.success, 'réussite', false),
    errors: list(cfg.errors, 'erreur', false),
    max_length: maxLength,
    symbols: cfg.symbols !== false,
  };
}

/** Nouveau mot de passe dans les contraintes du site (50 caractères, ou moins si le site l'exige). */
export function newPasswordFor(change) {
  return generatePassword({ length: Math.min(50, change.max_length ?? 50), symbols: change.symbols !== false });
}

function withStamp(entry, patch, now) {
  return { ...entry, ...patch, updated: nextStamp(entry.updated, now) };
}

/** Étape 1 : le nouveau mot de passe est enregistré « en cours », avant toute action sur le site. */
export function startChange(entry, newPassword, now = Date.now()) {
  if (entry.deleted) throw new CoffreError('format', 'Cette entrée a été supprimée.');
  if (entry.pending_password) {
    throw new CoffreError('format', 'Un changement est déjà en cours ou à vérifier pour ce compte : terminez-le d\u2019abord.');
  }
  if (!entry.change) throw new CoffreError('format', 'Réglez d\u2019abord la page de changement de ce site.');
  return withStamp(entry, { pending_password: newPassword, pending_since: iso(now), pending_state: 'en_cours' }, now);
}

function clearPending(e) {
  const { pending_password: _p, pending_since: _s, pending_state: _t, ...rest } = e;
  return rest;
}

/** Réussite nette : le nouveau devient le mot de passe courant ; l'ancien est gardé dans l'historique. */
export function commitChange(entry, now = Date.now()) {
  if (!entry.pending_password) throw new CoffreError('format', 'Aucun changement en cours.');
  const previous = [{ password: entry.password, until: iso(now) }, ...(entry.previous_passwords || [])]
    .filter((p) => p.password).slice(0, MAX_PREVIOUS);
  const stamped = withStamp(entry, {}, now);
  return { ...clearPending(stamped), password: entry.pending_password, password_changed: stamped.updated, previous_passwords: previous };
}

/** Rien n'a été envoyé, ou le site a refusé : l'ancien reste le mot de passe courant. */
export function abortChange(entry, now = Date.now()) {
  return clearPending(withStamp(entry, {}, now));
}

/** Résultat incertain : les deux sont gardés, l'utilisateur dira lequel fonctionne. */
export function uncertainChange(entry, now = Date.now()) {
  return withStamp(entry, { pending_state: 'a_verifier' }, now);
}

/** Après vérification par l'utilisateur : « nouveau » (il fonctionne) ou « ancien ». */
export function resolveChange(entry, which, now = Date.now()) {
  if (which === 'nouveau') return commitChange(entry, now);
  if (which === 'ancien') return abortChange(entry, now);
  throw new CoffreError('format', 'Choix inconnu.');
}

/** Réglages enregistrés dans l'entrée (chiffrés avec elle). */
export function setChange(entry, cfg, now = Date.now()) {
  return withStamp(entry, { change: cfg ? cleanChange(entry, cfg) : undefined }, now);
}

export { FIELDS };

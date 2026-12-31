// Solidité des mots de passe (lot 18). Tout se calcule sur l'appareil : aucun mot de passe, ni rien qui en soit
// dérivé, ne part sur le réseau. Même règle que android/core (Solidite.kt) : vecteurs croisés tests/vecteurs/solidite.json.

/** Substitutions classiques, ramenées à la lettre (« 1 » donne deux variantes : i et l). */
const LEET = { '@': 'a', 4: 'a', 0: 'o', 3: 'e', 1: 'i', '!': 'i', $: 's', 5: 's', 7: 't', '+': 't', 8: 'b', 9: 'g', '€': 'e' };
const ROWS = ['azertyuiop', 'qwertyuiop', 'qsdfghjklm', 'asdfghjkl', 'wxcvbn', 'zxcvbnm', '1234567890', 'abcdefghijklmnopqrstuvwxyz'];
export const LEVELS = Object.freeze(['tres_faible', 'faible', 'correct', 'fort']);
export const LEVEL_LABELS = Object.freeze({ tres_faible: 'très faible', faible: 'faible', correct: 'correct', fort: 'fort' });
export const REASONS = Object.freeze({
  courant: 'fait partie des mots de passe les plus utilisés',
  proche: 'très proche d\u2019un mot de passe courant (majuscules, chiffres ou symboles ajoutés, lettres remplacées)',
  suite: 'suite ou répétition de caractères',
  court: 'moins de 8 caractères',
  chiffres: 'seulement des chiffres',
  court12: 'moins de 12 caractères',
  peu_varie: 'peu de variété (ajoutez majuscules, chiffres et symboles, ou allongez-le)',
  reutilise: 'utilisé aussi pour un autre compte',
  semblable: 'presque identique à celui d\u2019un autre compte',
});

const chars = (s) => [...s];
const lower = (pw) => String(pw).normalize('NFC').toLowerCase();
const strip = (s) => s.replace(/^[^\p{L}]+|[^\p{L}]+$/gu, '');
const leet = (s, one) => chars(s).map((c) => (c === '1' ? one : LEET[c] ?? c)).join('');

/** Formes de base d'un mot de passe : minuscules, substitutions défaites, chiffres et symboles des bords retirés. */
export function bases(pw) {
  const l = lower(pw);
  const out = new Set([l, strip(l)]);
  for (const one of ['i', 'l']) {
    out.add(leet(l, one));
    out.add(leet(strip(l), one));
    out.add(strip(leet(l, one)));
  }
  return [...out].filter((b) => chars(b).length >= 4);
}

/** Clé de ressemblance : même mot de passe aux majuscules et aux chiffres ou symboles des bords près (« Soleil-42 » / « soleil-43 »). */
export function similarityKey(pw) {
  const k = strip(lower(pw));
  return chars(k).length >= 6 ? k : null;
}

function isSequence(l) {
  const c = chars(l);
  if (c.length < 4) return false;
  if (c.every((x) => x === c[0])) return true;
  const codes = c.map((x) => x.codePointAt(0));
  const steps = codes.slice(1).map((v, i) => v - codes[i]);
  if (steps.every((d) => d === 1) || steps.every((d) => d === -1)) return true;
  const rev = [...c].reverse().join('');
  return ROWS.some((r) => r.includes(l) || r.includes(rev));
}

function nearCommon(b, common) {
  const c = chars(b);
  if (c.length < 5) return false;
  for (let i = 0; i < c.length; i++) if (common.has(c.slice(0, i).concat(c.slice(i + 1)).join(''))) return true;
  return false;
}

/** Diversité estimée en bits : longueur × log2(taille de l'alphabet employé). */
export function bits(pw) {
  const c = chars(String(pw).normalize('NFC'));
  let pool = 0;
  if (c.some((x) => /[a-z]/.test(x))) pool += 26;
  if (c.some((x) => /[A-Z]/.test(x))) pool += 26;
  if (c.some((x) => /[0-9]/.test(x))) pool += 10;
  if (c.some((x) => /[ -/:-@[-`{-~]/.test(x))) pool += 33;
  if (c.some((x) => x.codePointAt(0) > 126)) pool += 100;
  return pool ? c.length * Math.log2(pool) : 0;
}

/**
 * Solidité d'un mot de passe : { level, reasons } (codes de REASONS), ou null s'il est vide.
 * `common` : Set des mots de passe courants (minuscules), voir loadCommon.
 */
export function rate(pw, common) {
  if (!pw) return null;
  const l = lower(pw);
  const n = chars(String(pw).normalize('NFC')).length;
  const reasons = [];
  if (common.has(l)) reasons.push('courant');
  else if (bases(pw).some((b) => common.has(b) || nearCommon(b, common))) reasons.push('proche');
  if (isSequence(l)) reasons.push('suite');
  if (n < 8) reasons.push('court');
  if (/^[0-9]+$/.test(l) && n < 10) reasons.push('chiffres');
  if (reasons.length) return { level: 'tres_faible', reasons };
  const b = bits(pw);
  if (n < 12) return { level: 'faible', reasons: ['court12'] };
  if (b < 50) return { level: 'faible', reasons: ['peu_varie'] };
  if (b < 75) return { level: 'correct', reasons: [] };
  return { level: 'fort', reasons: [] };
}

/** Réutilisation entre entrées vivantes : Map id → { same: [noms], similar: [noms] }. */
export function reuse(entries) {
  const live = entries.filter((e) => !e.deleted && e.password);
  const byPw = new Map();
  const byKey = new Map();
  for (const e of live) {
    byPw.set(e.password, [...(byPw.get(e.password) || []), e]);
    const k = similarityKey(e.password);
    if (k) byKey.set(k, [...(byKey.get(k) || []), e]);
  }
  const out = new Map();
  for (const e of live) {
    const same = byPw.get(e.password).filter((x) => x.id !== e.id).map((x) => x.name);
    const k = similarityKey(e.password);
    const similar = k ? byKey.get(k).filter((x) => x.id !== e.id && x.password !== e.password).map((x) => x.name) : [];
    if (same.length || similar.length) out.set(e.id, { same, similar });
  }
  return out;
}

/** Évaluation complète d'une liste d'entrées : Map id → { level, reasons }, réutilisation comprise. */
export function rateAll(entries, common) {
  const r = reuse(entries);
  const out = new Map();
  for (const e of entries) {
    if (e.deleted || !e.password) continue;
    const s = rate(e.password, common);
    const u = r.get(e.id);
    if (u?.same.length) { s.level = 'tres_faible'; s.reasons.push('reutilise'); s.with = u.same; }
    else if (u?.similar.length) { s.level = s.level === 'fort' || s.level === 'correct' ? 'faible' : s.level; s.reasons.push('semblable'); s.with = u.similar; }
    out.set(e.id, s);
  }
  return out;
}

/** Texte de la liste (une entrée par ligne) → Set. */
export function parseCommon(text) {
  return new Set(text.split('\n').map((x) => x.trim()).filter(Boolean));
}

let cached = null;
/** Liste intégrée à l'extension (src/data) ; lue depuis le paquet, jamais depuis le réseau. */
export function loadCommon(url) {
  cached ??= fetch(url).then((r) => r.text()).then(parseCommon);
  return cached;
}

// « Mes mots de passe » : liste, recherche, fiche. Tout contenu d'entrée est affiché par textContent.
import { CoffreError } from '../lib/crypto.js';
import { editEntry, hostOf, newEntry, searchEntries, tombstone, passwordAge, ageBadgeText } from '../lib/entries.js';
import { api, ask, entryStore, extensionVault } from '../lib/extension.js';
import { generatePassword } from '../lib/generator.js';
import { LEVEL_LABELS, loadCommon, rateAll, REASONS } from '../lib/solidite.js';
import { setChange } from '../lib/changement.js';
import { copySecret } from '../ui/clipboard.js';

const vault = extensionVault();
const store = entryStore();
const $ = (id) => document.getElementById(id);
const HIDE_AFTER_MS = 30_000;

let entries = [];        // en clair, en mémoire de la page seulement
let ratings = new Map(); // solidité par id, recalculée ici (rien n'est gardé ni envoyé)
let common = null;       // liste intégrée des mots de passe courants
let selected = null;     // id, ou 'nouveau'
let dirty = false;
let hideTimer = null;

function fail(e) {
  $('error').textContent = e instanceof CoffreError || e?.userMessage ? e.message : 'Une erreur inattendue est survenue.';
  $('error').hidden = false;
}
const clearError = () => { $('error').hidden = true; };
const status = (t) => { $('status').textContent = t; };

function hidePassword() {
  clearTimeout(hideTimer);
  $('f-password').type = 'password';
  $('show').textContent = 'Afficher';
  $('show').setAttribute('aria-pressed', 'false');
}

function revealPassword() {
  $('f-password').type = 'text';
  $('show').textContent = 'Masquer';
  $('show').setAttribute('aria-pressed', 'true');
  clearTimeout(hideTimer);
  hideTimer = setTimeout(hidePassword, HIDE_AFTER_MS);
}

async function load() {
  const k = await vault.key();
  if (!k) {
    entries = [];
    selected = null;
    $('locked').hidden = false;
    $('layout').hidden = true;
    $('lock').hidden = true;
    return;
  }
  const { entries: all, unreadable } = await store.decryptAll(k.key, k.keyId);
  entries = all;
  try {
    common ??= await loadCommon(api.runtime.getURL('data/mots-de-passe-courants.txt'));
    ratings = rateAll(entries, common);
  } catch {
    ratings = new Map();
  }
  $('locked').hidden = true;
  $('layout').hidden = false;
  $('lock').hidden = false;
  if (unreadable) status(`${unreadable} entrée(s) illisible(s) ignorée(s).`);
  renderList();
}

function ageBadge(age) {
  const el = document.createElement('span');
  el.className = `age ${age.level}`;
  el.textContent = ageBadgeText(age);
  return el;
}

function strengthBadge(s) {
  const el = document.createElement('span');
  el.className = `force ${s.level}`;
  el.textContent = `solidité : ${LEVEL_LABELS[s.level]}`
    + (s.reasons.includes('reutilise') ? ' · réutilisé' : s.reasons.includes('semblable') ? ' · presque réutilisé' : '');
  return el;
}

function renderAgeSummary() {
  const rated = [...ratings.values()];
  const weak = rated.filter((s) => s.level === 'tres_faible').length;
  const reused = rated.filter((s) => s.reasons.includes('reutilise') || s.reasons.includes('semblable')).length;
  $('strength-summary').hidden = !weak && !reused;
  $('strength-summary-text').textContent = [
    weak ? `${weak} mot(s) de passe très faible(s) : courants, proches d'un mot de passe courant, trop courts ou réutilisés. À remplacer d'abord.` : '',
    reused ? `${reused} utilisé(s) (ou presque) pour plusieurs comptes : une seule fuite les ouvre tous.` : '',
  ].filter(Boolean).join(' ');
  const ages = entries.map((e) => passwordAge(e)).filter(Boolean);
  const old = ages.filter((a) => a.level === 'ancien').length;
  const unknown = ages.filter((a) => a.level === 'inconnu').length;
  const watch = ages.filter((a) => a.level === 'surveiller').length;
  $('age-summary').hidden = !old && !unknown && !watch;
  $('age-summary').className = `alert ${old || unknown ? 'danger' : 'warn'}`;
  $('age-summary-text').textContent = [
    unknown ? `${unknown} mot(s) de passe à remplacer en priorité : date inconnue (enregistrés avant la version 0.10.0).` : '',
    old ? `${old} à changer : inchangé(s) depuis plus d'un an.` : '',
    watch ? `${watch} à surveiller : inchangé(s) depuis plus d'un mois.` : '',
  ].filter(Boolean).join(' ');
}

function renderList() {
  renderAgeSummary();
  const found = searchEntries(entries, $('q').value);
  const total = entries.filter((e) => !e.deleted).length;
  $('count').textContent = $('q').value ? `${found.length} sur ${total}` : `${total} entrée(s)`;
  const ul = $('list');
  ul.replaceChildren(...found.map((e) => {
    const li = document.createElement('li');
    const b = document.createElement('button');
    b.type = 'button';
    b.dataset.id = e.id;
    b.setAttribute('aria-current', String(e.id === selected));
    const name = document.createElement('span');
    name.textContent = e.name;
    const sub = document.createElement('span');
    sub.className = 'sub';
    sub.textContent = [e.username, ...e.origins.map(hostOf)].filter(Boolean).join(' · ');
    b.append(name, sub);
    const age = passwordAge(e);
    const s = ratings.get(e.id);
    if (s || age) {
      const line = document.createElement('span');
      line.className = 'badges';
      if (s) line.append(strengthBadge(s));
      if (age) line.append(ageBadge(age));
      b.append(line);
    }
    b.addEventListener('click', () => select(e.id));
    li.append(b);
    return li;
  }));
}

function fill(e) {
  $('f-name').value = e?.name ?? '';
  $('f-origins').value = (e?.origins ?? []).join('\n');
  $('f-username').value = e?.username ?? '';
  $('f-password').value = e?.password ?? '';
  $('f-notes').value = e?.notes ?? '';
  $('meta').textContent = e
    ? `Créée le ${new Date(e.created).toLocaleString('fr-FR')} · modifiée le ${new Date(e.updated).toLocaleString('fr-FR')}`
    : '';
  const age = e && passwordAge(e);
  if (age) {
    $('meta').append(document.createElement('br'), ageBadge(age), age.since
      ? ` (mot de passe du ${new Date(age.since).toLocaleDateString('fr-FR')})`
      : ' (enregistré avant la version 0.10.0 : on ne sait pas depuis quand il sert ; remplacez-le pour repartir d\'une date sûre)');
  }
  const s = e && ratings.get(e.id);
  if (s) {
    $('meta').append(document.createElement('br'), strengthBadge(s));
    const why = s.reasons.map((r) => REASONS[r] + (r === 'reutilise' || r === 'semblable' ? ` (${(s.with || []).join(', ')})` : ''));
    if (why.length) $('meta').append(` : ${why.join(' ; ')}.`);
  }
}

function select(id) {
  if (dirty && !confirm('Abandonner les modifications en cours ?')) return;
  clearError();
  hidePassword();
  $('reauth').hidden = true;
  selected = id;
  dirty = false;
  const e = id === 'nouveau' ? null : entries.find((x) => x.id === id);
  $('form-title').textContent = e ? e.name : 'Nouvelle entrée';
  $('delete').hidden = !e;
  fill(e);
  fillRobot(e);
  $('form').hidden = false;
  $('empty-detail').hidden = true;
  renderList();
  (e ? $('f-username') : $('f-name')).focus();
}

function closeForm() {
  hidePassword();
  selected = null;
  dirty = false;
  $('form').hidden = true;
  $('robot').hidden = true;
  $('empty-detail').hidden = false;
  fill(null);
  renderList();
}

function syncSoon() {
  ask('synchroniser').catch(() => { /* lab non connecté ou injoignable : la carte « Connexion au lab » le dit */ });
}

async function save(ev) {
  ev.preventDefault();
  clearError();
  try {
    const k = await vault.key();
    if (!k) throw new CoffreError('aucun_coffre', 'Le coffre s\'est verrouillé : déverrouillez-le.');
    const fields = {
      name: $('f-name').value,
      origins: $('f-origins').value.split('\n').map((l) => l.trim()).filter(Boolean),
      username: $('f-username').value,
      password: $('f-password').value,
      notes: $('f-notes').value,
    };
    const current = selected !== 'nouveau' ? entries.find((x) => x.id === selected) : null;
    const entry = current ? editEntry(current, fields) : newEntry(fields);
    await store.put(k.key, k.keyId, entry);
    dirty = false;
    status(`« ${entry.name} » enregistrée.`);
    await load();
    select(entry.id);
    syncSoon();
  } catch (e) { fail(e); }
}

async function remove() {
  const current = entries.find((x) => x.id === selected);
  if (!current || !confirm(`Supprimer « ${current.name} » ? La suppression sera aussi faite sur vos autres navigateurs.`)) return;
  try {
    const k = await vault.key();
    if (!k) throw new CoffreError('aucun_coffre', 'Le coffre s\'est verrouillé : déverrouillez-le.');
    await store.put(k.key, k.keyId, tombstone(current));
    status(`« ${current.name} » supprimée.`);
    dirty = false;
    closeForm();
    await load();
    syncSoon();
  } catch (e) { fail(e); }
}

async function toggleShow() {
  if ($('f-password').type === 'text') return hidePassword();
  // Une entrée nouvelle (ou un mot de passe tout juste généré) n'est pas un secret déjà enregistré.
  const stored = entries.find((x) => x.id === selected);
  if (!stored || !stored.password || (await vault.recentlyAuthenticated())) return revealPassword();
  $('reauth').hidden = false;
  $('reauth-pass').focus();
}

async function confirmReauth() {
  try {
    await vault.confirm($('reauth-pass').value);
    $('reauth-pass').value = '';
    $('reauth').hidden = true;
    revealPassword();
  } catch (e) { fail(e); }
}

async function copy(id, what) {
  const v = $(id).value;
  if (!v) return;
  try {
    await copySecret(v);
    status(`${what} copié. Le presse-papiers sera vidé dans 30 s si cette page reste ouverte.`);
  } catch { fail(new CoffreError('format', 'Copie refusée par le navigateur.')); }
}


// ---------- Changer le mot de passe sur le site (lot 17) ----------
const PATHS = [
  ['old', 'Ancien mot de passe', 'le champ « mot de passe actuel »'],
  ['new', 'Nouveau mot de passe (et sa confirmation)', 'le champ « nouveau mot de passe » (puis, au besoin, sa confirmation)'],
  ['submit', 'Déclencheur', 'le bouton qui valide le changement'],
  ['success', 'Réussite (facultatif mais conseillé)', 'le message de réussite (une fois le changement fait)'],
  ['errors', 'Erreurs (facultatif)', 'un message d\u2019erreur du site'],
];
$('r-paths').replaceChildren(...PATHS.map(([k, label]) => {
  const wrap = document.createElement('div');
  wrap.className = 'field r-path';
  const lab = document.createElement('label');
  lab.htmlFor = `r-${k}`;
  lab.textContent = label;
  const ta = Object.assign(document.createElement('textarea'), { id: `r-${k}`, rows: 2, spellcheck: false });
  const b = Object.assign(document.createElement('button'), { type: 'button', id: `r-learn-${k}`, textContent: 'Apprendre' });
  const row = document.createElement('span');
  row.className = 'with-buttons';
  row.append(ta, b);
  wrap.append(lab, row);
  return wrap;
}));

function fillRobot(e) {
  $('robot').hidden = !e;
  $('r-result').textContent = '';
  if (!e) return;
  $('robot-pending').hidden = e.pending_state !== 'a_verifier';
  const c = e.change;
  $('robot-details').open = !!c || e.pending_state === 'a_verifier';
  $('r-url').value = c?.url ?? (e.origins?.[0] ? `${e.origins[0]}/.well-known/change-password` : '');
  for (const [k] of PATHS) $(`r-${k}`).value = (c?.[k] ?? []).join('\n');
  $('r-max').value = c?.max_length ?? '';
  $('r-symbols').checked = c ? c.symbols !== false : true;
}

const robotConfig = () => ({
  url: $('r-url').value, old: $('r-old').value, new: $('r-new').value, submit: $('r-submit').value,
  success: $('r-success').value, errors: $('r-errors').value, max_length: $('r-max').value, symbols: $('r-symbols').checked,
});

/** L'autorisation sur le site est demandée tout de suite, dans le clic (exigence des navigateurs). */
function grantSite() {
  let origin;
  try { origin = new URL($('r-url').value).origin; } catch { return Promise.reject(new CoffreError('format', 'Adresse de la page de changement invalide.')); }
  return api.permissions.request({ origins: [`${origin}/*`] }).then((ok) => {
    if (!ok) throw new CoffreError('reglage', 'Sans cette autorisation, l\u2019extension ne peut pas agir sur la page du site.');
  });
}

async function saveRobot() {
  const k = await vault.key();
  if (!k) throw new CoffreError('aucun_coffre', 'Le coffre s\'est verrouillé : déverrouillez-le.');
  const e = entries.find((x) => x.id === selected);
  const next = setChange(e, robotConfig());
  await store.put(k.key, k.keyId, next);
  return next;
}

async function reloadAndSelect(id) {
  await load();
  dirty = false;
  if (entries.some((x) => x.id === id && !x.deleted)) select(id);
}

$('r-save').addEventListener('click', async () => {
  clearError();
  try { await saveRobot(); status('Réglages de changement enregistrés.'); await reloadAndSelect(selected); syncSoon(); } catch (e) { fail(e); }
});
$('r-open').addEventListener('click', () => {
  clearError();
  grantSite().then(() => ask('robot:ouvrir', { id: selected, url: $('r-url').value })).catch(fail);
});
for (const [k, , what] of PATHS) {
  $(`r-learn-${k}`).addEventListener('click', () => {
    clearError();
    const id = selected;
    grantSite().then(() => ask('robot:apprendre', { id, url: $('r-url').value, label: what })).then(({ xpath }) => {
      if (!xpath) return;
      const ta = $(`r-${k}`);
      ta.value = k === 'new' || k === 'errors' || k === 'success' ? [ta.value.trim(), xpath].filter(Boolean).join('\n') : xpath;
      window.focus();
    }).catch(fail);
  });
}
$('r-go').addEventListener('click', () => {
  clearError();
  const id = selected;
  const name = entries.find((x) => x.id === id)?.name ?? '';
  grantSite().then(async () => {
    if (!confirm(`Changer le mot de passe de « ${name} » sur le site, maintenant ? Restez connecté au site, et laissez l'onglet ouvert jusqu'au résultat.`)) return;
    await saveRobot();
    $('r-busy').hidden = false;
    try {
      const r = await ask('robot:changer', { id });
      await reloadAndSelect(id);
      $('r-result').className = r.result === 'ok' ? 'alert ok' : r.result === 'a_verifier' ? 'alert warn' : 'alert danger';
      $('r-result').textContent = r.message;
    } finally {
      $('r-busy').hidden = true;
    }
  }).catch(async (e) => { await reloadAndSelect(id).catch(() => {}); fail(e); }); // recharger efface l'erreur : l'afficher après
});
for (const [btn, which] of [['robot-new-ok', 'nouveau'], ['robot-old-ok', 'ancien']]) {
  $(btn).addEventListener('click', async () => {
    clearError();
    const id = selected;
    try { await ask('robot:resoudre', { id, which }); await reloadAndSelect(id); status(which === 'nouveau' ? 'Nouveau mot de passe confirmé.' : 'Ancien mot de passe gardé.'); } catch (e) { fail(e); }
  });
}

$('q').addEventListener('input', renderList);
$('new').addEventListener('click', () => select('nouveau'));
$('form').addEventListener('submit', save);
$('form').addEventListener('input', () => { dirty = true; });
$('cancel').addEventListener('click', () => { if (!dirty || confirm('Abandonner les modifications ?')) closeForm(); });
$('delete').addEventListener('click', remove);
$('show').addEventListener('click', toggleShow);
$('reauth-go').addEventListener('click', confirmReauth);
$('reauth-pass').addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); confirmReauth(); } });
$('reauth-cancel').addEventListener('click', () => { $('reauth-pass').value = ''; $('reauth').hidden = true; });
$('copy-user').addEventListener('click', () => copy('f-username', 'Identifiant'));
$('copy-pwd').addEventListener('click', () => copy('f-password', 'Mot de passe'));
$('gen').addEventListener('click', () => {
  $('f-password').value = generatePassword();
  dirty = true;
  revealPassword();
});
$('lock').addEventListener('click', async () => { await vault.lock(); await load(); });

// Synchronisation reçue, verrouillage (alarme, autre onglet) : on suit, sans écraser une saisie en cours.
api.storage.onChanged.addListener((changes, areaName) => {
  if (areaName === 'session' && changes.session && !changes.session.newValue) {
    dirty = false;
    closeForm();
    load();
  } else if (areaName === 'session' && changes.session && !changes.session.oldValue) {
    load();
  } else if (areaName === 'local' && changes.entrees && !dirty) {
    $('version').textContent = `Version ${api.runtime.getManifest().version}`;
load().then(() => { if (selected && selected !== 'nouveau') fill(entries.find((x) => x.id === selected)); });
  }
});

$('version').textContent = `Version ${api.runtime.getManifest().version}`;
load().then(() => { if (location.hash === '#nouveau' && entries) select('nouveau'); }).catch(fail);

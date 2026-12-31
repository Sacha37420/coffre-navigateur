import { changePassphrase, CoffreError, createVault, MIN_PASSPHRASE, parseKeyFile } from '../lib/crypto.js';
import { api, ask, extensionRotation, extensionVault, keyFileName, unlockAndCatchUp } from '../lib/extension.js';
import { lateMessage } from '../lib/rotation.js';
import { labEndpoints, normalizeLabUrl } from '../lib/lab-config.js';
import DEFAULTS from '../defaults.js';

const PREFILL_ORIGINS = DEFAULTS.essai ? ['http://127.0.0.1/*'] : ['https://*/*'];
import { passphraseStrength } from '../lib/strength.js';
import { AUTO_LOCK_CHOICES, sameKeyFile } from '../lib/vault-state.js';

const vault = extensionVault();
const rotation = extensionRotation(vault);
const $ = (id) => document.getElementById(id);
const VIEWS = ['aucun', 'create-1', 'create-2', 'create-3', 'import', 'verrouille', 'deverrouille'];

// Création en cours : gardée en mémoire de la page seulement, jusqu'à « Terminer ».
let pending = null; // { keyFile, passphrase }

function show(view) {
  for (const v of VIEWS) $(`view-${v}`).hidden = v !== view;
  $('error').hidden = true;
}

function fail(e) {
  // Messages fixes seulement : ceux de CoffreError (et ceux relayés du processus de fond, qui en
  // viennent) sont écrits pour l'utilisateur, le reste non.
  $('error').textContent = e instanceof CoffreError || e?.userMessage ? e.message : 'Une erreur inattendue est survenue.';
  $('error').hidden = false;
}

async function busy(id, fn) {
  $(id).hidden = false;
  try { return await fn(); } finally { $(id).hidden = true; }
}

function strengthOn(input, out) {
  const update = () => {
    const s = passphraseStrength($(input).value);
    $(out).dataset.level = s.level;
    $(out).textContent = $(input).value ? `Solidité : ${s.label}` : '';
  };
  $(input).addEventListener('input', update);
  update();
}

async function readFileInput(id) {
  const file = $(id).files?.[0];
  if (!file) throw new CoffreError('format', 'Choisissez d\'abord le fichier de clé.');
  if (file.size > 10_000) throw new CoffreError('format', 'Ce fichier n\'est pas un fichier de clé.');
  return parseKeyFile(await file.text());
}

async function saveKeyFile(keyFile, usePicker, suffix = '') {
  const text = JSON.stringify(keyFile, null, 2) + '\n';
  const name = keyFileName(keyFile, suffix);
  if (usePicker && 'showSaveFilePicker' in window) {
    try {
      const handle = await window.showSaveFilePicker({
        suggestedName: name,
        types: [{ description: 'Fichier de clé du coffre', accept: { 'application/json': ['.coffre-cle'] } }],
      });
      const w = await handle.createWritable();
      await w.write(text);
      await w.close();
      return;
    } catch (e) {
      if (e?.name === 'AbortError') return;
      throw new CoffreError('format', 'Impossible d\'écrire à cet emplacement. Essayez « Télécharger ».');
    }
  }
  const url = URL.createObjectURL(new Blob([text], { type: 'application/octet-stream' }));
  const a = Object.assign(document.createElement('a'), { href: url, download: name });
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
}

function checkNewPassphrase(a, b) {
  if ([...a.normalize('NFC')].length < MIN_PASSPHRASE) {
    throw new CoffreError('phrase_courte', `La phrase de passe doit faire au moins ${MIN_PASSPHRASE} caractères.`);
  }
  if (a !== b) throw new CoffreError('phrase_courte', 'Les deux saisies ne sont pas identiques.');
  if (passphraseStrength(a).level === 'faible') {
    throw new CoffreError('phrase_courte', 'Phrase trop faible : trop répétitive ou trop prévisible.');
  }
}

async function refresh() {
  const st = await vault.status();
  if (st.state === 'deverrouille') {
    const { autoLockMinutes } = await vault.settings();
    $('d-status').textContent = `Identifiant du coffre : ${st.keyId.slice(0, 6)}… · verrouillage après ${autoLockMinutes} min sans utilisation.`;
    $('d-autolock').value = String(autoLockMinutes);
  }
  show(st.state);
  if (st.state === 'deverrouille') { await refreshRotation(); await refreshLab(); await refreshPrefill(); await refreshSetup(); }
}

// ---------- Mise en route (comme l'écran « Saisie automatique » de l'application) ----------
const mark = (id, ok, okText, todoText) => {
  $(id).dataset.ok = String(ok);
  $(id).textContent = ok ? `✓ ${okText}` : `✗ ${todoText}`;
};

async function refreshSetup() {
  const e = await ask('etat');
  const pf = await ask('preremplissage_etat');
  const gm = !!((await api.storage.local.get('mise_en_route')).mise_en_route?.gestionnaire);
  const lab = !!(e.lab?.origin && e.lab.username && e.connected);
  mark('s-lab', lab, `Connecté : espace « ${e.lab?.username ?? ''} ».`, 'Pas encore connecté.');
  mark('s-pf', pf.actif, 'Activé.', 'Pas encore activé.');
  mark('s-gm', gm, 'Fait.', 'À faire (l\'extension ne peut pas le vérifier elle-même).');
  $('s-lab-go').hidden = lab;
  $('s-pf-go').hidden = pf.actif;
  $('s-gm-open').hidden = gm;
  $('s-gm-done').hidden = gm;
  $('setup-card').hidden = lab && pf.actif && gm;
}

$('s-lab-go').addEventListener('click', () => connectLab());
$('s-pf-go').addEventListener('click', () => enablePrefill());
$('s-gm-open').addEventListener('click', () => {
  const edge = navigator.userAgent.includes('Edg/');
  api.tabs.create({ url: edge ? 'edge://settings/passwords' : 'chrome://password-manager/settings' })
    .catch(() => fail(new CoffreError('reglage', `Ouvrez à la main : ${edge ? 'edge://settings/passwords' : 'chrome://password-manager/settings'}`)));
});
$('s-gm-done').addEventListener('click', async () => {
  await api.storage.local.set({ mise_en_route: { gestionnaire: true } });
  await refreshSetup();
});

// ---------- Préremplissage ----------
async function refreshPrefill() {
  const r = await ask('preremplissage_etat');
  $('pf-state').textContent = r.actif ? 'Activé.' : 'Désactivé.';
  $('pf-on').hidden = r.actif;
  $('pf-off').hidden = !r.actif;
}

async function enablePrefill() {
  try {
    // Demandée tout de suite dans le clic (exigence de Firefox), avant toute attente.
    const granted = await api.permissions.request({ origins: PREFILL_ORIGINS });
    if (!granted) throw new CoffreError('reglage', 'Sans cet accès, l\'extension ne peut pas repérer les formulaires.');
    await ask('preremplissage', { actif: true });
    await refreshPrefill();
  } catch (e) { fail(e); }
  await refreshSetup();
}
$('pf-on').addEventListener('click', () => enablePrefill());
$('pf-off').addEventListener('click', async () => {
  try { await ask('preremplissage', { actif: false }); await refreshPrefill(); } catch (e) { fail(e); }
  await refreshSetup();
});
$('pf-forget').addEventListener('click', async () => {
  try { await ask('sites_refuses_oublier'); $('pf-state').textContent = 'Sites « Jamais » oubliés.'; } catch (e) { fail(e); }
});

// ---------- Connexion au lab ----------
function syncLine(s) {
  if (!s) return '';
  const at = new Date(s.at).toLocaleString('fr-FR', { dateStyle: 'short', timeStyle: 'short' });
  if (!s.ok) return `Dernière synchronisation (${at}) en échec : ${s.message}`;
  const r = s.report;
  return `Dernière synchronisation : ${at} — ${r.received} reçue(s), ${r.sent} envoyée(s)`
    + (r.restored ? `, ${r.restored} redéposée(s)` : '') + (r.ignored ? `, ${r.ignored} illisible(s) ignorée(s)` : '') + '.';
}

async function refreshLab() {
  const e = await ask('etat');
  // Sans adresse enregistrée : celle de l'installation est proposée ; rien n'est fait sans le clic
  // « Se connecter » (c'est lui qui demande l'autorisation d'accès au site).
  if (document.activeElement !== $('l-url')) $('l-url').value = e.lab?.origin ?? DEFAULTS.labUrl;
  $('l-redirect').textContent = e.redirectUrl;
  const hasLab = !!e.lab?.origin;
  const online = hasLab && e.connected && !!e.lab.username;
  $('l-state').textContent = !hasLab ? 'Non connecté.'
    : online ? `Connecté : espace « ${e.lab.username} ».`
      : e.lab.username ? 'Session expirée : reconnectez-vous.' : 'Non connecté.';
  $('l-login').hidden = online;
  $('l-sync').hidden = !online;
  $('l-logout').hidden = !online;
  $('l-sync-state').textContent = syncLine(e.synchro);
}

/** Connexion en un clic : accès au site (demandé dans le clic), adresse enregistrée si elle change, connexion. */
async function connectLab() {
  try {
    // L'autorisation doit être demandée tout de suite dans le clic (Firefox), avant toute attente.
    const origin = normalizeLabUrl($('l-url').value || DEFAULTS.labUrl);
    const granted = await api.permissions.request({ origins: [labEndpoints({ origin }).permission] });
    if (!granted) throw new CoffreError('reglage', 'Sans cette autorisation, l\'extension ne peut pas joindre le lab.');
    const e = await ask('etat');
    if (e.lab?.origin !== origin) await ask('definir_lab', { url: origin });
    $('l-state').textContent = 'Connexion… (une fenêtre du lab peut s\'ouvrir)';
    await ask('connexion');
  } catch (e) { fail(e); }
  await refreshLab();
  await refreshSetup();
}
$('l-login').addEventListener('click', () => connectLab());
$('l-sync').addEventListener('click', async () => {
  $('l-sync-state').textContent = 'Synchronisation…';
  try { await ask('synchroniser'); } catch (e) { fail(e); }
  await refreshLab();
});
$('l-logout').addEventListener('click', async () => {
  try { await ask('deconnexion'); } catch (e) { fail(e); }
  await refreshLab();
  await refreshSetup();
});

// ---------- Aucun coffre ----------
$('go-create').addEventListener('click', () => show('create-1'));
$('go-import').addEventListener('click', () => show('import'));

// ---------- Création ----------
strengthOn('c-pass1', 'c-strength');
$('c-cancel1').addEventListener('click', () => { $('c-pass1').value = $('c-pass2').value = ''; show('aucun'); });
$('c-next1').addEventListener('click', async () => {
  try {
    const p = $('c-pass1').value;
    checkNewPassphrase(p, $('c-pass2').value);
    const { keyFile } = await busy('c-busy1', () => createVault(p));
    pending = { keyFile, passphrase: p };
    $('c-pass1').value = $('c-pass2').value = '';
    $('c-filename').textContent = keyFileName(keyFile);
    show('create-2');
  } catch (e) { fail(e); }
});

const hasPicker = 'showSaveFilePicker' in window;
$('c-save-picker').hidden = !hasPicker;
$('d-save-picker').hidden = !hasPicker;
$('c-save-picker').addEventListener('click', () => saveKeyFile(pending.keyFile, true).catch(fail));
$('c-save-download').addEventListener('click', () => saveKeyFile(pending.keyFile, false).catch(fail));
$('c-next2').addEventListener('click', () => show('create-3'));
$('c-back3').addEventListener('click', () => show('create-2'));

let verified = false;
function updateFinish() {
  $('c-finish').disabled = !(verified && $('c-second').checked && $('c-understand').checked);
}
$('c-verify-file').addEventListener('change', async () => {
  verified = false;
  try {
    const copy = await readFileInput('c-verify-file');
    verified = sameKeyFile(copy, pending.keyFile);
    $('c-verify-result').className = verified ? 'alert ok' : 'alert danger';
    $('c-verify-result').textContent = verified
      ? '✓ Copie vérifiée : ce fichier est bien votre clé.'
      : 'Ce fichier n\'est pas la clé qui vient d\'être créée. Enregistrez-la à nouveau.';
  } catch (e) {
    $('c-verify-result').className = 'alert danger';
    $('c-verify-result').textContent = e instanceof CoffreError ? e.message : 'Fichier illisible.';
  }
  updateFinish();
});
$('c-second').addEventListener('change', updateFinish);
$('c-understand').addEventListener('change', updateFinish);
$('c-finish').addEventListener('click', async () => {
  try {
    await vault.install(pending.keyFile, pending.passphrase);
    pending = null;
    verified = false;
    await refresh();
  } catch (e) { fail(e); }
});

// ---------- Import ----------
$('i-cancel').addEventListener('click', () => { $('i-pass').value = ''; show('aucun'); });
$('i-go').addEventListener('click', async () => {
  try {
    const keyFile = await readFileInput('i-file');
    await busy('i-busy', () => vault.install(keyFile, $('i-pass').value));
    $('i-pass').value = '';
    await refresh();
  } catch (e) { fail(e); }
});

// ---------- Verrouillé ----------
async function unlock() {
  try {
    await busy('u-busy', () => unlockAndCatchUp(vault, $('u-pass').value));
    $('u-pass').value = '';
    await refresh();
  } catch (e) { fail(e); }
}
$('u-go').addEventListener('click', unlock);
$('u-pass').addEventListener('keydown', (e) => { if (e.key === 'Enter') unlock(); });

async function forget() {
  if (!confirm('Retirer le coffre de ce navigateur ? Vos fichiers sur clé USB ne sont pas touchés.')) return;
  await vault.forget();
  await ask('oublier_entrees'); // les enveloppes de ce coffre n'ont plus rien à faire ici
  await refresh();
}
$('u-forget').addEventListener('click', () => forget().catch(fail));
$('d-forget').addEventListener('click', () => forget().catch(fail));

// ---------- Déverrouillé ----------
for (const m of AUTO_LOCK_CHOICES) {
  $('d-autolock').append(new Option(m < 60 ? `${m} min` : `${m / 60} h`, String(m)));
}
$('d-autolock').addEventListener('change', async () => {
  try {
    await vault.setSettings({ autoLockMinutes: Number($('d-autolock').value) });
    await vault.key(); // applique tout de suite le nouveau délai
    await refresh();
  } catch (e) { fail(e); }
});
$('d-lock').addEventListener('click', async () => { await vault.lock(); await refresh(); });
$('d-save-picker').addEventListener('click', async () => saveKeyFile(await vault.keyFile(), true).catch(fail));
$('d-save-download').addEventListener('click', async () => saveKeyFile(await vault.keyFile(), false).catch(fail));

// ---------- Copie partageable du fichier de clé (même coffre, autre phrase ; le fichier local ne change pas) ----------
let shareCopy = null;
strengthOn('x-new1', 'x-strength');
$('x-save-picker').hidden = !('showSaveFilePicker' in window);
$('x-go').addEventListener('click', async () => {
  $('x-result').textContent = '';
  $('x-save').hidden = true;
  shareCopy = null;
  try {
    const old = $('x-old').value;
    const next = $('x-new1').value;
    checkNewPassphrase(next, $('x-new2').value);
    if (next.normalize('NFC') === old.normalize('NFC')) {
      throw new CoffreError('phrase_courte', 'Choisissez une phrase différente de la vôtre : c\'est tout l\'intérêt de la copie.');
    }
    shareCopy = await busy('x-busy', async () => changePassphrase(await vault.keyFile(), old, next));
    $('x-old').value = $('x-new1').value = $('x-new2').value = '';
    $('x-result').className = 'alert ok';
    $('x-result').textContent = 'Copie créée : enregistrez-la ci-dessous. Elle s\'ouvre avec la phrase de la copie, pas avec la vôtre.';
    $('x-save').hidden = false;
  } catch (e) { fail(e); }
});
$('x-save-picker').addEventListener('click', () => shareCopy && saveKeyFile(shareCopy, true, '-partage').catch(fail));
$('x-save-download').addEventListener('click', () => shareCopy && saveKeyFile(shareCopy, false, '-partage').catch(fail));

strengthOn('p-new1', 'p-strength');
$('p-go').addEventListener('click', async () => {
  try {
    checkNewPassphrase($('p-new1').value, $('p-new2').value);
    const next = await vault.changePassphrase($('p-old').value, $('p-new1').value);
    $('p-old').value = $('p-new1').value = $('p-new2').value = '';
    $('p-result').className = 'alert warn';
    $('p-result').textContent = 'Phrase changée. Enregistrez maintenant le nouveau fichier sur vos clés USB '
      + '(bouton ci-dessus « Refaire une copie »), puis effacez les anciens fichiers.';
    await saveKeyFile(next, false);
  } catch (e) { fail(e); }
});


// ---------- Rotation de la clé (docs/FORMAT.md §8) ----------
async function refreshRotation() {
  const r = await rotation.state();
  const e = await ask('etat');
  const online = !!(e.lab?.origin && e.lab.username && e.connected);
  $('late-card').hidden = !r.received;
  if (r.received) {
    $('late-text').textContent = lateMessage(r.received);
    $('late-adopt').hidden = !r.received.passage;
    $('late-import').hidden = !!r.received.passage;
  }
  $('backup-card').hidden = !r.backup;
  $('rotate-card').hidden = !!r.received;
  $('r-offline').hidden = online;
  $('r-go').disabled = !online || !!r.pending;
}

function rotationMode() {
  return document.querySelector('input[name="r-mode"]:checked')?.value === 'forcee' ? 'forcee' : 'douce';
}
for (const el of document.querySelectorAll('input[name="r-mode"]')) {
  el.addEventListener('change', () => {
    const forced = rotationMode() === 'forcee';
    $('r-new').hidden = !forced;
    $('r-leak').hidden = !forced;
    $('r-go').className = forced ? 'danger' : '';
  });
}
strengthOn('r-new1', 'r-strength');

$('r-go').addEventListener('click', async () => {
  $('r-result').textContent = '';
  try {
    const mode = rotationMode();
    const old = $('r-old').value;
    let next;
    if (mode === 'forcee') {
      next = $('r-new1').value;
      checkNewPassphrase(next, $('r-new2').value);
      if (next.normalize('NFC') === old.normalize('NFC')) {
        throw new CoffreError('phrase_courte', 'Après une fuite, choisissez une phrase différente de l\'actuelle.');
      }
    }
    const question = mode === 'forcee'
      ? 'Renouveler la clé après une fuite ? Chacun de vos autres appareils devra réimporter le nouveau fichier par clé USB.'
      : 'Renouveler la clé du coffre ? Vos autres appareils la récupéreront dans les 30 jours avec votre phrase de passe.';
    if (!confirm(question)) return;
    await busy('r-busy', async () => {
      // Tout ce que le lab connaît doit être ici avant de changer de clé.
      const s = await ask('synchroniser');
      if (s.skipped) throw new CoffreError('connexion_requise', 'Connectez-vous d\'abord au lab : le renouvellement se fait avec lui.');
      await rotation.start({ mode, passphrase: old, newPassphrase: next });
      await ask('cle_changee');
    });
    $('r-old').value = $('r-new1').value = $('r-new2').value = '';
    $('r-result').className = 'alert ok';
    $('r-result').textContent = 'Clé renouvelée. Enregistrez maintenant le nouveau fichier de clé (carte en haut de la page).';
    await refresh();
    window.scrollTo(0, 0);
  } catch (e) { fail(e); }
});

$('late-adopt-go').addEventListener('click', async () => {
  try {
    await busy('late-busy', () => rotation.adopt($('late-pass').value));
    $('late-pass').value = '';
    await ask('cle_changee');
    await refresh();
  } catch (e) { fail(e); }
});

$('late-import-go').addEventListener('click', async () => {
  try {
    const keyFile = await readFileInput('late-file');
    const { lost } = await busy('late-import-busy', () => rotation.importKey(keyFile, $('late-file-pass').value));
    $('late-file-pass').value = '';
    $('late-file').value = '';
    await ask('cle_changee');
    await refresh();
    if (lost) fail(new CoffreError('format', `${lost} modification(s) faite(s) sur cet appareil n'ont pas pu être reprises.`));
  } catch (e) { fail(e); }
});

$('b-save-picker').hidden = !('showSaveFilePicker' in window);
$('b-save-picker').addEventListener('click', async () => saveKeyFile(await vault.keyFile(), true).catch(fail));
$('b-save-download').addEventListener('click', async () => saveKeyFile(await vault.keyFile(), false).catch(fail));
$('b-done').addEventListener('click', async () => {
  if (!confirm('Le nouveau fichier de clé est-il bien sur vos clés USB ? Les anciens n\'ouvrent plus le coffre.')) return;
  await rotation.backedUp();
  await refresh();
});

// Un autre onglet (ou l'alarme) peut changer l'état : on suit.
api.storage.onChanged.addListener((_c, areaName) => {
  if (!$('view-deverrouille').hidden || !$('view-verrouille').hidden) {
    if (areaName === 'session' || areaName === 'local') refresh();
  }
});

$('version').textContent = `Version ${api.runtime.getManifest().version}`;
refresh().catch(fail);

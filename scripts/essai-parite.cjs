// Essai du lot 13 (parité avec l'application) dans Chromium, avec le faux lab.
// Usage : node scripts/build.mjs --essai && node scripts/essai-parite.cjs
const { chromium } = require('playwright');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { start } = require('./faux-lab.cjs');

const ext = path.resolve(__dirname, '..', 'dist', 'essai');
const ID = 'kainmmlggnfinglcapceocelpngjhnol';
const PHRASE = 'tortue lampadaire ciboulette orage velours';
const AUTRE = 'escargot violon nuage pastèque lanterne';
const work = fs.mkdtempSync(path.join(os.tmpdir(), 'coffre-parite-'));
const checks = [];
const check = (name, ok, detail = '') => {
  checks.push(ok);
  console.log(`${ok ? '✓' : '✗'} ${name}${detail && !ok ? ` — ${detail}` : ''}`);
};

async function profile() {
  const ctx = await chromium.launchPersistentContext('', {
    channel: 'chromium', headless: true, acceptDownloads: true,
    args: [`--disable-extensions-except=${ext}`, `--load-extension=${ext}`],
  });
  if (!ctx.serviceWorkers().length) await ctx.waitForEvent('serviceworker');
  const errors = [];
  const open = async (rel) => {
    const p = await ctx.newPage();
    p.on('pageerror', (e) => errors.push(e.message));
    p.on('console', (m) => m.type() === 'error' && errors.push(m.text()));
    await p.goto(`chrome-extension://${ID}/${rel}`);
    return p;
  };
  return { ctx, open, errors };
}

const call = (page, fn, arg) => page.evaluate(fn, arg);
const install = (page, keyFile, phrase = PHRASE) => call(page, async ({ keyFile, phrase }) => {
  const { extensionVault } = await import('/lib/extension.js');
  const { createVault } = await import('/lib/crypto.js');
  const kf = keyFile ?? (await createVault(phrase)).keyFile;
  await extensionVault().install(kf, phrase);
  return kf;
}, { keyFile, phrase });
const addEntry = (page, name) => call(page, async (name) => {
  const { extensionVault, entryStore } = await import('/lib/extension.js');
  const { newEntry } = await import('/lib/entries.js');
  const { key, keyId } = await extensionVault().key();
  await entryStore().put(key, keyId, newEntry({ name, origins: ['exemple.fr'], username: 'u', password: 'p' }));
}, name);
const names = (page) => call(page, async () => {
  const { extensionVault, entryStore } = await import('/lib/extension.js');
  const k = await extensionVault().peekKey();
  return (await entryStore().decryptAll(k.key, k.keyId)).entries.filter((e) => !e.deleted).map((e) => e.name).sort();
});
/** Attend qu'une condition évaluée dans la page (fonction async) soit vraie. waitForFunction ne convient pas :
 *  une promesse rendue par une fonction async est toujours « vraie » pour lui. */
async function until(page, fn, timeout = 20000) {
  const end = Date.now() + timeout;
  while (Date.now() < end) {
    if (await page.evaluate(fn)) return true;
    await page.waitForTimeout(200);
  }
  return false;
}
const authCount = (lab) => lab.log.filter((l) => l.includes('/openid-connect/auth')).length;

(async () => {
  const lab = await start({ redirectUris: [`https://${ID}.chromiumapp.org/`] });
  try {
    // ---------- A : mise en route ----------
    const A = await profile();
    const a = await A.open('pages/coffre.html');
    const keyFile = await install(a);
    await a.reload();
    await a.waitForSelector('#view-deverrouille:not([hidden])');
    await a.waitForFunction(() => document.querySelector('#s-lab').textContent !== '');
    check('mise en route visible, trois étapes à faire',
      await a.isVisible('#setup-card') && ['#s-lab', '#s-pf', '#s-gm'].every(Boolean)
      && (await a.textContent('#s-lab')).startsWith('✗') && (await a.textContent('#s-pf')).startsWith('✗'));
    check('numéro de version affiché', /^Version \d+\.\d+\.\d+$/.test(await a.textContent('#version')));

    await a.fill('#l-url', lab.url);
    await a.click('#s-lab-go');
    await a.waitForFunction(() => document.querySelector('#s-lab').textContent.startsWith('✓'), null, { timeout: 20000 });
    check('connexion en un clic (accès, adresse et connexion d\'un seul bouton)', (await a.textContent('#l-state')).includes('« moi »'));
    await a.click('#s-pf-go');
    await a.waitForFunction(() => document.querySelector('#s-pf').textContent.startsWith('✓'));
    check('préremplissage activé depuis la mise en route', true);
    await a.click('#s-gm-done');
    await a.waitForSelector('#setup-card', { state: 'hidden' });
    check('mise en route terminée : la carte se retire', true);

    await addEntry(a, 'Avant redémarrage');
    await call(a, async () => (await import('/lib/extension.js')).ask('synchroniser'));

    // ---------- B dépose une entrée pendant que A est « fermé » ----------
    const B = await profile();
    const b = await B.open('pages/coffre.html');
    await install(b, keyFile);
    await b.reload();
    await b.waitForSelector('#view-deverrouille:not([hidden])');
    await b.fill('#l-url', lab.url);
    await b.click('#l-login');
    await b.waitForSelector('#l-sync:not([hidden])', { timeout: 20000 });
    await addEntry(b, 'Créée sur B');
    await call(b, async () => (await import('/lib/extension.js')).ask('synchroniser'));

    // ---------- A : « redémarrage » du navigateur (mémoire de session vidée), puis déverrouillage ----------
    const sealed = await call(a, async () => (await chrome.storage.local.get('jetons_scelles')).jetons_scelles);
    const live = await call(a, async () => (await chrome.storage.session.get('jetons')).jetons);
    check('session au lab gardée chiffrée (aucun jeton lisible)', !!sealed && !!live
      && JSON.stringify(Object.keys(sealed).sort()) === '["ct","iv","key_id"]'
      && !JSON.stringify(sealed).includes(live.access) && !JSON.stringify(sealed).includes(live.refresh), JSON.stringify(Object.keys(sealed || {})));
    await call(a, () => chrome.storage.session.clear());
    const before = authCount(lab);
    await a.reload();
    await a.waitForSelector('#view-verrouille:not([hidden])');
    await a.fill('#u-pass', PHRASE);
    await a.click('#u-go');
    await a.waitForSelector('#view-deverrouille:not([hidden])', { timeout: 20000 });
    await until(a, async () => {
      const { synchro } = await chrome.storage.local.get('synchro');
      return !!(synchro?.ok && synchro.report.received >= 1);
    });
    check('après redémarrage : synchronisation reprise au déverrouillage, sans reconnexion',
      authCount(lab) === before && (await names(a)).includes('Créée sur B'), `${authCount(lab)} vs ${before} ; ${await names(a)}`);
    check('…et toujours « Connecté »', (await a.textContent('#l-state')).includes('« moi »'));

    // ---------- Popup : état de la synchronisation et version ----------
    const pop = await A.open('popup/popup.html');
    await pop.waitForFunction(() => document.querySelector('#v-sync').textContent.startsWith('Synchronisé'));
    check('popup : état de la synchronisation', (await pop.textContent('#v-sync')).includes('reçue'));
    check('popup : bouton « Synchroniser » et version', await pop.isVisible('#v-sync-go') && /^Version /.test(await pop.textContent('#version')));
    await pop.click('#v-sync-go');
    await pop.waitForFunction(() => document.querySelector('#v-sync').textContent.startsWith('Synchronisé'));
    check('popup : synchroniser à la demande', true);

    // ---------- Copie partageable ----------
    await a.fill('#x-old', PHRASE);
    await a.fill('#x-new1', PHRASE);
    await a.fill('#x-new2', PHRASE);
    await a.click('#x-go');
    await a.waitForSelector('#error:not([hidden])');
    check('copie partageable : même phrase que la sienne refusée', (await a.textContent('#error')).includes('différente'));
    await a.fill('#x-old', 'pas la bonne phrase du tout');
    await a.fill('#x-new1', AUTRE);
    await a.fill('#x-new2', AUTRE);
    await a.click('#x-go');
    await a.waitForFunction(() => !document.querySelector('#error').hidden && document.querySelector('#error').textContent.includes('incorrecte'), null, { timeout: 20000 });
    check('copie partageable : phrase actuelle fausse refusée', true);
    await a.fill('#x-old', PHRASE);
    await a.fill('#x-new1', AUTRE);
    await a.fill('#x-new2', AUTRE);
    await a.click('#x-go');
    await a.waitForSelector('#x-save:not([hidden])', { timeout: 20000 });
    const [dl] = await Promise.all([a.waitForEvent('download'), a.click('#x-save-download')]);
    const sharePath = path.join(work, dl.suggestedFilename());
    await dl.saveAs(sharePath);
    const share = JSON.parse(fs.readFileSync(sharePath, 'utf8'));
    const localKf = await call(a, async () => (await chrome.storage.local.get('cle')).cle);
    check('copie : même coffre (key_id), autre emballage, nom « -partage »', share.key_id === keyFile.key_id
      && share.wrapped !== keyFile.wrapped && sharePath.endsWith('-partage.coffre-cle'));
    check('le fichier de clé du navigateur est inchangé', require('util').isDeepStrictEqual(localKf, keyFile));
    check('les champs de phrase sont vidés', (await a.inputValue('#x-old')) === '' && (await a.inputValue('#x-new1')) === '');

    // C importe la copie avec l'AUTRE phrase ; la phrase d'origine ne l'ouvre pas.
    const C = await profile();
    const c = await C.open('pages/coffre.html');
    await c.click('#go-import');
    await c.setInputFiles('#i-file', sharePath);
    await c.fill('#i-pass', PHRASE);
    await c.click('#i-go');
    await c.waitForSelector('#error:not([hidden])', { timeout: 20000 });
    check('copie : votre phrase ne l\'ouvre pas', (await c.textContent('#error')).includes('incorrecte'));
    await c.fill('#i-pass', AUTRE);
    await c.click('#i-go');
    await c.waitForSelector('#view-deverrouille:not([hidden])', { timeout: 20000 });
    await c.fill('#l-url', lab.url);
    await c.click('#l-login');
    await until(c, async () => ((await chrome.storage.local.get('synchro')).synchro?.report?.received ?? 0) >= 2);
    const cn = await names(c);
    check('copie : ouvre le même coffre (entrées reçues du lab)', JSON.stringify(cn) === JSON.stringify(['Avant redémarrage', 'Créée sur B']),
      JSON.stringify(cn) + ' ' + JSON.stringify(await call(c, async () => (await chrome.storage.local.get('synchro')).synchro)));

    const errs = [...A.errors, ...B.errors, ...C.errors];
    check('aucune erreur de console', errs.length === 0, errs.join(' | '));
    await Promise.all([A.ctx.close(), B.ctx.close(), C.ctx.close()]);
  } finally {
    lab.close();
    fs.rmSync(work, { recursive: true, force: true });
  }
  const failed = checks.filter((x) => !x).length;
  console.log(`\n${checks.length - failed}/${checks.length} contrôles réussis`);
  process.exit(failed ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });

// Essai du lot 14 (rotation de la clé du coffre) dans Chromium, avec le faux lab : deux profils, rotation douce
// puis forcée, appareil en retard qui récupère la clé puis qui doit réimporter le fichier.
// Usage : node scripts/build.mjs --essai && node scripts/essai-rotation.cjs
const { chromium } = require('playwright');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { start } = require('./faux-lab.cjs');

const ext = path.resolve(__dirname, '..', 'dist', 'essai');
const ID = 'kainmmlggnfinglcapceocelpngjhnol';
const PHRASE = 'tortue lampadaire ciboulette orage velours';
const AUTRE = 'escargot violon nuage pastèque lanterne';
const work = fs.mkdtempSync(path.join(os.tmpdir(), 'coffre-rotation-'));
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

const snapshot = (lab) => JSON.stringify([...lab.files].map(([k, v]) => [k, v.body.toString()]).sort());
const labJson = (lab, rel) => {
  const f = lab.files.get(`moi/coffre/v1/${rel}`);
  return f ? JSON.parse(f.body.toString()) : null;
};
const keyId = (page) => call(page, async () => (await (await import('/lib/extension.js')).extensionVault().keyFile()).key_id);
const sync = (page) => call(page, async () => {
  try { return await (await import('/lib/extension.js')).ask('synchroniser', { wait: true }); } catch (e) { return { ok: false, code: e.code, message: e.message }; }
});

async function connected(P, lab, keyFile) {
  const page = await P.open('pages/coffre.html');
  page.on('dialog', (d) => d.accept());
  await install(page, keyFile);
  await page.reload();
  await page.waitForSelector('#view-deverrouille:not([hidden])');
  await page.fill('#l-url', lab.url);
  await page.click('#l-login');
  await page.waitForSelector('#l-sync:not([hidden])', { timeout: 20000 });
  return page;
}

(async () => {
  const lab = await start({ redirectUris: [`https://${ID}.chromiumapp.org/`] });
  try {
    const A = await profile();
    const a = await connected(A, lab);
    const keyFile = await call(a, async () => (await import('/lib/extension.js')).extensionVault().keyFile());
    await addEntry(a, 'Banque');
    await sync(a);
    const B = await profile();
    const b = await connected(B, lab, keyFile);
    await until(b, async () => !!(await chrome.storage.local.get('synchro')).synchro?.ok);
    check('B reçoit l\'entrée de A', (await names(b)).includes('Banque'));

    // ---------- Rotation douce depuis la page de A ----------
    check('carte « Renouveler la clé » affichée, bouton actif une fois connecté',
      await a.isVisible('#rotate-card') && !(await a.isDisabled('#r-go')));
    await a.fill('#r-old', 'pas la bonne phrase du tout');
    await a.click('#r-go');
    await a.waitForSelector('#error:not([hidden])');
    check('mauvaise phrase : renouvellement refusé, clé inchangée', (await keyId(a)) === keyFile.key_id);
    await a.fill('#r-old', PHRASE);
    await a.click('#r-go');
    await a.waitForSelector('#backup-card:not([hidden])', { timeout: 30000 });
    await a.waitForFunction(() => document.querySelector('#r-result').textContent.startsWith('Clé renouvelée'), null, { timeout: 30000 });
    const k1 = await keyId(a);
    const d1 = labJson(lab, 'coffre.json');
    const p1 = labJson(lab, 'passage.json');
    check('nouvelle clé en service sur le lab (descripteur v2, génération 1, douce)',
      k1 !== keyFile.key_id && d1?.version === 2 && d1.generation === 1 && d1.mode === 'douce' && d1.key_id === k1, JSON.stringify(d1));
    check('passage déposé, de l\'ancienne clé vers la nouvelle', p1?.from === keyFile.key_id && p1.to === k1);
    const entriesKeys = new Set([...lab.files].filter(([k]) => k.includes('/entrees/')).map(([, v]) => JSON.parse(v.body.toString()).key_id));
    check('toutes les entrées du lab rechiffrées par la nouvelle clé', entriesKeys.size === 1 && entriesKeys.has(k1),
      JSON.stringify([...entriesKeys]));
    check('le lab ne voit aucun clair', ![...lab.files].some(([, v]) => v.body.toString().includes('Banque')));
    check('enregistrement du nouveau fichier demandé', (await a.textContent('#backup-card')).includes('n\'ouvriront plus'));

    // ---------- B, en retard : modification hors ligne, avertissement, aucune écriture ----------
    await addEntry(b, 'Hors ligne sur B');
    const before = snapshot(lab);
    const rb = await sync(b);
    check('B en retard : synchronisation arrêtée avec un message clair', rb.code === 'rotation_douce' && rb.message.includes('plus à jour'), JSON.stringify(rb));
    check('…et B n\'a rien écrit sur le lab', snapshot(lab) === before);
    await b.reload();
    await b.waitForSelector('#late-card:not([hidden])');
    check('B : carte « Cet appareil n\'est plus à jour » avec récupération par la phrase',
      await b.isVisible('#late-adopt') && !(await b.isVisible('#late-import')) && !(await b.isVisible('#rotate-card')));

    // Récupération automatique au déverrouillage suivant.
    await b.click('#d-lock');
    await b.waitForSelector('#view-verrouille:not([hidden])');
    await b.fill('#u-pass', PHRASE);
    await b.click('#u-go');
    await b.waitForSelector('#view-deverrouille:not([hidden])', { timeout: 20000 });
    await until(b, async () => (await chrome.storage.local.get('cle')).cle.key_id !== undefined
      && !(await chrome.storage.local.get('rotation_recue')).rotation_recue);
    check('B : nouvelle clé récupérée au déverrouillage, avec la phrase', (await keyId(b)) === k1);
    await b.waitForSelector('#backup-card:not([hidden])');
    check('B : avertissement « enregistrez le nouveau fichier »', true);
    await sync(b);
    await sync(a);
    check('modification hors ligne de B arrivée sur A', (await names(a)).includes('Hors ligne sur B'), JSON.stringify(await names(a)));
    await a.click('#b-done');
    await a.waitForSelector('#backup-card', { state: 'hidden' });
    check('A : « C\'est fait » retire l\'avertissement', true);

    // ---------- Rotation forcée depuis A ----------
    await a.check('input[name="r-mode"][value="forcee"]');
    check('rotation forcée : consignes après une fuite et nouvelle phrase demandées',
      await a.isVisible('#r-leak') && await a.isVisible('#r-new1'));
    await a.fill('#r-old', PHRASE);
    await a.fill('#r-new1', PHRASE);
    await a.fill('#r-new2', PHRASE);
    await a.click('#r-go');
    await a.waitForSelector('#error:not([hidden])');
    check('même phrase refusée après une fuite', (await keyId(a)) === k1);
    await a.fill('#r-old', PHRASE);
    await a.fill('#r-new1', AUTRE);
    await a.fill('#r-new2', AUTRE);
    await a.click('#r-go');
    await a.waitForSelector('#backup-card:not([hidden])', { timeout: 30000 });
    await a.waitForFunction(() => document.querySelector('#r-result').textContent.startsWith('Clé renouvelée'), null, { timeout: 30000 });
    const k2 = await keyId(a);
    const d2 = labJson(lab, 'coffre.json');
    check('rotation forcée : génération 2, aucun passage sur le lab',
      k2 !== k1 && d2?.mode === 'forcee' && d2.generation === 2 && !labJson(lab, 'passage.json'), JSON.stringify(d2));

    await sync(a); // A a fini ses envois
    const before2 = snapshot(lab);
    await addEntry(b, 'Après la fuite');
    const rb2 = await sync(b);
    await sync(b);
    check('B : synchronisation refusée, réimport demandé', rb2.code === 'rotation_forcee' && rb2.message.includes('clé USB'), JSON.stringify(rb2));
    check('…et B n\'a toujours rien écrit', snapshot(lab) === before2,
      JSON.stringify(JSON.parse(snapshot(lab)).filter((x) => !JSON.parse(before2).some((y) => y[0] === x[0] && y[1] === x[1])).map((x) => x[0])));
    await b.reload();
    await b.waitForSelector('#late-card:not([hidden])');
    check('B : carte de réimport (pas de récupération par le lab)', await b.isVisible('#late-import') && !(await b.isVisible('#late-adopt')));

    // Le fichier de clé est recopié depuis A (« Refaire une copie »), puis importé sur B.
    const fresh = await call(a, async () => (await import('/lib/extension.js')).extensionVault().keyFile());
    const file = path.join(work, 'nouvelle.coffre-cle');
    fs.writeFileSync(file, JSON.stringify(fresh));
    await b.setInputFiles('#late-file', file);
    await b.fill('#late-file-pass', PHRASE);
    await b.click('#late-import-go');
    await b.waitForSelector('#error:not([hidden])');
    check('ancienne phrase refusée pour le nouveau fichier', (await keyId(b)) === k1);
    await b.setInputFiles('#late-file', file);
    await b.fill('#late-file-pass', AUTRE);
    await b.click('#late-import-go');
    await b.waitForSelector('#late-card', { state: 'hidden', timeout: 20000 });
    check('B : nouveau fichier importé, clé en service', (await keyId(b)) === k2);
    await until(b, async () => !!(await chrome.storage.local.get('synchro')).synchro?.ok);
    await sync(a);
    check('modification faite sur B pendant le retard gardée et partagée', (await names(a)).includes('Après la fuite'));
    // ---------- Renouvellement mensuel automatique au déverrouillage ----------
    const lab2 = await start({ redirectUris: [`https://${ID}.chromiumapp.org/`] });
    try {
      const old = await call(a, async (phrase) => (await (await import('/lib/crypto.js')).createVault(phrase,
        { now: new Date(Date.now() - 31 * 86_400_000) })).keyFile, PHRASE);
      const C = await profile();
      const c = await connected(C, lab2, old);
      await until(c, async () => !!(await chrome.storage.local.get('synchro')).synchro?.ok);
      check('coffre de plus de 30 jours : rien ne change tant qu\'on ne déverrouille pas', (await keyId(c)) === old.key_id);
      await c.click('#d-lock');
      await c.waitForSelector('#view-verrouille:not([hidden])');
      await c.fill('#u-pass', PHRASE);
      await c.click('#u-go');
      await c.waitForSelector('#view-deverrouille:not([hidden])', { timeout: 20000 });
      await until(c, async () => !!(await chrome.storage.local.get('cle_a_sauvegarder')).cle_a_sauvegarder);
      await until(c, async () => !(await chrome.storage.local.get('rotation_en_cours')).rotation_en_cours);
      const dm = labJson(lab2, 'coffre.json');
      const pm = labJson(lab2, 'passage.json');
      check('déverrouillage : clé renouvelée d\'elle-même (douce), passage de 7 jours',
        (await keyId(c)) !== old.key_id && dm?.mode === 'douce' && dm.key_id === (await keyId(c))
        && Date.parse(pm?.expires) - Date.parse(pm?.created) === 7 * 86_400_000, JSON.stringify(dm));
      check('…et l\'avertissement « enregistrez le nouveau fichier » est affiché', await c.isVisible('#backup-card'));
      check('aucune erreur de console (profil C)', C.errors.length === 0, C.errors.join(' | '));
      await C.ctx.close();
    } finally {
      lab2.close();
    }

    check('aucune erreur de console', A.errors.length + B.errors.length === 0, [...A.errors, ...B.errors].join(' | '));
    await A.ctx.close();
    await B.ctx.close();
  } catch (e) {
    check('déroulement sans exception', false, e.stack);
  } finally {
    lab.close();
    fs.rmSync(work, { recursive: true, force: true });
  }
  const ok = checks.filter(Boolean).length;
  console.log(`\n${ok}/${checks.length} contrôles réussis`);
  process.exit(ok === checks.length ? 0 : 1);
})();

// Essai du lot 17 (assistant de changement de mot de passe) dans Chromium, contre un faux site sur la boucle locale.
// Cas : page modifiée, mot de passe tronqué, redirection vers un autre site, refus, réussite, site muet, mode « apprendre ».
// Invariant vérifié après chaque cas : le mot de passe que le site connaît est toujours dans le coffre.
// Usage : node scripts/build.mjs --essai && node scripts/essai-robot.cjs
const { chromium } = require('playwright');
const http = require('http');
const path = require('path');

const ext = path.resolve(__dirname, '..', 'dist', 'essai');
const ID = 'kainmmlggnfinglcapceocelpngjhnol';
const PHRASE = 'tortue lampadaire ciboulette orage velours';
const checks = [];
const check = (name, ok, detail = '') => {
  checks.push(ok);
  console.log(`${ok ? '✓' : '✗'} ${name}${detail && !ok ? ` — ${detail}` : ''}`);
};

/** Faux site : un compte, une page de changement par cas. */
function fakeSite() {
  const site = { current: 'ancien-mdp', changes: 0 };
  const form = ({ oldId = 'old', maxlength = '', after = 'location.href = "/fait"' } = {}) => `<!doctype html><meta charset="utf-8">
<title>Changer le mot de passe</title><h1>Mon compte</h1>
<label>Mot de passe actuel <input type="password" id="${oldId}"></label>
<label>Nouveau <input type="password" id="new" ${maxlength ? `maxlength="${maxlength}"` : ''}></label>
<label>Confirmer <input type="password" id="confirm"></label>
<button type="button" id="go">Valider</button><p id="err" hidden>Mot de passe actuel incorrect.</p>
<script>
document.getElementById('go').onclick = async () => {
  const v = (id) => document.getElementById(id)?.value;
  const r = await fetch(location.pathname + '/api', { method: 'POST', body: JSON.stringify({ old: v('${oldId}'), new: v('new'), confirm: v('confirm') }) });
  if (r.ok) { ${after}; } else document.getElementById('err').hidden = false;
};
</script>`;
  const server = http.createServer((req, res) => {
    const url = new URL(req.url, 'http://x');
    const send = (code, body, type = 'text/html; charset=utf-8') => { res.writeHead(code, { 'content-type': type }); res.end(body); };
    if (req.method === 'POST' && url.pathname.endsWith('/api')) {
      let body = '';
      req.on('data', (c) => { body += c; });
      req.on('end', () => {
        const b = JSON.parse(body || '{}');
        const refuse = url.pathname.startsWith('/refus');
        if (refuse || b.old !== site.current || !b.new || b.new !== b.confirm) return send(403, 'non', 'text/plain');
        site.current = b.new;
        site.changes++;
        return send(200, 'ok', 'text/plain');
      });
      return;
    }
    if (url.pathname === '/ok' || url.pathname === '/refus') return send(200, form());
    if (url.pathname === '/tronque') return send(200, form({ maxlength: 10 }));
    if (url.pathname === '/modifiee') return send(200, form({ oldId: 'current' }));
    if (url.pathname === '/muet') return send(200, form({ after: 'void 0' }));
    if (url.pathname === '/ailleurs') { res.writeHead(302, { location: `http://localhost:${server.address().port}/ok` }); return res.end(); }
    if (url.pathname === '/fait') return send(200, '<!doctype html><meta charset="utf-8"><p id="ok">Votre mot de passe a été modifié.</p>');
    return send(404, 'absent');
  });
  return new Promise((r) => server.listen(0, '127.0.0.1', () => r({ site, server, origin: `http://127.0.0.1:${server.address().port}` })));
}

(async () => {
  const { site, server, origin } = await fakeSite();
  const ctx = await chromium.launchPersistentContext('', {
    channel: 'chromium', headless: true,
    args: [`--disable-extensions-except=${ext}`, `--load-extension=${ext}`],
  });
  try {
    if (!ctx.serviceWorkers().length) await ctx.waitForEvent('serviceworker');
    const errors = [];
    const p = await ctx.newPage();
    p.on('pageerror', (e) => errors.push(e.message));
    p.on('dialog', (d) => d.accept());
    await p.goto(`chrome-extension://${ID}/pages/entrees.html`);
    const id = await p.evaluate(async ({ phrase, origin }) => {
      const { extensionVault, entryStore } = await import('/lib/extension.js');
      const { createVault } = await import('/lib/crypto.js');
      const { newEntry } = await import('/lib/entries.js');
      const v = extensionVault();
      await v.install((await createVault(phrase)).keyFile, phrase);
      const { key, keyId } = await v.key();
      const e = newEntry({ name: 'Faux site', origins: [origin], username: 'moi', password: 'ancien-mdp' });
      await entryStore().put(key, keyId, e);
      return e.id;
    }, { phrase: PHRASE, origin });
    await p.reload();
    await p.click('#list button:has-text("Faux site")');
    await p.waitForSelector('#robot:not([hidden])');
    check('fiche : section « Changer le mot de passe sur le site », page proposée par défaut',
      (await p.inputValue('#r-url')) === `${origin}/.well-known/change-password`);

    const entry = () => p.evaluate(async (id) => {
      const { extensionVault, entryStore } = await import('/lib/extension.js');
      const k = await extensionVault().peekKey();
      return (await entryStore().decryptAll(k.key, k.keyId)).entries.find((e) => e.id === id);
    }, id);
    const known = (e) => [e.password, e.pending_password, ...(e.previous_passwords || []).map((x) => x.password)].filter(Boolean);
    const sitePages = () => ctx.pages().filter((x) => x.url().startsWith(origin) || x.url().includes('localhost'));

    async function configure(pathname) {
      if (!(await p.evaluate(() => document.getElementById('robot-details').open))) await p.click('#robot-details > summary');
      await p.fill('#r-url', `${origin}${pathname}`);
      await p.fill('#r-old', '//*[@id="old"]');
      await p.fill('#r-new', '//*[@id="new"]\n//*[@id="confirm"]');
      await p.fill('#r-submit', '//*[@id="go"]');
      await p.fill('#r-success', '//*[@id="ok"]');
      await p.fill('#r-errors', '//*[@id="err"]');
    }
    async function run(pathname) {
      for (const t of sitePages()) await t.close();
      await configure(pathname);
      await p.evaluate(() => { document.getElementById('r-result').textContent = ''; document.getElementById('error').hidden = true; });
      await p.click('#r-go');
      const end = Date.now() + 60_000;
      while (Date.now() < end) {
        const r = await p.textContent('#r-result');
        const err = await p.isVisible('#error') ? await p.textContent('#error') : '';
        if (r || err) return { r, err, e: await entry() };
        await p.waitForTimeout(250);
      }
      return { r: '', err: 'délai', e: await entry() };
    }
    const invariant = (name, e) => check(`${name} : le mot de passe du site est dans le coffre`, known(e).includes(site.current), `${site.current} ∉ ${known(e)}`);

    // 1. Page modifiée : l'ancien champ n'existe plus ⇒ rien n'est tapé ni envoyé.
    let x = await run('/modifiee');
    check('page modifiée : abandon, rien envoyé', /Rien n.a été envoyé/.test(x.r) && site.changes === 0 && x.e.password === 'ancien-mdp' && !x.e.pending_password, x.r + x.err);
    invariant('page modifiée', x.e);

    // 2. Le site limite la longueur à 10 : on s'arrête avant de taper.
    x = await run('/tronque');
    check('longueur limitée par le site : abandon, rien envoyé', /limite la longueur/.test(x.r) && site.changes === 0 && !x.e.pending_password, x.r + x.err);
    invariant('longueur', x.e);

    // 3. La page mène à un autre site : refus, rien n'est enregistré.
    x = await run('/ailleurs');
    check('redirection vers un autre site : refus, aucun changement commencé', /mené ailleurs/.test(x.err) && !x.e.pending_password && site.changes === 0, x.r + x.err);
    invariant('redirection', x.e);

    // 4. Le site refuse : l'ancien reste.
    x = await run('/refus');
    check('refus du site : l\'ancien mot de passe reste en place', /refusé/.test(x.r) && x.e.password === 'ancien-mdp' && !x.e.pending_password, x.r + x.err);
    invariant('refus', x.e);

    // 5. Réussite nette.
    x = await run('/ok');
    check('réussite : nouveau mot de passe enregistré, ancien dans l\'historique',
      /changé sur le site/.test(x.r) && x.e.password === site.current && x.e.password !== 'ancien-mdp'
      && x.e.previous_passwords?.[0]?.password === 'ancien-mdp' && x.e.password.length === 20, x.r + x.err);
    invariant('réussite', x.e);
    check('réussite : l\'âge du mot de passe repart à « récent »', (await p.textContent('#list button:has-text("Faux site") .age')).startsWith('récent'));

    // 6. Site muet : le changement a eu lieu mais rien ne le confirme ⇒ « à vérifier », les deux gardés.
    const before = x.e.password;
    x = await run('/muet');
    check('site muet : « à vérifier », les deux mots de passe gardés',
      /incertain/.test(x.r) && x.e.pending_state === 'a_verifier' && x.e.password === before && x.e.pending_password === site.current, x.r + x.err);
    invariant('site muet', x.e);
    check('à vérifier : choix proposé dans la fiche', await p.isVisible('#robot-pending'));
    // Le menu du site propose l'ancien et le nouveau.
    const menu = await p.evaluate(async ({ origin }) => {
      const tab = await chrome.tabs.create({ url: `${origin}/fait`, active: false });
      await new Promise((r) => setTimeout(r, 800));
      const res = await chrome.runtime.sendMessage({ type: 'menu:liste', tabId: tab.id });
      await chrome.tabs.remove(tab.id);
      return res.entries.map((e) => e.name);
    }, { origin });
    check('à vérifier : le menu du site propose les deux mots de passe', menu.length === 2 && menu[1].includes('nouveau mot de passe (à vérifier)'), JSON.stringify(menu));
    await p.click('#robot-new-ok');
    await p.waitForFunction(() => document.querySelector('#robot-pending').hidden);
    const after = await entry();
    check('« Le nouveau fonctionne » : il devient le mot de passe courant', after.password === site.current && !after.pending_password);
    invariant('après vérification', after);

    // 7. Mode « apprendre » : cliquer le champ dans l'onglet du site enregistre son chemin.
    for (const t of sitePages()) await t.close();
    if (!(await p.evaluate(() => document.getElementById('robot-details').open))) await p.click('#robot-details > summary');
    await p.fill('#r-url', `${origin}/ok`);
    await p.fill('#r-old', '');
    const learned = p.click('#r-learn-old');
    let tab = null;
    for (let i = 0; i < 40 && !tab; i++) { tab = sitePages()[0]; if (!tab) await p.waitForTimeout(250); }
    await tab.waitForLoadState();
    await tab.waitForTimeout(800);
    await tab.click('#old');
    await learned;
    await p.waitForFunction(() => document.getElementById('r-old').value !== '');
    check('apprendre : le chemin du champ cliqué est enregistré', (await p.inputValue('#r-old')) === '//*[@id="old"]', await p.inputValue('#r-old'));
    check('apprendre : le clic n\'a rien saisi ni envoyé sur le site', (await tab.inputValue('#old')) === '' && site.changes === 2);

    check('aucune erreur de console', errors.length === 0, errors.join(' | '));
  } catch (e) {
    check('déroulement sans exception', false, e.stack);
  } finally {
    await ctx.close();
    server.close();
  }
  const ok = checks.filter(Boolean).length;
  console.log(`\n${ok}/${checks.length} contrôles réussis`);
  process.exit(ok === checks.length ? 0 : 1);
})();

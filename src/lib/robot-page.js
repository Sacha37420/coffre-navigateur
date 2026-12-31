// Fonctions exécutées dans l'onglet du site par l'assistant de changement (lot 17), par scripting.executeScript :
// chacune doit rester autonome (aucune variable extérieure, aucun import), car seul son texte est transmis.
// Le processus de fond a déjà vérifié que l'onglet est sur l'origine exacte de l'entrée.

/**
 * Remplit l'ancien et le nouveau mot de passe, relit, puis déclenche. Rien n'est déclenché si un contrôle échoue,
 * et les champs déjà remplis sont alors vidés. Rend { ok: true } ou { ok: false, reason, field }.
 */
export function robotFill(cfg, oldPassword, newPassword) {
  const one = (xp) => {
    let r;
    try { r = document.evaluate(xp, document, null, XPathResult.ORDERED_NODE_SNAPSHOT_TYPE, null); } catch { return { err: 'chemin' }; }
    if (r.snapshotLength !== 1) return { err: r.snapshotLength ? 'plusieurs' : 'absent' };
    const el = r.snapshotItem(0);
    const st = el instanceof Element ? getComputedStyle(el) : null;
    if (!st || el.getClientRects().length === 0 || st.visibility === 'hidden' || st.display === 'none') return { err: 'cache' };
    if (el.disabled) return { err: 'inactif' };
    return { el };
  };
  const groups = { old: cfg.old, new: cfg.new, submit: cfg.submit };
  const found = {};
  for (const [kind, paths] of Object.entries(groups)) {
    found[kind] = [];
    for (const xp of paths) {
      const r = one(xp);
      if (r.err) return { ok: false, reason: r.err, field: kind };
      found[kind].push(r.el);
    }
  }
  const fields = [...found.old, ...found.new];
  if (fields.some((el) => !(el instanceof HTMLInputElement) || el.type !== 'password')) {
    return { ok: false, reason: 'type', field: found.old.some((el) => el.type !== 'password') ? 'old' : 'new' };
  }
  const clickable = (el) => el instanceof HTMLButtonElement || (el instanceof HTMLInputElement && ['submit', 'button'].includes(el.type))
    || el instanceof HTMLAnchorElement || el.getAttribute('role') === 'button';
  if (!found.submit.every(clickable)) return { ok: false, reason: 'type', field: 'submit' };
  if (new Set(fields).size !== fields.length) return { ok: false, reason: 'plusieurs', field: 'new' };
  // Un site qui limite la longueur couperait le mot de passe en silence : on refuse avant de taper quoi que ce soit.
  if (found.new.some((el) => el.maxLength > 0 && newPassword.length > el.maxLength)) return { ok: false, reason: 'tronque', field: 'new' };

  const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set;
  const put = (el, v) => {
    el.focus();
    setter.call(el, v);
    el.dispatchEvent(new Event('input', { bubbles: true }));
    el.dispatchEvent(new Event('change', { bubbles: true }));
  };
  const clear = () => { for (const el of fields) put(el, ''); };
  for (const el of found.old) put(el, oldPassword);
  for (const el of found.new) put(el, newPassword);
  // Relecture : le site n'a rien modifié de ce qui a été saisi, et accepte la forme.
  const pairs = [...found.old.map((el) => [el, oldPassword]), ...found.new.map((el) => [el, newPassword])];
  if (pairs.some(([el, v]) => el.value !== v)) { clear(); return { ok: false, reason: 'relecture', field: 'new' }; }
  if (found.new.some((el) => el.validity && (el.validity.patternMismatch || el.validity.tooLong || el.validity.typeMismatch))) {
    clear();
    return { ok: false, reason: 'refuse_forme', field: 'new' };
  }
  for (const el of found.submit) el.click();
  return { ok: true };
}

/** Après le déclenchement : « erreur » si un élément d'erreur est visible, « ok » si tous ceux de réussite le sont. */
export function robotCheck(success, errors) {
  const visible = (xp) => {
    let r;
    try { r = document.evaluate(xp, document, null, XPathResult.ORDERED_NODE_SNAPSHOT_TYPE, null); } catch { return false; }
    for (let i = 0; i < r.snapshotLength; i++) {
      const el = r.snapshotItem(i);
      if (el instanceof Element && el.getClientRects().length > 0 && getComputedStyle(el).visibility !== 'hidden') return true;
    }
    return false;
  };
  if (errors.some(visible)) return 'erreur';
  if (success.length && success.every(visible)) return 'ok';
  return 'attente';
}

/**
 * Mode « apprendre » : un bandeau demande de cliquer sur un élément de la page ; rend son chemin XPath (le plus court
 * qui ne désigne que lui), ou null (Échap, ou 2 minutes sans clic). Le clic est intercepté : il n'agit pas sur la page.
 */
export function robotPick(label) {
  return new Promise((resolve) => {
    const host = document.createElement('div');
    host.style.cssText = 'all:initial;position:fixed;inset:0 0 auto 0;z-index:2147483647;pointer-events:none';
    const root = host.attachShadow({ mode: 'closed' });
    const bar = document.createElement('div');
    bar.textContent = `Coffre du lab : cliquez sur ${label} (Échap pour annuler)`;
    bar.style.cssText = 'font:600 15px system-ui,sans-serif;background:#b4532a;color:#fff;padding:12px 16px;text-align:center';
    root.append(bar);
    document.documentElement.append(host);
    let last = null;
    const mark = (el) => { if (last) last.style.outline = last.dataset.coffreOutline || ''; last = el; if (el) { el.dataset.coffreOutline = el.style.outline; el.style.outline = '3px solid #b4532a'; } };
    const lit = (s) => (!s.includes('"') ? `"${s}"` : !s.includes("'") ? `'${s}'` : null);
    const count = (xp) => { try { return document.evaluate(`count(${xp})`, document, null, XPathResult.NUMBER_TYPE, null).numberValue; } catch { return 0; } };
    const xpathOf = (el) => {
      const tag = el.localName;
      if (el.id && lit(el.id) && count(`//*[@id=${lit(el.id)}]`) === 1) return `//*[@id=${lit(el.id)}]`;
      const name = el.getAttribute('name');
      if (name && lit(name) && count(`//${tag}[@name=${lit(name)}]`) === 1) return `//${tag}[@name=${lit(name)}]`;
      const parts = [];
      for (let n = el; n && n.nodeType === 1 && n !== document.documentElement; n = n.parentElement) {
        let i = 1;
        for (let s = n.previousElementSibling; s; s = s.previousElementSibling) if (s.localName === n.localName) i++;
        parts.unshift(`${n.localName}[${i}]`);
      }
      return `/html/${parts.join('/')}`;
    };
    const done = (v) => {
      mark(null);
      host.remove();
      removeEventListener('mouseover', over, true);
      removeEventListener('click', click, true);
      removeEventListener('keydown', key, true);
      clearTimeout(timer);
      resolve(v);
    };
    const over = (e) => { if (e.target instanceof Element) mark(e.target); };
    const click = (e) => { e.preventDefault(); e.stopPropagation(); if (e.target instanceof Element) done(xpathOf(e.target)); };
    const key = (e) => { if (e.key === 'Escape') { e.preventDefault(); done(null); } };
    const timer = setTimeout(() => done(null), 120_000);
    addEventListener('mouseover', over, true);
    addEventListener('click', click, true);
    addEventListener('keydown', key, true);
  });
}

/** Messages fixes pour les refus de robotFill. */
export const FILL_REASONS = Object.freeze({
  chemin: 'un chemin XPath est invalide',
  absent: 'un élément n\u2019a pas été trouvé (la page a peut-être changé, ou vous n\u2019êtes pas connecté au site)',
  plusieurs: 'un chemin désigne plusieurs éléments',
  cache: 'un élément est caché',
  inactif: 'un élément est désactivé',
  type: 'un élément n\u2019est pas du bon type (champ mot de passe ou bouton attendu)',
  tronque: 'le site limite la longueur du mot de passe en dessous de celui qui a été généré : réglez la longueur maximale',
  relecture: 'la page a modifié ce qui a été saisi',
  refuse_forme: 'le site refuse la forme du mot de passe généré : réglez la longueur maximale ou les symboles',
});
export const FIELD_LABELS = Object.freeze({ old: 'ancien mot de passe', new: 'nouveau mot de passe', submit: 'déclencheur' });

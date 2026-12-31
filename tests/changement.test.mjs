// Assistant de changement de mot de passe (lot 17) : réglages et états, sans jamais perdre un mot de passe.
import { test } from 'node:test';
import assert from 'node:assert/strict';

import { abortChange, cleanChange, commitChange, newPasswordFor, resolveChange, setChange, startChange, uncertainChange } from '../src/lib/changement.js';
import { editEntry, newEntry, passwordAge, tombstone } from '../src/lib/entries.js';

const T0 = Date.UTC(2026, 11, 31);
const cfg = { url: 'https://banque.fr/compte/mdp', old: '//*[@id="old"]', new: '//*[@id="new"]\n//*[@id="confirm"]', submit: '//button[@id="go"]', success: '//*[@id="ok"]', errors: '', max_length: '', symbols: true };
const base = () => setChange(newEntry({ name: 'Banque', origins: ['banque.fr'], password: 'ancien-mdp' }, T0), cfg, T0 + 1);

/** Aucun état ne perd un mot de passe : l'ancien et le nouveau restent quelque part tant que rien n'est sûr. */
const known = (e) => [e.password, e.pending_password, ...(e.previous_passwords || []).map((p) => p.password)].filter(Boolean);

test('réglages : origine exacte de l\'entrée, chemins requis, longueur bornée', () => {
  const e = newEntry({ name: 'Banque', origins: ['banque.fr'], password: 'x' }, T0);
  assert.deepEqual(cleanChange(e, cfg).new, ['//*[@id="new"]', '//*[@id="confirm"]']);
  assert.throws(() => cleanChange(e, { ...cfg, url: 'https://banque.fr.evil.com/mdp' }), /sites exacts/);
  assert.throws(() => cleanChange(e, { ...cfg, url: 'https://www.banque.fr/mdp' }), /sites exacts/, 'sous-domaine non listé');
  assert.throws(() => cleanChange(e, { ...cfg, old: '' }), /ancien mot de passe/);
  assert.throws(() => cleanChange(e, { ...cfg, submit: ' \n ' }), /déclencheur/);
  assert.throws(() => cleanChange(e, { ...cfg, max_length: 4 }), /Longueur/);
  assert.equal(cleanChange(e, { ...cfg, max_length: '12' }).max_length, 12);
});

test('mot de passe généré dans les contraintes du site', () => {
  assert.equal(newPasswordFor({ max_length: 12, symbols: false }).length, 12);
  assert.match(newPasswordFor({ max_length: 12, symbols: false }), /^[A-Za-z0-9]+$/);
  assert.equal(newPasswordFor({ max_length: null }).length, 20);
});

test('réussite : le nouveau devient courant, l\'ancien est gardé, l\'âge repart', () => {
  const s = startChange(base(), 'nouveau-mdp', T0 + 2);
  assert.equal(s.password, 'ancien-mdp');
  assert.equal(s.pending_state, 'en_cours');
  assert.deepEqual(known(s), ['ancien-mdp', 'nouveau-mdp']);
  assert.throws(() => startChange(s, 'autre', T0 + 3), /déjà en cours/);
  const c = commitChange(s, T0 + 4 * 86_400_000);
  assert.equal(c.password, 'nouveau-mdp');
  assert.equal(c.pending_password, undefined);
  assert.equal(c.previous_passwords[0].password, 'ancien-mdp');
  assert.equal(passwordAge(c, T0 + 5 * 86_400_000).level, 'recent');
});

test('erreur ou abandon : l\'ancien reste, rien d\'autre ne change', () => {
  const s = startChange(base(), 'nouveau-mdp', T0 + 2);
  const a = abortChange(s, T0 + 3);
  assert.equal(a.password, 'ancien-mdp');
  assert.equal(a.pending_password, undefined);
  assert.equal(a.password_changed, base().password_changed);
});

test('doute : les deux gardés ; l\'utilisateur tranche', () => {
  const u = uncertainChange(startChange(base(), 'nouveau-mdp', T0 + 2), T0 + 3);
  assert.equal(u.pending_state, 'a_verifier');
  assert.deepEqual(known(u), ['ancien-mdp', 'nouveau-mdp']);
  assert.equal(resolveChange(u, 'nouveau', T0 + 4).password, 'nouveau-mdp');
  assert.equal(resolveChange(u, 'ancien', T0 + 4).password, 'ancien-mdp');
  assert.throws(() => resolveChange(u, 'autre', T0 + 4));
});

test('historique borné à 5 ; modifier d\'autres champs garde réglages et changement ; supprimer efface tout', () => {
  let e = base();
  for (let i = 0; i < 7; i++) e = commitChange(startChange(e, `mdp-${i}`, T0 + 10 * i), T0 + 10 * i + 1);
  assert.equal(e.previous_passwords.length, 5);
  assert.equal(e.previous_passwords[0].password, 'mdp-5');
  const p = startChange(e, 'en-cours', T0 + 1000);
  const n = editEntry(p, { notes: 'note' }, T0 + 1001);
  assert.equal(n.pending_password, 'en-cours');
  assert.deepEqual(n.change, p.change);
  const t = tombstone(n, T0 + 1002);
  assert.equal(t.pending_password, undefined);
  assert.equal(t.previous_passwords, undefined);
  assert.equal(t.change, undefined);
});

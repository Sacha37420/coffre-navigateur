// Âge des mots de passe (lot 16, docs/FORMAT.md §3 « password_changed »).
import { test } from 'node:test';
import assert from 'node:assert/strict';

import { ageBadgeText, ageText, editEntry, newEntry, passwordAge, tombstone } from '../src/lib/entries.js';

const DAY = 86_400_000;
const T0 = Date.UTC(2025, 0, 1);

test('seuils : moins de 30 jours récent, moins d\'un an à surveiller, au-delà à changer', () => {
  const e = newEntry({ name: 'Banque', password: 'x' }, T0);
  assert.equal(e.password_changed, e.created);
  assert.equal(passwordAge(e, T0 + 29 * DAY).level, 'recent');
  assert.equal(passwordAge(e, T0 + 30 * DAY).level, 'surveiller');
  assert.equal(passwordAge(e, T0 + 364 * DAY).level, 'surveiller');
  assert.equal(passwordAge(e, T0 + 365 * DAY).level, 'ancien');
});

test('seul un changement du mot de passe remet l\'âge à zéro', () => {
  const e = newEntry({ name: 'Mail', username: 'moi', password: 'ancien' }, T0);
  const notes = editEntry(e, { notes: 'note', username: 'autre' }, T0 + 400 * DAY);
  assert.equal(notes.password_changed, e.password_changed);
  assert.equal(passwordAge(notes, T0 + 401 * DAY).level, 'ancien');
  const pw = editEntry(notes, { password: 'nouveau' }, T0 + 402 * DAY);
  assert.equal(pw.password_changed, pw.updated);
  assert.equal(passwordAge(pw, T0 + 403 * DAY).level, 'recent');
  const same = editEntry(pw, { password: 'nouveau' }, T0 + 500 * DAY);
  assert.equal(same.password_changed, pw.password_changed, 'même mot de passe retapé : pas un changement');
});

test('entrée d\'une version antérieure, sans le champ ou date illisible : date inconnue, à remplacer', () => {
  const { password_changed, ...old } = newEntry({ name: 'Vieux', password: 'x' }, T0);
  assert.equal(password_changed !== undefined, true);
  assert.deepEqual(passwordAge(old, T0 + DAY), { level: 'inconnu', since: null, days: null }, 'même créée hier');
  assert.equal(passwordAge({ ...old, password_changed: 'pas une date' }, T0).level, 'inconnu');
  assert.equal(ageBadgeText(passwordAge(old, T0)), 'date inconnue · à remplacer');
  const replaced = editEntry(old, { password: 'neuf' }, T0 + 2 * DAY);
  assert.equal(passwordAge(replaced, T0 + 3 * DAY).level, 'recent', 'remplacé : repart d\'une date sûre');
});

test('pas d\'âge pour une pierre tombale ni une entrée sans mot de passe', () => {
  const e = newEntry({ name: 'Sans', password: '' }, T0);
  assert.equal(passwordAge(e, T0), null);
  assert.equal(passwordAge(tombstone(newEntry({ name: 'x', password: 'p' }, T0), T0 + DAY), T0 + 2 * DAY), null);
});

test('durées lisibles', () => {
  assert.equal(ageText(0), 'aujourd\'hui');
  assert.equal(ageText(1), 'il y a 1 jour');
  assert.equal(ageText(12), 'il y a 12 jours');
  assert.equal(ageText(95), 'il y a 3 mois');
  assert.equal(ageText(800), 'il y a 2 ans');
});

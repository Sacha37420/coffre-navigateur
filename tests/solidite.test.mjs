// Solidité des mots de passe (lot 18) : règles, réutilisation, vecteurs croisés, rien envoyé.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

import { generatePassword } from '../src/lib/generator.js';
import { bits, parseCommon, rate, rateAll, reuse } from '../src/lib/solidite.js';

const common = parseCommon(readFileSync(new URL('../src/data/mots-de-passe-courants.txt', import.meta.url), 'utf8'));
const v = JSON.parse(readFileSync(new URL('./vecteurs/solidite.json', import.meta.url), 'utf8'));

test('liste intégrée : 90 000 mots de passe au moins, en minuscules, sans doublon', () => {
  const lines = readFileSync(new URL('../src/data/mots-de-passe-courants.txt', import.meta.url), 'utf8').trim().split('\n');
  assert.ok(lines.length > 90_000);
  assert.equal(new Set(lines).size, lines.length);
  assert.ok(lines.every((l) => l === l.toLowerCase() && [...l].length >= 4));
  for (const w of ['123456', 'password', 'azerty', 'motdepasse', 'soleil']) assert.ok(common.has(w), w);
});

test('chaque raison', () => {
  assert.deepEqual(rate('motdepasse', common).reasons, ['courant']);
  assert.deepEqual(rate('MotDePasse2025', common).reasons, ['proche'], 'majuscules et année ajoutées');
  assert.deepEqual(rate('P@ssw0rd', common).level, 'tres_faible');
  assert.deepEqual(rate('m0td3p4ss3!', common).reasons, ['proche'], 'lettres remplacées');
  assert.deepEqual(rate('passwordd', common).level, 'tres_faible');
  assert.ok(rate('poiuytreza', common).reasons.includes('suite'), 'clavier à l\'envers');
  assert.ok(rate('Xy7#', common).reasons.includes('court'));
  assert.ok(rate('8462057', common).reasons.includes('chiffres'));
  assert.deepEqual(rate('Kq9-zt4!', common), { level: 'faible', reasons: ['court12'] });
  assert.deepEqual(rate('qwkzjvbmxtrupa', common), { level: 'correct', reasons: [] });
  assert.equal(rate('', common), null);
});

test('le générateur donne des mots de passe forts', () => {
  for (let i = 0; i < 200; i++) assert.equal(rate(generatePassword(), common).level, 'fort');
  assert.equal(rate(generatePassword({ length: 12 }), common).level, 'fort');
});

test('réutilisation : identique (très faible) ou presque (faible au plus)', () => {
  const entries = [
    { id: '1', name: 'Banque', password: 'Unique-Fort-9x!Q' }, { id: '2', name: 'Mail', password: 'Unique-Fort-9x!Q' },
    { id: '3', name: 'Forum', password: 'Soleil-Pluie-42' }, { id: '4', name: 'Jeu', password: 'soleil-pluie-43' },
    { id: '5', name: 'Seul', password: 'Zz8#Qw1Lm-Unique' }, { id: '6', name: 'Supprimé', password: 'Zz8#Qw1Lm-Unique', deleted: true },
  ];
  const r = reuse(entries);
  assert.deepEqual(r.get('1'), { same: ['Mail'], similar: [] });
  assert.deepEqual(r.get('3'), { same: [], similar: ['Jeu'] });
  assert.equal(r.has('5'), false, 'une pierre tombale ne compte pas');
  const all = rateAll(entries, common);
  assert.equal(all.get('2').level, 'tres_faible');
  assert.deepEqual(all.get('2').with, ['Banque']);
  assert.equal(all.get('4').level, 'faible');
  assert.equal(all.get('5').level, 'fort');
  assert.equal(all.has('6'), false);
});

test('vecteurs croisés : mêmes résultats que ceux enregistrés (et attendus côté Android)', () => {
  for (const c of v.cases) {
    const r = rate(c.password, common);
    assert.equal(r.level, c.level, c.password);
    assert.deepEqual(r.reasons, c.reasons, c.password);
    assert.ok(Math.abs(bits(c.password) - c.bits) < 0.001, c.password);
  }
  assert.deepEqual(Object.fromEntries(rateAll(v.entries, common)), v.rated);
});

test('rien ne part sur le réseau : le module n\'appelle fetch que pour lire la liste du paquet', () => {
  const src = readFileSync(new URL('../src/lib/solidite.js', import.meta.url), 'utf8');
  assert.equal((src.match(/fetch\(/g) || []).length, 1);
  assert.match(src, /loadCommon\(url\)/);
});

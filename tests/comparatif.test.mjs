// Le comparatif du README est généré depuis docs/comparatif.json : il ne doit pas en diverger.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';

test('README : section « Comparaison » à jour avec docs/comparatif.json', () => {
  const script = new URL('../scripts/comparatif.mjs', import.meta.url).pathname;
  assert.doesNotThrow(() => execFileSync('node', [script, '--check'], { stdio: 'pipe' }));
});

test('comparatif : chaque application a une valeur pour chaque critère, et chaque source un lien https', () => {
  const d = JSON.parse(readFileSync(new URL('../docs/comparatif.json', import.meta.url), 'utf8'));
  const ids = d.groups.flatMap((g) => g.crit.map((c) => c[0]));
  for (const a of d.apps) for (const id of ids) assert.ok(a.v[id], `${a.n} : ${id}`);
  for (const [, u] of d.src) assert.match(u, /^https:\/\//);
});

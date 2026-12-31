// Régénère la section « Comparaison » du README à partir de docs/comparatif.json (source unique du comparatif).
//   node scripts/comparatif.mjs          écrit README.md
//   node scripts/comparatif.mjs --check  code 1 si le README n'est pas à jour
import { readFileSync, writeFileSync } from 'node:fs';

const root = new URL('..', import.meta.url);
const d = JSON.parse(readFileSync(new URL('docs/comparatif.json', root), 'utf8'));
const START = '<!-- comparatif:debut (généré par scripts/comparatif.mjs depuis docs/comparatif.json : ne pas modifier à la main) -->';
const END = '<!-- comparatif:fin -->';
const SYM = { y: '✅', m: '🟡', n: '❌', u: '❔' };
const IMP = { e: 'Essentiel', i: 'Important', t: 'Utile' };
const SHORT = { 'Mots de passe Apple': 'Apple', 'Gestionnaire Google': 'Google' };
const cell = (t) => String(t).replace(/\|/g, '\\|').replace(/\n/g, ' ');

const crits = d.groups.flatMap((g) => g.crit.map(([id, label, imp, why]) => ({ id, label, imp, why, group: g.name })));
const name = (a) => SHORT[a.n] ?? a.n;
const out = [];
out.push(START, '', '## Comparaison avec d\u2019autres gestionnaires de mots de passe', '');
out.push(`${d.meta.note}`, '');
out.push('Légende : ✅ oui, bien couvert · 🟡 partiel ou avec réserve · ❌ non · ❔ non relevé dans les sources (ce qui ne prouve pas que '
  + 'ça n\u2019existe pas). Importance : **Essentiel** (sans lui, le reste ne protège plus), **Important** (réduit nettement le '
  + 'risque), **Utile** (confort ou défense de second rang). Le détail de chaque case est sous le tableau.', '');
out.push(`| Critère | Importance | ${d.apps.map((a) => (a.ours ? `**${name(a)}**` : name(a))).join(' | ')} |`);
out.push(`|---|---|${d.apps.map(() => ':-:').join('|')}|`);
let group = '';
for (const c of crits) {
  if (c.group !== group) {
    group = c.group;
    out.push(`| **${cell(group)}** | |${d.apps.map(() => ' ').join('|')}|`);
  }
  out.push(`| ${cell(c.label)} | ${IMP[c.imp]} | ${d.apps.map((a) => SYM[(a.v[c.id] ?? ['u'])[0]]).join(' | ')} |`);
}
out.push('', '<details><summary>Ce que mesure chaque critère</summary>', '');
for (const c of crits) out.push(`- **${cell(c.label)}** (${IMP[c.imp].toLowerCase()}) : ${c.why}`);
out.push('', '</details>', '');
for (const a of d.apps) {
  out.push(`<details><summary>Détail : ${a.n} (${a.s})</summary>`, '');
  for (const c of crits) {
    const [k, t] = a.v[c.id] ?? ['u', 'Non relevé'];
    out.push(`- ${SYM[k]} **${cell(c.label)}** : ${t}`);
  }
  out.push('', '</details>', '');
}
out.push('### Prix par an', '', 'Formule individuelle payée à l\u2019année, en dollars américains (les prix en euros diffèrent).', '');
out.push('| Application | Par an | Remarques |', '|---|--:|---|');
for (const [n, , p, sub] of d.prices) out.push(`| ${cell(n)} | ${cell(p)} | ${cell(sub)} |`);
out.push('', '### Sources', '', 'Les sites des éditeurs et les rapports officiels font foi ; beaucoup de chiffres viennent de sites de comparaison.', '');
for (const [t, u] of d.src) out.push(`- [${t}](${u})`);
out.push('', END);
const section = out.join('\n');

const readmeUrl = new URL('README.md', root);
const readme = readFileSync(readmeUrl, 'utf8');
const i = readme.indexOf(START.slice(0, 25));
const j = readme.indexOf(END);
const anchor = '\n## Publier une nouvelle version';
const next = i >= 0 && j > i
  ? readme.slice(0, i) + section + readme.slice(j + END.length)
  : readme.replace(anchor, `\n${section}\n${anchor}`);
if (process.argv.includes('--check')) {
  if (next !== readme) { console.error('README.md : section « Comparaison » à régénérer (node scripts/comparatif.mjs).'); process.exit(1); }
  console.log('README.md à jour.');
} else {
  writeFileSync(readmeUrl, next);
  console.log(`README.md : ${crits.length} critères, ${d.apps.length} applications, ${d.src.length} sources.`);
}

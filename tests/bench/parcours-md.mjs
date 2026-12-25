// tests/bench/PARCOURS.md, from the results of parcours.mjs: never written by hand.
//   node tests/bench/parcours-md.mjs --from <folder of parcours.mjs>
import fs from 'node:fs';
import path from 'node:path';
import { parseArgs } from 'node:util';

const { values: o } = parseArgs({ options: { from: { type: 'string' } } });
const cell = (v, n = 260) => String(v || '').replace(/\s+/g, ' ').replace(/\|/g, '/').slice(0, n);
const all = fs.readdirSync(o.from).filter((f) => f.endsWith('.json')).map((f) => JSON.parse(fs.readFileSync(path.join(o.from, f), 'utf8')));
const out = [
  '# Parcours dans la vraie application',
  'Écrit par `parcours-md.mjs` à partir de ce qui a été joué par `parcours.mjs`. Une étape est « ok » seulement si le bouton a été pressé et que l’effet attendu a été vu par le programme. **Seule une vraie personne peut dire si c’est simple.** Les captures ne sont pas dans le dépôt.',
];
for (const r of all) {
  const bad = r.steps.filter((s) => !s.ok).length;
  const app = r.study?.application;
  out.push(
    `## ${r.name} : ${bad ? `${bad} étape(s) en échec` : 'toutes les étapes passent'}`,
    [r.need && `« ${r.need} »`, r.model && `Modèle : ${/9b/i.test(r.model) ? 'un modèle local de 9B' : 'autre modèle'}`, `le ${new Date(r.at).toLocaleString('fr-FR')}`].filter(Boolean).join(' · '),
    app ? `Application : ${app.complete ? 'complète' : 'incomplète'}, version ${app.version}.${app.missing.length ? ` Ce qui manque : ${cell(app.missing.join(' ; '), 500)}` : ''}` : '',
    `| Étape | Résultat | Durée | Clics | Détail |\n| --- | --- | --: | --: | --- |\n${r.steps.map((s) => `| ${cell(s.said, 90)} | ${s.ok ? 'ok' : '**échec**'} | ${s.s ?? ''} s | ${s.clicks ?? ''} | ${cell(s.why || s.more)} |`).join('\n')}`
  );
}
fs.writeFileSync(path.join(import.meta.dirname, 'PARCOURS.md'), `${out.filter(Boolean).join('\n\n')}\n`);

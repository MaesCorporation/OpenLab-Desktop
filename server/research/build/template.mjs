// The template of OpenLab for a prototype: a local model fills it (words, sample lines) and the code brings everything that is
// shown and clicked. What the model writes is only ever data: a screen can hardly break.
import fs from 'node:fs';
import path from 'node:path';
import { getServerLang, tr } from '../../i18n.mjs';
import { humble, ACCENTS } from './sheet.mjs';

const read = (name) => fs.readFileSync(path.join(import.meta.dirname, 'template', name), 'utf8');
const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

export const SAMPLE = () => tr('Prototype : données d’exemple inventées, rien n’est enregistré.', 'Prototype: invented sample data, nothing is saved.');
const words = () => ({
  see: tr('Voir la liste', 'See the list'),
  search: tr('Rechercher', 'Search'),
  sort: tr('Trier par', 'Sort by'),
  every: tr('Tout', 'All'),
  all: tr('Tout afficher', 'Show all'),
  none: tr('Rien ne correspond à cette recherche.', 'Nothing matches this search.'),
  next: tr('Étape suivante', 'Next state'),
  more: tr('Détails', 'Details'),
  less: tr('Réduire', 'Less'),
  remove: tr('Retirer', 'Remove'),
  removed: tr('Retiré.', 'Removed.'),
  add: tr('Ajouter', 'Add'),
  added: tr('Ajouté. Rien n’est enregistré : c’est un prototype.', 'Added. Nothing is saved: this is a prototype.'),
  send: tr('Noter la demande', 'Note the request'),
  kept: tr('Noté dans cette page seulement : rien n’est envoyé.', 'Noted in this page only: nothing is sent.'),
  needed: tr('À remplir.', 'Needed.'),
  number: tr('Écrivez un nombre.', 'Write a number.'),
  fix: tr('Il manque quelque chose.', 'Something is missing.'),
  total: tr('Total', 'Total'),
  before: tr('Semaine d’avant', 'Week before'),
  after: tr('Semaine d’après', 'Week after'),
  free: tr('Rien ce jour', 'Nothing this day'),
  yes: tr('Oui', 'Yes'),
  no: tr('Non', 'No'),
  yourName: tr('Votre nom', 'Your name'),
  message: tr('Votre demande', 'Your request'),
});

/** The words of each screen, from the answer of a model. What claims something without a source is left out. */
export function cleanTexts(raw, sheet, question = '') {
  const given = Array.isArray(raw) ? raw : Array.isArray(raw?.screens) ? raw.screens : [];
  return sheet.screens.map((s, i) => {
    const t = given.find((x) => x?.id === s.id) || given[i] || {};
    const points = (Array.isArray(t.points) ? t.points : [])
      .map((p) => ({ title: humble(p?.title, 80, question), text: humble(p?.text, 300, question) }))
      .filter((p) => p.title && p.text)
      .slice(0, 5);
    return {
      id: s.id,
      intro: humble(t.intro, 220, question) || (s.kind === 'home' ? sheet.goal : ''),
      button: humble(t.button, 32, question),
      points: points.length || s.kind !== 'info' ? points : [{ title: tr('À quoi sert ce prototype', 'What this prototype is for'), text: sheet.goal }],
    };
  });
}

const dataOf = (sheet, texts, records) => ({
  lang: getServerLang(),
  data: sheet.data,
  screens: sheet.screens.map(({ id, title, kind }) => ({ id, title, kind, ...texts.find((t) => t.id === id) })),
  records,
  words: words(),
});
// Words cannot close the script they are in.
const json = (v) =>
  JSON.stringify(v, null, 1)
    .replace(/</g, '\\u003c')
    .replace(/\u2028|\u2029/g, ' ');

const body = (sheet, scripts) => `<body style="--accent:${ACCENTS[sheet.accent]}">
<p class="sample" role="note">${esc(SAMPLE())}</p>
<header><div><strong>${esc(sheet.name)}</strong><nav id="menu" aria-label="${tr('Écrans', 'Screens')}"></nav></div></header>
<div id="said" role="status"></div>
<main id="main" tabindex="-1"></main>
${scripts}
</body></html>
`;
const top = (sheet, style) =>
  `<!doctype html>\n<html lang="${getServerLang()}"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>${esc(sheet.name)}</title>\n${style}\n</head>`;

/** One page, with nothing to fetch. */
export const pageOf = (sheet, texts, records) =>
  `${top(sheet, `<style>\n${read('style.css')}</style>`)}\n${body(sheet, `<script>\nvar PROTO = ${json(dataOf(sheet, texts, records))};\n${read('logic.js')}\n${read('app.js')}</script>`)}`;

/** The same, in files: what a developer starts from. */
export const filesOf = (sheet, texts, records) => ({
  'index.html': `${top(sheet, '<link rel="stylesheet" href="style.css">')}\n${body(sheet, '<script src="data.js"></script>\n<script src="logic.js"></script>\n<script src="app.js"></script>')}`,
  'style.css': read('style.css'),
  'data.js': `// ${SAMPLE()}\nvar PROTO = ${json(dataOf(sheet, texts, records))};\nif (typeof module !== 'undefined') module.exports = PROTO;\n`,
  'logic.js': read('logic.js'),
  'app.js': read('app.js'),
  'test.js': read('test.js'),
});

/** A dashboard, with nothing to fetch. Its data are real: they carry their origin, and nothing says that they are invented. */
export const boardOf = ({ title, from, columns, rows }) => `${top({ name: title }, `<style>\n${read('style.css')}</style>`)}
<body style="--accent:${ACCENTS.blue}">
<main id="main" tabindex="-1"></main>
<script>
var BOARD = ${json({
  lang: getServerLang(),
  title,
  from,
  columns,
  rows,
  words: {
    lines: tr('lignes', 'lines'),
    most: tr('Le plus haut', 'Highest'),
    measure: tr('Chiffre montré', 'Figure shown'),
    search: tr('Rechercher', 'Search'),
    data: tr('Données', 'Data'),
  },
})};
${read('board.js')}</script>
</body></html>
`;

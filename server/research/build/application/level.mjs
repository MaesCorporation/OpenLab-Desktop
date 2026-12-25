// How much of an application a model makes by itself. Three ways: `guided` (OpenLab makes the frame, one short file at a time),
// `supple` (the same frame, with room to think), `free` (the whole application is the model's). Chosen from the context that is
// really opened, from what was seen during the study, and from a short trial of the work itself. Never from a name, nor from
// where the model runs.
import { tr } from '../../../i18n.mjs';
import { codeIn } from './modules.mjs';

export const LEVELS = ['guided', 'supple', 'free'];
export const levelWords = (l) => ({ guided: tr('pas à pas', 'step by step'), supple: tr('plus souple', 'more supple'), free: tr('libre', 'free') })[l];
/** Under this, a file and what it must fit with do not hold together: the frame stays OpenLab's. */
const ROOM = 16_000;
/** What an answer may take, thinking included: half of what is opened, never more than this. */
const LONGEST = 16_000;
export const roomOf = (context) => Math.max(2500, Math.min(LONGEST, Math.floor((context || 8192) / 2)));

/** An answer that was cut is asked again with more room: it says nothing of what the model can do. @returns {Promise<string|null>} null: cut each time */
export async function wholeAnswer(ctx, task, context, o = {}) {
  let max = roomOf(context);
  for (let turn = 0; turn < 3; turn++) {
    let cut = false;
    const text = await ctx.ask(task, { raw: true, sources: false, notes: false, figures: false, code: true, ...o, maxTokens: max, ended: (c) => (cut = c) });
    if (!cut) return text;
    const more = Math.min(max * 2, Math.floor((context || 8192) * 0.75));
    if (more <= max) return null;
    max = more;
  }
  return null;
}

// --- The trial -------------------------------------------------------------------------------------------------------------

const TASK = () =>
  tr(
    `Écris un seul fichier, store.mjs, pour Node 22, sans aucun paquet. Il garde les prêts d’une bibliothèque dans un fichier SQLite.
- Il commence par : import { DatabaseSync } from 'node:sqlite';
- export function openStore(file) ouvre ce fichier (la table est créée si elle manque) et rend un objet avec :
  - add({ book, from, to }) : rend la ligne { id, book, from, to, back: null } ; lance une erreur si « to » est avant « from » (le même jour est permis), ou si ce livre a déjà un prêt pas rendu dont la période touche celle-ci, bornes comprises ;
  - giveBack(id, day) : écrit « back » et rend la ligne ; lance une erreur si la ligne n’existe pas ou si elle est déjà rendue ;
  - late(today) : les prêts pas rendus dont « to » est avant today, le plus ancien « to » d’abord, chacun avec days, le nombre de jours de retard ;
  - close() ferme le fichier. Rouvert, il retrouve tout.
Les dates sont des textes 'AAAA-MM-JJ'. Réponds avec un seul bloc \`\`\`js, le fichier entier, sans explication.`,
    `Write a single file, store.mjs, for Node 22, without any package. It keeps the loans of a library in a SQLite file.
- It begins with: import { DatabaseSync } from 'node:sqlite';
- export function openStore(file) opens this file (the table is created when it is missing) and returns an object with:
  - add({ book, from, to }): returns the line { id, book, from, to, back: null }; throws when “to” is before “from” (the same day is allowed), or when this book already has a loan not given back whose period touches this one, bounds included;
  - giveBack(id, day): writes “back” and returns the line; throws when the line does not exist or is already given back;
  - late(today): the loans not given back whose “to” is before today, the oldest “to” first, each with days, the number of days late;
  - close() closes the file. Opened again, it finds everything.
Dates are texts 'YYYY-MM-DD'. Answer with a single \`\`\`js block, the whole file, without an explanation.`
  );
/** What the model is not shown. Four things apart: what is right is counted. */
const CHECKS = `import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { openStore } from '../store.mjs';
const fresh = () => path.join(fs.mkdtempSync(path.join(process.env.TEMP || os.tmpdir(), 'probe-')), 'a.db');
const loan = (s, book, from, to) => s.add({ book, from, to });
test('keeps', () => { const f = fresh(); const a = openStore(f); const r = loan(a, 'A', '2026-03-01', '2026-03-05'); assert.equal(r.back, null); a.close(); const b = openStore(f); assert.equal(b.late('2026-03-06')[0].id, r.id); b.close(); });
test('order', () => { const s = openStore(fresh()); assert.throws(() => loan(s, 'A', '2026-03-02', '2026-03-01')); assert.ok(loan(s, 'A', '2026-03-02', '2026-03-02').id); s.close(); });
test('crossing', () => { const s = openStore(fresh()); const r = loan(s, 'A', '2026-03-01', '2026-03-05'); assert.throws(() => loan(s, 'A', '2026-03-05', '2026-03-09')); assert.ok(loan(s, 'B', '2026-03-05', '2026-03-09')); assert.ok(loan(s, 'A', '2026-03-06', '2026-03-09')); s.giveBack(r.id, '2026-03-03'); assert.ok(loan(s, 'A', '2026-03-02', '2026-03-04')); assert.throws(() => s.giveBack(r.id, '2026-03-04')); assert.throws(() => s.giveBack(999, '2026-03-04')); s.close(); });
test('late', () => { const s = openStore(fresh()); loan(s, 'A', '2026-02-20', '2026-02-27'); loan(s, 'B', '2026-02-01', '2026-02-10'); loan(s, 'C', '2026-02-01', '2026-03-02'); assert.deepEqual(s.late('2026-03-02').map((x) => [x.book, x.days]), [['B', 20], ['A', 3]]); s.close(); });
`;

/** @returns {Promise<{right:number, of:number, tries:number, cut?:boolean, why?:string}>} */
async function trial(ctx, apps, id, box, context) {
  const name = `probe-${id.replace(/[^a-z0-9]/g, '').slice(0, 8)}`;
  let best = { right: 0, of: 4, tries: 0 };
  try {
    let more = '';
    for (let n = 1; n < 3; n++) {
      const answer = await wholeAnswer(ctx, TASK() + more, context);
      if (answer === null) return { ...best, tries: n, cut: true };
      apps.write(name, 'business/index.mjs', 'export {};\n');
      apps.write(name, 'store.mjs', codeIn(answer));
      apps.write(name, 'tests/probe.test.mjs', CHECKS);
      const r = await apps.run(name, 'test', { ...box, why: tr('Court essai du modèle', 'Short trial of the model') });
      const said = r.said.filter((x) => x.test);
      const right = said.filter((x) => x.ok).length;
      const why = said.find((x) => !x.ok)?.why || (said.length ? '' : r.output.slice(0, 400));
      if (right >= best.right) best = { right, of: 4, tries: n, ...(why ? { why: why.slice(0, 200) } : {}) };
      if (right === 4) break;
      more = `\n\n${tr('Un premier essai a échoué ainsi', 'A first try failed like this')} : ${why.slice(0, 400)}\n\`\`\`js\n${codeIn(answer)}\`\`\``;
    }
  } finally {
    await apps.remove('', name);
  }
  return best;
}

/**
 * @param {{sheet:object, id:string, box:object, closed:string, made?:string}} p  made: the level that made the version in use, when it holds data
 * @returns {Promise<{level:string, why:string, context:number|null, tools:boolean|null, trial?:object, chosen?:boolean}>}
 */
export async function chooseLevel(ctx, apps, { sheet, id, box, closed, made = '' }) {
  const { context = null, supportsTools: tools = null } = (await ctx.power?.()) || {};
  const base = { context, tools };
  // The data of the person were written by one way of building: another one could not read them.
  if (made === 'free') return { ...base, level: 'free', why: tr('cette application a été faite ainsi, et garde des données', 'this application was made like this, and keeps data') };
  const most = made ? 'supple' : 'free';
  const least = (a, b) => LEVELS[Math.min(LEVELS.indexOf(a), LEVELS.indexOf(b))];
  if (closed) return { ...base, level: 'guided', why: tr('rien ne peut être essayé ici', 'nothing can be tried here') };
  if (sheet.way) return { ...base, level: least(sheet.way, most), chosen: true, why: tr('choisi sur la fiche', 'chosen on the sheet') };
  if ((context || 0) < ROOM) return { ...base, level: 'guided', why: context ? tr(`le modèle lit ${context} tokens à la fois`, `the model reads ${context} tokens at once`) : tr('on ne sait pas combien le modèle peut lire à la fois', 'how much the model can read at once is not known') };
  const got = await trial(ctx, apps, id, box, context);
  const passed = got.right === got.of ? 'free' : got.right >= 2 ? 'supple' : 'guided';
  // A cut answer is a lack of room, not of ability: it is not held against the model, but a whole application needs that room.
  const found = got.cut ? 'supple' : passed;
  const strained = (ctx.study.report.strained || []).length;
  const level = least(strained > 2 ? LEVELS[Math.max(0, LEVELS.indexOf(found) - 1)] : found, most);
  const why = got.cut
    ? tr('ses réponses sont coupées faute de place', 'its answers are cut for lack of room')
    : tr(`court essai : ${got.right} épreuves réussies sur ${got.of}${strained > 2 ? `, et ${strained} difficultés pendant l’étude` : ''}`, `short trial: ${got.right} of ${got.of} checks passed${strained > 2 ? `, and ${strained} difficulties during the study` : ''}`);
  return { ...base, level, why, trial: got };
}

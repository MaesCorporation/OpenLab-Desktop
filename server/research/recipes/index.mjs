// The recipes: one file for each kind of result. All of them use the same search and the same check. To add one, write its
// file in this folder: it is found by itself. Only the recipes that come with OpenLab hold code.
//
//   id           never changed: studies keep it
//   name, help   [French, English]; `gives`: what is handed over, in a few words
//   words        how a request names it (server/files/wanted.mjs), without accents: named, clear, maybe; `over`: the recipes it stands for when both are
//                named by the same words
//   ask          two questions at most, for the launch screen: { id, text: [fr, en], hint?: [fr, en] }
//   specialists  roles of the catalogue put in the team; the user can take them out
//   level        how far the search goes, unless the user chooses
//   outline      true: its parts are shown, and can be changed, before the launch
//   validate     true: the user validates the construction sheet before anything is built
//   plan(study, kit)  its parts and its steps: { sections, steps }, see build/build.mjs
//   build(ctx)   makes the files or the artifact, once the search and the check are done
//   checks       [(ctx) => string[]]  done by the code after `build`: what is wrong, in plain words. Said in the report.
//   limits       [French, English], always said to the user
//   facts        true: made from the facts of the study (facts.mjs), and never from its sources
//   file         [French, English]: the name of its Word and PDF, when it has words of its own beside its files
//   sheets       { clean(raw, question, lastSource, before), text(sheet, build) }: its own construction sheet, when it is not the one
//                of a prototype (build/sheet.mjs)
//   part(build)  true: made, but something in it is missing; shown as incomplete, with the reason
//   progress(build) => string[]  what it says of its own work while it is made and after, one short line each, from what it kept
//                with ctx.keep: files made, tests, errors corrected. Shown under its name on the screen of the study.
// Ticked at the launch (ticked.mjs): alone, it is the study itself and works from the sources; with others, a small study made
// from the facts. Its files are those of `ctx.give` and `ctx.data`, its page the one of `ctx.artifact`; an Error thrown by
// `build` is its failure, said in its own words. Its place among the ticks is in TICKS below.
// Made from a finished study, any of them but a report by parts works from the facts: `ctx.byFacts`.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { getServerLang } from '../../i18n.mjs';

/** The order of the screen; one that is not named here comes after. */
const ORDER = [
  'detailed-report',
  'comparison',
  'prototype-app',
  'application-complete',
  'site',
  'business-plan',
  'financial-model',
  'one-page',
  'slides',
  'requirements',
  'dashboard',
  'dataset',
  'project',
  'bibliography',
];
/** The results to tick at the launch, in the order of the screen; the usual report comes before them. The others are under them. */
const TICKS = [
  'comparison',
  'business-plan',
  'financial-model',
  'slides',
  'requirements',
  'prototype-app',
  'application-complete',
  'site',
  'dashboard',
  'dataset',
  'bibliography',
];
const place = (r) => (ORDER.includes(r.id) ? ORDER.indexOf(r.id) : ORDER.length);

/** Every file of the folder that is a recipe. Works inside app.asar too, as for the sources. */
export async function discover(dir = path.dirname(fileURLToPath(import.meta.url))) {
  const found = [];
  for (const file of fs.readdirSync(dir).sort()) {
    if (!/^[a-z0-9][a-z0-9-]*\.mjs$/.test(file) || file === 'index.mjs') continue;
    try {
      const { default: r } = await import(pathToFileURL(path.join(dir, file)).href);
      if (!r?.id || !Array.isArray(r.name) || typeof r.plan !== 'function' || !(r.outline || typeof r.build === 'function')) throw new Error('not a recipe');
      if (found.some((x) => x.id === r.id)) throw new Error(`« ${r.id} » twice`);
      found.push(r);
    } catch (err) {
      // One file that is wrong takes nothing from the others.
      console.warn(`[OpenLab] Recette ${file} ignorée :`, err.message);
    }
  }
  return found.sort((a, b) => place(a) - place(b));
}
export const RECIPES = await discover();

export const recipeOf = (id) => RECIPES.find((r) => r.id === id) || null;
/** One of two texts, in the language of OpenLab. */
export const said = (pair) => (Array.isArray(pair) ? pair[getServerLang() === 'en' ? 1 : 0] : '');
/** What the launch screen shows. */
export const recipesShown = (list = RECIPES) =>
  list.map((r) => ({
    id: r.id,
    name: said(r.name),
    help: said(r.help),
    gives: said(r.gives),
    ask: (r.ask || []).map((q) => ({ id: q.id, text: said(q.text), hint: said(q.hint) })),
    specialists: r.specialists || [],
    level: r.level || '',
    outline: Boolean(r.outline),
    validate: Boolean(r.validate),
    place: TICKS.indexOf(r.id) + 1,
    limits: said(r.limits),
    ...(r.suggests ? { suggests: r.suggests.map((x) => ({ role: x.role, why: said(x.why) })) } : {}),
  }));

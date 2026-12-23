// The recipes: one file for each kind of result. All of them use the same search and the same check. To add one, write its
// file and put it in this list. Only the recipes that come with OpenLab hold code.
//
//   id           never changed: studies keep it
//   name, help   [French, English]; `gives`: what is handed over, in a few words
//   words        how a request names it (server/files/wanted.mjs), without accents: named, clear, maybe
//   ask          two questions at most, for the launch screen: { id, text: [fr, en], hint?: [fr, en] }
//   specialists  roles of the catalogue put in the team; the user can take them out
//   level        how far the search goes, unless the user chooses
//   outline      true: its parts are shown, and can be changed, before the launch
//   validate     true: the user validates the construction sheet before anything is built
//   plan(study, kit)  its parts and its steps: { sections, steps }, see build/build.mjs
//   build(ctx)   makes the files or the artifact, once the search and the check are done
//   checks       [(ctx) => string[]]  done by the code after `build`: what is wrong, in plain words. Said in the report.
//   limits       [French, English], always said to the user
import { getServerLang } from '../../i18n.mjs';
import bibliography from './bibliography.mjs';
import comparison from './comparison.mjs';
import dashboard from './dashboard.mjs';
import dataset from './dataset.mjs';
import detailed from './detailed-report.mjs';
import onePage from './one-page.mjs';
import project from './project.mjs';
import prototype from './prototype-app.mjs';
import requirements from './requirements.mjs';
import slides from './slides.mjs';

/** In the order of the screen. */
export const RECIPES = [detailed, comparison, prototype, onePage, slides, requirements, dashboard, dataset, project, bibliography];

export const recipeOf = (id) => RECIPES.find((r) => r.id === id) || null;
/** One of two texts, in the language of OpenLab. */
export const said = (pair) => (Array.isArray(pair) ? pair[getServerLang() === 'en' ? 1 : 0] : '');
/** What the launch screen shows. */
export const recipesShown = () =>
  RECIPES.map((r) => ({
    id: r.id,
    name: said(r.name),
    help: said(r.help),
    gives: said(r.gives),
    ask: (r.ask || []).map((q) => ({ id: q.id, text: said(q.text), hint: said(q.hint) })),
    specialists: r.specialists || [],
    level: r.level || '',
    outline: Boolean(r.outline),
    validate: Boolean(r.validate),
    limits: said(r.limits),
  }));

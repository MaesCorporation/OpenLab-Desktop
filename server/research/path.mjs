// A project: a study, then what is made from it, one deliverable after the other. Each one starts from the facts that were
// checked, never from the whole text of the one before (facts.mjs), and only on a click. A fact that is corrected later marks
// the ones that say it (living.mjs): nothing is written again in silence.
import { tr } from '../i18n.mjs';
import { said } from './recipes/index.mjs';

export const STEPS = ['business-plan', 'slides', 'prototype-app', 'application-complete'];

/** Methods of Research (research.mjs). */
export const path = {
  _pathFrom(list) {
    return [...new Set(Array.isArray(list) ? list : [])].filter((id) => STEPS.includes(id)).sort((a, b) => STEPS.indexOf(a) - STEPS.indexOf(b));
  },

  /**
   * Where a project stands. `next`: the only step that can start now, once the one before is there.
   * @returns {{need:string, steps:{recipe:string, name:string, state:'waiting'|'running'|'sheet'|'done'|'part'|'failed', id:string, due:boolean}[], next:string}|null}
   */
  _path(s) {
    const home = this._row(this._home(s.id));
    if (!home?.use.path?.length) return null;
    const over = ['done', 'stopped'].includes(home.status);
    const steps = [
      { recipe: 'report', name: tr('Étude', 'Study'), state: over ? (home.artifact_id ? 'done' : 'part') : 'running', id: home.id, due: false },
      ...home.use.path.map((recipe) => {
        // The last one made, when it was made again.
        const made = this.sql.prepare("SELECT id FROM research WHERE from_id = ? AND json_extract(use_json, '$.recipe.id') = ? ORDER BY created_at DESC LIMIT 1").get(home.id, recipe);
        const x = made && this._row(made.id);
        const state = !x ? 'waiting' : x.awaiting === 'sheet' ? 'sheet' : !['done', 'stopped'].includes(x.status) ? 'running' : x.steps.some((y) => y.state === 'failed') ? (x.report.build?.app?.done ? 'part' : 'failed') : 'done';
        return { recipe, name: said(this._resultRecipe(recipe)?.name) || recipe, state, id: x?.id || '', due: Boolean(x?.report.living?.due) };
      }),
    ];
    const at = steps.findIndex((x) => x.state === 'waiting');
    const ready = at > 0 && ['done', 'part'].includes(steps[at - 1].state);
    return { need: home.question, steps, next: ready ? steps[at].recipe : '' };
  },
};

// "Test my models": which local model makes a good judge? Sixty pairs with their true answer (judge-pairs.json, in French and in
// English), asked by ten with the very words of a study (review.mjs), and marked by the code. Nothing leaves this computer:
// only a local model is examined. The user keeps the choice; no model is ever preferred by its name or its size.
import crypto from 'node:crypto';
import fs from 'node:fs';
import { plainFault } from '../ai/plain.mjs';
import { tr } from '../i18n.mjs';
import { fail, iso, text } from './common.mjs';
import { judged, task, verdictsIn } from './review.mjs';
import { figures, readings } from './text.mjs';

export const PAIRS = JSON.parse(fs.readFileSync(new URL('./judge-pairs.json', import.meta.url), 'utf8'));
const LOT = 10;
const KEY = 'researchJudge';

/** What the answers are worth. `said`: the verdict of each pair, by its place; nothing for one that could not be read. */
export function marked(pairs, said) {
  const out = { false_accepted: 0, refused: 0, unjudged: 0, right: 0, false_accepted_with_code: 0, falses: 0, trues: 0, wrong: [] };
  pairs.forEach((p, i) => {
    const v = said.get(i);
    const truth = p.truth === 'yes';
    out[truth ? 'trues' : 'falses']++;
    if (!v) return void out.unjudged++;
    const yes = v === 'yes';
    if (yes === truth) return void out.right++;
    out[truth ? 'refused' : 'false_accepted']++;
    out.wrong.push(p.id);
    if (truth) return;
    // The code has the last word on figures.
    const there = readings(p.passage);
    const lost = figures(p.sentence).filter((n) => !there.has(n));
    const c = judged(
      { text: p.sentence, cites: [1], read: [{ n: 1, text: p.passage }], verdict: 'unverified', ...(lost.length ? { why: 'figure', lost } : { why: 'words' }) },
      'yes'
    );
    if (c.verdict === 'confirmed') out.false_accepted_with_code++;
  });
  return out;
}

/** The questions, ten at a time. `ask(text)` gives the answer of the model; a lot without an answer is not judged. */
export async function examine(ask, pairs = PAIRS) {
  const said = new Map();
  for (let k = 0; k < pairs.length; k += LOT) {
    const lot = pairs.slice(k, k + LOT);
    const answer = await ask(task(lot.map((p) => ({ text: p.sentence, read: [{ n: 1, text: p.passage }] }))));
    for (const [n, v] of verdictsIn(answer, lot.length)) said.set(k + n - 1, v);
  }
  return marked(pairs, said);
}

/** Methods of Research. */
export const exam = {
  /** The judge of the next studies ('' : none) and what each model that was tested did. */
  judges() {
    const { model = '', results = {} } = this.store.getSetting(KEY, {}) || {};
    return { model, results };
  },

  chooseJudge({ model }) {
    const id = text(model, 300);
    const now = this.judges();
    if (id && !now.results[id]) throw fail(tr('Testez d’abord ce modèle.', 'Test this model first.'));
    this.store.setSetting(KEY, { ...now, model: id });
    return this.judges();
  },

  async examineJudge({ model }, signal) {
    const id = text(model, 300);
    if (!id) throw fail(tr('Choisissez un modèle.', 'Choose a model.'));
    if (!this.isLocal(id)) throw fail(tr('Ce test ne se fait qu’avec un modèle de cet ordinateur.', 'This test is only done with a model of this computer.'));
    const started = Date.now();
    let fault = '';
    let heard = 0;
    const mark = await examine(async (content) => {
      // The first lot failed: the others are not worth the wait.
      if (fault && !heard) return '';
      try {
        const out = await this._once({
          system: '',
          content,
          model: id,
          temperature: 0,
          maxTokens: 2000,
          reasoning: 'least',
          signal: AbortSignal.any([signal, AbortSignal.timeout(5 * 60_000)]),
        });
        if (out.text) heard++;
        return out.text;
      } catch (err) {
        if (signal.aborted) throw fail(tr('Test arrêté.', 'Test stopped.'), 499);
        fault = plainFault(err, { local: true }).text;
        return '';
      }
    }).finally(() => this.afterUsage());
    if (mark.unjudged === PAIRS.length) throw fail(fault || tr('Ce modèle n’a donné aucune réponse lisible.', 'This model gave no readable answer.'), 502);
    const { wrong: _w, right, false_accepted, refused, unjudged, falses, trues } = mark;
    const result = { at: iso(), right, false_accepted, refused, unjudged, falses, trues, ms: Date.now() - started };
    const now = this.judges();
    this.store.setSetting(KEY, { ...now, results: { ...now.results, [id]: result } });
    return this.judges();
  },
};

/** Routes under /api/research/judges. */
export async function judgeRoutes(research, { method, action, body }) {
  if (method === 'GET' && !action) return research.judges();
  if (method !== 'POST') return null;
  const p = (await body()) || {};
  if (!action) return research.chooseJudge(p);
  const key = `judge:${text(p.key, 60) || crypto.randomUUID()}`;
  if (action === 'stop') return (research.trying.get(key)?.abort(), { ok: true });
  if (action !== 'test') return null;
  const mine = new AbortController();
  research.trying.get(key)?.abort();
  research.trying.set(key, mine);
  try {
    return await research.examineJudge(p, mine.signal);
  } finally {
    if (research.trying.get(key) === mine) research.trying.delete(key);
  }
}

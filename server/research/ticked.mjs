// The results ticked at the launch. They come from one sentence, one search and one set of facts: the study does its work, hands
// its report over when it was ticked, then leads each other result, a small study of its own made from its facts (facts.mjs).
//
//   use.ticked   the ids that were ticked, in their order. Absent: a study of before, or launched without a choice.
//   use.quiet    no report was ticked: the study is only what the results are made from, and it hands nothing over itself
//   use.results  what is led, `{ id, answers }` each: one step `result` of the study for each of them
//   use.led      in a small study: the step that leads it. It is what tells a finished result from one that must be made.
// One result alone, without a report, is not led: the study builds it directly.
import crypto from 'node:crypto';
import { getServerLang, tr } from '../i18n.mjs';
import { fail, short, text } from './common.mjs';
import { answered } from './cover.mjs';
import { recipeOf, said } from './recipes/index.mjs';

/** The usual report, as a tick. */
export const REPORT = 'report';
/** What gives a report: it is the study itself, and there is one at most. */
const isReport = (c) => c.id === REPORT || Boolean(c.outline);
/** An online model makes a few results at once, no more. */
const AT_ONCE = 3;
/** A step that waits for its user: the others go on without it. */
export const HELD = Symbol('held');
const undone = (s) => s.steps.some((x) => ['skipped', 'failed'].includes(x.state));
const ended = (s) => ['done', 'stopped'].includes(s.status);
/** Made for good: it is never done again. */
const whole = (s) => s.status === 'done' && !undone(s);
/** Each thing asked of a result, and those that a check did not prove. null: nothing here that the code can count. */
export function linesOf(s, app = null) {
  const rows = [];
  const add = (what, ok) => rows.push({ what: short(what, 160), ok: Boolean(ok) });
  if (app) {
    // Its real cases, its proof from outside, and what it says is missing: only what the code played.
    for (const x of [...(app.real || []), ...(app.proof?.steps || [])]) add(x.said, x.ok);
    for (const x of app.missing || []) add(x, false);
  } else {
    for (const a of s.report.coverage?.asks || []) add(a.q, answered(a));
    const checks = (s.report.checks || []).filter((c) => c.cites?.length);
    for (const c of checks) add(c.text, c.verdict === 'confirmed');
  }
  // What the code found wrong in a file it opened again, or in the recipe.
  for (const x of new Set([...(s.report.build?.faults || []), ...(app ? [] : s.report.build?.wrong || [])])) add(x, false);
  return rows.length ? { done: rows.filter((r) => r.ok).length, total: rows.length, left: rows.filter((r) => !r.ok).map((r) => r.what).slice(0, 12) } : null;
}
const upper = (t) => t.replace(/^\p{Ll}/u, (c) => c.toUpperCase());

/** The parts written before a result only feed its facts; those written after it only told the study. */
function quietPlan({ sections, steps }) {
  const last = steps.findLastIndex((x) => x.kind === 'build');
  const feeds = (x) => ['facts', 'brief'].includes(x.section) || x.section.startsWith('by-');
  const left = steps.filter((x, i) => x.kind !== 'section' || x.part || ((last < 0 || i < last) && feeds(x)));
  const inner = new Set(left.filter((x) => x.kind === 'section' && !x.part).map((x) => x.section));
  return {
    steps: left,
    sections: sections.filter((x) => x.code || left.some((y) => y.section === x.key)).map((x) => (inner.has(x.key) ? { ...x, inner: true } : x)),
  };
}

/** Methods of Research (research.mjs). */
export const ticked = {
  // --- Before the launch ---

  /** What the client ticked, cleaned. null: nothing was said, as before. */
  _ticksFrom(p) {
    const { use = {} } = p;
    // Run again: the same results as the first time.
    const again = use.ticked?.map((id) => (use.recipe?.id === id ? use.recipe : use.results?.find((r) => r.id === id) || { id }));
    const given = p.results ?? again;
    if (!Array.isArray(given)) return null;
    const list = given
      .slice(0, 20)
      .map((x) => (x?.id === REPORT ? { id: REPORT } : this._recipeFrom(x)))
      .filter((x, i, all) => x && all.findIndex((y) => y?.id === x.id) === i);
    if (!list.length) throw fail(tr('Cochez au moins un résultat.', 'Tick at least one result.'));
    const reports = list.filter(isReport);
    if (reports.length > 1) throw fail(tr('Un seul rapport à la fois : choisissez sa forme.', 'One single report at a time: choose its form.'));
    const others = list.filter((x) => !isReport(x));
    const alone = !reports.length && others.length === 1;
    return {
      recipe: alone ? others[0] : reports[0]?.id === REPORT ? null : reports[0] || null,
      use: {
        ticked: list.map((x) => x.id),
        ...(reports.length ? {} : { quiet: true }),
        // What supposes something comes first: the others then say the same.
        ...(others.length && !alone
          ? { results: [...others].sort((a, b) => Number(Boolean(recipeOf(b.id)?.facts)) - Number(Boolean(recipeOf(a.id)?.facts))) }
          : {}),
      },
    };
  },

  /** The plan of a study with its results: what feeds them, the report handed over, then each of them. */
  _withTicks(s, plan) {
    const { sections, steps } = s.use.quiet ? quietPlan(plan) : plan;
    if (!s.use.results) return { sections, steps };
    const step = (kind, more) => ({ id: crypto.randomBytes(4).toString('hex'), kind, member: 'openlab', state: 'waiting', ...more });
    return {
      sections,
      steps: [
        ...steps,
        step('proof', { all: true }),
        ...(s.use.quiet ? [] : [step('hand')]),
        ...s.use.results.map((r) => step('result', { result: r.id, title: said(recipeOf(r.id).name) })),
      ],
    };
  },

  // --- Who leads whom ---

  /** The small study of a step; undefined: not begun, or deleted by the user. */
  _madeBy(id, step) {
    const r = this.sql.prepare("SELECT id FROM research WHERE from_id = ? AND json_extract(use_json, '$.led') = ?").get(id, step.id);
    return r && this._row(r.id);
  },
  /** The study that leads this result; '' for any other study, or once it was deleted. */
  _leader(id) {
    const s = this._row(id);
    return s.use.led ? (this._home(id) === id ? '' : s.from_id) : '';
  },
  /** Whose money and whose time: a result that is led spends those of the launch. */
  _purse(id) {
    return this._leader(id) || id;
  },
  /** From the screen of a result, going on or pausing is said to the study that leads it, while it has it in hand. */
  _inHand(id, action) {
    const home = this._leader(id);
    if (!home) return id;
    const h = this._row(home);
    const mine = h.steps.find((x) => x.id === this._row(id).use.led);
    if (!mine || mine.state === 'done') return id;
    return (action === 'pause' ? this.running.has(home) : h.status === 'paused') ? home : id;
  },

  // --- Making them ---

  /** Can these be made side by side? Online, without a budget to keep, and only what supposes nothing for the others. */
  _together(s, next) {
    const lead = s.team.find((m) => m.key === 'writer') || s.team[0];
    const free = (x) => x.kind === 'result' && !recipeOf(x.result)?.facts;
    if (!free(next[0]) || s.cap_usd > 0 || this.isLocal(this._model(s, lead))) return [next[0]];
    return next.slice(0, next.findIndex((x) => !free(x)) >>> 0).slice(0, AT_ONCE);
  },

  /** One result: its small study is made, or taken up where it was, and followed to its end. */
  async _result(id, step, signal) {
    const s = this._row(id);
    let made = this._madeBy(id, step);
    if (!made) {
      const asked = this.events(id)
        .filter((e) => e.kind === 'user' && e.author === 'user')
        .map((e) => e.body)
        .join('\n');
      made = this._row(
        await this._newResult(
          id,
          s.use.results.find((r) => r.id === step.result),
          { led: step.id, ...(asked ? { asked: text(asked, 2000) } : {}) }
        )
      );
    }
    if (whole(made)) return undefined;
    if (made.awaiting === 'sheet' && !made.report.build?.validated) return HELD;
    if (step.model) this._set(made.id, { team_json: JSON.stringify(made.team.map((m) => ({ ...m, model: step.model }))) });
    if (!this.running.has(made.id)) {
      if (ended(made)) this.goOn(made.id, { usd: 0 });
      else this.start(made.id);
    }
    const live = this.running.get(made.id);
    const halt = () => live.controller.abort(['stop', 'close'].includes(signal.reason) ? signal.reason : 'pause');
    signal.addEventListener('abort', halt, { once: true });
    if (signal.aborted) halt();
    await live.done;
    signal.removeEventListener('abort', halt);
    signal.throwIfAborted();
    made = this._row(made.id);
    if (whole(made)) return undefined;
    if (made.awaiting === 'sheet') return HELD;
    throw new Error(made.steps.find((x) => x.state === 'failed')?.error || made.note || tr('Arrêté par vous avant sa fin.', 'Stopped by you before its end.'));
  },
  /** Said once, and the others go on. */
  _resultFailed(id, step, why) {
    const reason = upper(/[.!?…]$/.test(why) ? why : `${why}.`);
    this._step(id, step.id, { state: 'failed', error: reason });
    this._event(id, 'error', {
      author: 'openlab',
      body: tr(
        `${step.title} : échec. ${reason} Les résultats déjà faits sont gardés, et « Continuer ce qui manque » reprend seulement celui-ci.`,
        `${step.title}: failed. ${reason} The results already made are kept, and “Continue what is missing” takes up only this one.`
      ),
    });
  },
  /** The report is ready: it is given now, without waiting for the other results. */
  async _hand(id, _step, signal) {
    await this._deliver(id, signal, false);
    signal.throwIfAborted();
    this._publish(id);
    this._event(id, 'file', {
      author: 'openlab',
      body: tr(
        'Le rapport est prêt. Les autres résultats suivent, avec les mêmes faits.',
        'The report is ready. The other results follow, with the same facts.'
      ),
      data: { files: this._files(id) },
    });
  },
  /** The report as it was handed over: the same one is not given twice. */
  _handed(id) {
    const s = this._row(id);
    return Boolean(s.use.results) && Boolean(s.artifact_id) && s.report.handed === this._markOfReport(s);
  },
  _markOfReport(s) {
    return crypto.createHash('sha256').update(this.markdown(s)).digest('hex').slice(0, 16);
  },

  /** A result finished from its own screen, while its study was at rest: the study knows it. */
  _toldHome(id) {
    const home = this._leader(id);
    if (!home || this.running.has(home) || !whole(this._row(id))) return;
    this._step(home, this._row(id).use.led, { state: 'done', error: '' });
  },
  /** The sheet of a result was agreed: its study takes it up. */
  _sheetAgreed(id, words) {
    const home = this._leader(id);
    const h = home && this._row(home);
    if (!h || ended(h)) return this.start(id, words);
    this._step(home, this._row(id).use.led, { held: false });
    if (!this.running.has(home)) this.start(home, words);
    return undefined;
  },

  // --- While they are made, and after ---

  /** The report of a study with its results is read again and handed over by its own steps: they follow what is written again. */
  _afterRewrite(s, steps) {
    if (!s.use.results || !steps.some((x) => x.kind === 'section' && x.state === 'waiting')) return steps;
    return steps.map((x) => ((x.kind === 'proof' && x.all) || x.kind === 'hand' ? { ...x, state: 'waiting' } : x));
  },

  /** Is the work of the study itself over, and only its results left? An instruction then goes to them, not to the report. */
  _onlyResults(s) {
    return Boolean(s.use.results) && s.steps.length > 0 && !s.steps.some((x) => x.kind !== 'result' && ['waiting', 'running'].includes(x.state));
  },
  _saidToResults(id) {
    const s = this._row(id);
    const left = s.steps.filter((x) => x.kind === 'result' && ['waiting', 'skipped', 'failed'].includes(x.state) && !this._madeBy(id, x)).map((x) => x.title);
    this._event(id, 'status', {
      author: 'orchestrator',
      body: left.length
        ? tr(`Votre consigne vaut pour ce qui n’est pas commencé : ${left.join(', ')}.`, `Your instruction holds for what is not begun: ${left.join(', ')}.`)
        : tr(
            'Tous les résultats sont déjà commencés : votre consigne ne les change pas. Ouvrez-en un pour le refaire.',
            'All the results are already begun: your instruction does not change them. Open one to make it again.'
          ),
    });
  },

  /** Each result that was ticked, where it stands and what it gave: the same for the screen and for the last message. */
  outcomes(id) {
    const s = this._row(id);
    if (!s.use.ticked) return null;
    const halted = !this.running.has(id) && !ended(s);
    const page = (x) => {
      const art = x.report.build?.artifact_id && this.store.getArtifact(x.report.build.artifact_id);
      return art ? { title: art.title } : null;
    };
    const stateOf = (x) => {
      if (this.running.has(x.id) && x.status === 'running') return 'running';
      if (x.awaiting === 'sheet' && !x.report.build?.validated) return 'sheet';
      if (ended(x)) return whole(x) ? 'done' : x.steps.some((y) => y.state === 'failed') ? 'failed' : 'left';
      return x.steps.length ? 'paused' : 'waiting';
    };
    const later = s.note || tr('L’étude s’est arrêtée avant.', 'The study ended before.');
    return s.use.ticked.map((key) => {
      const recipe = key === REPORT ? null : key === s.use.recipe?.id ? this._recipe(s) : recipeOf(key);
      const step = s.steps.find((x) => x.kind === 'result' && x.result === key);
      const own = s.steps.filter((x) => x.kind !== 'result');
      const made = step ? this._madeBy(id, step) : s;
      let state = made ? stateOf(made) : 'waiting';
      if (step) {
        if (step.state === 'done') state = 'done';
        else if (step.state === 'failed') state = 'failed';
        else if (step.state === 'skipped') state = 'left';
        else if (state !== 'sheet') state = step.state === 'running' && this.running.has(id) ? 'running' : made && halted ? 'paused' : 'waiting';
      } else if (s.use.results && state !== 'sheet') {
        // The report of a study that then makes other results.
        const hand = own.find((x) => x.kind === 'hand');
        state =
          hand?.state === 'done'
            ? own.some((x) => ['skipped', 'failed'].includes(x.state))
              ? 'part'
              : 'done'
            : ended(s)
              ? s.artifact_id
                ? 'part'
                : 'left'
              : halted
                ? 'paused'
                : 'running';
      } else if (!s.use.quiet && ['failed', 'left'].includes(state) && s.artifact_id) state = 'part';
      // Made, with something missing that it names itself.
      const partly = state === 'failed' && made?.report.build && recipe?.part?.(made.report.build);
      if (partly) state = 'part';
      const over = step ? ['done', 'failed', 'left'].includes(state) : true;
      const files = made && (step || !s.use.quiet || made.report.build) ? this._files(made.id).filter((f) => !f.draft) : [];
      return {
        id: key,
        ...this._verdict(made, state, key === REPORT),
        name: recipe ? said(recipe.name) : tr('Rapport complet', 'Full report'),
        state,
        why:
          state === 'failed'
            ? upper(step?.error || made?.steps.find((x) => x.state === 'failed')?.error || '')
            : state === 'left'
              ? later
              : partly
                ? upper(step?.error || made.steps.find((x) => x.state === 'failed')?.error || '')
              : state === 'part'
                ? tr('Des étapes n’ont pas été faites : le rapport le dit.', 'Some steps were not done: the report says so.')
                : '',
        // What a recipe says of its own work: files made, tests, errors corrected.
        progress: (made?.report.build && recipe?.progress?.(made.report.build)) || [],
        doing: !over && made ? made.steps.find((x) => x.state === 'running')?.kind || '' : '',
        files,
        page: made && made.report.build ? page(made) : null,
        application: made ? this._application(made) : null,
        study: made?.id || '',
        due: Boolean(made?.report.living?.due),
      };
    });
  },
  /**
   * What the code can say of a result: `verified`, `partial`, `unproved` or `blocked`, and '' while it is not over. Counted on everything
   * that was asked at the start: a line that was dropped still counts, and is named. No model has a word in it.
   * @returns {{verdict:string, lines:{done:number, total:number, left:string[]}|null}}
   */
  _verdict(made, state, report) {
    if (!['done', 'part', 'failed', 'left'].includes(state)) return { verdict: '', lines: null };
    const lines = made && linesOf(made, report ? null : made.report.build?.app);
    if (state === 'left' || (state === 'failed' && !made?.artifact_id && !made?.report.build)) return { verdict: 'blocked', lines };
    // Made, and nothing in it that the code can count: said as it is.
    if (state === 'done' && !lines) return { verdict: 'unproved', lines };
    return { verdict: state === 'done' && lines.done === lines.total ? 'verified' : 'partial', lines };
  },
  /** The last message of a study with its results: what is made, and what is not, by name. */
  _toldResults(id) {
    const list = this.outcomes(id);
    const good = list.filter((o) => ['done', 'part'].includes(o.state));
    const line = (o) =>
      `- **${o.name}**${tr(' :', ':')} ${
        good.includes(o)
          ? [...o.files.map((f) => f.name), o.page && (getServerLang() === 'en' ? `page “${o.page.title}”` : `page « ${o.page.title} »`), o.why]
              .filter(Boolean)
              .join(', ') || tr('fait', 'made')
          : `${o.state === 'failed' ? tr('échec.', 'failed.') : tr('pas fait.', 'not made.')} ${o.why}`
      }`;
    return [
      tr(
        `${good.length} résultat${list.length > 1 ? 's' : ''} sur ${list.length}, avec les mêmes chiffres.`,
        `${good.length} of ${list.length} results, with the same figures.`
      ),
      list.map(line).join('\n'),
      good.length < list.length &&
        tr('« Continuer ce qui manque » reprend seulement ce qui n’est pas fait.', '“Continue what is missing” takes up only what is not made.'),
    ]
      .filter(Boolean)
      .join('\n\n');
  },
  /** Every file of a study and of the results it led. */
  _allFiles(id) {
    const s = this._row(id);
    if (!s.use.results) return this._files(id);
    return this.outcomes(id).flatMap((o) => o.files);
  },
  /** What a call of a study reads and writes, from those that were made here. null: too few of them to say. */
  usualCall() {
    const r = this.sql
      .prepare(
        `SELECT COUNT(*) AS n, AVG(tokens_in + tokens_cache_read + tokens_cache_write) AS read, AVG(tokens_out) AS wrote
         FROM (SELECT * FROM usage_logs WHERE message_id LIKE 'study:%' ORDER BY created_at DESC LIMIT 300)`
      )
      .get();
    return r.n >= 20 ? { read: Math.round(r.read), wrote: Math.round(r.wrote) } : null;
  },
  /** What was really timed for each kind of result, with each model, in seconds: nothing is guessed. */
  timed() {
    const by = {};
    for (const r of this.sql
      .prepare(
        `SELECT json_extract(use_json, '$.recipe.id') AS recipe, elapsed_ms, team_json FROM research
         WHERE from_id != '' AND status = 'done' AND elapsed_ms > 0 AND steps_json NOT LIKE '%"state":"skipped"%' AND steps_json NOT LIKE '%"state":"failed"%'
         ORDER BY created_at DESC LIMIT 60`
      )
      .all()) {
      const model = this._model(null, JSON.parse(r.team_json)[0]);
      if (r.recipe && model) (by[`${r.recipe}|${model}`] ??= []).push(r.elapsed_ms);
    }
    return Object.fromEntries(Object.entries(by).map(([k, l]) => [k, Math.round(l.reduce((a, b) => a + b, 0) / l.length / 1000)]));
  },
};

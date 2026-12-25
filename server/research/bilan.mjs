// One page at the end of every piece of work, the same everywhere: what is done, what is missing, what is not proved, what it
// cost. The code fills it in from the cases, the checks and the usage log: no model is asked, no sentence is invented.
import { tr } from '../i18n.mjs';
import { gapsOf } from './build/application/real.mjs';
import { answered } from './cover.mjs';
import { BASE } from './roles.mjs';
import { citations } from './text.mjs';

const many = (n, one, more) => `${n} ${n > 1 ? more : one}`;
const clock = (ms) => {
  const min = Math.floor(ms / 60_000);
  return min >= 60 ? `${Math.floor(min / 60)} h ${String(min % 60).padStart(2, '0')}` : min ? `${min} min` : `${Math.round(ms / 1000)} s`;
};
const thousands = (n) => String(Math.round(n || 0)).replace(/\B(?=(\d{3})+(?!\d))/g, tr(' ', ','));

/** Methods of Research (research.mjs). */
export const bilan = {
  /** Each part of the work: who, for which step, with which model. In the order of what it read and wrote. */
  _spending(s) {
    const led = s.use.results ? this.sql.prepare("SELECT id FROM research WHERE from_id = ? AND json_extract(use_json, '$.led') IS NOT NULL").all(s.id) : [];
    const ids = [s, ...led].map((x) => `study:${x.id}`);
    return this.sql
      .prepare(
        `SELECT study_part AS part, model, COUNT(*) AS calls, SUM(tokens_in + tokens_cache_read + tokens_cache_write) AS read, SUM(tokens_cache_read) AS cached,
           SUM(tokens_out) AS wrote, SUM(tokens_reasoning) AS thought, SUM(latency_ms) AS ms, MAX(is_estimated) AS estimated
         FROM usage_logs WHERE created_at >= ? AND message_id IN (${ids.map(() => '?').join(', ')}) GROUP BY study_part, model ORDER BY read + wrote DESC`
      )
      .all(s.created_at, ...ids)
      .map(({ part, estimated, ...x }) => {
        const [who, step] = String(part || '').split('|');
        return { who: who || tr('Non détaillé', 'Not detailed'), step: step || '', ...x, estimated: Boolean(estimated) };
      });
  },

  /** What each specialist really brought, counted. */
  _brought(s, sources) {
    const body = (s.report.sections || []).map((x) => x.body || '').join('\n');
    const cited = new Set(citations(body));
    return s.team
      .filter((m) => !BASE.includes(m.key))
      .map((m) => {
        const t = s.report.trades?.[m.key] || {};
        const found = (t.sums || []).filter((x) => !x.ok).length + (t.refs || []).filter((x) => x.state === 'absent' || x.status === 'repealed').length;
        const fixed = t.fixed?.now ? t.fixed.now.filter((x, i) => x !== t.fixed.was[i]).length : 0;
        return { name: m.name, sources: sources.filter((x) => x.found_by === m.key && cited.has(x.n)).length, found, fixed };
      });
  },

  /** @returns {{done:string[], missing:string[], unproved:string[], cost:string[], text:string}|null} null: not finished yet */
  _bilan(s, measure) {
    if (!['done', 'stopped'].includes(s.status)) return null;
    const done = [];
    const missing = [];
    const unproved = [];
    const { app, sheet } = s.report.build || {};
    const sources = this.sources(s.id);
    if (app?.done) {
      done.push(tr(`Application « ${sheet.name} », version ${app.version}`, `Application “${sheet.name}”, version ${app.version}`));
      const ok = (app.real || []).filter((x) => x.ok).length;
      if (app.real?.length) done.push(tr(`${ok} cas réels sur ${app.real.length} se passent comme prévu`, `${ok} of ${app.real.length} real cases go as expected`));
      if (app.tests) done.push(many(app.tests.passed, tr('test automatique réussi', 'automatic test passed'), tr('tests automatiques réussis', 'automatic tests passed')));
      const gaps = gapsOf(sheet, app.real);
      for (const g of gaps) missing.push(`${g.refused ? tr('Devrait refuser', 'Should refuse') : tr('Devrait accepter', 'Should accept')}${tr(' : ', ': ')}${g.said}`);
      missing.push(...(app.missing || []).filter((m) => !gaps.some((g) => m.includes(g.said))));
      for (const c of (sheet.real || []).filter((x) => x.meant)) unproved.push(tr(`Accepté par vous malgré un écart : ${c.said}`, `Accepted by you despite a gap: ${c.said}`));
      if (app.proof?.untried?.length) unproved.push(tr(`Pas essayé de l’extérieur : ${app.proof.untried.join(', ')}`, `Not tried from outside: ${app.proof.untried.join(', ')}`));
      unproved.push(tr('Aucune vraie personne ne s’en est encore servie, à part vous.', 'No real person has used it yet, except you.'));
    }
    const outcomes = this.outcomes(s.id) || [];
    for (const x of outcomes.filter((y) => y.id !== 'application-complete')) {
      if (['done', 'part'].includes(x.state)) done.push(x.name);
      else missing.push(`${x.name}${x.why ? `${tr(' : ', ': ')}${x.why}` : ''}`);
    }
    if (!outcomes.length && !app && s.artifact_id) done.push(tr('Rapport', 'Report'));
    // What nobody said, and that it had to take for granted.
    for (const x of (s.use.precise || []).filter((y) => y.assumed)) unproved.push(tr(`Supposé, faute de réponse : ${x.q} ${x.a}`, `Supposed, without an answer: ${x.q} ${x.a}`));
    for (const x of sheet?.assumed || []) unproved.push(tr(`Supposé : ${x.what}`, `Supposed: ${x.what}`));
    const checks = s.report.checks || [];
    const good = checks.filter((c) => ['confirmed', 'found'].includes(c.verdict)).length;
    if (checks.length) done.push(tr(`${good} phrases sur ${checks.length} retrouvées dans leur source`, `${good} of ${checks.length} sentences found in their source`));
    if (!app && sources.length) done.push(tr(`${sources.filter((x) => x.was_read).length} sources lues`, `${sources.filter((x) => x.was_read).length} sources read`));
    for (const a of (app ? [] : s.report.coverage?.asks || []).filter((x) => !answered(x))) missing.push(tr(`Sans réponse sûre : ${a.q}`, `Without a sure answer: ${a.q}`));
    for (const x of s.steps.filter((y) => ['failed', 'skipped'].includes(y.state) && !(app && y.kind === 'build')))
      missing.push(`${tr('Étape non faite', 'Step not done')}${tr(' : ', ': ')}${x.title || s.team.find((m) => m.key === x.member)?.name || x.kind}`);
    // Each sentence that its source does not say, with where to look; what the source says otherwise comes first.
    const rank = (c) => (c.verdict === 'contradicted' ? 0 : c.cites.length ? 1 : 2);
    const lost = checks.filter((c) => ['contradicted', 'unverified'].includes(c.verdict)).sort((a, b) => rank(a) - rank(b));
    const why = (c) =>
      c.verdict === 'contradicted'
        ? tr('Contredite par sa source', 'Contradicted by its source')
        : c.cites.length
          ? tr('Non retrouvée dans sa source', 'Not found in its source')
          : tr('Sans source', 'Without a source');
    if (lost.length) unproved.unshift(tr(`${many(lost.length, 'phrase', 'phrases')} sur ${checks.length} à vérifier avant de s’en servir`, `${lost.length} of ${checks.length} ${lost.length > 1 ? 'sentences' : 'sentence'} to check before using them`));
    for (const c of lost.slice(0, 8)) unproved.push(`${why(c)}${tr(' : ', ': ')}${tr(`« ${c.text.slice(0, 220)} »`, `“${c.text.slice(0, 220)}”`)}${c.cites.map((n) => ` [S${n}]`).join('')}`);
    if (lost.length > 8) unproved.push(tr(`et ${lost.length - 8} autres, signalées dans le document`, `and ${lost.length - 8} others, told in the document`));
    if ((s.report.beginner || app?.beginner?.remarks)?.length) unproved.push(tr('Facile à comprendre : seul un modèle l’a relu en débutant, pas une personne.', 'Easy to understand: only a model read it as a beginner, not a person.'));
    const spending = this._spending(s);
    const names = [...new Set(spending.map((x) => x.model))];
    const cost = measure
      ? [
          `${tr('Durée', 'Time')}${tr(' : ', ': ')}${clock(measure.ms)}`,
          `Tokens${tr(' : ', ': ')}${measure.estimated ? tr('environ ', 'about ') : ''}${thousands(measure.tokens_in)} ${tr('lus', 'read')}, ${thousands(measure.tokens_out)} ${tr('écrits', 'written')}`,
          `${names.length > 1 ? tr('Modèles', 'Models') : tr('Modèle', 'Model')}${tr(' : ', ': ')}${names.join(', ')}`,
        ]
      : [];
    const brought = this._brought(s, sources);
    for (const b of brought)
      cost.push(
        `${b.name}${tr(' : ', ': ')}${many(b.sources, tr('source utilisée', 'source used'), tr('sources utilisées', 'sources used'))}, ${many(b.found, tr('erreur trouvée', 'mistake found'), tr('erreurs trouvées', 'mistakes found'))}, ${many(b.fixed, tr('corrigée', 'corrected'), tr('corrigées', 'corrected'))}`
      );
    const uniq = (l) => [...new Set(l.map((x) => x.trim()).filter(Boolean))];
    const page = { done: uniq(done), missing: uniq(missing), unproved: uniq(unproved), cost: uniq(cost) };
    const part = (title, l, none) => `## ${title}\n\n${l.length ? l.map((x) => `- ${x}`).join('\n') : none}`;
    const none = tr('Rien.', 'Nothing.');
    return {
      ...page,
      text: [
        `# ${tr('Bilan', 'Summary')}${tr(' : ', ': ')}${s.title}`,
        part(tr('Ce qui est fait', 'What is done'), page.done, none),
        part(tr('Ce qui manque', 'What is missing'), page.missing, none),
        part(tr('Ce qui n’est pas prouvé', 'What is not proved'), page.unproved, none),
        part(tr('Ce que ça a coûté', 'What it cost'), page.cost, tr('Non mesuré.', 'Not measured.')),
      ].join('\n\n'),
    };
  },
};

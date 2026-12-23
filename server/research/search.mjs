// The search of a study: OpenLab searches and opens the pages itself, then a member says what they hold.
import { tr } from '../i18n.mjs';
import { redactText } from '../proactive/policy.mjs';
import { iso, LEVELS } from './common.mjs';

/** « [S1] », « [S2, S3] », « (S4) »: numbers of the file, which mean nothing outside of it. */
const uncited = (q) =>
  q.replace(/\[\s*(?:S\s*)?\d+(?:\s*[,;–-]\s*(?:S\s*)?\d+)*\s*\]|\(\s*S\d+(?:\s*[,;]\s*S\d+)*\s*\)/gi, ' ').replace(/\s+([.,;:?!])/g, '$1');
/** What each base gives for one question: a small model reads few sources. */
const EACH = { quick: 2, balanced: 2, deep: 3 };

/** Methods of Research (research.mjs). */
export const search = {
  /** Searches run by OpenLab. The model only suggests the words. */
  async _find(id, member, subject, count, signal) {
    const s = this._row(id);
    const found = [];
    if (s.use.project && s.project_id)
      for (const h of await this.rag.queryProject(s.project_id, subject.slice(0, 1000), 4))
        found.push(this._source(id, { kind: 'document', title: h.filename, content: h.content }, member.key));
    const bases = this.bases.choose({ question: `${subject}\n${s.question}`, prefer: member.sources, among: s.use.bases || [], web: s.use.web });
    const several = bases.some((b) => b !== 'web');
    if (bases.length) {
      let queries = [];
      if (member.key !== 'openlab')
        try {
          const out = await this._ask(
            id,
            member,
            tr(
              `Écris ${count} recherches web courtes (3 à 7 mots chacune) pour : ${subject}\nUne par ligne, rien d’autre.`,
              `Write ${count} short web searches (3 to 7 words each) for: ${subject}\nOne per line, nothing else.`
            ),
            signal,
            { sources: false, notes: false, maxTokens: 1500 }
          );
          queries = out
            .split('\n')
            .map((l) => l.replace(/^[\s\-*•\d.)"«]+|["»\s]+$/g, '').trim())
            .filter((l) => l.length > 5 && l.length < 120 && !l.startsWith('@'));
        } catch (err) {
          if (signal.aborted) throw err;
        }
      const done = new Set(
        this.events(id)
          .filter((e) => e.kind === 'search')
          .flatMap((e) => e.data.queries || [])
      );
      const fresh = (list) => [...new Set(list.map((q) => uncited(q).replace(/\s+/g, ' ').trim().slice(0, 200)))].filter((q) => !done.has(q.toLowerCase()));
      // The same searches again would teach nothing: what was asked is searched as it is.
      queries = fresh(queries).slice(0, count);
      if (!queries.length) queries = fresh([subject]);
      const errors = [];
      let results = 0;
      const each = member.key !== 'openlab' && this.isLocal(this._model(s, member)) ? 1 : EACH[s.level];
      // Each base goes at its own pace: one that is slow or down holds back none of the others.
      const asked = await Promise.all(
        bases.map(async (base) => {
          const all = [];
          let error = '';
          for (const q of base === 'web' ? queries : queries.slice(0, s.level === 'quick' ? 1 : 2)) {
            signal.throwIfAborted();
            const r = await this.bases.search(base, q, { signal, limit: base === 'web' ? 5 : each, about: s.question, web: this.search });
            if (r.costUsd) this.sql.prepare('UPDATE research SET spent_usd = spent_usd + ? WHERE id = ?').run(r.costUsd, id);
            all.push(...r.results.map((x, rank) => ({ ...x, rank })));
            error ||= r.error;
          }
          return { base, all, error };
        })
      );
      // The best of each base last: that is what a member with little room is given to read.
      const got = asked.flatMap((a) => a.all);
      if (several) got.sort((a, b) => b.rank - a.rank);
      for (const { snippet, content, ...x } of got) {
        const clean = (t) => redactText(t, this.secrets());
        found.push({
          ...this._source(id, { ...x, kind: x.url ? 'web' : 'document', snippet: clean(snippet), content: clean(content) }, member.key),
          ...x,
          has: Boolean(content),
        });
      }
      results = got.length;
      errors.push(...asked.filter((a) => a.base === 'web' && a.error).map((a) => a.error));
      if (queries.length)
        this._event(id, 'search', {
          author: member.key,
          body: queries.join('\n'),
          data: {
            queries: queries.map((q) => q.toLowerCase()),
            results,
            error: errors[0] || '',
            // Where the question went, and what each one answered.
            ...(several ? { bases: asked.map((a) => ({ id: a.base, name: this.bases.nameOf(a.base), results: a.all.length, error: a.error })) } : {}),
          },
        });
    }
    const fresh = found.filter((f) => f.isNew);
    const budget =
      LEVELS[s.level].pages -
      this.sql.prepare("SELECT COUNT(*) AS n FROM research_sources WHERE study_id = ? AND kind = 'web' AND content != '' AND extent IN ('', 'read')").get(id).n;
    // First the pages of which nothing is known but an extract, then the whole text of what a base only summed up.
    const order = (f) => (f.has ? 2 : (f.base || 'web') === 'web' ? 0 : 1) * 10 + (several ? f.rank || 0 : 0);
    const open = fresh.filter((f) => f.url && !f.full && (!f.has || f.read)).sort((a, b) => order(a) - order(b));
    const pages = open.slice(0, Math.max(member.key === 'researcher' || member.key === 'openlab' ? 2 : 1, Math.min(budget, count + 1)));
    const read = await Promise.allSettled(pages.map(async (f) => ({ n: f.n, had: f.has, ...(await this.read(f.read || f.url, { signal })) })));
    signal.throwIfAborted();
    for (const r of read)
      if (r.status === 'fulfilled' && r.value.text.length > (r.value.had ? 2000 : 200))
        this.sql
          .prepare("UPDATE research_sources SET content = ?, extent = 'read', read_at = ? WHERE study_id = ? AND n = ?")
          .run(redactText(r.value.text, this.secrets()).slice(0, 60_000), iso(), id, r.value.n);
    if (fresh.length) this._event(id, 'source', { author: member.key, body: '', data: { sources: fresh.map((f) => f.n) } });
    return found.length;
  },

  async _search(id, step, signal) {
    const s = this._row(id);
    const who = this._memberOf(id, step);
    const n = await this._find(id, who, step.ask || s.question, LEVELS[s.level].queries, signal);
    if (who.key === 'openlab') return;
    const none = !n && !this.sources(id).length;
    const body = await this._ask(
      id,
      who,
      `${step.ask ? `${step.ask}\n\n` : ''}${none ? tr('Aucune source n’a été trouvée. Dis-le, et dis ce qu’il faudrait chercher. N’affirme aucun chiffre.', 'No source was found. Say so, and say what should be searched. State no figure.') : tr('Résume en cinq à huit points ce que disent les sources sur le sujet, avec les chiffres et leurs numéros de source. Termine par ce que tu n’as pas trouvé.', 'Sum up in five to eight points what the sources say about the subject, with the figures and their source numbers. End with what you did not find.')}`,
      signal
    );
    this._note(id, who, body, 'note', { canAsk: false });
  },

  async _work(id, step, signal) {
    const s = this._row(id);
    const who = this._memberOf(id, step);
    if (who.key !== 'analyst') await this._find(id, who, `${who.name} : ${step.ask || s.question}`, LEVELS[s.level].expertQueries, signal);
    const others = s.team.filter((m) => !['writer', 'checker', who.key].includes(m.key));
    const ask =
      others[0] &&
      tr(
        `Si une information précise te manque, demande-la à la bonne personne sur une ligne à part : @${others[0].name} : ta demande.`,
        `If a precise piece of information is missing, ask the right person on a separate line: @${others[0].name}: your request.`
      );
    const files = tr(
      'Si un tableau de données ou un script aide vraiment, écris-le dans un bloc ```csv fichier=nom.csv.',
      'If a data table or a script really helps, write it in a ```csv file=name.csv block.'
    );
    const body = await this._ask(
      id,
      who,
      [
        step.ask,
        tr(
          'Lis le travail des autres, puis donne ta partie : ce que tu établis (avec les sources), ce que tu estimes, ce qui manque. Dis ce que tu reprends ou contredis chez les autres.',
          'Read the work of the others, then give your part: what you establish (with the sources), what you estimate, what is missing. Say what you take from the others or contradict.'
        ),
        ask,
        this._row(id).steps.some((x) => x.kind === 'calc')
          ? tr(
              'Ne calcule pas de tête et n’écris pas de tableau de résultats : un programme fera les calculs juste après. Donne la méthode, les données et leur source.',
              'Do not compute in your head and write no table of results: a program will do the calculations right after. Give the method, the data and their source.'
            )
          : ['finance', 'technology', 'custom', 'agent', 'analyst'].includes(who.role) && files,
      ]
        .filter(Boolean)
        .join('\n'),
      signal,
      { box: true, keep: true }
    );
    this._note(id, who, body);
  },
};

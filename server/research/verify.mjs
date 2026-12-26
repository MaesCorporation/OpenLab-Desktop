// What the team says against the text of its sources: objections, claims, and what may stay in the report.
import { plainFault } from '../ai/plain.mjs';
import { getServerLang, tr } from '../i18n.mjs';
import { redactText } from '../proactive/policy.mjs';
import { settleTables } from './calc.mjs';
import { LEVELS, WRITES } from './common.mjs';
import { firstPass, workedOut } from './review.mjs';
import { addressed, citations, claimsOf, excerptFor, figuresIn } from './text.mjs';

/** Methods of Research (research.mjs). */
export const verify = {
  async _critique(id, step, signal) {
    const s = this._row(id);
    const who = this._memberOf(id, step);
    const targets = s.team.filter((m) => !['critic', 'writer', 'checker'].includes(m.key) && m.key !== who.key && !m.duty);
    const body = await this._ask(
      id,
      who,
      tr(
        `Relis le travail de l’équipe. Pour chaque point faux, exagéré ou sans source, écris une ligne : DÉSACCORD @Nom : ce qui ne va pas, et pourquoi [S…]. Trois au plus, les plus importants. Les noms : ${targets.map((m) => m.name).join(', ')}. Si tout tient, écris-le en une phrase.`,
        `Read the work of the team again. For each point that is false, exaggerated or without a source, write one line: DISAGREEMENT @Name: what is wrong, and why [S…]. Three at most, the most important. The names: ${targets.map((m) => m.name).join(', ')}. If everything holds, say so in one sentence.`
      ),
      signal,
      { shared: true, maxTokens: WRITES.note }
    );
    const { disagreements, asks, rest } = addressed(body, targets);
    const all = [...disagreements, ...(disagreements.length ? [] : asks)].slice(0, 3);
    if (rest || !all.length) this._event(id, 'note', { author: who.key, body: rest || body });
    // One objection, one answer: no endless debate.
    for (const d of all.reverse()) {
      const event = this._event(id, 'disagreement', { author: who.key, target: d.to, body: d.text, data: { status: 'open' } });
      this._insert(id, { kind: 'reply', member: d.to, from: who.key, ask: d.text, event });
    }
  },

  async _reply(id, step, signal) {
    const who = this._memberOf(id, step);
    const body = await this._ask(
      id,
      who,
      tr(
        `On te contredit : ${step.ask}\nRéponds une seule fois, en trois phrases au plus : corrige si c’est juste, sinon maintiens avec la source.`,
        `You are contradicted: ${step.ask}\nAnswer once, in three sentences at most: correct it if it is right, otherwise stand by it with the source.`
      ),
      signal,
      { about: step.ask, shared: true, maxTokens: WRITES.note }
    );
    this._event(id, 'answer', { author: who.key, target: step.from, body: addressed(body, []).rest, data: { event: step.event, sources: citations(body) } });
  },

  /** The claims against the text of their sources. The code has the last word on figures. */
  async _verify(id, step, signal) {
    this._covers(id); // everyone has searched: the table is the one of the report
    const s = this._row(id);
    const who = this._memberOf(id, step);
    const all = this.sources(id, { withText: true });
    const claims = claimsOf(
      this.events(id).filter((e) => ['note', 'answer'].includes(e.kind)),
      LEVELS[s.level].claims
    ).map((c, i) => ({ ...c, i: i + 1, used: all.filter((x) => c.cites.includes(x.n)) }));
    const open = this.events(id).filter((e) => e.kind === 'disagreement' && e.data.status === 'open');
    const verdicts = new Map();
    const settled = new Map();
    let silent = false;
    if (who.key !== 'openlab' && (claims.length || open.length)) {
      const shown = (list) =>
        list
          .map(
            (c) =>
              `${c.i}. ${c.text}\n   ${tr('Source', 'Source')} : ${
                c.used
                  .map((x) => excerptFor(c, x, 600).replace(/\s+/g, ' '))
                  .join(' […] ')
                  .slice(0, 1200) || tr('(texte non lu)', '(text not read)')
              }`
          )
          .join('\n\n');
      const fights = open
        .map((e, k) => `D${k + 1}. ${e.body}\n   ${tr('Réponse', 'Answer')} : ${this.events(id).find((a) => a.data.event === e.id)?.body || '—'}`)
        .join('\n');
      const aboutClaims = (list) =>
        tr(
          `Pour chaque affirmation, dis si le texte de sa source la confirme. Une ligne chacune : « 1 : OUI », « 1 : NON, raison » ou « 1 : ABSENT » si le texte n’en parle pas. Juge le fait seul : une remarque ajoutée après lui ne change pas la réponse.\n\n${shown(list)}`,
          `For each claim, say whether the text of its source confirms it. One line each: “1: YES”, “1: NO, reason” or “1: MISSING” if the text does not mention it. Judge the fact alone: a remark added after it does not change the answer.\n\n${shown(list)}`
        );
      const aboutFights =
        fights &&
        tr(
          `Pour chaque désaccord, tranche avec les sources si elles le permettent. Une ligne chacun : « D1 : TRANCHÉ, <la réponse juste et pourquoi> [S…] » ou « D1 : OUVERT, raison ».\n\n${fights}`,
          `For each disagreement, settle it with the sources if they allow it. One line each: “D1: SETTLED, <the right answer and why> [S…]” or “D1: OPEN, reason”.\n\n${fights}`
        );
      // The verdicts are read by the code only: one word each, without thinking at length. A disagreement needs more, and the
      // sources it speaks of.
      const about = open.map((e) => `${e.body} ${this.events(id).find((a) => a.data.event === e.id)?.body || ''}`).join('\n');
      const asked = (task, sources) =>
        this._ask(
          id,
          who,
          task,
          signal,
          sources ? { notes: false, about, only: citations(about) } : { sources: false, notes: false, figures: false, judge: true, maxTokens: WRITES.verdicts }
        );
      let body = '';
      try {
        body = await asked([claims.length && aboutClaims(claims), aboutFights].filter(Boolean).join('\n\n'), open.length > 0);
      } catch (err) {
        if (signal.aborted) throw err;
        // Too much at once for it: the same work, a few lines at a time. What still gets no answer stays not verified.
        const on = this._model(this._row(id), who);
        const fault = plainFault(err, { local: this.isLocal(on) });
        if (this.isLocal(on)) await this._recovers(on, signal);
        this._event(id, 'error', {
          author: who.key,
          body: tr(
            `${who.name} : ${fault.text} Nouvel essai, quelques affirmations à la fois.`,
            `${who.name}: ${fault.text} Trying again, a few claims at a time.`
          ),
          data: { fault: fault.kind, ...(fault.detail ? { detail: redactText(fault.detail, this.secrets()).slice(0, 600) } : {}) },
        });
        const lots = [];
        for (let k = 0; k < claims.length; k += 3) lots.push([aboutClaims(claims.slice(k, k + 3)), false]);
        if (aboutFights) lots.push([aboutFights, true]);
        for (const [task, sources] of lots)
          try {
            body += `\n${await asked(task, sources)}`;
          } catch {
            if (signal.aborted) throw err;
            silent = true;
          }
      }
      for (const l of body.split('\n')) {
        const v = /^[\s>*\-•]*(\d{1,2})[\s*:.)\-–]*[:.)\-–]\s*\**\s*(OUI|YES|NON|NO|ABSENT|MISSING)\b\**[\s,:.\-–]*(.*)$/i.exec(l);
        if (v)
          verdicts.set(Number(v[1]), { said: /^(oui|yes)$/i.test(v[2]) ? 'yes' : /^(non|no)$/i.test(v[2]) ? 'no' : 'missing', why: v[3].trim().slice(0, 300) });
        const d = /^[\s>*\-•]*D\s*(\d{1,2})\**\s*[:.)\-–]\s*\**\s*(TRANCH[ÉE]|SETTLED|OUVERT|OPEN)(?![a-zà-ÿ])\**[\s,:.\-–]*(.*)$/i.exec(l);
        // The words of the example copied as they are decide nothing.
        const said = (d?.[3] || '')
          .replace(/\[[^\]]*\]/g, '')
          .replace(/[<>]/g, '')
          .trim();
        const copied = /^(?:(?:ta|votre|your) d[ée]cision|la réponse juste et pourquoi|the right answer and why)/i.test(said);
        if (d && !copied && /^(tranch|settled)/i.test(d[2]) && said.length > 5) settled.set(Number(d[1]), d[3].trim().slice(0, 500));
      }
    }
    // No checker in the team: the code looks for the words and the figures in one passage, as in the report (review.mjs), and
    // a model reads the whole report at the end.
    const later = who.key === 'openlab' && s.use.check === true;
    const alone = (c) => {
      const seen = firstPass(`${c.text} ${c.cites.map((n) => `[S${n}]`).join('')}`, { sources: all, known: new Set(), own: new Set(), lang: getServerLang() });
      return { found: seen?.verdict === 'found', foreign: seen?.why === 'language' };
    };
    const checked = claims.map((c) => {
      const there = figuresIn(c.figures, c.used);
      const { found = false, foreign = false } = later ? alone(c) : {};
      const v = verdicts.get(c.i);
      // A figure that is not in the text is not verified, whatever the model says.
      const status =
        there === false
          ? 'unverified'
          : v?.said === 'no'
            ? 'contradicted'
            : v?.said === 'yes' || found || (who.key === 'openlab' && there && c.figures.length)
              ? 'verified'
              : 'unverified';
      return {
        text: c.text,
        cites: c.cites,
        by: c.by,
        status,
        // In another language: only the reading at the end can tell. Until then it is not held against the claim.
        ...(foreign && status === 'unverified' ? { later: true } : {}),
        why:
          there === false
            ? tr('chiffre absent du texte de la source', 'figure missing from the text of the source')
            : v?.why || (there === null ? tr('texte de la source non lu', 'text of the source not read') : ''),
      };
    });
    for (const x of all) {
      const about = checked.filter((c) => c.cites.includes(x.n));
      const status = about.some((c) => c.status === 'contradicted') ? 'doubtful' : about.some((c) => c.status === 'verified') ? 'checked' : x.status;
      if (status !== x.status) this.sql.prepare('UPDATE research_sources SET status = ? WHERE study_id = ? AND n = ?').run(status, id, x.n);
    }
    // A source the critic disputes is looked at again by the code: kept when its text speaks of it, else taken out.
    const disputed = [
      ...new Set(
        this.events(id)
          .filter((e) => e.kind === 'disagreement')
          .flatMap((e) => citations(e.body))
      ),
    ];
    open.forEach((e, k) => settled.has(k + 1) && this._patchEvent(e.id, { status: 'settled', by: who.key, decision: settled.get(k + 1) }));
    const count = (st) => checked.filter((c) => c.status === st).length;
    this._set(id, { report_json: JSON.stringify({ ...this._row(id).report, claims: checked, disputed, ...(silent ? { silent: who.name } : {}) }) });
    this._event(id, 'check', {
      author: step.member,
      body: later
        ? tr(
            `${count('verified')} affirmation(s) retrouvée(s) dans leur source, ${count('unverified')} non retrouvée(s). Le rapport sera relu avec ses sources à la fin.`,
            `${count('verified')} claim(s) found in their source, ${count('unverified')} not found. The report will be read again with its sources at the end.`
          )
        : tr(
            `${count('verified')} affirmation(s) confirmée(s) par leur source, ${count('contradicted')} contredite(s), ${count('unverified')} non vérifiée(s).`,
            `${count('verified')} claim(s) confirmed by their source, ${count('contradicted')} contradicted, ${count('unverified')} not verified.`
          ) +
          (silent
            ? tr(
                ` ${who.name} n’a pas répondu à tout : le reste n’a été contrôlé que par OpenLab.`,
                ` ${who.name} did not answer everything: the rest was only checked by OpenLab.`
              )
            : ''),
      data: { claims: checked },
    });
  },

  /** The table of the study in place of those the model wrote; in what is established, no table without its proof. */
  _settled(id, body, strict) {
    const s = this._row(id);
    const mark = tr('non vérifié', 'not verified');
    const sources = this.sources(id, { withText: true });
    const known = this._known(s);
    return settleTables(body, {
      known,
      table: s.report.figures,
      strict,
      mark,
      see: tr('Voir « Chiffres calculés ».', 'See “Worked out figures”.'),
      // A sentence, not a table: its figures are looked for in everything that was read, since the judge looks at its own source
      // afterwards; and “from 18,000 to 17,100, 900 fewer” says where its 900 comes from.
      inSources: (numbers, text, sentence = false) => {
        const cited = sentence ? sources : sources.filter((x) => citations(text).includes(x.n));
        if (!cited.length) return false;
        if (figuresIn(numbers, cited) === true) return true;
        const read = cited.map((x) => x.content || x.snippet || '').join('\n');
        return sentence && numbers.every((n) => workedOut(n, text, read));
      },
    });
  },
};

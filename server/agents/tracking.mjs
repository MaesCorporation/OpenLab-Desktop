// What an agent really did: how often, how long, for how much, what failed and what was refused. Everything here is
// counted from the journal of its runs; nothing is asked to a model.
import { money } from '../ai/money.mjs';
import { LocalDB } from '../db.mjs';
import { tr } from '../i18n.mjs';

/** What an agent spent in the studies it was asked to join: the third part of `study_part` (server/research/prompt.mjs). */
export const spentInStudies = (sql, agentId, since) =>
  sql.prepare("SELECT COALESCE(SUM(cost_usd), 0) AS c FROM usage_logs WHERE created_at >= ? AND study_part LIKE '%|' || ?").get(since, agentId).c;

const DAY = 86_400_000;
const WORK = ['scheduled_task', 'manual', 'event', 'follow_up', 'proposal', 'channel_message'];
const fail = (message, status = 400) => Object.assign(new Error(message), { status });
const average = (list) => (list.length ? list.reduce((a, b) => a + b, 0) / list.length : null);
/** The same failure with another number or another address is the same failure. */
const family = (m) =>
  String(m || '')
    .replace(/https?:\/\/\S+/g, '…')
    .replace(/[0-9a-f]{8}-[0-9a-f-]{27}/gi, '…')
    .replace(/\d+/g, '#')
    .slice(0, 160);

export class Tracking {
  constructor({ db, queue, agents, approvals, notifications, setAgentStatus = () => {}, onTakenBack = () => {} }) {
    Object.assign(this, { store: db, sql: db.db, queue, agents, approvals, notifications, setAgentStatus, onTakenBack });
  }

  /** Its runs, and what it answered in its conversations. An answer given by a run is counted once. */
  spent(id, since) {
    return (
      spentInStudies(this.sql, id, since) +
      this.sql
        .prepare(
          'SELECT COALESCE(SUM(m.cost_usd), 0) AS c FROM messages m JOIN conversations c ON c.id = m.conversation_id WHERE c.agent_id = ? AND m.created_at >= ?'
        )
        .get(id, since).c +
      this.sql.prepare("SELECT COALESCE(SUM(cost_usd), 0) AS c FROM agent_runs WHERE agent_id = ? AND started_at >= ? AND status != 'succeeded'").get(id, since)
        .c
    );
  }

  /** Why it cannot spend more this month, or ''. */
  overMonth(agent, more = 0) {
    const cap = agent?.options?.month_cap_usd || 0;
    if (!(cap > 0) || this.spent(agent.id, LocalDB.periodStart('month')) + more <= cap - (more ? 0 : 1e-9)) return '';
    return tr(
      `budget du mois de « ${agent.name} » atteint (${money(this.store, cap)})`,
      `monthly budget of “${agent.name}” reached (${money(this.store, cap)})`
    );
  }

  /** Told once a month at the share its user chose, and once when nothing is left. */
  alerts() {
    const month = new Date().toISOString().slice(0, 7);
    for (const a of this.agents.actives()) {
      const { month_cap_usd: cap, alert_pct: pct } = a.options;
      if (!(cap > 0)) continue;
      const spent = this.spent(a.id, LocalDB.periodStart('month'));
      const level = spent >= cap ? 100 : pct && spent >= (cap * pct) / 100 ? pct : 0;
      if (!level) continue;
      this.notifications.notify({
        kind: 'budget',
        priority: level === 100 ? 'high' : 'normal',
        agentId: a.id,
        title:
          level === 100
            ? tr(`« ${a.name} » a atteint son budget du mois`, `“${a.name}” has reached its monthly budget`)
            : tr(`« ${a.name} » a dépensé ${pct} % de son budget du mois`, `“${a.name}” has spent ${pct}% of its monthly budget`),
        body: `${money(this.store, spent)} / ${money(this.store, cap)}`,
        dedupeKey: `agent-budget:${a.id}:${month}:${level}`,
        cooldownMs: 32 * DAY,
      });
    }
  }

  view(id, { days = 30 } = {}) {
    const a = this.agents.need(id);
    const since = new Date(Date.now() - days * DAY).toISOString();
    const runs = this.queue.list({ agentId: id, limit: 1000 }).filter((r) => WORK.includes(r.kind) && r.created_at >= since);
    const over = runs.filter((r) => ['succeeded', 'failed', 'interrupted'].includes(r.status));
    const ms = (r) => (r.started_at && r.finished_at ? Date.parse(r.finished_at) - Date.parse(r.started_at) : null);
    const timed = (list) =>
      average(
        list
          .filter((r) => r.status === 'succeeded')
          .map(ms)
          .filter((x) => x !== null)
      );
    const costs = (list) => list.reduce((s, r) => s + (r.cost_usd || 0), 0);

    const tasks = new Map();
    for (const r of over) {
      const key = r.source_id || `${r.kind}:${r.title}`;
      if (!tasks.has(key)) tasks.set(key, []);
      tasks.get(key).push(r);
    }
    const errors = new Map();
    for (const r of over.filter((x) => x.status !== 'succeeded')) {
      const key = family(r.error_message);
      const e = errors.get(key) || { message: r.error_message || tr('Sans message', 'No message'), count: 0, last: r.finished_at, runId: r.id };
      e.count++;
      errors.set(key, e);
    }
    const refused = [
      ...this.sql
        .prepare(
          "SELECT at, tool, what, reason FROM free_actions WHERE subject_kind = 'agent' AND subject_id = ? AND decision = 'deny' AND at >= ? ORDER BY at DESC LIMIT 50"
        )
        .all(id, since),
      ...this.sql
        .prepare(
          `SELECT COALESCE(a.decided_at, a.requested_at) AS at, a.tool_name AS tool, a.reason AS what, a.status FROM approvals a LEFT JOIN agent_runs r ON r.id = a.run_id LEFT JOIN conversations c ON c.id = a.conversation_id
           WHERE a.status IN ('denied', 'expired') AND (r.agent_id = ? OR c.agent_id = ?) AND a.requested_at >= ? ORDER BY at DESC LIMIT 50`
        )
        .all(id, id, since)
        .map(({ status, ...x }) => ({
          ...x,
          reason: status === 'denied' ? tr('Vous avez refusé.', 'You refused.') : tr('Sans réponse de votre part, à temps.', 'No answer from you in time.'),
        })),
    ].sort((x, y) => y.at.localeCompare(x.at));
    const month = this.spent(id, LocalDB.periodStart('month'));
    const cap = a.options.month_cap_usd;
    return {
      days,
      status: a.status,
      total: over.length,
      ok: over.filter((r) => r.status === 'succeeded').length,
      averageMs: timed(over),
      costUsd: costs(over),
      tasks: [...tasks.values()]
        .map((list) => ({
          name: list[0].title,
          kind: list[0].kind,
          runs: list.length,
          ok: list.filter((r) => r.status === 'succeeded').length,
          averageMs: timed(list),
          costUsd: costs(list),
          eachUsd: costs(list) / list.length,
        }))
        .sort((x, y) => y.runs - x.runs)
        .slice(0, 20),
      errors: [...errors.values()].sort((x, y) => y.count - x.count).slice(0, 6),
      refused: refused.slice(0, 20),
      refusedCount: refused.length,
      budget: { cap, spent: month, today: this.spent(id, LocalDB.periodStart('day')), alert: a.options.alert_pct, reached: cap > 0 && month >= cap },
      runs: runs.slice(0, 30).map((r) => ({
        id: r.id,
        title: r.title,
        kind: r.kind,
        status: r.status,
        at: r.started_at || r.created_at,
        ms: ms(r),
        costUsd: r.cost_usd,
        model: r.model,
        error: r.error_message,
      })),
    };
  }

  /** One run, step by step. What was done and what the model thought are two lists: the second one is not a proof. */
  replay(id, runId) {
    const run = this._run(id, runId);
    const actions = this.queue.steps(runId).map((s) => ({
      seq: s.seq,
      type: s.type,
      name: s.name,
      status: s.status,
      acts: Boolean(s.side_effect),
      at: s.started_at,
      ms: s.finished_at ? Date.parse(s.finished_at) - Date.parse(s.started_at) : null,
      input: s.input_json_redacted,
      output: s.output_json_redacted,
      error: s.error_message,
    }));
    const thoughts = !run.conversation_id
      ? []
      : this.sql
          .prepare(
            "SELECT content, model, meta_json FROM messages WHERE conversation_id = ? AND role = 'assistant' AND created_at >= ? AND created_at <= ? ORDER BY created_at, rowid"
          )
          .all(run.conversation_id, run.started_at || run.created_at, run.finished_at || '9999')
          .map((m) => ({ model: m.model, trace: JSON.parse(m.meta_json || '{}').trace }))
          .filter((m) => m.trace?.thinking?.text)
          .map((m) => ({ model: m.model, text: m.trace.thinking.text, ms: m.trace.thinking.ms || 0 }));
    const { input, ...facts } = run;
    return {
      run: {
        id: facts.id,
        title: facts.title,
        kind: facts.kind,
        status: facts.status,
        at: facts.started_at || facts.created_at,
        model: facts.model,
        route: facts.route_reason,
        costUsd: facts.cost_usd,
        error: facts.error_message,
        output: facts.output_text,
        prompt: input.prompt || '',
      },
      actions,
      thoughts,
    };
  }

  _run(id, runId) {
    const run = this.queue.get(String(runId || ''));
    if (!run || run.agent_id !== id) throw fail(tr('Exécution introuvable.', 'Run not found.'), 404);
    return run;
  }

  /** The same work again, from the beginning: what it may do is checked as the first time. */
  again(id, runId) {
    const run = this._run(id, runId);
    if (!['scheduled_task', 'manual', 'event', 'follow_up'].includes(run.kind))
      throw fail(
        tr(
          'Ce travail ne se relance pas d’ici : demandez-le dans sa conversation.',
          'This work cannot be started again from here: ask for it in its conversation.'
        ),
        409
      );
    if (this.agents.held(id)) throw fail(tr('Cet agent est en pause. Reprenez-le d’abord.', 'This agent is paused. Resume it first.'), 409);
    if (run.source_id && this.queue.activeFor(run.source_id)) throw fail(tr('Ce travail est déjà en cours.', 'This work is already running.'), 409);
    return this.queue.enqueue({
      kind: run.kind,
      sourceId: run.source_id,
      title: run.title,
      input: run.input,
      projectId: run.project_id,
      trigger: 'manual',
      priority: 1,
      timeoutMs: run.timeout_ms,
      maxAttempts: run.max_attempts,
      agentId: id,
    });
  }

  /** Everything at once: it stops, it is paused, it asks again before acting, and what waited for a yes is dropped. */
  halt(id) {
    this.agents.need(id);
    this.setAgentStatus(id, 'paused');
    const open = this.queue.list({ agentId: id, status: ['running', 'queued', 'waiting_approval'], limit: 1000 });
    for (const r of open) {
      this.queue.cancel(r.id, 'pause');
      this.approvals.dropFor(r.id);
    }
    this.agents.takeBack(id);
    this.onTakenBack();
    return { stopped: open.length };
  }

  /** The same figures to keep or to send, only when the user asks for them. */
  report(id) {
    const a = this.agents.need(id);
    const v = this.view(id);
    const usd = (n) => money(this.store, n || 0);
    const time = (ms) => (ms === null ? '—' : ms < 60_000 ? `${Math.round(ms / 1000)} s` : `${Math.round(ms / 60_000)} min`);
    const cell = (s) =>
      String(s || '')
        .replace(/\s+/g, ' ')
        .slice(0, 200)
        .replace(/[\\|]/g, '\\$&');
    const day = new Date().toLocaleDateString(tr('fr-FR', 'en-GB'), { dateStyle: 'long' });
    const lines = [
      `# ${tr('Suivi de', 'Tracking of')} ${a.name}`,
      '',
      tr(
        `Rapport du ${day}, sur les ${v.days} derniers jours. Chiffres comptés dans le journal d’OpenLab.`,
        `Report of ${day}, over the last ${v.days} days. Figures counted in the journal of OpenLab.`
      ),
      '',
      `- ${tr('Travaux finis', 'Finished work')}${tr(' :', ':')} ${v.total}, ${tr('dont réussis', 'of which succeeded')} ${v.ok}`,
      `- ${tr('Temps moyen', 'Average time')}${tr(' :', ':')} ${time(v.averageMs)}`,
      `- ${tr('Coût', 'Cost')}${tr(' :', ':')} ${usd(v.costUsd)}`,
      `- ${tr('Dépense du mois', 'Spent this month')}${tr(' :', ':')} ${usd(v.budget.spent)}${v.budget.cap ? ` / ${usd(v.budget.cap)}` : ''}`,
      `- ${tr('Actions refusées', 'Refused actions')}${tr(' :', ':')} ${v.refusedCount}`,
      '',
      ...(v.tasks.length
        ? [
            `## ${tr('Par tâche', 'By task')}`,
            '',
            `| ${tr('Tâche', 'Task')} | ${tr('Fois', 'Times')} | ${tr('Réussies', 'Succeeded')} | ${tr('Temps moyen', 'Average time')} | ${tr('Coût par fois', 'Cost each time')} |`,
            '| --- | ---: | ---: | ---: | ---: |',
            ...v.tasks.map((t) => `| ${cell(t.name)} | ${t.runs} | ${t.ok} | ${time(t.averageMs)} | ${usd(t.eachUsd)} |`),
            '',
          ]
        : []),
      ...(v.errors.length ? [`## ${tr('Erreurs fréquentes', 'Frequent errors')}`, '', ...v.errors.map((e) => `- ${e.count} × ${cell(e.message)}`), ''] : []),
      ...(v.refused.length
        ? [
            `## ${tr('Actions refusées', 'Refused actions')}`,
            '',
            ...v.refused.map((r) => `- ${r.at.slice(0, 16).replace('T', ' ')} · ${r.tool} · ${cell(r.reason)}`),
            '',
          ]
        : []),
    ];
    return {
      name: `${tr('Suivi', 'Tracking')} - ${a.name.replace(/[^\p{L}\p{N} _-]/gu, '').trim() || 'agent'}.md`,
      content: `${lines.join('\n').trimEnd()}\n`,
    };
  }
}

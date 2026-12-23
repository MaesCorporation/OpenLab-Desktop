// HTTP routes of the agents, under /api/proactive/agents. The caller is already authenticated.
// A paired device can see them and pause them; everything else is for the computer.
import { LocalDB } from '../db.mjs';
import { previewSchedule } from '../scheduler/cron.mjs';
import { tr } from '../i18n.mjs';
import { redactText } from '../proactive/policy.mjs';

const httpError = (status, message) => Object.assign(new Error(message), { status });

export function createAgentRoutes({ builder = () => null, tracking = null, journal = () => ({ spent: 0, actions: [] }), onTakenBack = () => {}, db, queue, approvals, memory, events, agents, scheduler, setAgentStatus, channelsOf = () => [], heartbeat = null }) {
  const sql = db.db;

  const cost = (id, since) => tracking.spent(id, since);

  /** One line of the list: what it does now, and whether it needs the user. */
  const summary = (a) => {
    const waiting = sql.prepare("SELECT COUNT(*) AS n FROM agent_runs WHERE agent_id = ? AND status = 'waiting_approval'").get(a.id).n;
    const running = sql.prepare("SELECT COUNT(*) AS n FROM agent_runs WHERE agent_id = ? AND status = 'running'").get(a.id).n;
    const last = sql.prepare("SELECT status, finished_at FROM agent_runs WHERE agent_id = ? AND finished_at IS NOT NULL AND kind NOT IN ('delegated', 'heartbeat') ORDER BY finished_at DESC LIMIT 1").get(a.id);
    const spoke = sql.prepare('SELECT MAX(m.created_at) AS at FROM messages m WHERE m.conversation_id = ?').get(a.conversation_id).at;
    return {
      ...a,
      waiting,
      running,
      failed: ['failed', 'interrupted'].includes(last?.status),
      last_activity: [last?.finished_at, spoke, a.created_at].filter(Boolean).sort().at(-1),
    };
  };

  const detail = (id) => {
    const a = agents.need(id);
    const mine = (x) => (x.agent_id || '') === id;
    const month = LocalDB.periodStart('month');
    return {
      agent: summary(a),
      goals: memory.goals().filter(mine),
      items: memory.items({ open: true }).filter(mine),
      memories: memory.memories().filter(mine),
      proposed: memory.memories({ proposed: true }).filter(mine),
      tasks: scheduler.listTasks().filter(mine),
      sources: events.sources().filter(mine),
      grants: approvals.grants().filter((g) => g.scope === 'agent' && g.scopeId === id),
      runs: queue.list({ agentId: id, limit: 30 }),
      channels: channelsOf(id),
      decisions: heartbeat?.decisions({ agentId: id, limit: 20 }) || [],
      check: heartbeat ? (({ nextAt, lastAt, checks, quiet, told, slower }) => ({ nextAt, lastAt, checks, quiet, told, slower }))(heartbeat.agentState(id)) : null,
      cost: { today: cost(id, LocalDB.periodStart('day')), month: cost(id, month) },
    };
  };

  /** Everything is checked first: an agent is created with what goes with it, or not at all. */
  const create = (b) => {
    const { goal, task, source, sources = source ? [source] : [], draft, memories = [], ...fields } = b;
    if (!Array.isArray(sources) || sources.length > 10) throw httpError(400, tr('Dix sources au plus.', 'Ten sources at most.'));
    if (task) {
      if (!String(task.prompt || '').trim()) throw httpError(400, tr('Consigne de la tâche requise.', 'Instruction of the task required.'));
      const check = previewSchedule(task.cron_expr || '', task.timezone, 1);
      if (!check.ok) throw httpError(400, check.error);
    }
    for (const s of sources) events.check(s);
    const a = agents.save({ ...fields, id: undefined });
    if (goal?.title?.trim()) memory.saveGoal({ title: goal.title, description: goal.description, agent_id: a.id });
    if (task) scheduler.saveTask({ name: task.name || a.name, prompt: task.prompt, cron_expr: task.cron_expr, timezone: task.timezone || a.options.zone || undefined, notify_policy: task.notify_policy, agent_id: a.id });
    for (const s of sources) events.saveSource({ ...s, id: undefined, agent_id: a.id });
    for (const m of (Array.isArray(memories) ? memories : []).slice(0, 50)) if (String(m).trim()) memory.remember({ content: String(m).slice(0, 1000), agent_id: a.id, source_type: 'user', source_id: '' });
    if (draft) builder()?.removeDraft(draft);
    return detail(a.id);
  };

  /** Trials going on, so that the user can stop them. */
  const trials = new Map();
  const trial = async (key, work) => {
    const c = new AbortController();
    trials.get(key)?.abort();
    trials.set(key, c);
    try {
      return await work(c.signal);
    } finally {
      if (trials.get(key) === c) trials.delete(key);
    }
  };
  /** What it knows, to keep or to hand over: never what is marked sensitive, never a key. */
  const memoryFile = (id) => {
    const a = agents.need(id);
    const mine = memory.memories().filter((m) => m.agent_id === id);
    const safe = mine.filter((m) => !m.sensitive);
    const name = a.name.replace(/[^\p{L}\p{N} _-]/gu, '').trim() || 'agent';
    const content = [`# ${tr('Mémoire de', 'Memory of')} ${a.name}`, '', ...safe.map((m) => `- ${m.content}`), ''].join('\n');
    return { name: `MEMORY - ${name}.md`, content: redactText(content, memory.secrets()), left: mine.length - safe.length };
  };
  const building = async ({ method, id, action, body }) => {
    const b = builder();
    if (!b) return null;
    if (method === 'GET') {
      if (id === 'drafts') return { drafts: b.drafts() };
      if (action === 'builder') return { versions: agents.versions(agents.need(id).id), evaluation: b.evaluation(id) };
      if (action === 'tracking') return tracking.view(agents.need(id).id);
      if (action === 'report') return tracking.report(id);
      if (action === 'memory-file') return memoryFile(id);
      if (action === 'export') return b.export(id, { task: scheduler.listTasks().find((t) => t.agent_id === id) || null });
      return null;
    }
    if (id === 'describe') return b.describe(await body());
    if (id === 'preview') return b.preview(await body());
    if (id === 'files') {
      const p = await body();
      return p.key ? b.readFile(p.spec || {}, p.key, p.text) : b.files(p.spec || {}, p.texts || {}, p.versions || null);
    }
    if (id === 'look') return b.look((await body()).items);
    if (id === 'archive') {
      const p = await body();
      return b.archive(p.spec || {}, p.texts || {}, p.spec?.id ? memoryFile(p.spec.id).content : p.memories ? `# ${tr('Mémoire', 'Memory')}\n\n${String(p.memories).slice(0, 60_000)}\n` : null);
    }
    if (id === 'knobs') {
      const p = await body();
      return b.knobs(p.spec || {});
    }
    if (action === 'settle') {
      const p = await body();
      agents.settle(id, String(p.key), p.keep === 'mine' ? 'mine' : 'theirs');
      return detail(id);
    }
    if (action === 'compare') {
      const p = await body();
      return b.compare(id, p.from, p.to);
    }
    if (action === 'replay') return tracking.replay(id, (await body()).run);
    if (action === 'again') return { run: tracking.again(id, (await body()).run) };
    if (id === 'drafts') {
      const p = await body();
      return p.remove ? b.removeDraft(p.remove) : b.saveDraft(p);
    }
    if (id === 'import') return b.import((await body()).content);
    if (id === 'stop') {
      trials.get(String((await body()).key))?.abort();
      return { ok: true };
    }
    if (id === 'test') {
      const p = await body();
      return trial(String(p.key || 'test'), (signal) => b.test(p.spec || {}, { prompt: p.prompt, signal }));
    }
    if (action === 'rollback') {
      const p = await body();
      agents.restore(id, p.n, p.key || '');
      return detail(id);
    }
    if (action === 'freeze') return { evaluation: b.freeze(id, await body()) };
    if (action === 'evaluate') return { evaluation: await trial(id, (signal) => b.evaluate(id, { signal })) };
    return null;
  };

  return async function handle({ method, id, action, body, desktopOnly }) {
    if (['drafts', 'describe', 'preview', 'import', 'stop', 'test', 'files', 'look', 'archive', 'knobs'].includes(id) || ['builder', 'export', 'rollback', 'freeze', 'evaluate', 'tracking', 'report', 'memory-file', 'settle', 'compare', 'replay', 'again'].includes(action)) {
      desktopOnly();
      return building({ method, id, action, body });
    }
    if (method === 'GET' && id && action === 'journal') {
      desktopOnly();
      return journal('agent', agents.need(id).id);
    }
    if (method === 'GET') return id ? detail(id) : { agents: agents.list({ archived: true }).map(summary) };
    if (method !== 'POST') return null;
    // Taking a freedom back is a brake: from the phone too, like the pause.
    if (id && action === 'take-back') {
      agents.takeBack(id);
      onTakenBack();
      return detail(id);
    }
    if (id && action === 'pause') {
      setAgentStatus(id, 'paused');
      return detail(id);
    }
    if (id && action === 'halt') {
      const { stopped } = tracking.halt(id);
      return { ...detail(id), stopped };
    }
    desktopOnly();
    if (!id) {
      const b = await body();
      if (!b.id) return create(b);
      agents.save(b);
      return detail(b.id);
    }
    if (action === 'resume' || action === 'restore') setAgentStatus(id, 'active');
    else if (action === 'archive') setAgentStatus(id, 'archived');
    else if (action === 'duplicate') return detail(agents.duplicate(id).id);
    else if (action === 'open') return { conversation_id: agents.conversation(agents.need(id).id) };
    else return null;
    return detail(id);
  };
}

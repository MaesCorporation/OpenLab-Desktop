// Assembles the proactive agent: what starts runs, what executes them, what they may do.
import { parseModelId } from '../ai/router.mjs';
import { createDelegate, delegateTool } from './delegate.mjs';
import { healthReport, prune } from './health.mjs';
import { ModelRouter } from './routing.mjs';
import { CronScheduler } from '../scheduler/cron.mjs';
import { tr } from '../i18n.mjs';
import { createAgent, isLocalModel } from './agent.mjs';
import { TelegramChannel } from './channels/telegram.mjs';
import { EventWatcher } from './events.mjs';
import { Heartbeat } from './heartbeat.mjs';
import { processDue } from './memory.mjs';
import { NotificationCenter } from './notifications.mjs';
import { egressHost, proactivity, readsPrivateData } from './policy.mjs';
import { isTransient, RunQueue } from './queue.mjs';
import { createProactiveRoutes } from './routes.mjs';

/**
 * @param {object} deps
 * @param {import('./context.mjs').ContextBuilder} deps.context
 * @param {(payload:object, forDevice?:Function) => void} deps.broadcast
 * @param {import('./approvals.mjs').ApprovalStore} deps.approvals
 * @param {import('./memory.mjs').MemoryStore} deps.memory
 * @param {(id:string) => object|null} deps.connector   stored settings of a connector
 * @param {(tool:string) => object|null} deps.mcpServer server behind an MCP tool
 * @param {() => string[]} deps.secrets  values that must never be written in clear
 * @param {(state:object) => void} [deps.onState] tells the desktop shell about the pause
 * @param {((n:object) => void)|null} [deps.onNotification] shows a system notification (Electron). Without it, the window does.
 * @param {() => boolean} [deps.hasWindow] a window of the app is connected
 * @param {() => boolean} [deps.locked] nobody is logged in: system notifications keep their text to themselves
 * @param {object} [deps.options] tests only: shorter delays
 */
export function createProactive({ db, router, context, broadcast, afterUsage, secrets, approvals, memory, connector, mcpServer, onState = () => {}, onNotification = null, hasWindow = () => false, locked = () => false, options = {} }) {
  const runAgent = createAgent({ db, router, context, afterUsage });

  const models = new ModelRouter({ db, context, ...options.routing });
  const route = async (run) => {
    const { model, reason } = await models.choose(run);
    const { providerId } = parseModelId(model);
    // A local model answers one request at a time; an online one can take two.
    return { model, reason, slot: providerId, slots: isLocalModel(db, model) ? 1 : 2, ...models.reserve(run, model) };
  };

  /** One run, from the queue to its result. */
  const execute = async (run, ctx) => {
    try {
      return await (run.kind === 'heartbeat' ? heartbeat.decide(run, ctx) : work(run, ctx));
    } catch (err) {
      if (!ctx.signal.aborted && !err.retry && isTransient(err)) models.markDown(run.model, String(err.message).slice(0, 200));
      throw err;
    }
  };

  const work = async (run, { signal, state, checkpoint, step, patch, maxCostUsd }) => {
    const openTools = new Map();
    // A run that has seen the user's data is more careful about where it connects.
    let sensitive = (state?.executed || []).some((t) => readsPrivateData(t.name));
    const runContext = {
      egress: ({ name, args }) => sensitive && Boolean(egressHost(db, name, args, mcpServer)),
      ask: (call) => {
        const host = call.toolClass === 'egress' ? egressHost(db, call.name, call.args, mcpServer) : '';
        const res = approvals.ask({
          runId: run.id,
          callKey: call.callId,
          conversationId: queue.get(run.id).conversation_id,
          tool: call.name,
          args: call.args,
          toolClass: call.toolClass,
          scope: { projectId: run.project_id, taskId: run.source_id, goalId: run.input.goalId },
          executionMode: call.executionMode,
          reason: host
            ? tr(`« ${run.title} » connaît vos données et veut lire ${host}.`, `“${run.title}” knows your data and wants to read ${host}.`)
            : tr(`Demandé par « ${run.title} ».`, `Asked by “${run.title}”.`),
        });
        if (res.pending) step({ type: 'approval', name: call.name, input: call.args })('suspended');
        return res;
      },
      delegate: (args, opts) => delegate(run, args, opts),
    };
    const model = step({ type: 'model', name: run.model });
    try {
      const out = await runAgent({
        prompt: run.input.prompt,
        title: run.kind === 'scheduled_task' ? tr(`[Tâche] ${run.title}`, `[Task] ${run.title}`) : run.title,
        model: run.model,
        projectId: run.project_id,
        skillIds: run.input.skillIds,
        executionMode: run.input.executionMode,
        previous: run.source_id ? scheduler.previousResults(run.source_id) : [],
        conversationId: run.conversation_id,
        resume: state,
        onCheckpoint: checkpoint,
        maxCostUsd,
        extraTools: proactivity(db).delegation.enabled ? [delegateTool()] : [],
        abortSignal: signal,
        run: runContext,
        onStart: (s) => {
          sensitive ||= s.sensitive;
          patch({ conversation_id: s.conversationId, unavailable_json: JSON.stringify(s.unavailable) });
        },
        onEvent: (ev) => {
          if (ev.type === 'tool_run') openTools.set(ev.id, { close: step({ type: 'tool', name: ev.name, input: ev.args, sideEffect: ev.toolClass !== 'read' }), approvalId: ev.approvalId });
          else if (ev.type === 'tool_result') {
            const tool = openTools.get(ev.id);
            (tool?.close || step({ type: 'tool', name: ev.name }))(ev.isError ? 'failed' : 'succeeded', { output: ev.output });
            if (tool?.approvalId) approvals.executed(tool.approvalId, !ev.isError, ev.output);
            if (tool && readsPrivateData(ev.name)) sensitive = true;
            openTools.delete(ev.id);
          }
        },
      });
      model(out.suspended ? 'suspended' : 'succeeded');
      if (out.suspended) out.suspended.decided = () => approvals.get(out.suspended.approvalId)?.status !== 'pending';
      return out;
    } catch (err) {
      // An interrupted action keeps its "running" step: the queue reads it to know the risk.
      if (!signal.aborted) model('failed', { error: err.message });
      throw err;
    }
  };

  const desktop = {
    ready: () => (db.getSetting('notifications', {}) || {}).desktopAlerts !== false,
    async send(n) {
      const message = { id: n.id, title: n.title, body: locked() ? '' : n.body.slice(0, 300) };
      if (onNotification) return onNotification(message);
      if (!hasWindow()) throw new Error(tr('Aucune fenêtre ouverte.', 'No window open.'));
      broadcast({ type: 'desktop_notification', notification: message }, () => null);
    },
  };
  const telegram = new TelegramChannel({
    db,
    approvals,
    commands: {
      pause: () => setPaused({ ...proactivity(db), paused: true }),
      status: () => {
        const c = queue.counts();
        const state = proactivity(db).paused ? tr('En pause.', 'Paused.') : tr('Actif.', 'Running.');
        return `${state}\n${tr(`${c.running} en cours, ${c.queued} en attente, ${c.waiting_approval} demandent votre accord.`, `${c.running} running, ${c.queued} queued, ${c.waiting_approval} need your consent.`)}`;
      },
    },
    onChange: () => broadcast({ type: 'telegram_updated' }, () => null),
    ...options.telegram,
  });
  const notifications = new NotificationCenter({ db, channels: { desktop, telegram }, secrets, broadcast, ...options.notifications });

  memory.onProposed = () =>
    notifications.notify({ kind: 'insight', title: tr('OpenLab propose de retenir quelque chose', 'OpenLab suggests remembering something'), body: tr('À accepter ou refuser dans Objectifs et mémoire.', 'Accept or refuse it in Goals and memory.'), dedupeKey: 'memory-proposed', push: false });

  /** What the end of a run is worth: silence, the inbox, or an interruption. */
  const reportRun = (run) => {
    if (!['scheduled_task', 'follow_up', 'manual', 'event'].includes(run.kind) || run.status === 'cancelled') return;
    const policy = scheduler.listTasks().find((t) => t.id === run.source_id)?.notify_policy || 'changes';
    const about = { runId: run.id, conversationId: run.conversation_id, sourceType: run.kind, sourceId: run.source_id };
    if (run.status !== 'succeeded') {
      // The same task failing every hour is one subject, not twenty-four.
      notifications.notify({ ...about, kind: 'error', title: tr(`« ${run.title} » a échoué`, `“${run.title}” failed`), body: run.error_message, dedupeKey: `run-error:${run.source_id || run.id}`, cooldownMs: 6 * 3600_000, push: policy !== 'never' });
      return;
    }
    const wanted = policy === 'always' || (policy === 'changes' && !run.nothing_new);
    const push = wanted && (db.getSetting('notifications', {}) || {}).taskCompletion !== false;
    const title = run.nothing_new ? tr(`« ${run.title} » : rien de nouveau`, `“${run.title}”: nothing new`) : tr(`« ${run.title} » est terminée`, `“${run.title}” is done`);
    notifications.notify({ ...about, kind: 'result', title, body: run.output_text.slice(0, 1000), push });
  };

  let announce = null;
  const queue = new RunQueue({
    db,
    execute,
    route,
    paused: () => proactivity(db).paused,
    maxParallel: () => Math.max(1, Math.min(6, Number(proactivity(db).maxParallel) || 2)),
    secrets,
    onFinished: (run) => {
      approvals.dropFor(run.id);
      reportRun(run);
      if (run.kind === 'scheduled_task') {
        scheduler.onRunFinished(run);
        broadcast({ type: 'task_executed', taskId: run.source_id, taskName: run.title, ok: run.status === 'succeeded', trigger: run.trigger, error: run.error_message, nothingNew: run.nothing_new });
      }
      broadcast({ type: 'conversations_updated' });
    },
    onChange: () => {
      // Several changes in a row make one message.
      announce ||= setTimeout(() => {
        announce = null;
        broadcast({ type: 'runs_updated', counts: queue.counts() });
        broadcast({ type: 'tasks_updated', tasks: scheduler.listTasks() });
      }, 100);
    },
    ...options.queue,
  });

  const scheduler = new CronScheduler(db, queue);
  approvals.onDecided = (row) => {
    if (!row.run_id) return;
    notifications.mark(notificationsOf(row.id), 'read');
    queue.wake(row.run_id);
  };
  const notificationsOf = (approvalId) => db.db.prepare('SELECT id FROM notifications WHERE approval_id = ?').all(approvalId).map((n) => n.id);
  approvals.onAsked = (row) =>
    notifications.notify({ kind: 'approval', priority: 'high', title: tr('Une action attend votre accord', 'An action needs your consent'), body: row.reason, approvalId: row.id, runId: row.run_id, conversationId: row.conversation_id, sourceType: 'approval', sourceId: row.id });

  const events = new EventWatcher({
    db,
    queue,
    notifications,
    secrets,
    roots: () => (connector('filesystem')?.enabled ? connector('filesystem').config.allowedPaths || [] : []),
    allowPrivate: () => connector('http_rest')?.config?.allowPrivateNetwork === true,
    onChange: () => broadcast({ type: 'sources_updated' }),
    ...options.events,
  });
  const heartbeat = new Heartbeat({ db, router, context, queue, approvals, memory, notifications, events });

  // A helper is never trusted with a site its parent would have to ask about.
  const delegate = createDelegate({ db, router, context, queue, egress: (name, args) => Boolean(egressHost(db, name, args, mcpServer)) });
  const startedAt = new Date().toISOString();
  const health = () => healthReport({ db, queue, scheduler, models, notifications, heartbeat, events, memory, telegram, mcp: context.mcp, startedAt });
  let pruned = '';

  let chores = null;

  /** Kill switch: kept across restarts, obeyed by everything that starts without the user. */
  const setPaused = ({ paused, tasksPaused }) => {
    const value = { ...proactivity(db), paused: Boolean(paused), tasksPaused: Boolean(tasksPaused) };
    db.setSetting('proactivity', value);
    if (value.paused) queue.stopRunning('pause');
    else queue.kick();
    broadcast({ type: 'settings_updated', key: 'proactivity', value });
    onState({ paused: value.paused });
    return { proactivity: value };
  };

  return {
    queue,
    scheduler,
    notifications,
    telegram,
    memory,
    heartbeat,
    events,
    models,
    setPaused,
    routes: createProactiveRoutes({ queue, db, approvals, memory, notifications, heartbeat, events, telegram, health, setPaused }),
    start() {
      scheduler.start();
      queue.start();
      telegram.start();
      chores = setInterval(() => {
        approvals.expire();
        telegram.start(); // allowed again after the local-only mode
        processDue({ memory, queue, notifications, db });
        events.tick().catch((err) => console.error('[OpenLab] Sources :', err.message));
        heartbeat.tick();
        notifications.tick();
        const today = new Date().toDateString();
        if (pruned !== today) prune(db);
        pruned = today;
      }, options.choresMs || 15_000);
      chores.unref?.();
      onState({ paused: proactivity(db).paused });
    },
    /** The computer wakes up: what was due meanwhile is looked at now, not at the next timer. */
    resume() {
      scheduler.reconcile();
      processDue({ memory, queue, notifications, db });
      queue.retryNow('transient');
    },
    /** The account was unlocked: runs that needed an online model can go. */
    unlocked() {
      queue.retryNow('locked');
    },
    async stop() {
      scheduler.stop();
      clearInterval(chores);
      telegram.stop();
      clearTimeout(announce);
      await queue.stop();
      await notifications.flushing;
      clearTimeout(announce);
    },
  };
}

// Assembles the proactive agent: what starts runs, what executes them, what they may do.
import { parseModelId } from '../ai/router.mjs';
import { CronScheduler } from '../scheduler/cron.mjs';
import { tr } from '../i18n.mjs';
import { createAgent, isLocalModel } from './agent.mjs';
import { egressHost, proactivity, readsPrivateData } from './policy.mjs';
import { RunQueue } from './queue.mjs';
import { createProactiveRoutes } from './routes.mjs';

/**
 * @param {object} deps
 * @param {import('./context.mjs').ContextBuilder} deps.context
 * @param {(payload:object, forDevice?:Function) => void} deps.broadcast
 * @param {import('./approvals.mjs').ApprovalStore} deps.approvals
 * @param {(tool:string) => object|null} deps.mcpServer server behind an MCP tool
 * @param {() => string[]} deps.secrets  values that must never be written in clear
 * @param {(state:object) => void} [deps.onState] tells the desktop shell about the pause
 * @param {object} [deps.options] tests only: shorter delays
 */
export function createProactive({ db, router, context, broadcast, afterUsage, secrets, approvals, mcpServer, onState = () => {}, options = {} }) {
  const runAgent = createAgent({ db, router, context, afterUsage });

  const route = async (run) => {
    const model = context.modelFor({ model: run.model || run.input.model, projectId: run.project_id });
    const { providerId } = parseModelId(model);
    // A local model answers one request at a time; an online one can take two.
    return { model, slot: providerId, slots: isLocalModel(db, model) ? 1 : 2 };
  };

  /** One run, from the queue to its result. */
  const execute = async (run, { signal, state, checkpoint, step, patch }) => {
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
          scope: { projectId: run.project_id, taskId: run.source_id },
          executionMode: call.executionMode,
          reason: host
            ? tr(`« ${run.title} » connaît vos données et veut lire ${host}.`, `“${run.title}” knows your data and wants to read ${host}.`)
            : tr(`Demandé par « ${run.title} ».`, `Asked by “${run.title}”.`),
        });
        if (res.pending) step({ type: 'approval', name: call.name, input: call.args })('suspended');
        return res;
      },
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
        maxCostUsd: run.input.maxCostUsd || 0,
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
  approvals.onDecided = (row) => row.run_id && queue.wake(row.run_id);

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
    setPaused,
    routes: createProactiveRoutes({ db, queue, approvals, setPaused }),
    start() {
      scheduler.start();
      queue.start();
      chores = setInterval(() => approvals.expire(), options.choresMs || 30_000);
      chores.unref?.();
      onState({ paused: proactivity(db).paused });
    },
    /** The computer wakes up: what was due meanwhile is looked at now, not at the next timer. */
    resume() {
      scheduler.reconcile();
      queue.retryNow('transient');
    },
    /** The account was unlocked: runs that needed an online model can go. */
    unlocked() {
      queue.retryNow('locked');
    },
    async stop() {
      scheduler.stop();
      clearInterval(chores);
      clearTimeout(announce);
      await queue.stop();
      clearTimeout(announce);
    },
  };
}

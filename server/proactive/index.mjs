// Assembles the proactive agent: what starts runs, what executes them, what they may do.
import { parseModelId } from '../ai/router.mjs';
import { CronScheduler } from '../scheduler/cron.mjs';
import { tr } from '../i18n.mjs';
import { createAgent, isLocalModel } from './agent.mjs';
import { proactivity } from './policy.mjs';
import { RunQueue } from './queue.mjs';
import { createProactiveRoutes } from './routes.mjs';

/**
 * @param {object} deps
 * @param {import('./context.mjs').ContextBuilder} deps.context
 * @param {(payload:object, forDevice?:Function) => void} deps.broadcast
 * @param {{ list:() => string[] }} deps.secrets  values that must never be written in clear
 * @param {(state:object) => void} [deps.onState] tells the desktop shell about the pause
 * @param {object} [deps.options] tests only: shorter delays
 */
export function createProactive({ db, router, context, broadcast, afterUsage, secrets, onState = () => {}, options = {} }) {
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
        onStart: ({ conversationId, unavailable }) => patch({ conversation_id: conversationId, unavailable_json: JSON.stringify(unavailable) }),
        onEvent: (ev) => {
          if (ev.type === 'tool_run') openTools.set(ev.id, step({ type: 'tool', name: ev.name, input: ev.args, sideEffect: ev.toolClass !== 'read' }));
          else if (ev.type === 'tool_result') {
            const close = openTools.get(ev.id) || step({ type: 'tool', name: ev.name });
            close(ev.isError ? 'failed' : 'succeeded', { output: ev.output });
            openTools.delete(ev.id);
          }
        },
      });
      model(out.suspended ? 'suspended' : 'succeeded');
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
    secrets: () => secrets.list(),
    onFinished: (run) => {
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
    routes: createProactiveRoutes({ db, queue, scheduler, setPaused }),
    start() {
      scheduler.start();
      queue.start();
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
      clearTimeout(announce);
      await queue.stop();
      clearTimeout(announce);
    },
  };
}

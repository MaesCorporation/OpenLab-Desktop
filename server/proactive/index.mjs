// Assembles the proactive agent: what starts runs, what executes them, what they may do.
import { parseModelId } from '../ai/router.mjs';
import { AutoChoice } from '../agents/choice.mjs';
import { runFlow, toolsOf } from '../agents/flow.mjs';
import { fill } from '../agents/options.mjs';
import { Tracking } from '../agents/tracking.mjs';
import { kindName } from '../agents/spec.mjs';
import { createDelegate, delegateTool, helperOnly } from './delegate.mjs';
import { healthReport, prune } from './health.mjs';
import { ModelRouter } from './routing.mjs';
import { CronScheduler } from '../scheduler/cron.mjs';
import { tr } from '../i18n.mjs';
import { createAgent, isLocalModel } from './agent.mjs';
import { ChannelGateway } from '../channels/gateway.mjs';
import { DiscordChannel } from '../channels/discord.mjs';
import { SlackChannel } from '../channels/slack.mjs';
import { WhatsAppChannel } from '../channels/whatsapp.mjs';
import { SignalChannel } from '../channels/signal.mjs';
import { MatrixChannel } from '../channels/matrix.mjs';
import { TeamsChannel } from '../channels/teams.mjs';
import { GoogleChatChannel } from '../channels/googlechat.mjs';
import { MailChannel } from '../channels/mail.mjs';
import { TelegramChannel } from './channels/telegram.mjs';
import { EventWatcher } from './events.mjs';
import { Heartbeat } from './heartbeat.mjs';
import { processDue } from './memory.mjs';
import { insideHours, NotificationCenter } from './notifications.mjs';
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
export function createProactive({ db, router, context, made = null, media = null, broadcast, afterUsage, secrets, approvals, memory, connector, mcpServer, workspace = null, agents, listModels, searchLog = null, skillJournal = () => [], onState = () => {}, onNotification = null, hasWindow = () => false, locked = () => false, options = {} }) {
  const runAgent = createAgent({ db, router, context, afterUsage, made, media });

  const models = new ModelRouter({ db, context, agentOf: (id) => agents.raw(id), ...options.routing });
  agents.defaultFor = (a) => models.defaultFor(a);
  agents.overBudget = (a) => models.overBudget(1e-6, a);
  models.auto = new AutoChoice({ db, listModels, byDefault: () => context.modelFor({}) });
  // Known before the first message: the list of the models takes a moment to read.
  if (agents.actives().some((a) => a.options.auto)) models.auto.refresh();
  /** The studies are made after this: how one of them is followed. */
  let followStudy = null;
  const route = async (run) => {
    // A followed study chooses its own models, and only when something changed: none is asked for here.
    if (run.input.studyId) return { model: '', reason: '', slot: 'study', slots: 1 };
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
    if (run.input.studyId) return followStudy(run.input.studyId, { signal, minutes: run.input.minutes, maxCostUsd: run.input.maxCostUsd });
    const openTools = new Map();
    // A run that has seen the user's data is more careful about where it connects.
    let sensitive = (state?.executed || []).some((t) => readsPrivateData(t.name));
    const agent = agents.raw(run.agent_id);
    const audience = run.input.audience || 'private';
    const runContext = {
      runId: run.id,
      startedAt: run.started_at, // the files made before a consent was asked are joined too
      agentId: run.agent_id,
      audience,
      others: audience === 'group',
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
          scope: { projectId: run.project_id, taskId: run.source_id, goalId: run.input.goalId, agentId: run.agent_id },
          executionMode: call.executionMode,
          reason: call.args?._risk?.what
            ? `${call.args._risk.what} ${agent ? tr(`Demandé par l’agent « ${agent.name} ».`, `Asked by the agent “${agent.name}”.`) : ''}`.trim()
            : host
            ? tr(`« ${run.title} » connaît vos données et veut lire ${host}.`, `“${run.title}” knows your data and wants to read ${host}.`)
            : agent
              ? tr(`Demandé par l’agent « ${agent.name} » pour « ${run.title} ».`, `Asked by the agent “${agent.name}” for “${run.title}”.`)
              : tr(`Demandé par « ${run.title} ».`, `Asked by “${run.title}”.`),
          why: call.why,
        });
        if (res.pending) step({ type: 'approval', name: call.name, input: call.args })('suspended');
        return res;
      },
      delegate: (args, opts) => delegate(run, args, opts),
    };
    const helpers = agent?.helpers.filter((h) => h.on) || [];
    const model = step({ type: 'model', name: run.model });
    try {
      const settings = {
        prompt: agent ? fill(run.input.prompt, agent) : run.input.prompt,
        title: run.kind === 'scheduled_task' ? tr(`[Tâche] ${run.title}`, `[Task] ${run.title}`) : run.title,
        model: run.model,
        projectId: run.project_id,
        skillIds: run.input.skillIds,
        executionMode: run.input.executionMode || agent?.execution_mode,
        previous: run.source_id ? scheduler.previousResults(run.source_id) : [],
        conversationId: run.conversation_id,
        agent,
        history: run.kind === 'channel_message',
        audience,
        resume: state,
        onCheckpoint: checkpoint,
        maxCostUsd,
        extraTools: (proactivity(db).delegation.enabled || helpers.length) && audience === 'private' ? [delegateTool(helpers)] : [],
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
      };
      // Its blocks one by one, when it works by itself. In a conversation they only guide it.
      const out = agent?.flow.length && ['scheduled_task', 'manual', 'event'].includes(run.kind) ? await blocks({ run, agent, helpers, settings, runContext, step, patch }) : await runAgent(settings);
      model(out.suspended ? 'suspended' : 'succeeded');
      if (out.suspended) out.suspended.decided = () => approvals.get(out.suspended.approvalId)?.status !== 'pending';
      return out;
    } catch (err) {
      // An interrupted action keeps its "running" step: the queue reads it to know the risk.
      if (!signal.aborted) model('failed', { error: err.message });
      throw err;
    }
  };

  const blocks = async ({ run, agent, helpers, settings, runContext, step, patch }) => {
    let { conversationId } = settings;
    if (!conversationId || !db.getConversation(conversationId)) {
      const conv = db.createConversation({ title: settings.title, project_id: settings.projectId, model: run.model, execution_mode: settings.executionMode, icon_type: 'task', agent_id: agent.id, hidden: true });
      db.addMessage({ conversation_id: conv.id, role: 'user', content: settings.prompt });
      conversationId = conv.id;
      patch({ conversation_id: conv.id });
    }
    const out = await runFlow({
      flow: agent.flow,
      helpers,
      prompt: settings.prompt,
      previous: settings.previous,
      state: settings.resume,
      onCheckpoint: settings.onCheckpoint,
      call: async ({ block, n, prompt, helper, alone, resume, onCheckpoint, spent }) => {
        const used = block.model || helper?.model || run.model;
        agents.assertModel(agent, used);
        const title = `${n} · ${kindName(block.kind)}${helper ? ` (${helper.name})` : ''}`;
        const close = step({ type: 'block', name: title, input: { text: block.text, model: used } });
        try {
          const r = await runAgent({
            ...settings,
            prompt,
            model: used,
            conversationId,
            previous: [],
            resume,
            onCheckpoint,
            extraTools: block.kind === 'act' ? settings.extraTools : [],
            agent: { ...agent, inFlow: true, helper },
            maxCostUsd: settings.maxCostUsd > 0 ? Math.max(0.0001, settings.maxCostUsd - (spent || 0)) : 0,
            // Two blocks at once cannot both wait for the user.
            run: alone
              ? // Two blocks can get the same call number from the model: a consent is for one of them only.
                { ...runContext, ask: (c) => runContext.ask({ ...c, callId: `${block.id}:${c.callId}` }) }
              : { ...runContext, ask: () => ({ allowed: false, reason: tr('Cette étape se fait en même temps qu’une autre : elle ne peut pas demander d’accord.', 'This step runs at the same time as another one: it cannot ask for consent.') }) },
            // The last block closes the work: its message carries the files of all of them.
            block: { last: n === agent.flow.length, title, temperature: block.temperature, tools: (tools) => toolsOf(block.kind, helper ? helperOnly(helper, tools) : tools) },
          });
          close(r.suspended ? 'suspended' : 'succeeded', { output: r.text });
          return r;
        } catch (err) {
          close('failed', { error: err.message });
          throw err;
        }
      },
      ask: (block, before) => {
        const n = agent.flow.indexOf(block) + 1;
        // Asked each time: a lasting consent does not answer for a block that exists to ask.
        const res = runContext.ask({ callId: `block-${n}-${block.id}`, name: 'agent_block', args: { question: block.text, before, _risk: { consent: 'ask', what: block.text } }, toolClass: 'write', executionMode: 'Demander' });
        if (res.allowed && res.approvalId) approvals.executed(res.approvalId, true, tr('Le travail continue.', 'The work goes on.'));
        return res;
      },
    });
    return { ...out, conversationId, model: run.model };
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
    onChange: () => {
      broadcast({ type: 'telegram_updated' }, () => null);
      broadcast({ type: 'channels_updated' }, () => null);
    },
    ...options.telegram,
  });
  const shared = { db, approvals, onChange: () => broadcast({ type: 'channels_updated' }, () => null) };
  const discord = new DiscordChannel({ ...shared, ...options.discord });
  const slack = new SlackChannel({ ...shared, ...options.slack });
  const whatsapp = new WhatsAppChannel({ ...shared, ...options.whatsapp });
  const MORE = { signal: SignalChannel, matrix: MatrixChannel, teams: TeamsChannel, googlechat: GoogleChatChannel, email: MailChannel };
  const more = Object.entries(MORE).map(([kind, Kind]) => new Kind({ ...shared, ...options[kind] }));
  // An agent's message goes out through its own bot when it has one on that channel, else through the main bot.
  let gatewayRef = null;
  const via = (main) => {
    const own = (agentId) => {
      const bot = agentId ? gatewayRef?.adapters.get(`${main.id}@${agentId}`) : null;
      return bot?.ready() ? bot : null;
    };
    return {
      ready: () => main.ready() || [...(gatewayRef?.adapters.values() || [])].some((a) => a.kind === main.id && a.agentId && a.ready()),
      send: (n) => {
        const bot = own(n.agent_id) || (main.ready() ? main : null);
        if (!bot) throw new Error(tr('Aucun bot prêt sur ce canal pour cet agent.', 'No bot ready on this channel for this agent.'));
        return bot.send(n);
      },
    };
  };
  const notifications = new NotificationCenter({ db, channels: { desktop, telegram: via(telegram), discord: via(discord), slack: via(slack), whatsapp: via(whatsapp), ...Object.fromEntries(more.map((c) => [c.id, via(c)])) }, secrets, broadcast, ...options.notifications });

  const WHY = {
    schedule: (run) => tr(`Tâche « ${run.title} », à l’heure prévue`, `Task “${run.title}”, on schedule`),
    'catch-up': (run) => tr(`Tâche « ${run.title} », rattrapée`, `Task “${run.title}”, caught up`),
    event: (run) => tr(`Nouveauté sur « ${run.title} »`, `Something new on “${run.title}”`),
    follow_up: (run) => tr(`Relance « ${run.title} »`, `Follow-up “${run.title}”`),
    heartbeat: (run) => tr(`Vérification périodique : « ${run.title} »`, `Periodic check: “${run.title}”`),
    manual: (run) => tr(`« ${run.title} », que vous avez lancée`, `“${run.title}”, which you started`),
  };

  /**
   * Same as notify(), and the agent says it in its conversation when it is worth an interruption.
   * @param {object} n  `say`: what it says. `why`: shown under the message, with the cost.
   */
  const tell = ({ say = '', why = '', trigger = '', costUsd = null, quietly = false, search = null, files = [], ...n }) => {
    const agent = agents.raw(n.agentId);
    if (!agent || agent.status === 'archived') return notifications.notify({ ...n, agentId: agent?.id || '' });
    const conversationId = agents.conversation(agent.id);
    // Its own quiet hours: it says it, without ringing. An emergency still rings.
    const q = agent.proactivity.quiet;
    if (q?.enabled && n.priority !== 'urgent' && q.from !== q.to && insideHours(q.from, q.to, new Date(), agent.options.zone)) quietly = true;
    // Said in its conversation without a notification: it will be read when the user comes by.
    const note = notifications.notify({ ...n, conversationId, ...(quietly ? { push: false } : {}) });
    // The same subject again: it was already said.
    if (say && n.push !== false && note.count === 1) agents.say(agent.id, say, { why, trigger, runId: n.runId || '', costUsd, notificationId: note.id, ...(search ? { search } : {}), ...(files.length ? { files } : {}), actions: n.payload?.actions?.length && !n.payload.started ? n.payload.actions : undefined });
    return note;
  };

  memory.onProposed = (m) =>
    notifications.notify({ agentId: m?.agent_id, kind: 'insight', title: tr('OpenLab propose de retenir quelque chose', 'OpenLab suggests remembering something'), body: tr('À accepter ou refuser dans Mémoire.', 'Accept or refuse it in Memory.'), dedupeKey: 'memory-proposed', push: false });

  /** What the end of a run is worth: silence, the inbox, or an interruption. */
  /** What a run made, under its answers in the conversation of the task: the last one of each name. */
  const filesOf = (run) => [
    ...new Map(
      (run.conversation_id && run.started_at ? db.db.prepare("SELECT meta_json FROM messages WHERE conversation_id = ? AND role = 'assistant' AND created_at >= ? ORDER BY created_at").all(run.conversation_id, run.started_at) : [])
        .flatMap((m) => JSON.parse(m.meta_json || '{}').files || [])
        .map((f) => [f.name, f])
    ).values(),
  ];

  const reportRun = (run) => {
    if (!['scheduled_task', 'follow_up', 'manual', 'event'].includes(run.kind) || run.status === 'cancelled') return;
    const policy = scheduler.listTasks().find((t) => t.id === run.source_id)?.notify_policy || 'changes';
    const about = { runId: run.id, conversationId: run.conversation_id, sourceType: run.kind, sourceId: run.source_id, agentId: run.agent_id };
    if (run.status !== 'succeeded') {
      // The same task failing every hour is one subject, not twenty-four.
      tell({ ...about, kind: 'error', title: tr(`« ${run.title} » a échoué`, `“${run.title}” failed`), body: run.error_message, dedupeKey: `run-error:${run.source_id || run.id}`, cooldownMs: 6 * 3600_000, push: policy !== 'never' });
      return;
    }
    const wanted = policy === 'always' || (policy === 'changes' && !run.nothing_new);
    const push = wanted && (db.getSetting('notifications', {}) || {}).taskCompletion !== false;
    const title = run.nothing_new ? tr(`« ${run.title} » : rien de nouveau`, `“${run.title}”: nothing new`) : tr(`« ${run.title} » est terminée`, `“${run.title}” is done`);
    tell({ ...about, kind: 'result', title, body: run.output_text.slice(0, 1000), push, say: run.output_text, why: WHY[run.trigger]?.(run) || run.title, trigger: run.trigger, costUsd: run.cost_usd, search: run.search, files: filesOf(run), payload: run.search?.sources.length ? { sources: run.search.sources } : null });
  };

  let announce = null;
  const queue = new RunQueue({
    db,
    execute,
    route,
    paused: () => proactivity(db).paused,
    limitOf: (run) => (run.agent_id ? (agents.raw(run.agent_id)?.freedom.minutes || 0) * 60_000 : 0),
    held: (run) => run.kind !== 'channel_message' && agents.held(run.agent_id),
    maxParallel: () => Math.max(1, Math.min(6, Number(proactivity(db).maxParallel) || 2)),
    secrets,
    onFinished: (run) => {
      approvals.dropFor(run.id);
      reportRun(run);
      if (run.kind === 'channel_message') {
        gateway.finished(run);
        if (run.input.audience !== 'group') broadcast({ type: 'conversation_changed', conversationId: run.conversation_id });
      }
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
        onState(trayState());
        broadcast({ type: 'tasks_updated', tasks: scheduler.listTasks() });
      }, 100);
    },
    ...options.queue,
  });

  const scheduler = new CronScheduler(db, queue);
  const held = (agentId) => agents.held(agentId);
  scheduler.held = held;
  approvals.onDecided = (row) => {
    if (!row.run_id) return;
    notifications.mark(notificationsOf(row.id), 'read');
    queue.wake(row.run_id);
  };
  const notificationsOf = (approvalId) => db.db.prepare('SELECT id FROM notifications WHERE approval_id = ?').all(approvalId).map((n) => n.id);
  approvals.onAsked = (row) =>
    notifications.notify({ kind: 'approval', priority: 'high', title: tr('Une action attend votre accord', 'An action needs your consent'), body: row.reason, approvalId: row.id, runId: row.run_id, agentId: row.run_id ? queue.get(row.run_id)?.agent_id : '', conversationId: row.conversation_id, sourceType: 'approval', sourceId: row.id });

  const events = new EventWatcher({
    db,
    queue,
    notifications: { notify: tell },
    held,
    secrets,
    roots: () => (connector('filesystem')?.enabled ? connector('filesystem').config.allowedPaths || [] : []),
    allowPrivate: () => connector('http_rest')?.config?.allowPrivateNetwork === true,
    onChange: () => broadcast({ type: 'sources_updated' }),
    ...options.events,
  });
  const gateway = new ChannelGateway({
    db,
    agents,
    queue,
    approvals,
    memory,
    scheduler,
    workspace,
    models: listModels,
    secrets,
    setAgentStatus: (id, status) => setAgentStatus(id, status),
    setPaused: ({ paused }) => setPaused({ ...proactivity(db), paused }),
    onChange: () => broadcast({ type: 'channels_updated' }, () => null),
    ...options.gateway,
  });
  for (const c of [telegram, discord, slack, whatsapp, ...more]) gateway.add(c);
  gatewayRef = gateway;
  // One bot per agent: same classes, an id `kind@agent`, its own keys and settings.
  gateway.makeBot = (kind, agentId) => {
    const deps = { db, approvals, agentId, onChange: () => broadcast({ type: 'channels_updated' }, () => null) };
    if (kind === 'telegram') return new TelegramChannel({ ...deps, ...options.telegram, agentId });
    if (kind === 'discord') return new DiscordChannel({ ...deps, ...options.discord, agentId });
    if (kind === 'slack') return new SlackChannel({ ...deps, ...options.slack, agentId });
    if (MORE[kind]) return new MORE[kind]({ ...deps, ...options[kind], agentId });
    return new WhatsAppChannel({ ...deps, ...options.whatsapp, agentId });
  };
  gateway.restoreBots();
  const heartbeat = new Heartbeat({ db, router, context, queue, approvals, memory, notifications, events, agents, workspace, tell, secrets });
  gateway.onFeedback = (id, kind) => heartbeat.feedback(id, kind);
  gateway.onProposal = (id, index) => {
    const n = notifications.get(id);
    const proposal = n?.payload?.actions?.[index];
    if (!proposal) return tr('Cette proposition n’existe plus.', 'This proposal no longer exists.');
    if (proactivity(db).paused) return tr('OpenLab est en pause.', 'OpenLab is paused.');
    // An ordinary run: what has an effect still asks. Pressed twice, it starts once.
    const run = heartbeat.startAction(proposal, null, n.agent_id, `proposal:${id}:${index}`);
    notifications.mark([id], 'read');
    return run ? tr(`C’est lancé : ${proposal.title}`, `Started: ${proposal.title}`) : tr('Déjà lancé.', 'Already started.');
  };

  // A helper is never trusted with a site its parent would have to ask about.
  const delegate = createDelegate({ db, router, context, queue, media, egress: (name, args) => Boolean(egressHost(db, name, args, mcpServer)) });
  const startedAt = new Date().toISOString();
  const health = () => healthReport({ db, queue, scheduler, models, notifications, heartbeat, events, memory, channels: gateway, mcp: context.mcp, startedAt });
  let pruned = '';

  let builder = null;
  let chores = null;

  /** Pause, start again or archive one agent: the others go on. */
  const setAgentStatus = (id, status) => {
    const a = agents.setStatus(id, status);
    if (status !== 'active') queue.stopAgent(id);
    else queue.kick();
    return a;
  };

  /** What the icon next to the clock says, and what quitting would stop. */
  const trayState = () => {
    const c = queue.counts();
    return { paused: proactivity(db).paused, running: c.running + c.queued, waiting: c.waiting_approval, agents: agents.actives().filter((a) => a.proactivity.enabled).length };
  };

  const tracking = new Tracking({ db, queue, agents, approvals, notifications, setAgentStatus, onTakenBack: () => api.onTakenBack?.() });
  models.tracking = tracking;

  /** Kill switch: kept across restarts, obeyed by everything that starts without the user. */
  const setPaused = ({ paused, tasksPaused }) => {
    const value = { ...proactivity(db), paused: Boolean(paused), tasksPaused: Boolean(tasksPaused) };
    db.setSetting('proactivity', value);
    if (value.paused) queue.stopRunning('pause');
    else queue.kick();
    broadcast({ type: 'settings_updated', key: 'proactivity', value });
    onState(trayState());
    return { proactivity: value };
  };

  const api = {
    /** The builder needs parts that are made after this one. */
    setBuilder: (b) => (builder = b),
    setFollow: (f) => (followStudy = f),
    queue,
    approvals,
    scheduler,
    notifications,
    telegram,
    memory,
    heartbeat,
    events,
    models,
    tracking,
    setPaused,
    delegate,
    routes: createProactiveRoutes({ builder: () => builder, tracking, journal: (...a) => api.journal(...a), onTakenBack: () => api.onTakenBack(), queue, db, approvals, memory, notifications, heartbeat, events, telegram, health, setPaused, workspace, agents, scheduler, setAgentStatus, gateway, searchLog, skillJournal }),
    gateway,
    agents,
    setAgentStatus,
    tell,
    start() {
      scheduler.start();
      queue.start();
      gateway.start();
      chores = setInterval(() => {
        approvals.expire();
        workspace?.sync(); // files edited by hand
        gateway.start(); // allowed again after the local-only mode
        processDue({ memory, queue, notifications: { notify: tell }, db, held });
        events.tick().catch((err) => console.error('[OpenLab] Sources :', err.message));
        heartbeat.tick();
        notifications.tick();
        const today = new Date().toDateString();
        if (pruned !== today) {
          prune(db);
          for (const a of agents.actives()) if (a.options.keep_days) memory.expire(a.id, a.options.keep_days);
        }
        pruned = today;
      }, options.choresMs || 15_000);
      chores.unref?.();
      onState(trayState());
    },
    /** The computer wakes up: what was due meanwhile is looked at now, not at the next timer. */
    resume() {
      scheduler.reconcile();
      processDue({ memory, queue, notifications: { notify: tell }, db, held });
      queue.retryNow('transient');
    },
    /** The account was unlocked: runs that needed an online model can go. */
    unlocked() {
      queue.retryNow('locked');
    },
    async stop() {
      scheduler.stop();
      clearInterval(chores);
      const closing = gateway.stop();
      clearTimeout(announce);
      await queue.stop();
      await closing;
      await notifications.flushing;
      clearTimeout(announce);
    },
  };
  return api;
}

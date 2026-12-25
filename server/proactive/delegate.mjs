// A run can hand a piece of work to a helper: one level deep, a few times, with a time limit and a budget. It reads, and
// works in the closed box: the files it makes there go with the answer. Anything that needs the user goes through the main run.
import { classifyTool } from '../security/policy.mjs';
import { searchReport } from '../connectors/report.mjs';
import { joinedNote } from '../files/total.mjs';
import { filesMade, wantedFiles } from '../files/wanted.mjs';
import { Sandbox } from '../sandbox/sandbox.mjs';
import { tr } from '../i18n.mjs';
import { callOptions } from '../agents/options.mjs';
import { isLocalModel } from './agent.mjs';
import { proactivity } from './policy.mjs';

export const DELEGATE_TOOL = 'delegate_task';
const LOCAL_MS = 10 * 60_000; // a model of this computer may be slow, and costs nothing

/** @param {{id:string,name:string,does:string}[]} [helpers] the specialists of this agent */
export const delegateTool = (helpers = []) => ({
  name: DELEGATE_TOOL,
  source: 'agent',
  description: tr(
    'Confier une recherche, une lecture ou un calcul à un assistant. Il lit, calcule et crée des fichiers dans la boîte fermée : ses fichiers sont joints à ta réponse. Il n’agit pas au-dehors, ne voit pas cette conversation et rend un objet JSON.',
    'Hand a search, a reading or a calculation to a helper. It reads, calculates and makes files in the closed box: its files are joined to your answer. It does not act outside, does not see this conversation and returns a JSON object.'
  ),
  inputSchema: {
    type: 'object',
    properties: {
      ...(helpers.length ? { to: { type: 'string', enum: helpers.map((h) => h.name), description: `${tr('À qui', 'To whom')} : ${helpers.map((h) => `${h.name} (${[h.does || h.name, h.when].filter(Boolean).join(' ; ')})`).join(' ; ')}` } } : {}),
      task: { type: 'string', description: tr('Consigne complète, avec tout ce qu’il faut savoir', 'Full instruction, with everything there is to know') } },
    required: helpers.length ? ['to', 'task'] : ['task'],
  },
});

/** Only the tools its user left this specialist, among those of the agent. */
export const helperOnly = (helper, tools) => (helper?.tools ? tools.filter((t) => helper.tools.some((k) => t.name === k || (k.endsWith('_') && t.name.startsWith(k)))) : tools);
/** What a specialist may use when work is handed to it: it reads, and works in the box. */
export const helperTools = (helper, tools) => helperOnly(helper, tools).filter((t) => ['read', 'sandbox'].includes(classifyTool(t.name, {}, t)));

/** Said to an agent that has specialists, wherever it can call them. */
export const delegateGuide = (helpers = []) =>
  helpers.length
    ? `\n\n${tr('[Tes spécialistes]', '[Your specialists]')}\n${helpers.map((h) => `- ${h.name} : ${h.does || h.name}${h.when ? `. ${tr('À appeler', 'Call it')} : ${h.when}` : ''}`).join('\n')}\n${tr(
        'Quand une demande touche au travail de l’un d’eux, confie-la-lui d’abord avec delegate_task, en lui donnant tout ce qu’il doit savoir. Ne fais pas son travail à sa place. Puis réponds avec ce qu’il rend.',
        'When a request touches the work of one of them, hand it to them first with delegate_task, giving everything they need to know. Do not do their work yourself. Then answer with what they return.'
      )}`
    : '';

/**
 * @param {{db:object, router:object, context:object, queue:object, egress:(name:string, args:object) => boolean}} deps
 */
export function createDelegate({ db, router, context, queue, egress, media = null }) {
  /** @returns {Promise<{status:'done'|'failed', result?:string, error?:string, tools_used?:string[]}>} */
  return async function delegate(parent, args, { signal, run = null, conversationId = '', since = '', maxCostUsd = 0, maxSearches = null, onSpent = () => {}, onRead = () => {} } = {}) {
    const cfg = proactivity(db).delegation;
    const task = String(args?.task || '').trim().slice(0, 8000);
    if (!task) throw new Error(tr('Consigne requise.', 'Instruction required.'));
    const boss = parent.agent || context.agents?.raw(parent.agent_id) || null;
    // A model forgets to say to whom: the only one there is, or the one its instruction names.
    const helpers = boss?.helpers?.filter((h) => h.on) || [];
    const said = String(args?.to || '').trim().toLowerCase();
    const named = helpers.filter((h) => task.toLowerCase().includes(h.name.toLowerCase()));
    const helper = helpers.find((h) => h.name.toLowerCase() === said) || (helpers.length === 1 ? helpers[0] : named.length === 1 ? named[0] : null);
    if (helpers.length && !helper && !cfg.enabled) throw new Error(tr(`À qui ? Donne « to » : ${helpers.map((h) => h.name).join(', ')}.`, `To whom? Give “to”: ${helpers.map((h) => h.name).join(', ')}.`));
    const model = helper?.model || parent.model;
    if (boss) context.agents.assertModel(boss, model);
    const used = queue.children(parent.id).filter((r) => r.created_at >= since);
    const most = boss?.options?.delegations || cfg.maxPerRun;
    if (used.length >= most) throw new Error(tr(`Limite de ${most} délégations atteinte.`, `Limit of ${most} delegations reached.`));
    const own = cfg.maxCostUsd - used.reduce((a, r) => a + (r.cost_usd || 0), 0);
    // The limit of the study that asks for it comes first.
    const left = maxCostUsd > 0 ? (cfg.maxCostUsd > 0 ? Math.min(own, maxCostUsd) : maxCostUsd) : own;
    if (cfg.maxCostUsd > 0 && left <= 0) throw new Error(tr('Budget des délégations atteint.', 'Delegation budget reached.'));

    return queue.inline({ kind: 'delegated', parentRunId: parent.id, title: `${helper ? `${helper.name} : ` : ''}${task.split('\n')[0]}`.slice(0, 120), trigger: 'delegated', model, projectId: parent.project_id, agentId: parent.agent_id, timeoutMs: helper && isLocalModel(db, model) ? Math.max(cfg.timeoutMs, LOCAL_MS) : cfg.timeoutMs, input: { prompt: task } }, signal, async ({ signal: own, step }) => {
      // The photos and videos of the conversation it works for: it looks at them itself.
      const chat = conversationId || /^chat:(.+)$/.exec(run?.box || '')?.[1];
      const looks = (chat && media?.tools(db.getConversation(chat)?.messages || [])) || [];
      const ctx = await context.build({ query: task, extraTools: looks, projectId: parent.project_id, interactive: false, agent: boss && { ...boss, helper }, cloud: !isLocalModel(db, model) });
      const tools = helperTools(helper, ctx.tools).filter((t) => maxSearches !== 0 || t.name !== 'connector_web_search');
      const open = new Map();
      const res = await router.streamChat({
        conversationId: '',
        messages: [{ role: 'user', content: task }],
        systemPrompt: ctx.systemPrompt,
        fullModelId: model,
        ...callOptions(boss?.options),
        tools,
        interactive: false,
        source: 'delegated',
        abortSignal: own,
        maxCostUsd: Math.max(0, left),
        maxSearches: maxSearches ? Math.min(maxSearches, boss?.max_searches || maxSearches) : boss?.max_searches,
        wanted: wantedFiles(task),
        run: {
          agentId: parent.agent_id,
          // Same place, so its files are those of the answer it works for.
          box: Sandbox.owner({ conversationId, run }),
          author: helper?.name || '',
          egress: ({ name, args: a }) => egress(name, a),
          // The same barrier as who it works for; it cannot ask, hence it does without.
          ...(run?.shield ? { shield: run.shield } : {}),
          ask: () => ({ allowed: false, reason: tr('Un assistant ne peut pas demander d’accord. Rends ce que tu as, et dis ce qui manque.', 'A helper cannot ask for consent. Return what you have, and say what is missing.') }),
        },
        onEvent: (ev) => {
          if (ev.type === 'tool_run') open.set(ev.id, step({ type: 'tool', name: ev.name, input: ev.args }));
          else if (ev.type === 'tool_result') {
            onRead(ev);
            open.get(ev.id)?.(ev.isError ? 'failed' : 'succeeded', { output: ev.output });
          }
        },
      });
      onSpent({ costUsd: res.cost.costUsd || 0, searches: searchReport(res.toolCalls)?.searches || 0 });
      const sources = searchReport(res.toolCalls)?.sources || [];
      const files = filesMade(res.toolCalls).map((name) => ({ name }));
      return { text: res.text, costUsd: res.cost.costUsd, value: { status: 'done', result: res.text.slice(0, 12_000), tools_used: [...new Set(res.toolCalls.map((t) => t.name))], ...(files.length ? { joined_files: files, note: joinedNote() } : {}), ...(sources.length ? { sources } : {}) } };
    });
  };
}

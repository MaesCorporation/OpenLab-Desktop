// A run can hand a piece of reading to a helper: one level deep, a few times, with a time limit,
// a budget, and reading tools only. Anything that needs the user goes through the main run.
import { classifyTool } from '../security/policy.mjs';
import { searchReport } from '../connectors/report.mjs';
import { tr } from '../i18n.mjs';
import { isLocalModel } from './agent.mjs';
import { proactivity } from './policy.mjs';

export const DELEGATE_TOOL = 'delegate_task';

/** @param {{id:string,name:string,does:string}[]} [helpers] the specialists of this agent */
export const delegateTool = (helpers = []) => ({
  name: DELEGATE_TOOL,
  source: 'agent',
  description: tr(
    'Confier une recherche ou une lecture indépendante à un assistant. Il ne peut que lire, ne voit pas cette conversation et rend un objet JSON.',
    'Hand an independent search or reading to a helper. It can only read, does not see this conversation and returns a JSON object.'
  ),
  inputSchema: {
    type: 'object',
    properties: {
      ...(helpers.length ? { to: { type: 'string', enum: helpers.map((h) => h.name), description: `${tr('À qui', 'To whom')} : ${helpers.map((h) => `${h.name} (${h.does || h.name})`).join(' ; ')}` } } : {}),
      task: { type: 'string', description: tr('Consigne complète, avec tout ce qu’il faut savoir', 'Full instruction, with everything there is to know') } },
    required: ['task'],
  },
});

/**
 * @param {{db:object, router:object, context:object, queue:object, egress:(name:string, args:object) => boolean}} deps
 */
export function createDelegate({ db, router, context, queue, egress }) {
  /** @returns {Promise<{status:'done'|'failed', result?:string, error?:string, tools_used?:string[]}>} */
  return async function delegate(parent, args, { signal } = {}) {
    const cfg = proactivity(db).delegation;
    const task = String(args?.task || '').trim().slice(0, 8000);
    if (!task) throw new Error(tr('Consigne requise.', 'Instruction required.'));
    const boss = context.agents?.raw(parent.agent_id) || null;
    const helper = boss?.helpers?.find((h) => h.on && h.name.toLowerCase() === String(args?.to || '').trim().toLowerCase()) || null;
    const model = helper?.model || parent.model;
    if (boss) context.agents.assertModel(boss, model);
    const used = queue.children(parent.id);
    if (used.length >= cfg.maxPerRun) throw new Error(tr(`Limite de ${cfg.maxPerRun} délégations atteinte.`, `Limit of ${cfg.maxPerRun} delegations reached.`));
    const left = cfg.maxCostUsd - used.reduce((a, r) => a + (r.cost_usd || 0), 0);
    if (cfg.maxCostUsd > 0 && left <= 0) throw new Error(tr('Budget des délégations atteint.', 'Delegation budget reached.'));

    return queue.inline({ kind: 'delegated', parentRunId: parent.id, title: `${helper ? `${helper.name} : ` : ''}${task.split('\n')[0]}`.slice(0, 120), trigger: 'delegated', model, projectId: parent.project_id, agentId: parent.agent_id, timeoutMs: cfg.timeoutMs, input: { prompt: task } }, signal, async ({ signal: own, step }) => {
      const ctx = await context.build({ query: task, projectId: parent.project_id, interactive: false, agent: boss && { ...boss, helper }, cloud: !isLocalModel(db, model) });
      const tools = ctx.tools.filter((t) => classifyTool(t.name, {}, t) === 'read');
      const open = new Map();
      const res = await router.streamChat({
        conversationId: '',
        messages: [{ role: 'user', content: task }],
        systemPrompt: ctx.systemPrompt,
        fullModelId: model,
        tools,
        interactive: false,
        source: 'delegated',
        abortSignal: own,
        maxCostUsd: Math.max(0, left),
        maxSearches: context.agents?.raw(parent.agent_id)?.max_searches,
        run: {
          agentId: parent.agent_id,
          egress: ({ name, args: a }) => egress(name, a),
          ask: () => ({ allowed: false, reason: tr('Un assistant ne peut pas demander d’accord. Rends ce que tu as, et dis ce qui manque.', 'A helper cannot ask for consent. Return what you have, and say what is missing.') }),
        },
        onEvent: (ev) => {
          if (ev.type === 'tool_run') open.set(ev.id, step({ type: 'tool', name: ev.name, input: ev.args }));
          else if (ev.type === 'tool_result') open.get(ev.id)?.(ev.isError ? 'failed' : 'succeeded', { output: ev.output });
        },
      });
      const sources = searchReport(res.toolCalls)?.sources || [];
      return { text: res.text, costUsd: res.cost.costUsd, value: { status: 'done', result: res.text.slice(0, 12_000), tools_used: [...new Set(res.toolCalls.map((t) => t.name))], ...(sources.length ? { sources } : {}) } };
    });
  };
}

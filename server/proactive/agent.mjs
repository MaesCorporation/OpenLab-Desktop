// Runs one request to its end without a user: same context, same tools, same history as the chat.
import { withAttachments } from '../ai/attachments.mjs';
import { totalInput } from '../ai/usage.mjs';
import { unconfirmed } from '../ai/trace.mjs';
import { Sandbox } from '../sandbox/sandbox.mjs';
import { wantedFiles } from '../files/wanted.mjs';
import { isLocalProvider, parseModelId } from '../ai/router.mjs';
import { ENGINE_PROVIDER_ID } from '../engine/engine.mjs';
import { extractArtifactsFromMarkdown, planArtifactWrites } from '../artifact/extract.mjs';
import { callOptions, missingSources } from '../agents/options.mjs';
import { NOTHING_NEW } from './context.mjs';
import { capability } from './policy.mjs';
import { searchReport } from '../connectors/report.mjs';
import { browserReport } from '../browser/report.mjs';
import { tr } from '../i18n.mjs';

/** Per-message usage record (stored in messages.usage_json, shown under the reply). */
export function messageUsage(result) {
  return {
    input: result.usage.input,
    cacheRead: result.usage.cacheRead,
    cacheWrite: result.usage.cacheWrite,
    output: result.usage.output,
    reasoning: result.usage.reasoning,
    estimated: result.usage.estimated,
    costUsd: result.cost.costUsd,
    costKnown: result.cost.known,
    costSource: result.cost.source,
    priceSource: result.priceSource,
    price: result.price,
    latencyMs: result.latencyMs,
    firstTokenMs: result.firstTokenMs,
    tokensPerSec: result.tokensPerSec,
    rounds: result.rounds,
    toolsDisabled: result.toolsDisabled || false,
  };
}

/** What the searches of an answer gave. `blocked`: why it could not search at all. */
export const searchOf = (result, blocked = '') => searchReport(result.toolCalls) || (blocked ? { status: 'blocked', engine: '', searches: 0, message: blocked, sources: [] } : null);

/** Files the user joined to a conversation: naming them is not pretending. */
export const attachedNames = (messages) => messages.flatMap((m) => (m.attachments || []).map((a) => a.name || '')).filter(Boolean);

/** The `messages` row of an answer. */
/** `known` null: its outputs are not all seen (an official program), so nothing is said to be missing. `made`: the files it made. `texts`: what the model was given to read, to tell a figure or a link it made up. */
export const answerMessage = (conversationId, result, content = result.text, search = searchOf(result), documents = [], { made = [], known = [], texts = null } = {}) => ({
  conversation_id: conversationId,
  role: 'assistant',
  content,
  model: result.model,
  provider: result.provider,
  tokens_in: totalInput(result.usage),
  tokens_out: result.usage.output,
  cost_usd: result.cost.costUsd ?? 0,
  tool_calls: result.toolCalls,
  usage: messageUsage(result),
  ...withMeta(search, documents, browserReport(result.toolCalls), result.reasoning, result.trace, unconfirmed(content, result.toolCalls, { files: known && [...made.map((f) => f.name), ...known], texts }), made, { regime: result.regime, verified: result.verified, check: result.check }),
});
const withMeta = (search, documents, browser, reasoning, trace, claims = [], files = [], more = {}) => {
  // The thinking level is written down only with the parameter that was really sent.
  const thought = reasoning?.sent ? reasoning : null;
  const extra = Object.fromEntries(Object.entries(more).filter(([, v]) => v));
  return Object.keys(extra).length || search || documents.length || browser || thought || trace || claims.length || files.length
    ? { meta: { ...extra, ...(search ? { search } : {}), ...(documents.length ? { documents } : {}), ...(browser ? { browser } : {}), ...(thought ? { reasoning: thought } : {}), ...(trace ? { trace } : {}), ...(claims.length ? { unconfirmed: claims } : {}), ...(files.length ? { files } : {}) } }
    : {};
};

/** Artifacts of an answer: new ones are created, known ones (same id or title in this conversation) get a new version. */
export function saveArtifacts(db, conversationId, messageId, text) {
  const all = db.listArtifacts();
  const known = all.filter((a) => a.conversation_id === conversationId);
  const projectId = db.getConversation(conversationId)?.project_id;
  const elsewhere = all.filter((a) => a.conversation_id !== conversationId && (!a.conversation_id || (projectId && a.project_id === projectId)));
  return planArtifactWrites(extractArtifactsFromMarkdown(text), known, elsewhere).map(({ target, art: { ref: _ref, ...data } }) =>
    // The one changed from another conversation keeps the message it comes from.
    db.upsertArtifact({ ...data, ...(target ? { id: target } : {}), conversation_id: conversationId, ...(elsewhere.some((a) => a.id === target) ? {} : { message_id: messageId }) })
  );
}

/** Does this model run on the computer or the local network? */
export function isLocalModel(db, fullModelId) {
  const { providerId } = parseModelId(fullModelId);
  if (providerId === ENGINE_PROVIDER_ID) return true;
  const provider = db.listProviders().find((p) => p.id === providerId);
  return Boolean(provider && isLocalProvider(provider));
}

/**
 * @param {{db:object, router:object, context:import('./context.mjs').ContextBuilder, afterUsage:()=>void}} deps
 */
export function createAgent({ db, router, context, afterUsage, made = null, media = null }) {
  /**
   * @param {object} p
   * @param {string} p.prompt
   * @param {string} p.title          title of the conversation, when there is none yet
   * @param {string} p.model          full model id (context.modelFor)
   * @param {string} [p.conversationId] conversation of an earlier attempt of the same run
   * @param {object} [p.resume]       state saved by `onCheckpoint`
   * @param {object|null} [p.agent]   agent that works
   * @param {boolean} [p.history]     answer the last message of the conversation, knowing the ones before
   * @param {'private'|'group'} [p.audience]
   * @param {object} [p.run]          how tools get approved without a user (queue.mjs)
   * @returns {Promise<{suspended?:{approvalId:string}, checkpoint?:object, text:string, nothingNew:boolean, conversationId:string, costUsd:number|null, model:string, unavailable:object[]}>}
   */
  return async function runAgent({
    prompt,
    title,
    model,
    projectId = null,
    skillIds = [],
    executionMode = 'Auto',
    previous = [],
    source = 'task',
    conversationId = '',
    resume = null,
    run = null,
    onStart = () => {},
    onEvent = () => {},
    onCheckpoint = null,
    abortSignal,
    maxCostUsd = 0,
    extraTools = [],
    agent = null,
    history = false,
    audience = 'private',
    /** One block of an agent (server/agents/flow.mjs): its tools, its temperature, its title in the conversation. */
    block = null,
  }) {
    let conv = conversationId ? db.getConversation(conversationId) : null;
    if (!conv) {
      conv = db.createConversation({ title, project_id: projectId, model, execution_mode: executionMode, icon_type: 'task', agent_id: agent?.id, hidden: Boolean(agent) });
      db.addMessage({ conversation_id: conv.id, role: 'user', content: prompt });
    }
    const looks = media?.tools(conv.messages) || [];
    const ctx = await context.build({ query: prompt, projectId, skillIds, interactive: false, artifactsOf: conv.id, previous, cloud: !isLocalModel(db, model), extraTools: [...extraTools, ...looks], agent, audience, channel: history, onSkill: (s) => !resume && context.skills.log({ skillId: s.id, name: s.name, event: 'loaded', agentId: agent?.id, conversationId: conv.id, runId: run?.runId }) });
    onStart({ conversationId: conv.id, sensitive: ctx.sensitive, unavailable: ctx.unavailable });

    const assistant = db.getSetting('assistant', {}) || {};
    const since = new Date().toISOString();
    let result;
    try {
      // A long conversation: its end is what matters.
      const past = conv.messages.slice(-40);
      const read = async (apart) =>
        media && past.some((m) => m.role === 'user')
          ? (await media.prepare({ conversationId: conv.id, messages: past, model, automatic: true, apart, onEvent, signal: abortSignal, save: (id, seen) => db.noteSeen(conv.id, id, seen) })).messages
          : withAttachments(past);
      const ask = async (apart = false) => router.streamChat({
        conversationId: conv.id,
        messages: history ? (await read(apart)).filter((m, i, all) => all.slice(0, i + 1).some((x) => x.role === 'user')) : [{ role: 'user', content: prompt }],
        systemPrompt: ctx.systemPrompt,
        fullModelId: model,
        maxTokens: assistant.maxTokens ?? 0,
        ...callOptions(agent?.options),
        temperature: block?.temperature ?? agent?.options?.temperature ?? assistant.temperature ?? 0.7,
        reasoningEffort: agent?.reasoning || '',
        executionMode,
        interactive: false,
        tools: block ? block.tools(ctx.tools) : ctx.tools,
        source,
        onEvent,
        run,
        resume,
        onCheckpoint,
        abortSignal,
        maxCostUsd,
        maxSearches: agent?.max_searches,
        unavailable: ctx.unavailable,
        wanted: block ? [] : wantedFiles(history ? conv.messages.findLast((m) => m.role === 'user')?.content : prompt, attachedNames(conv.messages)),
      });
      result = await ask().catch((err) => {
        if (!err.pictures || abortSignal?.aborted || resume) throw err;
        return ask(true);
      });
    } finally {
      afterUsage();
    }
    const done = { conversationId: conv.id, costUsd: result.cost.costUsd, model, unavailable: ctx.unavailable };
    if (result.suspended) return { ...done, suspended: result.suspended, checkpoint: result.checkpoint, text: result.text, nothingNew: false };

    if (!result.text.trim() && !result.toolCalls.length) {
      // Small models do that now and then: it is not a result, and another try often works.
      const why = result.truncated
        ? tr('Le modèle a atteint sa limite avant de répondre.', 'The model reached its limit before answering.')
        : tr('Le modèle n’a rien répondu.', 'The model answered nothing.');
      throw Object.assign(new Error(why), { retry: true, partial: { costUsd: result.cost.costUsd } });
    }
    const nothingNew = result.text.trimStart().startsWith(NOTHING_NEW);
    const search = searchOf(result, ctx.searchBlocked);
    const said = nothingNew ? result.text.trimStart().slice(NOTHING_NEW.length).trim() : result.text;
    // Asked for by its user: the sources are there, or their absence is said. A step in the middle is not an answer.
    const text = said + (agent?.options?.cite && !nothingNew && (!block || block.last) ? missingSources(said, { search, documents: ctx.documents }) : '');
    const id = crypto.randomUUID();
    const files = made
      ? await made.collect({ owner: Sandbox.owner({ conversationId: conv.id, run }), since: (!block || block.last) && run?.startedAt ? run.startedAt : since, messageId: id, author: agent?.name || '', model: result.model, text })
      : [];
    const proof = { made: files, known: attachedNames(conv.messages), texts: [ctx.systemPrompt, prompt, ...conv.messages.map((m) => m.content), ...(made ? await made.figures(files) : [])] };
    const saved = db.addMessage({ ...answerMessage(conv.id, result, block ? `**${block.title}**\n\n${text}` : text, search, ctx.documents, proof), id });
    db.attachUsageToMessage(result.usageLogId, saved.id);
    if (capability(db, 'artifactsEnabled')) saveArtifacts(db, conv.id, saved.id, text);
    return { ...done, text, nothingNew, search, executed: result.toolCalls };
  };
}

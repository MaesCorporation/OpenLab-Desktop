// Provider wire protocols, replayed by a scripted mock server that follows each
// provider's documented streaming format. Checks: usage parsing, cost, and the
// exact shape of the follow-up request in tool loops (Anthropic / Gemini /
// Ollama / OpenAI), which is where real providers reject malformed histories.
import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import http from 'node:http';
import { LocalDB } from '../../server/db.mjs';
import { AIRouter } from '../../server/ai/router.mjs';
import { computeCost, fromAnthropicUsage, fromGeminiUsage, fromOpenAIUsage, fromOllamaChunk } from '../../server/ai/usage.mjs';
import { referenceIds, fromOpenRouterModel, PricingService } from '../../server/ai/pricing.mjs';
import { ollamaContextFromShow } from '../../server/ai/catalog.mjs';
import { tempDir } from '../security/helpers.mjs';

const sse = (events) => events.map((e) => (typeof e === 'string' ? e : `data: ${JSON.stringify(e)}\n\n`)).join('');
const anthropicSse = (events) => events.map((e) => `event: ${e.type}\ndata: ${JSON.stringify(e)}\n\n`).join('');
const ndjson = (lines) => lines.map((l) => JSON.stringify(l)).join('\n') + '\n';

/** Mock server: each call pops the next scripted response and records the request body. */
async function mockServer(script) {
  const requests = [];
  const server = http.createServer((req, res) => {
    let body = '';
    req.on('data', (c) => (body += c));
    req.on('end', () => {
      requests.push({ url: req.url, headers: req.headers, body: body ? JSON.parse(body) : null });
      const step = script.shift();
      if (!step) {
        res.writeHead(500);
        return res.end('no more scripted responses');
      }
      res.writeHead(step.status || 200, { 'Content-Type': step.type || 'text/event-stream' });
      res.end(step.body);
    });
  });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  return { url: `http://127.0.0.1:${server.address().port}`, requests, close: () => new Promise((r) => server.close(r)) };
}

const PRICE = { in: 3, out: 15, cacheRead: 0.3, cacheWrite: 3.75 };
let db;
let mock;
beforeEach(() => {
  db = new LocalDB(tempDir());
});
afterEach(async () => {
  await mock?.close();
  mock = null;
  db.close();
});

function provider(id, type, url) {
  db.upsertProvider({ id, name: id, type, base_url: url, api_key: 'test-key-123456', enabled: true, config: { kind: 'cloud' } });
}

const readTool = [{ name: 'connector_fs_read', description: 'lire', inputSchema: { type: 'object', properties: { filePath: { type: 'string' } } } }];

function router({ price = PRICE } = {}) {
  return new AIRouter(db, async (name, args) => ({ ok: true, name, args }), null, { resolvePrice: async () => ({ price, source: 'override' }) });
}

describe('usage normalization (documented field semantics)', () => {
  it('OpenAI: prompt_tokens includes cached tokens', () => {
    expect(fromOpenAIUsage({ prompt_tokens: 100, completion_tokens: 20, prompt_tokens_details: { cached_tokens: 40 }, completion_tokens_details: { reasoning_tokens: 5 } })).toMatchObject({
      input: 60,
      cacheRead: 40,
      output: 20,
      reasoning: 5,
      reportedCostUsd: null,
    });
  });
  it('OpenRouter: reported cost wins over computed cost', () => {
    const u = fromOpenRouterUsageFixture();
    expect(u.reportedCostUsd).toBe(0.0012);
    expect(computeCost(u, PRICE)).toEqual({ costUsd: 0.0012, known: true, source: 'reported' });
  });
  it('DeepSeek cache hit fields', () => {
    expect(fromOpenAIUsage({ prompt_tokens: 50, completion_tokens: 10, prompt_cache_hit_tokens: 30, prompt_cache_miss_tokens: 20 })).toMatchObject({ input: 20, cacheRead: 30 });
  });
  it('Anthropic: input excludes cache; message_delta is cumulative and overrides', () => {
    const u = fromAnthropicUsage({ input_tokens: 10, cache_read_input_tokens: 500, cache_creation_input_tokens: 0, output_tokens: 1 }, { output_tokens: 42 });
    expect(u).toMatchObject({ input: 10, cacheRead: 500, cacheWrite: 0, output: 42 });
    expect(computeCost(u, PRICE).costUsd).toBeCloseTo((10 * 3 + 500 * 0.3 + 42 * 15) / 1e6, 12);
  });
  it('Gemini: promptTokenCount includes cache; thoughts billed as output', () => {
    expect(fromGeminiUsage({ promptTokenCount: 120, cachedContentTokenCount: 100, candidatesTokenCount: 30, thoughtsTokenCount: 70 })).toMatchObject({
      input: 20,
      cacheRead: 100,
      output: 100,
      reasoning: 70,
    });
  });
  it('Ollama final chunk', () => {
    expect(fromOllamaChunk({ done: true, prompt_eval_count: 26, prompt_eval_cached_count: 6, eval_count: 298, eval_duration: 3_000_000_000 })).toMatchObject({
      input: 20,
      cacheRead: 6,
      output: 298,
      evalDurationMs: 3000,
    });
    expect(fromOllamaChunk({ done: false })).toBeNull();
  });
  it('unknown price → cost unknown, never invented; local → free', () => {
    const u = { input: 10, cacheRead: 0, cacheWrite: 0, output: 10, reasoning: 0, reportedCostUsd: null, estimated: false };
    expect(computeCost(u, null)).toEqual({ costUsd: null, known: false, source: 'unknown' });
    expect(computeCost(u, null, { isLocal: true })).toEqual({ costUsd: 0, known: true, source: 'local' });
  });
});

function fromOpenRouterUsageFixture() {
  return fromOpenAIUsage({ prompt_tokens: 10, completion_tokens: 15, cost: 0.0012, prompt_tokens_details: { cached_tokens: 2 } });
}

describe('OpenAI-compatible protocol', () => {
  it('asks for usage in the stream, runs the tool loop, logs frozen prices', async () => {
    mock = await mockServer([
      {
        body: sse([
          { choices: [{ index: 0, delta: { tool_calls: [{ index: 0, id: 'call_A', type: 'function', function: { name: 'connector_fs_read', arguments: '{"filePath":' } }] } }] },
          { choices: [{ index: 0, delta: { tool_calls: [{ index: 0, function: { arguments: '"/x"}' } }] } }] },
          { choices: [], usage: { prompt_tokens: 100, completion_tokens: 10, prompt_tokens_details: { cached_tokens: 0 } } },
          'data: [DONE]\n\n',
        ]),
      },
      {
        body: sse([
          { choices: [{ index: 0, delta: { content: 'Fini' } }] },
          { choices: [], usage: { prompt_tokens: 150, completion_tokens: 5, prompt_tokens_details: { cached_tokens: 100 } } },
          'data: [DONE]\n\n',
        ]),
      },
    ]);
    provider('oa', 'openai', `${mock.url}/v1`);
    const r = await router().streamChat({ conversationId: 'c1', messages: [{ role: 'user', content: 'lis /x' }], fullModelId: 'oa:gpt-test', tools: readTool });

    expect(mock.requests[0].body.stream_options).toEqual({ include_usage: true });
    const second = mock.requests[1].body.messages;
    expect(second.at(-2)).toMatchObject({ role: 'assistant', tool_calls: [{ id: 'call_A', type: 'function', function: { name: 'connector_fs_read', arguments: '{"filePath":"/x"}' } }] });
    expect(second.at(-1)).toMatchObject({ role: 'tool', tool_call_id: 'call_A' });
    expect(r.text).toBe('Fini');
    expect(r.usage).toMatchObject({ input: 150, cacheRead: 100, output: 15, estimated: false });
    expect(r.cost.costUsd).toBeCloseTo((150 * 3 + 100 * 0.3 + 15 * 15) / 1e6, 12);

    const row = db.db.prepare('SELECT * FROM usage_logs').get();
    expect(row).toMatchObject({ price_in: 3, price_out: 15, price_cache_read: 0.3, tokens_cache_read: 100, is_estimated: 0, cost_known: 1, source: 'chat' });
  });

  it('a call written without end is stopped, never run, and never sent back broken', async () => {
    const same = (n) => ({ choices: [{ index: 0, delta: { tool_calls: [{ index: 0, function: { arguments: Array.from({ length: 10 }, (_, i) => `jeu.lancer(${i});\\n`).join('').repeat(n) } }] } }] });
    const begin = { choices: [{ index: 0, delta: { tool_calls: [{ index: 0, id: 'call_A', type: 'function', function: { name: 'connector_fs_read', arguments: '{"filePath":"' } }] } }] };
    const end = { choices: [{ index: 0, delta: { content: 'Fini' } }] };
    // The end of its stream says nothing: what was written is counted from what was read, up to the stop.
    mock = await mockServer([{ body: sse([begin, ...Array(200).fill(same(1)), { choices: [], usage: { prompt_tokens: 1, completion_tokens: 99_999 } }]) }, { body: sse([end, 'data: [DONE]\n\n']) }]);
    provider('oa', 'openai', `${mock.url}/v1`);
    const ran = [];
    const r = await new AIRouter(db, async (name, args) => ran.push([name, args]), null, { resolvePrice: async () => ({ price: PRICE, source: 'override' }) }).streamChat({ conversationId: 'c1', messages: [{ role: 'user', content: 'lis /x' }], fullModelId: 'oa:gpt-test', tools: readTool });
    expect(ran).toEqual([]);
    expect(r.text).toBe('Fini');
    expect(r.usage.output).toBeLessThan(5000);
    const second = mock.requests[1].body.messages;
    expect(second.at(-2).tool_calls[0].function.arguments).toBe('{}');
    expect(second.at(-1).content).toMatch(/Appel illisible/);
  });

  it('retries without stream_options when a local server rejects it, then estimates usage honestly', async () => {
    mock = await mockServer([
      { status: 400, type: 'application/json', body: '{"error":"unknown field stream_options"}' },
      { body: sse([{ choices: [{ index: 0, delta: { content: 'Bonjour à toi' } }] }, 'data: [DONE]\n\n']) },
    ]);
    provider('loc', 'openai-compat', `${mock.url}/v1`);
    const r = await router().streamChat({ conversationId: 'c', messages: [{ role: 'user', content: 'salut' }], fullModelId: 'loc:m' });
    expect(mock.requests[1].body.stream_options).toBeUndefined();
    expect(r.usage.estimated).toBe(true);
    expect(db.db.prepare('SELECT is_estimated FROM usage_logs').get().is_estimated).toBe(1);
  });

  it('disables tools for a model that does not support them instead of failing', async () => {
    mock = await mockServer([
      { status: 400, type: 'application/json', body: '{"error":{"message":"This model does not support tools"}}' },
      { body: sse([{ choices: [{ index: 0, delta: { content: 'ok' } }] }, { choices: [], usage: { prompt_tokens: 5, completion_tokens: 1 } }, 'data: [DONE]\n\n']) },
    ]);
    provider('oa', 'openai', `${mock.url}/v1`);
    const events = [];
    const r = await router().streamChat({ conversationId: 'c', messages: [{ role: 'user', content: 'x' }], fullModelId: 'oa:m', tools: readTool, onEvent: (e) => events.push(e) });
    expect(r.toolsDisabled).toBe(true);
    expect(mock.requests[1].body.tools).toBeUndefined();
    expect(events.some((e) => e.type === 'notice')).toBe(true);
  });

  it('OpenRouter: sends reasoning as an object and keeps the billed cost', async () => {
    mock = await mockServer([
      { body: sse([{ choices: [{ index: 0, delta: { content: 'hi' } }] }, { choices: [{ index: 0, delta: {}, finish_reason: 'stop' }], usage: { prompt_tokens: 10, completion_tokens: 2, cost: 0.00042 } }, 'data: [DONE]\n\n']) },
    ]);
    provider('openrouter', 'openrouter', `${mock.url}/api/v1`);
    const ai = router();
    ai.reasoningOf = async () => ({ levels: ['low', 'high'], default: 'low' });
    const r = await ai.streamChat({ conversationId: 'c', messages: [{ role: 'user', content: 'x' }], fullModelId: 'openrouter:vendor/model', reasoningEffort: 'high' });
    expect(mock.requests[0].body.reasoning).toEqual({ effort: 'high' });
    expect(r.reasoning).toEqual({ level: 'high', sent: { reasoning: { effort: 'high' } } });
    expect(r.cost).toEqual({ costUsd: 0.00042, known: true, source: 'reported' });
  });
});

describe('Anthropic protocol', () => {
  it('replays tool_use in the assistant turn and tool_result in the next user turn', async () => {
    mock = await mockServer([
      {
        body: anthropicSse([
          { type: 'message_start', message: { usage: { input_tokens: 20, cache_read_input_tokens: 1000, cache_creation_input_tokens: 0, output_tokens: 1 } } },
          { type: 'content_block_start', index: 0, content_block: { type: 'text', text: '' } },
          { type: 'content_block_delta', index: 0, delta: { type: 'text_delta', text: 'Je regarde.' } },
          { type: 'content_block_stop', index: 0 },
          { type: 'content_block_start', index: 1, content_block: { type: 'tool_use', id: 'toolu_01X', name: 'connector_fs_read', input: {} } },
          { type: 'content_block_delta', index: 1, delta: { type: 'input_json_delta', partial_json: '{"filePath":' } },
          { type: 'content_block_delta', index: 1, delta: { type: 'input_json_delta', partial_json: '"/x"}' } },
          { type: 'content_block_stop', index: 1 },
          { type: 'message_delta', delta: { stop_reason: 'tool_use' }, usage: { output_tokens: 30 } },
          { type: 'message_stop' },
        ]),
      },
      {
        body: anthropicSse([
          { type: 'message_start', message: { usage: { input_tokens: 80, cache_read_input_tokens: 1000, cache_creation_input_tokens: 0, output_tokens: 1 } } },
          { type: 'content_block_start', index: 0, content_block: { type: 'text', text: '' } },
          { type: 'content_block_delta', index: 0, delta: { type: 'text_delta', text: ' Terminé.' } },
          { type: 'content_block_stop', index: 0 },
          { type: 'message_delta', delta: { stop_reason: 'end_turn' }, usage: { output_tokens: 12 } },
          { type: 'message_stop' },
        ]),
      },
    ]);
    provider('anthropic', 'anthropic', `${mock.url}/v1`);
    const r = await router().streamChat({ conversationId: 'c', messages: [{ role: 'user', content: 'lis /x' }], systemPrompt: 'sys', fullModelId: 'anthropic:claude-test', tools: readTool });

    const first = mock.requests[0];
    expect(first.headers['x-api-key']).toBe('test-key-123456');
    expect(first.headers['anthropic-version']).toBe('2023-06-01');
    // The app's own instruction is kept first; the C1 notice about tool data follows.
    // Kept by Claude: the instructions, the tools, and the conversation up to its last message.
    const kept = { cache_control: { type: 'ephemeral' } };
    expect(first.body.system).toMatchObject([{ type: 'text', text: expect.stringMatching(/^sys[\s\S]*donnees_outil/), ...kept }]);
    expect(first.body.tools.at(-1)).toMatchObject(kept);
    expect(first.body.messages.at(-1).content.at(-1)).toMatchObject(kept);
    expect(first.body.tools[0]).toMatchObject({ name: 'connector_fs_read', input_schema: { type: 'object' } });

    const msgs = mock.requests[1].body.messages;
    expect(msgs.map((m) => m.role)).toEqual(['user', 'assistant', 'user']);
    expect(msgs[1].content).toEqual([
      { type: 'text', text: 'Je regarde.' },
      { type: 'tool_use', id: 'toolu_01X', name: 'connector_fs_read', input: { filePath: '/x' } },
    ]);
    expect(msgs[2].content[0]).toMatchObject({ type: 'tool_result', tool_use_id: 'toolu_01X' });
    expect(r.text).toBe('Je regarde.\n\n Terminé.');
    expect(r.usage).toMatchObject({ input: 100, cacheRead: 2000, output: 42 });
  });
});

describe('Gemini protocol', () => {
  it('sends the key in a header, replays raw model parts (thought signature) and answers with functionResponse', async () => {
    mock = await mockServer([
      {
        body: sse([
          { candidates: [{ content: { role: 'model', parts: [{ functionCall: { id: 'fc_1', name: 'connector_fs_read', args: { filePath: '/x' } }, thoughtSignature: 'SIG123' }] } }], usageMetadata: { promptTokenCount: 50, candidatesTokenCount: 5, thoughtsTokenCount: 10 } },
        ]),
      },
      {
        body: sse([
          { candidates: [{ content: { role: 'model', parts: [{ text: 'Voici ' }] } }] },
          { candidates: [{ content: { role: 'model', parts: [{ text: 'le contenu.' }] } }], usageMetadata: { promptTokenCount: 90, cachedContentTokenCount: 40, candidatesTokenCount: 8 } },
        ]),
      },
    ]);
    provider('gemini', 'gemini', `${mock.url}/v1beta`);
    const r = await router().streamChat({ conversationId: 'c', messages: [{ role: 'user', content: 'lis /x' }], fullModelId: 'gemini:gemini-test', tools: readTool });

    const first = mock.requests[0];
    expect(first.url).toBe('/v1beta/models/gemini-test:streamGenerateContent?alt=sse');
    expect(first.url).not.toContain('key=');
    expect(first.headers['x-goog-api-key']).toBe('test-key-123456');
    expect(first.body.tools[0].functionDeclarations[0]).toMatchObject({ name: 'connector_fs_read', parametersJsonSchema: { type: 'object' } });

    const contents = mock.requests[1].body.contents;
    expect(contents.map((c) => c.role)).toEqual(['user', 'model', 'user']);
    expect(contents[1].parts[0]).toEqual({ functionCall: { id: 'fc_1', name: 'connector_fs_read', args: { filePath: '/x' } }, thoughtSignature: 'SIG123' });
    // Tool results reach the model wrapped as untrusted data (risk C1).
    const fr = contents[2].parts[0].functionResponse;
    expect(fr).toMatchObject({ id: 'fc_1', name: 'connector_fs_read' });
    expect(fr.response.result).toContain('<donnees_outil nom="connector_fs_read" fiable="non">');
    expect(fr.response.result).toContain('"ok": true');
    expect(r.text).toBe('Voici le contenu.');
    expect(r.usage).toMatchObject({ input: 50 + 50, cacheRead: 40, output: 15 + 8, reasoning: 10 });
  });
});

describe('Ollama protocol', () => {
  it('gives long results of tools the room they need, instead of letting Ollama drop the call before them', async () => {
    const say = (message) => ({ type: 'application/x-ndjson', body: ndjson([{ message, done: false }, { message: { role: 'assistant', content: '' }, done: true }]) });
    const json = (body) => ({ type: 'application/json', body: JSON.stringify(body) });
    mock = await mockServer([
      say({ role: 'assistant', content: '', tool_calls: [{ function: { name: 'connector_fs_read', arguments: { filePath: '/x' } } }] }),
      json({ model_info: { 'llama.context_length': 8192 } }),
      json({ models: [{ model: 'llama-test', context_length: 4096 }] }),
      say({ role: 'assistant', content: 'ok' }),
    ]);
    db.upsertProvider({ id: 'ollama', name: 'Ollama', type: 'ollama', base_url: mock.url, enabled: true, config: { kind: 'local' } });
    const reads = new AIRouter(db, async () => 'a'.repeat(120_000), null, { resolvePrice: async () => ({ price: PRICE, source: 'override' }) });
    await reads.streamChat({ conversationId: 'c', messages: [{ role: 'user', content: 'x' }], fullModelId: 'ollama:llama-test', tools: readTool });
    const { options, messages } = mock.requests.at(-1).body;
    expect(options.num_ctx).toBe(8192);
    expect(messages.at(-2).tool_calls).toHaveLength(1);
    expect(messages.at(-1).content.length).toBeLessThan(13_000);
    expect(messages.at(-1).content).toContain('coupé');
  });

  it('keeps the assistant tool_calls and the tool result in history; tokens/s from eval_duration', async () => {
    mock = await mockServer([
      {
        type: 'application/x-ndjson',
        body: ndjson([
          { message: { role: 'assistant', content: '', tool_calls: [{ function: { name: 'connector_fs_read', arguments: { filePath: '/x' } } }] }, done: false },
          { message: { role: 'assistant', content: '' }, done: true, prompt_eval_count: 30, eval_count: 10, eval_duration: 500_000_000 },
        ]),
      },
      {
        type: 'application/x-ndjson',
        body: ndjson([
          { message: { role: 'assistant', content: 'ok' }, done: false },
          { message: { role: 'assistant', content: '' }, done: true, prompt_eval_count: 60, eval_count: 40, eval_duration: 1_500_000_000 },
        ]),
      },
    ]);
    db.upsertProvider({ id: 'ollama', name: 'Ollama', type: 'ollama', base_url: mock.url, enabled: true, config: { kind: 'local' } });
    const r = await router().streamChat({ conversationId: 'c', messages: [{ role: 'user', content: 'x' }], fullModelId: 'ollama:llama-test', tools: readTool });
    const hist = mock.requests[1].body.messages;
    expect(hist.at(-2)).toMatchObject({ role: 'assistant', tool_calls: [{ function: { name: 'connector_fs_read', arguments: { filePath: '/x' } } }] });
    expect(hist.at(-1)).toMatchObject({ role: 'tool', tool_name: 'connector_fs_read' });
    expect(r.cost).toEqual({ costUsd: 0, known: true, source: 'local' });
    expect(r.tokensPerSec).toBe(25); // 50 tokens / 2 s of eval
  });

  it('reads the context length from /api/show model_info', () => {
    expect(ollamaContextFromShow({ model_info: { 'general.architecture': 'llama', 'llama.context_length': 131072 } })).toBe(131072);
    expect(ollamaContextFromShow({})).toBeNull();
  });
});

describe('pricing', () => {
  it('maps OpenRouter per-token prices to per-million and treats variable prices as unknown', () => {
    const m = fromOpenRouterModel({ id: 'a/b', pricing: { prompt: '0.000003', completion: '0.000015', input_cache_read: '0.0000003' }, context_length: 200000, supported_parameters: ['tools'] });
    expect(m.price).toEqual({ in: 3, out: 15, cacheRead: 0.3, cacheWrite: null });
    expect(m.supportsTools).toBe(true);
    expect(fromOpenRouterModel({ id: 'openrouter/auto', pricing: { prompt: '-1', completion: '-1' } }).price).toBeNull();
  });

  it('builds reference ids for direct providers (dates stripped, versions dotted)', () => {
    expect(referenceIds('anthropic', 'claude-sonnet-4-5-20250929')).toContain('anthropic/claude-sonnet-4.5');
    expect(referenceIds('openai', 'gpt-test')).toEqual(['openai/gpt-test']);
    expect(referenceIds('groq', 'x')).toEqual([]);
  });

  it('user override > OpenRouter reference > unknown; works offline', async () => {
    const svc = new PricingService(db, {
      fetchImpl: async () => ({ ok: true, json: async () => ({ data: [{ id: 'openai/gpt-x', pricing: { prompt: '0.000001', completion: '0.000002' } }] }) }),
    });
    const p = { id: 'openai', type: 'openai' };
    expect(await svc.resolve(p, 'gpt-x')).toMatchObject({ source: 'openrouter-reference', price: { in: 1, out: 2 } });
    expect(await svc.resolve(p, 'gpt-unknown')).toEqual({ price: null, source: 'unknown' });
    db.setSetting('modelPrices', { 'openai:gpt-x': { in: 9, out: 10 } });
    expect(await svc.resolve(p, 'gpt-x')).toMatchObject({ source: 'override', price: { in: 9, out: 10 } });
    db.setSetting('modelPrices', {});
    db.setSetting('pricing', { useOpenRouterReference: false });
    expect(await svc.resolve(p, 'gpt-x')).toEqual({ price: null, source: 'unknown' });

    const offline = new PricingService(db, { fetchImpl: async () => { throw new Error('offline'); } });
    expect(await offline.resolve({ id: 'openrouter', type: 'openrouter' }, 'a/b')).toEqual({ price: null, source: 'unknown' });
  });
});

describe('budget', () => {
  it('blocks paid models once the monthly cap is reached, never local ones', async () => {
    provider('oa', 'openai', 'http://127.0.0.1:9');
    db.logUsage({ conversation_id: 'c', model: 'm', provider: 'oa', is_local: false, usage: { input: 1, output: 1 }, price: PRICE, cost: { costUsd: 6, known: true } });
    db.setSetting('budget', { monthlyCapUsd: 5, blockPaidOverCap: true });
    await expect(router().streamChat({ conversationId: 'c', messages: [{ role: 'user', content: 'x' }], fullModelId: 'oa:m' })).rejects.toThrow(/Budget mensuel atteint/);
    expect(db.getMonthCostUsd()).toBe(6);
  });

  it('usage stats: today, month, 14-day series, by model with unknown-price count', () => {
    db.logUsage({ conversation_id: 'c', model: 'm1', provider: 'oa', is_local: false, usage: { input: 100, output: 50, cacheRead: 10 }, price: PRICE, cost: { costUsd: 0.5, known: true } });
    db.logUsage({ conversation_id: 'c', model: 'm2', provider: 'x', is_local: false, usage: { input: 10, output: 5, estimated: true }, price: null, cost: { costUsd: null, known: false } });
    db.logUsage({ conversation_id: 'c', model: 'llama', provider: 'ollama', is_local: true, usage: { input: 1000, output: 500 }, price: { in: 0, out: 0 }, cost: { costUsd: 0, known: true } });
    const s = db.getUsageStats({ period: 'day' });
    expect(s.today).toMatchObject({ requests: 3, cost_usd: 0.5, local_tokens: 1500, api_tokens: 175, estimated: 1, unknown_cost: 1 });
    expect(s.byDay).toHaveLength(14);
    expect(s.byDay.at(-1)).toMatchObject({ local_tokens: 1500, api_tokens: 175 });
    expect(s.byModel.find((m) => m.model === 'm2').unknown_cost).toBe(1);
  });
});

// Venice is an online provider: never "local", never "free", with its own levels, its own prices, and what it says it billed.
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { discoverModels, reasoningLookup } from '../../server/ai/catalog.mjs';
import { PricingService } from '../../server/ai/pricing.mjs';
import { applyReasoning, fitLevel } from '../../server/ai/reasoning.mjs';
import { AIRouter, isLocalProvider } from '../../server/ai/router.mjs';
import { dialectOf } from '../../server/ai/venice.mjs';
import { LocalDB, MIGRATIONS } from '../../server/db.mjs';

// As the real catalogue wrote them on 30 December 2026.
const CATALOGUE = {
  data: [
    {
      id: 'deepseek-v4-1-flash-1214',
      context_length: 1000000,
      model_spec: {
        name: 'DeepSeek V4.1 Flash',
        availableContextTokens: 1000000,
        maxCompletionTokens: 262144,
        pricing: { input: { usd: 0.15, diem: 0.15 }, cache_input: { usd: 0.0075, diem: 0.0075 }, output: { usd: 0.6, diem: 0.6 } },
        capabilities: { supportsFunctionCalling: true, supportsVision: true, supportsReasoning: true, supportsReasoningEffort: true, reasoningEffortOptions: ['none', 'low', 'high', 'max'], defaultReasoningEffort: 'high' },
      },
    },
    { id: 'sans-prix', model_spec: { name: 'Sans prix', capabilities: { supportsReasoning: true } } },
    { id: 'arrete', model_spec: { offline: true, capabilities: {} } },
  ],
};

let dir;
let db;
let srv;
let seen;
beforeEach(async () => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), 'openlab-venice-'));
  db = new LocalDB(dir);
  seen = [];
  srv = http.createServer((req, res) => {
    if (req.url.startsWith('/api/v1/models')) return res.end(JSON.stringify(CATALOGUE));
    let raw = '';
    req.on('data', (c) => (raw += c));
    req.on('end', () => {
      seen.push(JSON.parse(raw));
      res.writeHead(200, { 'Content-Type': 'text/event-stream' });
      res.write(`data: ${JSON.stringify({ choices: [{ delta: { reasoning_content: 'Je compte.' } }] })}\n\n`);
      res.write(`data: ${JSON.stringify({ choices: [{ delta: { content: '391' }, finish_reason: 'stop' }] })}\n\n`);
      // The cost is beside the usage, not inside it.
      res.write(`data: ${JSON.stringify({ choices: [], usage: { prompt_tokens: 1570, completion_tokens: 5, prompt_tokens_details: { cached_tokens: 1536 }, completion_tokens_details: { reasoning_tokens: 2 } }, cost: { usd: 0.00001962, diem: 0 } })}\n\n`);
      res.end('data: [DONE]\n\n');
    });
  });
  await new Promise((r) => srv.listen(0, '127.0.0.1', r));
  // Its real address decides that it is online: here, only `type` can, since the test server is on this computer.
  db.upsertProvider({ id: 'venice', name: 'Venice AI', type: 'venice', base_url: `http://127.0.0.1:${srv.address().port}/api/v1`, api_key: 'cle', enabled: true, config: { kind: 'cloud' } });
});
afterEach(async () => {
  await new Promise((r) => srv.close(r));
  db.close?.();
  fs.rmSync(dir, { recursive: true, force: true });
});
const venice = () => db.listProviders().find((p) => p.id === 'venice');

describe('Venice', () => {
  it('is online by its address, even saved as a local custom endpoint', () => {
    const custom = { id: 'custom', type: 'openai-compat', base_url: 'https://api.venice.ai/api/v1', config: { kind: 'local' } };
    expect(isLocalProvider(custom)).toBe(false);
    expect(dialectOf(custom)).toBe('venice');
    expect(dialectOf({ type: 'openai-compat', base_url: 'https://notvenice.ai/v1' })).toBe('openai-compat');
    // The real ones of this computer and of the house stay local.
    for (const url of ['http://127.0.0.1:8000/v1', 'http://localhost:1234/v1', 'http://192.168.1.20:8080/v1', 'http://[::1]:8000/v1', 'http://serveur.local/v1'])
      expect(isLocalProvider({ type: 'openai-compat', base_url: url, config: {} }), url).toBe(true);
    // A gateway of the house to an online service, said so by the user.
    expect(isLocalProvider({ type: 'openai-compat', base_url: 'http://192.168.1.20:4000/v1', config: { kind: 'cloud' } })).toBe(false);
  });

  it('lists its models with its own prices and levels; an unknown price stays unknown', async () => {
    const pricing = new PricingService(db, { fetchImpl: (url, o) => (String(url).includes('openrouter') ? Promise.reject(new Error('offline')) : fetch(url, o)) });
    const { models } = await discoverModels([venice()], pricing);
    expect(models.map((m) => m.id)).toEqual(['deepseek-v4-1-flash-1214', 'sans-prix']);
    expect(models[0]).toMatchObject({ isLocal: false, priceIn: 0.15, priceOut: 0.6, priceCacheRead: 0.0075, priceSource: 'venice', context: 1000000, supportsTools: true });
    expect(models[0].reasoning).toMatchObject({ levels: ['none', 'low', 'high', 'max'], default: 'high' });
    expect(models[1]).toMatchObject({ isLocal: false, priceIn: null, priceSource: 'unknown', reasoning: { levels: [] } });
    expect(await pricing.maxOutput(venice(), 'deepseek-v4-1-flash-1214')).toBe(262144);
  });

  it('sends `max` to Venice, and `xhigh` in its own words to OpenRouter', async () => {
    const known = { levels: ['none', 'low', 'high', 'max'] };
    expect(applyReasoning({}, { type: 'venice' }, fitLevel('max', known), known)).toEqual({ reasoning_effort: 'max' });
    const router = { levels: ['low', 'high', 'xhigh'] };
    expect(applyReasoning({}, { type: 'openrouter' }, fitLevel('xhigh', router), router)).toEqual({ reasoning: { effort: 'xhigh' } });
    // A level the model does not have is not sent, on either side.
    expect(fitLevel('max', router)).toBe('');
    expect(fitLevel('xhigh', known)).toBe('');
  });

  it('answers with the level asked, at the cost it says, and counts as API', async () => {
    const pricing = new PricingService(db, { fetchImpl: fetch });
    const router = new AIRouter(db, async () => '', null, { resolvePrice: (p, m) => pricing.resolve(p, m), reasoningOf: reasoningLookup(pricing) });
    const out = await router.streamChat({ conversationId: 'c', messages: [{ role: 'user', content: '17*23 ?' }], fullModelId: 'venice:deepseek-v4-1-flash-1214', reasoningEffort: 'max' });
    expect(seen[0]).toMatchObject({ reasoning_effort: 'max', temperature: 0.7, venice_parameters: { include_venice_system_prompt: false } });
    expect(out).toMatchObject({ text: '391', isLocal: false, priceSource: 'venice', cost: { costUsd: 0.00001962, source: 'reported' }, usage: { input: 34, cacheRead: 1536, output: 5, reasoning: 2 } });
    const stats = db.getUsageStats();
    expect(stats.summary).toMatchObject({ local_tokens: 0, api_tokens: 1575, subscription_tokens: 0, unknown_cost: 0 });
    expect(stats.byModel).toEqual([expect.objectContaining({ provider: 'venice', route: 'api', is_local: 0, cost_usd: 0.00001962 })]);
  });
});

describe('what was counted before', () => {
  it('answers of Venice counted as local are said to be online, at an unknown price; the real local ones do not move', () => {
    const old = fs.mkdtempSync(path.join(os.tmpdir(), 'openlab-venice-old-'));
    const before = new LocalDB(old, { migrations: MIGRATIONS.filter((m) => m.version < 43) });
    const sql = before.db;
    sql.prepare("UPDATE providers SET base_url = 'https://api.venice.ai/api/v1', config_json = '{\"kind\":\"local\"}' WHERE id = 'custom'").run();
    const conv = before.createConversation({ title: 't', model: 'custom:kimi' });
    before.addMessage({ id: 'm1', conversation_id: conv.id, role: 'assistant', content: 'x' });
    sql.prepare('UPDATE messages SET usage_json = ? WHERE id = ?').run(JSON.stringify({ input: 5, costUsd: 0, costKnown: true, costSource: 'local' }), 'm1');
    const add = sql.prepare("INSERT INTO usage_logs (id, conversation_id, message_id, model, provider, is_local, tokens_in, tokens_out, cost_usd, cost_known, price_in, price_out, price_source, created_at) VALUES (?, '', ?, ?, ?, 1, 100, 10, 0, 1, 0, 0, 'local', ?)");
    add.run('u1', 'm1', 'kimi', 'custom', new Date().toISOString());
    add.run('u2', '', 'qwen', 'ollama', new Date().toISOString());
    before.close();

    const now = new LocalDB(old);
    const { byModel, summary } = now.getUsageStats();
    expect(summary).toMatchObject({ local_tokens: 110, api_tokens: 110, unknown_cost: 1 });
    expect(byModel.find((r) => r.model === 'kimi')).toMatchObject({ route: 'api', is_local: 0, unknown_cost: 1 });
    expect(byModel.find((r) => r.model === 'qwen')).toMatchObject({ route: 'local', is_local: 1, unknown_cost: 0 });
    expect(now.getConversation(conv.id).messages[0].usage).toMatchObject({ costUsd: null, costSource: 'unknown' });
    expect(now.listProviders().find((p) => p.id === 'custom').config.kind).toBeUndefined();
    now.close();
    fs.rmSync(old, { recursive: true, force: true });
  });

  it('one old line said to be local does not make the others free', () => {
    const log = (o) => db.logUsage({ model: 'm', provider: 'custom', usage: { input: 10, output: 1 }, cost: { costUsd: 0.5, known: true }, ...o });
    log({ is_local: true, cost: { costUsd: 0, known: true } });
    log({ is_local: false });
    log({ is_local: false, route: 'subscription', cost: { costUsd: 0, known: true } });
    const { byModel, summary } = db.getUsageStats();
    expect(byModel.map((r) => r.route).sort()).toEqual(['api', 'local', 'subscription']);
    expect(summary).toMatchObject({ local_tokens: 11, api_tokens: 11, subscription_tokens: 11, cost_usd: 0.5 });
  });
});

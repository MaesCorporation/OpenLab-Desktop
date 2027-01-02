// Output budget per provider. Auto (0): no limit where the API allows it, the model's own
// maximum where it is known or required. A user limit never exceeds the model's maximum.
import { describe, it, expect } from 'vitest';
import os from 'node:os';
import fs from 'node:fs';
import path from 'node:path';
import { LocalDB } from '../../server/db.mjs';
import { AIRouter } from '../../server/ai/router.mjs';
import { PricingService, fromOpenRouterModel } from '../../server/ai/pricing.mjs';

const db = new LocalDB(fs.mkdtempSync(path.join(os.tmpdir(), 'openlab-budget-')));
const make = (max) => new AIRouter(db, async () => null, null, { resolveMaxOutput: async () => max });
const p = (type) => ({ id: type, type, base_url: 'http://127.0.0.1:1', api_key: 'k' });

describe('output budget', () => {
  it('Auto sends no limit to Ollama, Gemini and OpenAI-compatible servers', async () => {
    for (const type of ['ollama', 'gemini', 'openai-compat']) expect(await make(null)._outputBudget(p(type), 'm', 0)).toBe(0);
  });
  it('Auto uses the model maximum on OpenRouter and Anthropic, with a safe value when Anthropic is unknown', async () => {
    expect(await make(65536)._outputBudget(p('openrouter'), 'm', 0)).toBe(65536);
    expect(await make(null)._outputBudget(p('openrouter'), 'm', 0)).toBe(0);
    expect(await make(128000)._outputBudget(p('anthropic'), 'm', 0)).toBe(128000);
    expect(await make(null)._outputBudget(p('anthropic'), 'm', 0)).toBe(32000);
    // DeepSeek stops at 8K on its own when nothing is said.
    expect(await make(393216)._outputBudget({ ...p('openai-compat'), base_url: 'https://api.deepseek.com/v1' }, 'deepseek-v4-pro', 0)).toBe(393216);
  });
  it('a user limit is kept, but never above the model maximum', async () => {
    expect(await make(null)._outputBudget(p('ollama'), 'm', 8192)).toBe(8192);
    expect(await make(4096)._outputBudget(p('openrouter'), 'm', 8192)).toBe(4096);
  });
  it('reads OpenRouter top_provider.max_completion_tokens and Anthropic models max_tokens', async () => {
    expect(fromOpenRouterModel({ id: 'a/b', top_provider: { max_completion_tokens: 32768 } }).maxOutput).toBe(32768);
    expect(fromOpenRouterModel({ id: 'a/b', top_provider: { max_completion_tokens: null } }).maxOutput).toBe(null);
    const calls = [];
    const svc = new PricingService(db, {
      fetchImpl: async (url, opts) => {
        calls.push([url, opts.headers['x-api-key']]);
        return { ok: true, json: async () => ({ id: 'claude-x', max_tokens: 128000 }) };
      },
    });
    const anth = { type: 'anthropic', base_url: 'https://api.anthropic.example/v1', api_key: 'sk-test' };
    expect(await svc.maxOutput(anth, 'claude-x')).toBe(128000);
    expect(await svc.maxOutput(anth, 'claude-x')).toBe(128000);
    expect(calls).toEqual([['https://api.anthropic.example/v1/models/claude-x', 'sk-test']]);
  });
});

it('DeepSeek: the maximum its own list gives, and a safe one when the list does not answer', async () => {
  const ds = { ...p('openai-compat'), base_url: 'https://api.deepseek.com/v1' };
  const list = async () => Response.json({ data: [{ id: 'deepseek-v4-pro', max_output_tokens: 393216 }] });
  expect(await new PricingService(db, { fetchImpl: list }).maxOutput(ds, 'deepseek-v4-pro')).toBe(393216);
  expect(await new PricingService(db, { fetchImpl: async () => { throw new Error('offline'); } }).maxOutput(ds, 'deepseek-v4-pro')).toBe(65536);
});

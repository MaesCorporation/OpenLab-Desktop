// A reasoning model can spend the whole output budget thinking (OpenRouter documents
// finish_reason "length" with empty content). OpenLab must say so, never save a silent
// empty answer. Default is Auto (no limit sent); former defaults (4096, 16384) become Auto.
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import http from 'node:http';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { LocalDB } from '../../server/db.mjs';
import { startTestServer, rawRequest, appHeaders } from '../security/helpers.mjs';

const sse = (res, o) => res.write(`data: ${JSON.stringify(o)}\n\n`);

describe('output limit reached', () => {
  let srv;
  let llm;
  let lastBody;
  const script = [];
  beforeAll(async () => {
    llm = http.createServer((req, res) => {
      let b = '';
      req.on('data', (c) => (b += c));
      req.on('end', () => {
        lastBody = JSON.parse(b);
        res.writeHead(200, { 'Content-Type': 'text/event-stream' });
        const { content, reasoning } = script.shift();
        sse(res, { choices: [{ delta: { reasoning_details: [{ type: 'reasoning.text', text: reasoning }] } }] });
        if (content) sse(res, { choices: [{ delta: { content } }] });
        sse(res, { choices: [{ delta: {}, finish_reason: 'length' }] });
        sse(res, { choices: [], usage: { prompt_tokens: 10, completion_tokens: 100, completion_tokens_details: { reasoning_tokens: 90 } } });
        res.end('data: [DONE]\n\n');
      });
    });
    await new Promise((r) => llm.listen(0, '127.0.0.1', r));
    srv = await startTestServer();
    await rawRequest(srv.base, {
      method: 'POST',
      path: '/api/providers',
      headers: appHeaders,
      body: { id: 'custom', name: 'Mock', type: 'openai-compat', base_url: `http://127.0.0.1:${llm.address().port}/v1`, enabled: true, config: { kind: 'local' } },
    });
  });
  afterAll(async () => {
    await srv?.stop();
    await new Promise((r) => llm.close(r));
  });
  const send = async (content) => {
    const r = await rawRequest(srv.base, { method: 'POST', path: '/api/chat/send', headers: appHeaders, body: { conversationId: null, content, model: 'custom:m' } });
    return r.body
      .split('\n')
      .filter((l) => l.startsWith('data:'))
      .map((l) => JSON.parse(l.slice(5)));
  };

  it('an answer eaten by reasoning says why and how to fix it, and streams the reasoning', async () => {
    script.push({ reasoning: 'Je planifie le site…', content: '' });
    const ev = await send('fais un site');
    expect(ev.find((e) => e.type === 'thinking').content).toBe('Je planifie le site…');
    const msg = ev.find((e) => e.type === 'done').message;
    expect(msg.content).toMatch(/Aucune réponse/);
    expect(msg.content).toMatch(/sa limite maximale de réponse \(100 tokens dont 90 pour sa réflexion\)/);
    expect(msg.content).toMatch(/effort de raisonnement plus faible/);
    // Auto: no limit sent to an OpenAI-compatible server.
    expect('max_tokens' in lastBody).toBe(false);
  });

  it('a limit chosen by the user is sent and named in the message', async () => {
    const cur = (await rawRequest(srv.base, { path: '/api/bootstrap', headers: appHeaders })).json.settings.assistant;
    await rawRequest(srv.base, { method: 'POST', path: '/api/settings/assistant', headers: appHeaders, body: { value: { ...cur, maxTokens: 8192 } } });
    script.push({ reasoning: 'x', content: '' });
    const msg = (await send('fais un site limité')).find((e) => e.type === 'done').message;
    expect(lastBody.max_tokens).toBe(8192);
    expect(msg.content).toMatch(/votre limite de 8192 tokens/);
    await rawRequest(srv.base, { method: 'POST', path: '/api/settings/assistant', headers: appHeaders, body: { value: { ...cur, maxTokens: 0 } } });
  });

  it('a cut answer keeps its text and is marked as cut', async () => {
    script.push({ reasoning: 'ok', content: 'Voici le début du site' });
    const msg = (await send('fais un autre site')).find((e) => e.type === 'done').message;
    expect(msg.content.startsWith('Voici le début du site')).toBe(true);
    expect(msg.content).toMatch(/Réponse coupée/);
  });
});

describe('a limit eaten by the thinking, with a model that can answer without it', () => {
  const play = async (level, answers) => {
    const { AIRouter } = await import('../../server/ai/router.mjs');
    const sent = [];
    const llm = http.createServer((req, res) => {
      let b = '';
      req.on('data', (c) => (b += c));
      req.on('end', () => {
        const body = JSON.parse(b);
        sent.push(body.think);
        const content = answers.shift();
        res.writeHead(200, { 'Content-Type': 'application/x-ndjson' });
        if (!content) res.write(`${JSON.stringify({ message: { thinking: 'Je calcule…' } })}\n`);
        res.end(`${JSON.stringify({ message: { content }, done: true, prompt_eval_count: 5, eval_count: content ? 4 : 100 })}\n`);
      });
    });
    await new Promise((r) => llm.listen(0, '127.0.0.1', r));
    const db = new LocalDB(fs.mkdtempSync(path.join(os.tmpdir(), 'openlab-hush-')));
    db.upsertProvider({ id: 'ollama', name: 'Ollama', type: 'ollama', base_url: `http://127.0.0.1:${llm.address().port}`, enabled: true });
    const router = new AIRouter(db, async () => '', null, { reasoningOf: async () => ({ levels: ['none', 'on'], def: 'on' }) });
    const notices = [];
    const out = await router.streamChat({ fullModelId: 'ollama:m', messages: [{ role: 'user', content: 'total ?' }], maxTokens: 100, reasoningEffort: level, onEvent: (e) => e.type === 'notice' && notices.push(e.message) });
    db.close();
    await new Promise((r) => llm.close(r));
    return { sent, notices, text: out.text, truncated: out.truncated };
  };
  it('is asked once more without thinking, and it is said', async () => {
    const r = await play('', ['', '358']);
    expect(r).toMatchObject({ text: '358', truncated: false });
    expect(r.sent).toEqual([undefined, false]);
    expect(r.notices.join()).toMatch(/réflexion a pris toute la longueur/);
  });
  it('only once, and never when it was not thinking', async () => {
    expect(await play('', ['', ''])).toMatchObject({ text: '', truncated: true, sent: [undefined, false] });
    expect((await play('none', ['', 'x'])).sent).toEqual([false]);
  });
});

describe('a model that says nothing after its tools', () => {
  const play = async (answers) => {
    const { AIRouter } = await import('../../server/ai/router.mjs');
    const asked = [];
    const llm = http.createServer((req, res) => {
      let b = '';
      req.on('data', (c) => (b += c));
      req.on('end', () => {
        asked.push(JSON.parse(b).messages.at(-1));
        res.writeHead(200, { 'Content-Type': 'application/x-ndjson' });
        res.end(`${JSON.stringify({ message: answers.shift(), done: true, prompt_eval_count: 5, eval_count: 4 })}\n`);
      });
    });
    await new Promise((r) => llm.listen(0, '127.0.0.1', r));
    const db = new LocalDB(fs.mkdtempSync(path.join(os.tmpdir(), 'openlab-hush-')));
    db.upsertProvider({ id: 'ollama', name: 'Ollama', type: 'ollama', base_url: `http://127.0.0.1:${llm.address().port}`, enabled: true });
    const router = new AIRouter(db, async () => 'total 300');
    const out = await router.streamChat({
      fullModelId: 'ollama:m',
      messages: [{ role: 'user', content: 'Le total ?' }],
      tools: [{ name: 'memory_search', description: 'x', parameters: { type: 'object', properties: {} } }],
    });
    db.close();
    await new Promise((r) => llm.close(r));
    return { asked, text: out.text };
  };
  const call = { content: '', tool_calls: [{ function: { name: 'memory_search', arguments: {} } }] };
  it('is asked once for its answer', async () => {
    const r = await play([call, { content: '' }, { content: 'Le total est 300.' }]);
    expect(r.text).toBe('Le total est 300.');
    expect(r.asked[2].content).toMatch(/Écris maintenant ta réponse/);
  });
  it('and only once: then it is said that there is no answer', async () => {
    const r = await play([call, { content: '' }, { content: '' }]);
    expect(r.asked).toHaveLength(3);
    expect(r.text).toMatch(/pas réussi à en tirer une réponse/);
  });
});

describe('migration of the old output default', () => {
  const make = (maxTokens) => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'openlab-mig-'));
    const db = new LocalDB(dir);
    db.setSetting('assistant', { ...db.getSetting('assistant', {}), maxTokens });
    const file = db.dbPath;
    db.close();
    const raw = new DatabaseSync(file);
    raw.exec('PRAGMA user_version = 5');
    raw.close();
    return new LocalDB(dir).getSetting('assistant', {}).maxTokens;
  };
  it('turns the former defaults into Auto, keeps a value the user chose', () => {
    expect(make(4096)).toBe(0);
    expect(make(16384)).toBe(0);
    expect(make(2048)).toBe(2048);
  });
});

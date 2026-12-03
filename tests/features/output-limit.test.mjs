// A reasoning model can spend the whole output budget thinking (OpenRouter documents
// finish_reason "length" with empty content). OpenLab must say so, never save a silent
// empty answer; the old 4096 default is raised for users who never changed it.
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
    expect(msg.content).toMatch(/limite de 16384 tokens/);
    expect(msg.content).toMatch(/Max Tokens/);
    expect(lastBody.max_tokens).toBe(16384);
  });

  it('a cut answer keeps its text and is marked as cut', async () => {
    script.push({ reasoning: 'ok', content: 'Voici le début du site' });
    const msg = (await send('fais un autre site')).find((e) => e.type === 'done').message;
    expect(msg.content.startsWith('Voici le début du site')).toBe(true);
    expect(msg.content).toMatch(/Réponse coupée/);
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
  it('raises the untouched 4096 default, keeps a value the user chose', () => {
    expect(make(4096)).toBe(16384);
    expect(make(2048)).toBe(2048);
  });
});

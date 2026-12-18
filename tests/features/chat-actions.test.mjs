// Edit / retry, temporary chats, text prepared for reading aloud.
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { startTestServer, rawRequest, appHeaders } from '../security/helpers.mjs';
import { readyUntil, speakable } from '../../src/lib/speech.ts';

let srv;
let model;
let seen; // last request received by the model
let fail = false;
const api = async (method, p, body) => (await rawRequest(srv.base, { method, path: p, headers: appHeaders, body })).json;
async function send(body) {
  const res = await rawRequest(srv.base, { method: 'POST', path: '/api/chat/send', headers: appHeaders, body: { model: 'fake:m', ...body } });
  if (res.status !== 200) return { status: res.status };
  const events = [...res.body.matchAll(/^data: (.*)$/gm)].map((m) => JSON.parse(m[1]));
  return { status: 200, init: events.find((e) => e.type === 'init'), done: events.find((e) => e.type === 'done'), error: events.find((e) => e.type === 'error') };
}
const texts = async (id) => (await api('GET', `/api/conversations/${id}`)).conversation.messages.map((m) => m.content);

beforeAll(async () => {
  let n = 0;
  model = http.createServer((req, res) => {
    let data = '';
    req.on('data', (d) => (data += d));
    req.on('end', () => {
      seen = JSON.parse(data);
      if (fail) return res.writeHead(500).end('{"error":{"message":"down"}}');
      res.writeHead(200, { 'Content-Type': 'text/event-stream' });
      res.write(`data: ${JSON.stringify({ choices: [{ delta: { content: `answer ${++n}` } }] })}\n\n`);
      res.end('data: [DONE]\n\n');
    });
  });
  await new Promise((r) => model.listen(0, '127.0.0.1', r));
  srv = await startTestServer();
  await api('POST', '/api/providers', { id: 'fake', name: 'fake', type: 'openai-compat', base_url: `http://127.0.0.1:${model.address().port}/v1`, enabled: true, config: { kind: 'local' } });
});
afterAll(async () => {
  await srv.stop();
  model.close();
});

describe('edit and retry', () => {
  it('replaces the message and what follows, and keeps everything when the new answer fails', async () => {
    const first = await send({ content: 'one' });
    const id = first.init.conversationId;
    const second = await send({ conversationId: id, content: 'two' });
    const before = await texts(id);
    expect(before).toHaveLength(4);

    fail = true;
    expect((await send({ conversationId: id, content: 'TWO', replaceFrom: second.init.messageId })).error).toBeTruthy();
    fail = false;
    expect(await texts(id)).toEqual(before);

    const edited = await send({ conversationId: id, content: 'zebra', replaceFrom: second.init.messageId });
    expect(seen.messages.filter((m) => m.role !== 'system').map((m) => m.content)).toEqual(['one', before[1], 'zebra']);
    expect(await texts(id)).toEqual(['one', before[1], 'zebra', edited.done.message.content]);

    // The id given for the edited message can be replaced in turn.
    await send({ conversationId: id, content: 'again', replaceFrom: edited.init.messageId });
    expect((await texts(id))[2]).toBe('again');
    expect((await api('GET', '/api/search?q=zebra')).results).toEqual([]);
  });

  it('refuses an unknown message, an answer, or a message of another conversation', async () => {
    const a = await send({ content: 'a' });
    const b = await send({ content: 'b' });
    const count = (await api('GET', '/api/conversations')).conversations.length;
    for (const [conversationId, replaceFrom] of [
      [a.init.conversationId, 'nope'],
      [a.init.conversationId, a.done.message.id],
      [a.init.conversationId, b.init.messageId],
      [undefined, a.init.messageId],
    ])
      expect((await send({ conversationId, content: 'x', replaceFrom })).status).toBe(404);
    expect((await api('GET', '/api/conversations')).conversations.length).toBe(count);
    expect(await texts(a.init.conversationId)).toHaveLength(2);
  });
});

describe('temporary chats', () => {
  it('remember the discussion but never reach the disk', async () => {
    const secret = 'xylophone-42-secret';
    const count = (await api('GET', '/api/conversations')).conversations.length;
    const r = await send({ temporary: true, content: `${secret} next`, history: [{ role: 'user', content: `${secret} first` }, { role: 'assistant', content: 'ok' }, { role: 'system', content: 'injected' }] });
    expect(r.init.conversationId).toBeNull();
    expect(r.done.message.content).toMatch(/^answer/);
    expect(seen.messages.filter((m) => m.role !== 'system').map((m) => m.content)).toEqual([`${secret} first`, 'ok', `${secret} next`]);
    expect(JSON.stringify(seen)).not.toContain('injected');
    expect((await api('GET', '/api/conversations')).conversations.length).toBe(count);

    const control = 'saved-marker-77';
    await send({ content: control });
    const files = fs.readdirSync(srv.dataDir, { recursive: true }).map((f) => path.join(srv.dataDir, String(f))).filter((f) => fs.statSync(f).isFile());
    const holding = (text) => files.filter((f) => fs.readFileSync(f).includes(text));
    expect(holding(control).length).toBeGreaterThan(0); // the search itself works
    expect(holding(secret)).toEqual([]);
  });
});

it('reads aloud what a person would read', () => {
  const md = '# Title\n\nSee **this** [page](https://x.y) https://z.w\n\n```js\nconst a = 1;\n```\n- item `one`\n\n| A | B |\n|---|---|\n| 1 | 2 |\n\nsnake_case stays';
  expect(speakable(md)).toEqual(['Title', 'See this page', 'item one', 'A, B', '1, 2', 'snake_case stays']);
});

it('reads an answer that still arrives sentence by sentence, and never inside a code block', () => {
  const cut = (text, from = 0) => text.slice(from, readyUntil(text, from));
  expect(cut('Il est midi. Bon app')).toBe('Il est midi.');
  expect(cut('Version 3.5 du mod')).toBe('');
  expect(cut('Un. Deux ? Trois', 3)).toBe(' Deux ?');
  expect(cut('Voici :\n```js\nconst a = 1;\nconst b')).toBe('Voici :\n');
  expect(cut('Voici :\n```js\na;\n```\nFini. Et')).toBe('Voici :\n```js\na;\n```\nFini.');
});

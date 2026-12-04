// Edit / retry, temporary chats, import from other apps, text prepared for reading aloud.
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import zlib from 'node:zlib';
import { startTestServer, rawRequest, appHeaders } from '../security/helpers.mjs';
import { batches, parseConversations, readExport } from '../../src/lib/importChats.ts';
import { speakable } from '../../src/lib/speech.ts';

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

const node = (id, parent, role, parts, extra = {}) => ({ id, parent, message: role && { author: { role }, create_time: 1700000000, recipient: 'all', content: { content_type: 'text', parts }, ...extra } });
const TREE = {
  id: 'abc-1',
  title: 'Recipes',
  create_time: 1700000000,
  current_node: 'n6',
  mapping: Object.fromEntries(
    [
      node('n0', null),
      node('n1', 'n0', 'system', ['hidden']),
      node('n2', 'n1', 'user', ['Cake?']),
      node('old', 'n2', 'assistant', ['abandoned branch']),
      node('n3', 'n2', 'assistant', ['search("cake")'], { recipient: 'browser' }),
      node('n4', 'n3', 'assistant', ['Flourciteturn0.']),
      node('n5', 'n4', 'assistant', ['And eggs.']),
      node('n6', 'n5', 'user', [{ asset_pointer: 'file-service://x' }, 'Thanks'], { content: { content_type: 'multimodal_text', parts: [{ asset_pointer: 'x' }, 'Thanks'] }, create_time: null }),
    ].map((n) => [n.id, n])
  ),
};
const LIST = {
  uuid: 'def-2',
  name: 'Trip',
  created_at: '2024-01-15T10:30:00.000Z',
  chat_messages: [
    { sender: 'human', text: 'Where?', created_at: '2024-01-15T10:30:00.000Z' },
    { sender: 'assistant', text: 'old', content: [{ type: 'thinking', thinking: 'hmm' }, { type: 'text', text: 'Lisbon' }], created_at: '2024-01-15T10:30:05.000Z' },
  ],
};

/** Minimal zip: one stored file, the others compressed. */
function zip(files) {
  const parts = [];
  const directory = [];
  let offset = 0;
  files.forEach(([name, text], i) => {
    const raw = Buffer.from(text);
    const data = i ? zlib.deflateRawSync(raw) : raw;
    const local = Buffer.alloc(30);
    local.writeUInt32LE(0x04034b50, 0);
    local.writeUInt16LE(name.length, 26);
    local.writeUInt16LE(4, 28); // extra field only in the local header
    const entry = Buffer.alloc(46);
    entry.writeUInt32LE(0x02014b50, 0);
    entry.writeUInt16LE(i ? 8 : 0, 10);
    entry.writeUInt32LE(data.length, 20);
    entry.writeUInt32LE(raw.length, 24);
    entry.writeUInt16LE(name.length, 28);
    entry.writeUInt32LE(offset, 42);
    parts.push(local, Buffer.from(name), Buffer.alloc(4), data);
    directory.push(entry, Buffer.from(name));
    offset += 34 + name.length + data.length;
  });
  const dir = Buffer.concat(directory);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0);
  end.writeUInt16LE(files.length, 10);
  end.writeUInt32LE(dir.length, 12);
  end.writeUInt32LE(offset, 16);
  return Buffer.concat([...parts, dir, end]);
}

describe('import', () => {
  it('reads both export formats, as a zip or a plain file', async () => {
    const [tree, list] = parseConversations([TREE, LIST, { id: 'empty', mapping: {} }, null]);
    expect(tree.messages.map((m) => [m.role, m.content])).toEqual([['user', 'Cake?'], ['assistant', 'Flour.\n\nAnd eggs.'], ['user', 'Thanks']]);
    expect(list).toMatchObject({ id: 'import-def-2', title: 'Trip' });
    expect(list.messages.map((m) => m.content)).toEqual(['Where?', 'Lisbon']);

    const archive = zip([['data/conversations-000.json', JSON.stringify([TREE])], ['photo.png', 'x'], ['conversations-001.json', JSON.stringify([LIST])]]);
    expect((await readExport(new File([archive], 'e.zip'))).map((c) => c.title)).toEqual(['Recipes', 'Trip']);
    expect((await readExport(new File([JSON.stringify([LIST])], 'conversations.json'))).length).toBe(1);
    await expect(readExport(new File(['hello'], 'x.txt'))).rejects.toThrow();
    expect(batches([tree, list], 10).length).toBe(2);
  });

  it('keeps dates and order, can be searched and continued, and imports nothing twice', async () => {
    const conversations = parseConversations([TREE, LIST]);
    expect(await api('POST', '/api/import', { conversations })).toEqual({ imported: 2, skipped: 0 });
    expect(await api('POST', '/api/import', { conversations })).toEqual({ imported: 0, skipped: 2 });
    const { conversation } = await api('GET', '/api/conversations/import-def-2');
    expect(conversation.updated_at).toBe('2024-01-15T10:30:05.000Z');
    expect(await texts('import-abc-1')).toEqual(['Cake?', 'Flour.\n\nAnd eggs.', 'Thanks']);
    expect((await api('GET', '/api/search?q=Lisbon')).results).toHaveLength(1);
    await send({ conversationId: 'import-def-2', content: 'Why?' });
    expect(seen.messages.map((m) => m.content).slice(-3)).toEqual(['Where?', 'Lisbon', 'Why?']);
  });

  it('refuses malformed data', async () => {
    const ok = parseConversations([LIST])[0];
    for (const bad of [{ ...ok, id: '../x' }, { ...ok, messages: [] }, { ...ok, id: 'import-z', messages: [{ role: 'system', content: 'x', created_at: ok.messages[0].created_at }] }, null])
      expect((await rawRequest(srv.base, { method: 'POST', path: '/api/import', headers: appHeaders, body: { conversations: [bad] } })).status).toBe(400);
  });
});

it('reads aloud what a person would read', () => {
  const md = '# Title\n\nSee **this** [page](https://x.y) https://z.w\n\n```js\nconst a = 1;\n```\n- item `one`\n\n| A | B |\n|---|---|\n| 1 | 2 |\n\nsnake_case stays';
  expect(speakable(md)).toEqual(['Title', 'See this page', 'item one', 'A, B', '1, 2', 'snake_case stays']);
});

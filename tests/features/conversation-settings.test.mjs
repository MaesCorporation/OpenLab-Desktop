// Model, thinking level and mode belong to one conversation: A, then B, then A again, then after a restart, in Chat and in Code.
import http from 'node:http';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { startServer } from '../../server/index.mjs';
import { APP_SECRET, appHeaders, rawRequest, tempDir } from '../security/helpers.mjs';

const dataDir = tempDir();
const asked = [];
const model = http.createServer((req, res) => {
  let raw = '';
  req.on('data', (c) => (raw += c));
  req.on('end', () => {
    if (req.url.endsWith('/models')) return res.end(JSON.stringify({ data: [{ id: 'a' }, { id: 'b' }, { id: 'c' }] }));
    asked.push(JSON.parse(raw).model);
    res.writeHead(200, { 'Content-Type': 'text/event-stream' });
    res.end('data: {"choices":[{"delta":{"content":"ok"},"finish_reason":"stop"}],"usage":{"prompt_tokens":1,"completion_tokens":1}}\n\ndata: [DONE]\n\n');
  });
});
let srv;
const start = async () => (srv = await startServer({ port: 0, dataDir, appSecret: APP_SECRET }));
const stop = async () => {
  await srv.close();
  srv.db.db.close();
};
const call = async (path, body, method = body ? 'POST' : 'GET') =>
  rawRequest(`http://127.0.0.1:${srv.port}`, { method, path, headers: appHeaders, body });
const send = async (body) => {
  const r = await call('/api/chat/send', body);
  const events = r.body.split('\n').filter((l) => l.startsWith('data:')).map((l) => JSON.parse(l.slice(5)));
  return events.find((e) => e.type === 'init')?.conversationId;
};
const settingsOf = async (id) => {
  const { conversation: c } = (await call(`/api/conversations/${id}`)).json;
  return [c.model, c.provider, c.reasoning_effort, c.execution_mode, c.mode];
};

beforeAll(async () => {
  await new Promise((r) => model.listen(0, '127.0.0.1', r));
  await start();
  const base_url = `http://127.0.0.1:${model.address().port}/v1`;
  for (const id of ['un', 'deux']) await call('/api/providers', { id, name: id, type: 'openai-compat', base_url, enabled: true });
});
afterAll(async () => {
  await stop();
  model.close();
});

describe.each(['chat', 'code'])('settings of a conversation (%s)', (mode) => {
  it('stay with it: A → B → A → restart', async () => {
    const A = await send({ content: 'A', model: 'un:a', reasoningEffort: 'max', executionMode: 'Demander', mode });
    const B = await send({ content: 'B', model: 'deux:b', reasoningEffort: '', executionMode: 'Plan', mode });
    const a = ['un:a', 'un', 'max', 'Demander', mode];
    // 'auto' was chosen: the level of another conversation is not taken in its place.
    const b = ['deux:b', 'deux', 'auto', 'Plan', mode];
    expect([await settingsOf(A), await settingsOf(B)]).toEqual([a, b]);

    // Changed in A, in the composer then with a message: B does not move.
    const order = async () => (await call('/api/conversations')).json.conversations.map((c) => c.id).filter((id) => [A, B].includes(id));
    const before = await order();
    await call(`/api/conversations/${A}`, { model: 'deux:c', reasoning_effort: 'low' });
    expect(await settingsOf(A)).toEqual(['deux:c', 'deux', 'low', 'Demander', mode]);
    expect(await order()).toEqual(before);
    await send({ conversationId: A, content: 'encore', model: 'un:b', reasoningEffort: 'high', executionMode: 'Auto', mode });
    expect(asked.at(-1)).toBe('b');
    expect(await settingsOf(A)).toEqual(['un:b', 'un', 'high', 'Auto', mode]);
    expect(await settingsOf(B)).toEqual(b);

    await stop();
    await start();
    expect(await settingsOf(A)).toEqual(['un:b', 'un', 'high', 'Auto', mode]);
    expect(await settingsOf(B)).toEqual(b);
    // Without a word about the model, a conversation answers with its own.
    await send({ conversationId: A, content: 'et maintenant ?' });
    expect(await settingsOf(A)).toEqual(['un:b', 'un', 'high', 'Auto', mode]);
  });

  it('what it may use cannot be set through its title', async () => {
    const A = await send({ content: 'A', model: 'un:a', mode });
    await call(`/api/conversations/${A}`, { title: 'x', settings: { folder: '/' } });
    expect((await call(`/api/conversations/${A}`)).json.conversation).toMatchObject({ title: 'x', settings: {} });
  });
});

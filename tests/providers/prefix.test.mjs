// What a provider read once is found again: two requests in a row begin the same, to the last byte.
import http from 'node:http';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { appHeaders, rawRequest, startTestServer, written } from '../security/helpers.mjs';
import { prefixOf, withTurn } from '../../server/harness/prefix.mjs';

let srv;
let model;
const raw = []; // the requests, as they were sent
let turn = 0;
beforeAll(async () => {
  model = http.createServer((req, res) => {
    let body = '';
    req.on('data', (c) => (body += c));
    req.on('end', () => {
      if (req.url.endsWith('/models')) return res.end(JSON.stringify({ data: [{ id: 'm' }] }));
      raw.push(body);
      const n = turn++;
      const d = (o) => `data: ${JSON.stringify(o)}\n\n`;
      const call = { tool_calls: [{ index: 0, id: `c${n}`, function: { name: 'sandbox_file', arguments: JSON.stringify({ name: `f${n}.txt`, content: 'x' }) } }] };
      res.writeHead(200, { 'Content-Type': 'text/event-stream' });
      res.end(d({ choices: [{ delta: n % 3 === 0 ? call : { content: `réponse ${n}` } }] }) + d({ choices: [], usage: { prompt_tokens: 5000, completion_tokens: 5, prompt_tokens_details: { cached_tokens: 4000 } } }));
    });
  });
  await new Promise((r) => model.listen(0, '127.0.0.1', r));
  srv = await startTestServer();
  await call('/api/providers', { id: 'oa', name: 'oa', type: 'openai', base_url: `http://127.0.0.1:${model.address().port}/v1`, api_key: 'k', enabled: true, config: { kind: 'cloud' } });
});
afterAll(async () => {
  await srv.stop();
  model.close();
});
const call = (path, body) => rawRequest(srv.base, { method: 'POST', path, headers: appHeaders, body });
const send = async (body) => {
  const r = await call('/api/chat/send', { model: 'oa:m', ...body });
  return JSON.parse(r.body.split('\n').find((l) => l.startsWith('data:')).slice(5)).conversationId;
};
/** Everything of a request before its last message, byte for byte. */
const before = (body) => {
  const { messages, tools } = JSON.parse(body);
  return JSON.stringify([tools, messages.slice(0, -1)]).slice(0, -2);
};

describe('the beginning of a request', () => {
  it('is the same in the next one: inside an answer, then from a question to the next', async () => {
    const id = await send({ content: 'Convertis 15 mm sur 20 m² en litres, dans un fichier' });
    await send({ conversationId: id, content: 'Quelle heure est-il ? Cherche les actualités.' });
    await send({ conversationId: id, content: 'Et demain ?' });
    expect(raw.length).toBeGreaterThanOrEqual(4);
    const whole = (body) => {
      const { messages, tools } = JSON.parse(body);
      return JSON.stringify([tools, messages]).slice(0, -2);
    };
    for (let i = 1; i < raw.length; i++) expect(whole(raw[i]).startsWith(before(raw[i - 1])), `request ${i}`).toBe(true);
    // Inside an answer, even the last message is found again: the conversation only grows.
    expect(whole(raw[1]).startsWith(whole(raw[0]))).toBe(true);
    // What changes with each message is in it, and nowhere before.
    const last = JSON.parse(raw.at(-1));
    expect(last.messages[0].content).not.toMatch(/\[Date\]/);
    const question = last.messages.findLast((m) => m.role === 'user');
    // Said in the first question, and not again while it is the same hour.
    const dated = last.messages.filter((m) => m.role === 'user' && /\[Date\]/.test(m.content));
    expect(dated.length).toBeGreaterThanOrEqual(1);
    expect(dated.length).toBeLessThan(3);
    expect(written(question)).toBe('Et demain ?');
    expect(last.tools.map((t) => t.function.name)).toEqual(last.tools.map((t) => t.function.name).sort());
    // Sent back to the machine that read it.
    expect(new Set(raw.map((b) => JSON.parse(b).prompt_cache_key))).toEqual(new Set([id]));
  });

  it('is written in the usage log: route, size, print, tools, cache', () => {
    const rows = srv.db.db.prepare('SELECT * FROM usage_logs ORDER BY created_at').all();
    expect(rows.at(-1)).toMatchObject({ route: 'api', prefix_hash: expect.stringMatching(/^[0-9a-f]{16}$/), prefix_chars: expect.any(Number), tokens_cache_read: expect.any(Number) });
    expect(rows.at(-1).tools_sent).toBeGreaterThan(0);
    expect(rows[0]).toMatchObject({ rounds: 2, tokens_cache_read: 8000 });
  });

  it('does not say again what an earlier question already says, unless it has changed since', () => {
    const ask = (past, content, turn) => withTurn([...past, { role: 'user', content }], turn);
    const one = ask([], 'a', '[Règle] Court.\n\n[Date] lundi');
    const two = ask([...one, { role: 'assistant', content: 'ok' }], 'b', '[Règle] Court.\n\n[Date] mardi');
    expect(two.at(-1).content).toBe('<contexte>\n[Date] mardi\n</contexte>\n\nb');
    const three = ask([...two, { role: 'assistant', content: 'ok' }], 'c', '[Règle] Court.\n\n[Date] mardi');
    expect(three.at(-1).content).toBe('c');
    // Back to what it was: the last one said is what counts.
    expect(ask([...three, { role: 'assistant', content: 'ok' }], 'd', '[Date] lundi').at(-1).content).toContain('[Date] lundi');
  });
  it('does not depend on what is added to the question', () => {
    const messages = [{ role: 'user', content: 'a' }, { role: 'assistant', content: 'b' }, { role: 'user', content: 'c' }];
    expect(prefixOf({ messages: withTurn(messages, 'hier') }).hash).toBe(prefixOf({ messages: withTurn(messages, 'demain') }).hash);
    expect(written(withTurn(messages, 'x').at(-1))).toBe('c');
    expect(prefixOf({ messages, systemPrompt: 'autre' }).hash).not.toBe(prefixOf({ messages }).hash);
  });
});

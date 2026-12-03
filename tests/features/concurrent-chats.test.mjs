// Two conversations at once: a slow local model must not block another provider, and
// stopping an answer (client disconnect) must stop the model request on the server.
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import http from 'node:http';
import { startTestServer, rawRequest, appHeaders } from '../security/helpers.mjs';

function sse(res, obj) {
  res.write(`data: ${JSON.stringify(obj)}\n\n`);
}

describe('concurrent conversations', () => {
  let srv;
  let slow;
  let fast;
  let slowClosed;
  const slowClosedP = new Promise((r) => (slowClosed = r));

  beforeAll(async () => {
    // "Local" model that starts answering, then never finishes until the caller hangs up.
    slow = http.createServer((req, res) => {
      req.resume();
      req.on('end', () => {
        res.writeHead(200, { 'Content-Type': 'text/event-stream' });
        sse(res, { choices: [{ delta: { content: 'je réfléchis…' } }] });
        res.on('close', () => slowClosed(true));
      });
    });
    fast = http.createServer((req, res) => {
      req.resume();
      req.on('end', () => {
        res.writeHead(200, { 'Content-Type': 'text/event-stream' });
        sse(res, { choices: [{ delta: { content: 'réponse rapide' } }] });
        sse(res, { choices: [], usage: { prompt_tokens: 5, completion_tokens: 2 } });
        res.end('data: [DONE]\n\n');
      });
    });
    await new Promise((r) => slow.listen(0, '127.0.0.1', r));
    await new Promise((r) => fast.listen(0, '127.0.0.1', r));
    srv = await startTestServer();
    for (const [id, s] of [
      ['slowlocal', slow],
      ['fastcloud', fast],
    ]) {
      await rawRequest(srv.base, {
        method: 'POST',
        path: '/api/providers',
        headers: appHeaders,
        body: { id, name: id, type: 'openai-compat', base_url: `http://127.0.0.1:${s.address().port}/v1`, enabled: true, config: { kind: 'local' } },
      });
    }
  });
  afterAll(async () => {
    await srv?.stop();
    slow.closeAllConnections?.();
    await new Promise((r) => slow.close(r));
    await new Promise((r) => fast.close(r));
  });

  it('a second conversation answers while the first is still generating, and Stop really stops the first', async () => {
    const ctrl = new AbortController();
    const first = await fetch(`${srv.base}/api/chat/send`, {
      method: 'POST',
      headers: { ...appHeaders, 'content-type': 'application/json' },
      body: JSON.stringify({ conversationId: null, content: 'test', model: 'slowlocal:m' }),
      signal: ctrl.signal,
    });
    const reader = first.body.getReader();
    let seen = '';
    while (!seen.includes('je réfléchis')) seen += new TextDecoder().decode((await reader.read()).value);
    const slowConv = JSON.parse(seen.split('\n').find((l) => l.startsWith('data:')).slice(5)).conversationId;

    // Meanwhile, a new conversation with another provider completes normally.
    const r = await rawRequest(srv.base, {
      method: 'POST',
      path: '/api/chat/send',
      headers: appHeaders,
      body: { conversationId: null, content: 'code moi un site', model: 'fastcloud:m' },
    });
    const events = r.body
      .split('\n')
      .filter((l) => l.startsWith('data:'))
      .map((l) => JSON.parse(l.slice(5)));
    const done = events.find((e) => e.type === 'done');
    expect(done.message.content).toBe('réponse rapide');
    expect(events.find((e) => e.type === 'init').conversationId).not.toBe(slowConv);

    // Stop button: the client hangs up, the server cancels the model request.
    ctrl.abort();
    const closed = await Promise.race([slowClosedP, new Promise((r) => setTimeout(() => r(false), 3000))]);
    expect(closed).toBe(true);
  });
});

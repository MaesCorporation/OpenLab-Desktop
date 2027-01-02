// A tool works as long as it needs. Nothing cuts it but its user, who is told what is waited for.
import http from 'node:http';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import WebSocket from 'ws';
import { Waits } from '../../server/ai/waits.mjs';
import { ConnectorRegistry } from '../../server/connectors/registry.mjs';
import { appHeaders, rawRequest, startTestServer } from '../security/helpers.mjs';

const pause = (ms) => new Promise((r) => setTimeout(r, ms));
const make = (alive) => {
  const told = [];
  return { told, waits: new Waits({ tell: (id, calls) => told.push([id, calls]), alive, quietMs: 20 }) };
};

describe('a tool that takes long', () => {
  it('is waited for to its end, and shown meanwhile', async () => {
    const { told, waits } = make(async () => true);
    const out = await waits.run({ conversationId: 'c', name: 'mcp__video__make' }, async () => (await pause(120), 'vidéo'));
    expect(out).toBe('vidéo');
    expect(told[0]).toEqual(['c', [{ id: expect.any(String), conversationId: 'c', name: 'mcp__video__make', lasted: expect.any(Number), answers: true }]]);
    expect(told.at(-1)).toEqual(['c', []]);
  });

  it('a quick one is never shown', async () => {
    const { told, waits } = make();
    await waits.run({ conversationId: 'c', name: 'x' }, async () => 1);
    await pause(50);
    expect(told).toEqual([]);
  });

  it('stuck: said so, and the user lets go of it alone, even when it listens to nothing', async () => {
    const { told, waits } = make(async () => false);
    const work = waits.run({ conversationId: 'c', name: 'x' }, () => new Promise(() => {}));
    const other = waits.run({ conversationId: 'c', name: 'y' }, async () => (await pause(150), 'fini'));
    const failed = expect(work).rejects.toThrow(/attendre/);
    await pause(70);
    const [stuck] = told.at(-1)[1].filter((c) => c.name === 'x');
    expect(stuck.answers).toBe(false);
    expect(waits.skip('autre', stuck.id)).toBe(false);
    expect(waits.skip('c', stuck.id)).toBe(true);
    await failed;
    expect(await other).toBe('fini');
  });

  it('Stop ends the wait, even of a tool that does not listen', async () => {
    const { waits } = make();
    for (const work of [(signal) => new Promise((_, no) => signal.addEventListener('abort', () => no(new Error('arrêt')))), () => new Promise(() => {})]) {
      const stop = new AbortController();
      const asked = waits.run({ conversationId: 'c', name: 'x', signal: stop.signal }, work);
      stop.abort();
      await expect(asked).rejects.toThrow();
    }
    expect(waits.of('c')).toEqual([]);
  });
});

describe('in a real conversation', () => {
  let srv;
  let model;
  let n = 0;
  let last;
  const busy = [];
  beforeAll(async () => {
    model = http.createServer((req, res) => {
      let b = '';
      req.on('data', (c) => (b += c));
      req.on('end', () => {
        if (req.url.endsWith('/models')) return res.end('{"data":[]}');
        last = JSON.parse(b);
        const delta = n++ ? { content: 'Je continue sans lui.' } : { content: '', tool_calls: [{ index: 0, id: 'c1', function: { name: 'sandbox_run', arguments: JSON.stringify({ language: 'javascript', code: 'setTimeout(() => {}, 60000)', seconds: 10800 }) } }] };
        res.writeHead(200, { 'Content-Type': 'text/event-stream' });
        res.end(`data: ${JSON.stringify({ choices: [{ delta }] })}\n\ndata: [DONE]\n\n`);
      });
    });
    await new Promise((r) => model.listen(0, '127.0.0.1', r));
    srv = await startTestServer({ waitOptions: { quietMs: 300 }, onBusy: (b) => busy.push(b) });
    await post('/api/providers', { id: 'f', name: 'f', type: 'openai-compat', base_url: `http://127.0.0.1:${model.address().port}/v1`, enabled: true });
  });
  afterAll(async () => {
    await srv.stop();
    model.close();
  });
  const post = (p, body) => rawRequest(srv.base, { method: 'POST', path: p, headers: appHeaders, body });

  it('the window is told, the user lets go of it, and the model goes on; the computer stays awake until the end', async () => {
    const ws = new WebSocket(`${srv.base.replace('http', 'ws')}/ws`, { headers: appHeaders });
    const long = new Promise((r) => ws.on('message', (m) => ((d) => d.type === 'tool_waits' && d.calls.length && r(d.calls[0]))(JSON.parse(m))));
    await new Promise((r, no) => (ws.on('open', r), ws.on('error', no)));
    const answer = post('/api/chat/send', { content: 'fais un long calcul', model: 'f:deepseek-v4-pro', executionMode: 'Auto' });
    const call = await long;
    expect(call).toMatchObject({ name: 'sandbox_run', answers: null });
    expect(busy).toEqual([true]);
    expect((await post('/api/chat/skip', { conversationId: call.conversationId, id: call.id })).json).toEqual({ ok: true });
    expect((await answer).body).toContain('Je continue sans lui.');
    expect(JSON.stringify(last.messages)).toContain('attendre cet outil');
    expect(busy).toEqual([true, false]);
    ws.close();
  });

  it('a command of Chat has no time limit, and a long output keeps its end', async () => {
    const c = new ConnectorRegistry(srv.db);
    c.updateConnector('shell', { enabled: true });
    const out = await c.executeTool('connector_shell_exec', { command: `node -e "console.log('x'.repeat(90000)+'FIN')"` });
    expect(out.stdout.trim().endsWith('FIN')).toBe(true);
    expect(out.stdout.length).toBeLessThan(31_000);
  });
});

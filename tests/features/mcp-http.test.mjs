// Remote MCP servers over Streamable HTTP: a reply sent as events, the session, and what a server may do wrong.
import http from 'node:http';
import { afterEach, describe, expect, it } from 'vitest';
import { tryServer } from '../../server/catalog.mjs';
import { MCPManager } from '../../server/mcp/manager.mjs';
import { replyFinder, replyIn } from '../../server/mcp/http.mjs';
import { guardedRequest } from '../../server/security/netguard.mjs';

const open = [];
afterEach(async () => {
  for (const close of open.splice(0).reverse()) await close();
});

const TOOLS = { tools: [{ name: 'look', annotations: { readOnlyHint: true } }, { name: 'erase' }] };

/** A server with sessions, as those of the official kit: `seen` keeps what it was sent. */
async function remote({ events = true, hang = false, answer } = {}) {
  const seen = [];
  const state = { session: 's-1', opened: 0 };
  const srv = http.createServer(async (req, res) => {
    let body = '';
    for await (const c of req) body += c;
    const m = JSON.parse(body);
    seen.push({ method: m.method, headers: req.headers });
    if (answer?.(m, res)) return;
    if (m.method === 'initialize') {
      state.opened++;
      res.setHeader('Mcp-Session-Id', state.session);
    } else if (!req.headers['mcp-session-id']) return res.writeHead(400).end('Bad Request');
    else if (req.headers['mcp-session-id'] !== state.session) return res.writeHead(404).end('gone');
    if (m.id === undefined) return res.writeHead(202).end();
    const result = m.method === 'initialize' ? { protocolVersion: '2025-06-18', capabilities: {} } : m.method === 'tools/list' ? TOOLS : { content: [{ type: 'text', text: 'été' }] };
    const reply = JSON.stringify({ jsonrpc: '2.0', id: m.id, result });
    if (!events) return res.writeHead(200, { 'Content-Type': 'application/json' }).end(reply);
    res.writeHead(200, { 'Content-Type': 'text/event-stream' });
    res.write(`id: 1\ndata:\n\n: still there\n\nevent: message\ndata: {"jsonrpc":"2.0","method":"notifications/message","params":{}}\n\n`);
    res.write(`event: message\r\ndata: ${reply}\r\n\r\n`);
    if (!hang) res.end();
  });
  await new Promise((r) => srv.listen(0, '127.0.0.1', r));
  open.push(() => (srv.closeAllConnections(), new Promise((r) => srv.close(r))));
  return { url: `http://127.0.0.1:${srv.address().port}/mcp`, seen, state };
}

/** The manager without a base: only what a remote call needs. */
const link = (url) => {
  const m = Object.create(MCPManager.prototype);
  Object.assign(m, { db: { db: null, getSetting: (_k, d) => d }, processes: new Map() });
  const rt = { id: 'x', nextId: 1, abort: new AbortController(), logs: [] };
  return { m, rt, server: { id: 'x', name: 'demo', url, headers: {} } };
};

describe('a remote MCP server', () => {
  it.each([
    ['events, on a stream left open', { hang: true }],
    ['events', {}],
    ['one JSON object', { events: false }],
  ])('gives its tools: %s', async (_name, how) => {
    const far = await remote(how);
    const { m, rt, server } = link(far.url);
    await m._startHttpOrSse(rt, server);
    expect(rt.tools.map((t) => t.name)).toEqual(['look', 'erase']);
    expect(far.seen.map((s) => s.method)).toEqual(['initialize', 'notifications/initialized', 'tools/list']);
    const [first, ...next] = far.seen.map((s) => s.headers);
    expect(first.accept).toBe('application/json, text/event-stream');
    expect(first['mcp-session-id']).toBeUndefined();
    for (const h of next) expect([h['mcp-session-id'], h['mcp-protocol-version']]).toEqual(['s-1', '2025-06-18']);
    expect((await m._rpcHttp(rt, server, 'tools/call', { name: 'look' })).content[0].text).toBe('été');
  });

  it('opens one new session when the server forgot it', async () => {
    const far = await remote();
    const { m, rt, server } = link(far.url);
    await m._startHttpOrSse(rt, server);
    far.state.session = 's-2';
    await Promise.all([m._rpcHttp(rt, server, 'tools/call', {}), m._rpcHttp(rt, server, 'tools/call', {})]);
    expect(far.state.opened).toBe(2);
  });

  it('says an error of the server, a status, a silence and an answer too long', async () => {
    const far = await remote({
      answer: (m, res) => {
        if (m.method === 'wrong') return res.writeHead(400).end(JSON.stringify({ jsonrpc: '2.0', id: null, error: { code: -1, message: 'no such thing' } }));
        if (m.method === 'down') return res.writeHead(500).end('<html>');
        if (m.method === 'silent') return res.writeHead(200, { 'Content-Type': 'text/event-stream' }).write(': wait\n\n');
        if (m.method === 'long') {
          res.on('error', () => {});
          return res.writeHead(200).end(Buffer.alloc(21_000_000, 32));
        }
        return false;
      },
    });
    const { m, rt, server } = link(far.url);
    await expect(m._rpcHttp(rt, server, 'wrong', {})).rejects.toThrow('no such thing');
    await expect(m._rpcHttp(rt, server, 'down', {})).rejects.toThrow(/HTTP 500/);
    await expect(m._rpcHttp(rt, server, 'silent', {}, 200)).rejects.toThrow(/Timeout MCP/);
    await expect(m._rpcHttp(rt, server, 'long', {})).rejects.toThrow(/trop longue|too long/);
  });

  it('is tried before it is offered: never an address of this network, and nothing sent but the protocol', async () => {
    const far = await remote({ hang: true });
    const found = { url: far.url, fields: [] };
    expect(await tryServer(guardedRequest, found)).toBeNull();
    expect(far.seen).toEqual([]);
    expect(await tryServer((url, o) => guardedRequest(url, { ...o, allowPrivate: true }), found)).toEqual({ state: 'answers', tools: 1 });
    expect(Object.keys(far.seen[0].headers).sort()).toEqual(['accept', 'connection', 'content-type', 'host', 'transfer-encoding']);
  });

  it('reads events cut anywhere, and only the reply to its own request', () => {
    const bytes = new TextEncoder().encode('data: {"id":6,"result":"other"}\r\n\r\ndata: {"id":7,\r\ndata: "result":"é"}\r\n\r\n');
    const finder = replyFinder(7);
    for (const b of bytes) finder.push(Uint8Array.of(b));
    expect(finder.reply.result).toBe('é');
    expect(replyIn('data: {"id":7,"result":1}', 7).result).toBe(1);
    expect(replyIn('<html>', 7)).toBeNull();
  });
});

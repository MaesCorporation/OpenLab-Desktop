// The tools of OpenLab, given to the program of a subscription: the plug-ins, the browser, the sandbox, the skills. Its own
// protocol (MCP over HTTP), on this computer only, at an address nobody can guess. Keys and rules stay here: a call is
// checked and done by OpenLab, as for any other model.
import crypto from 'node:crypto';
import http from 'node:http';
import { tr } from '../i18n.mjs';

export const SERVER = 'openlab';
/** What it has of its own, and better fitted to it. */
const ITS_OWN = /^(?:code_(?!github_)|connector_(?:fs_|shell_exec|web_search|http_fetch))/;
export const given = (tools) => tools.filter((t) => !ITS_OWN.test(t.name));
const ALIVE = 15_000;

/** One of ours, in what the program says of its call: `{ name, args }`, or null. */
export function ours({ title = '', rawInput, _meta }) {
  const name = new RegExp(`^mcp__${SERVER}__([\\w-]+)$`).exec(_meta?.claudeCode?.toolName || title)?.[1];
  if (name) return { name, args: rawInput && typeof rawInput === 'object' ? rawInput : {} };
  // Codex gives the server and the tool apart.
  return rawInput?.server === SERVER && typeof rawInput.tool === 'string' ? { name: rawInput.tool, args: rawInput.arguments || {} } : null;
}

export class OwnTools {
  constructor() {
    this.offers = new Map(); // token -> { tools, call }
    this.server = null;
  }

  async _listen() {
    if (this.server) return this.server.address().port;
    const s = http.createServer((req, res) => this._answer(req, res).catch(() => res.destroy()));
    s.requestTimeout = 0;
    this.starting ||= new Promise((ok, no) => s.once('error', no).listen(0, '127.0.0.1', ok)).then(() => {
      s.unref();
      this.server = s;
    });
    await this.starting;
    return this.server.address().port;
  }

  /** @param {{tools:object[], call:((name:string, args:object, signal:AbortSignal)=>Promise<object>)|null}} offer read at each call: it follows the conversation */
  async open(offer) {
    const token = crypto.randomBytes(24).toString('hex');
    const port = await this._listen();
    this.offers.set(token, offer);
    return { server: { type: 'http', name: SERVER, url: `http://127.0.0.1:${port}/${token}`, headers: [] }, close: () => this.offers.delete(token) };
  }

  async _answer(req, res) {
    const offer = this.offers.get((req.url || '').slice(1));
    const no = (code) => res.writeHead(code).end();
    if (!offer || !/^127\.0\.0\.1:\d+$/.test(req.headers.host || '') || req.headers.origin) return no(404);
    if (req.method === 'DELETE') return no(200);
    if (req.method !== 'POST') return no(405);
    const chunks = [];
    let size = 0;
    for await (const c of req) {
      if ((size += c.length) > 30_000_000) return no(413);
      chunks.push(c);
    }
    let m;
    try {
      m = JSON.parse(Buffer.concat(chunks).toString('utf8'));
    } catch {
      return no(400);
    }
    if (m?.id === undefined || !m.method) return no(202);
    const reply = (more) => JSON.stringify({ jsonrpc: '2.0', id: m.id, ...more });
    const json = (result) => res.writeHead(200, { 'Content-Type': 'application/json' }).end(reply({ result }));
    if (m.method === 'initialize') return json({ protocolVersion: m.params?.protocolVersion || '2025-06-18', capabilities: { tools: {} }, serverInfo: { name: SERVER, title: 'OpenLab', version: '1' } });
    if (m.method === 'ping') return json({});
    if (m.method === 'tools/list') return json({ tools: offer.tools.map((t) => ({ name: t.name, description: t.description || '', inputSchema: t.inputSchema || { type: 'object', properties: {} } })) });
    if (m.method !== 'tools/call') return res.writeHead(200, { 'Content-Type': 'application/json' }).end(reply({ error: { code: -32601, message: 'Method not found' } }));
    // It can last hours: a word now and then says that it goes on, so that nobody takes it for dead.
    res.writeHead(200, { 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-cache' });
    const progressToken = m.params?._meta?.progressToken;
    let n = 0;
    const alive = setInterval(() => res.write(progressToken === undefined ? ': \n\n' : `data: ${JSON.stringify({ jsonrpc: '2.0', method: 'notifications/progress', params: { progressToken, progress: ++n } })}\n\n`), ALIVE);
    const gone = new AbortController();
    res.on('close', () => (clearInterval(alive), gone.abort()));
    const result = await this._call(offer, m.params || {}, gone.signal);
    clearInterval(alive);
    res.end(`data: ${reply({ result })}\n\n`);
  }

  async _call(offer, { name, arguments: args = {} }, signal) {
    const said = (text, isError) => ({ content: [{ type: 'text', text }], ...(isError ? { isError: true } : {}) });
    if (!offer.call) return said(tr('La réponse est terminée : cet outil ne sert que pendant une réponse.', 'The answer is over: this tool only serves during an answer.'), true);
    if (!offer.tools.some((t) => t.name === name)) return said(tr(`Outil indisponible ici : ${name}`, `Tool unavailable here: ${name}`), true);
    try {
      const out = await offer.call(name, args, signal);
      const { __image: image, __view: _view, ...rest } = out && typeof out === 'object' && !Array.isArray(out) ? out : {};
      const r = said(typeof out === 'string' ? out : JSON.stringify(Array.isArray(out) ? out : rest, null, 2));
      if (image?.data) r.content.push({ type: 'image', mimeType: image.mimeType, data: image.data });
      return r;
    } catch (e) {
      return said(e.toolOutput ? JSON.stringify(e.toolOutput) : e.message || String(e), true);
    }
  }

  close() {
    this.server?.closeAllConnections?.();
    this.server?.close();
    this.server = null;
    this.starting = null;
    this.offers.clear();
  }
}

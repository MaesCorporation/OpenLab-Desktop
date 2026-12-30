// A model under the test's control, and a backend talking to it.
import http from 'node:http';
import { listenOnFreePort } from '../../server/security/ports.mjs';
import { startTestServer, rawRequest, appHeaders } from '../security/helpers.mjs';

/** HTTP server on a port that fetch() accepts. */
export const serve = (handler) => listenOnFreePort(() => http.createServer(handler));

/**
 * @param {(request:object, n:number, res:import('node:http').ServerResponse) => string|object|undefined} reply
 *   a text, a chunk `{ content, tool_calls }`, `{ status, body }`, or nothing when it answers through `res` itself
 */
export async function fakeModel(reply) {
  const seen = [];
  const server = await serve((req, res) => {
    let data = '';
    req.on('data', (d) => (data += d));
    req.on('end', async () => {
      if (!data) return res.writeHead(200, { 'Content-Type': 'application/json' }).end('{"data":[{"id":"m"}]}');
      const body = JSON.parse(data);
      seen.push(body);
      const out = await reply(body, seen.length, res);
      if (out === undefined) return;
      if (out?.status) return res.writeHead(out.status).end(out.body || '{}');
      const delta = typeof out === 'string' ? { content: out } : out;
      res.writeHead(200, { 'Content-Type': 'text/event-stream' });
      res.write(`data: ${JSON.stringify({ choices: [{ delta }], usage: { prompt_tokens: 10, completion_tokens: 5 } })}\n\n`);
      res.end('data: [DONE]\n\n');
    });
  });
  return { seen, url: `http://127.0.0.1:${server.address().port}/v1`, close: () => (server.closeAllConnections(), new Promise((r) => server.close(r))) };
}

export const toolCall = (name, args = {}, id = `c${Math.random().toString(36).slice(2, 8)}`) => ({
  tool_calls: [{ index: 0, id, function: { name, arguments: JSON.stringify(args) } }],
});

/** All that OpenLab tells the model: its instructions, and what it adds to the last question. */
export const systemOf = (request) =>
  [request.messages.find((m) => m.role === 'system')?.content, /<contexte>\n([\s\S]*?)\n<\/contexte>/.exec(request.messages.findLast((m) => m.role === 'user')?.content || '')?.[1]].filter(Boolean).join('\n\n');
export const toolsOf = (request) => (request.tools || []).map((t) => t.function.name);

/** Backend whose default model is `model`, with a short way to call its API. */
export async function startWithModel(model, extra = {}) {
  const srv = await startTestServer(extra);
  const api = async (method, path, body) => {
    const res = await rawRequest(srv.base, { method, path, headers: appHeaders, body });
    return Object.assign(res.json ?? {}, { status_code: res.status });
  };
  await api('POST', '/api/providers', { id: 'fake', name: 'fake', type: 'openai-compat', base_url: model.url, enabled: true, config: { kind: 'local' } });
  await api('POST', '/api/settings/assistant', { value: { ...srv.db.getSetting('assistant'), defaultModel: 'fake:m' } });
  await srv.ready;
  return { ...srv, api };
}

/** A paired device, as seen by the API. */
export async function pairDevice(srv) {
  await rawRequest(srv.base, { method: 'POST', path: '/api/settings/remote', headers: appHeaders, body: { value: { enabled: true, lan: false } } });
  const { code } = (await rawRequest(srv.base, { method: 'POST', path: '/api/remote/pairing', headers: appHeaders })).json;
  const { token } = (await rawRequest(srv.base, { method: 'POST', path: '/api/pair', headers: { 'content-type': 'application/json' }, body: { code, deviceName: 'phone' } })).json;
  return { authorization: `Bearer ${token}`, 'content-type': 'application/json' };
}

export async function until(check, what = 'condition', ms = 8000) {
  const end = Date.now() + ms;
  for (;;) {
    const v = await check();
    if (v) return v;
    if (Date.now() > end) throw new Error(`timeout waiting for ${what}`);
    await new Promise((r) => setTimeout(r, 20));
  }
}

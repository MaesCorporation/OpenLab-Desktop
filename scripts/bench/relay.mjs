// One relay for every program of a comparison: same model, same temperature, thinking off, and a limit of requests for a
// task. It counts the tokens, so nobody counts its own. Used by duel.mjs; alone, for the public benchmark (neutral/):
// `node scripts/bench/relay.mjs --upstream http://127.0.0.1:8088/v1 --host 0.0.0.0 --port 8090 --log f.jsonl`
import fs from 'node:fs';
import http from 'node:http';
import { pathToFileURL } from 'node:url';

/** The words and the calls of a reply, streamed or not. */
export function written(text) {
  let said = '';
  const calls = [];
  for (const line of text.includes('data: ') ? text.split('\n').filter((l) => l.startsWith('data: {')).map((l) => l.slice(6)) : [text]) {
    let m;
    try {
      m = JSON.parse(line).choices?.[0];
    } catch {
      continue;
    }
    const d = m?.delta || m?.message;
    said += d?.content || '';
    for (const c of d?.tool_calls || []) {
      const at = (calls[c.index || 0] ||= { name: '', args: '' });
      at.name += c.function?.name || '';
      at.args += c.function?.arguments || '';
    }
  }
  return { said, calls };
}

/**
 * @param {object} p
 * @param {() => string} [p.refuse] why no other request is served, or ''
 * @param {(u:{read:number, cached:number, wrote:number, refused?:string, said:string, calls:object[], ms:number}) => void} p.onReply
 */
export async function startRelay({ upstream, model = 'gemma', minutes = 15, host = '127.0.0.1', port = 0, refuse = () => '', onReply }) {
  const server = http.createServer(async (req, res) => {
    const chunks = [];
    for await (const c of req) chunks.push(c);
    if (!req.url.endsWith('/chat/completions')) return res.end(JSON.stringify({ data: [{ id: 'gemma', object: 'model' }] }));
    const no = refuse();
    if (no) return (res.writeHead(400, { 'Content-Type': 'application/json' }), res.end(JSON.stringify({ error: { message: no } })));
    const { reasoning: _r, reasoning_effort: _e, max_tokens: _m, max_completion_tokens: _c, seed: _s, ...b } = JSON.parse(Buffer.concat(chunks));
    const body = { ...b, model, temperature: 0.2, top_p: 0.95, max_tokens: 4000, chat_template_kwargs: { enable_thinking: false }, ...(b.stream ? { stream_options: { include_usage: true } } : {}) };
    const at = Date.now();
    // Its program is gone: the model stops too, or the next task would wait for it.
    const gone = new AbortController();
    res.on('close', () => !res.writableEnded && gone.abort());
    let text = '';
    const count = () => {
      const usage = text.includes('"usage":') ? text.slice(text.lastIndexOf('"usage":')) : '';
      const n = (k) => Number(new RegExp(`"${k}":(\\d+)`).exec(usage)?.[1] || 0);
      return { read: n('prompt_tokens'), cached: n('cached_tokens'), wrote: n('completion_tokens'), ...written(text), ms: Date.now() - at };
    };
    try {
      const r = await fetch(`${upstream}/chat/completions`, { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: 'Bearer x' }, body: JSON.stringify(body), signal: AbortSignal.any([gone.signal, AbortSignal.timeout(minutes * 60_000)]) });
      res.writeHead(r.status, { 'Content-Type': r.headers.get('content-type') || 'application/json' });
      for await (const c of r.body) {
        text += Buffer.from(c).toString();
        res.write(c);
      }
      res.end();
      onReply({ ...count(), ...(r.ok ? {} : { refused: text.slice(0, 200) }) });
    } catch (e) {
      // Pi leaves as soon as it has the count, before the end of the reply: these tokens were read and written all the same.
      const done = count();
      onReply({ ...done, ...(done.wrote ? {} : { refused: String(e.message).slice(0, 200) }) });
      res.destroy();
    }
  });
  await new Promise((r) => server.listen(port, host, r));
  return { port: server.address().port, close: () => server.close() };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const arg = (name, def) => (process.argv.includes(`--${name}`) ? process.argv[process.argv.indexOf(`--${name}`) + 1] : def);
  const out = arg('log');
  const { port } = await startRelay({
    upstream: arg('upstream', 'http://127.0.0.1:8088/v1'),
    model: arg('model', 'gemma'),
    minutes: 30,
    host: arg('host', '127.0.0.1'),
    port: Number(arg('port', 0)),
    onReply: (r) => fs.appendFileSync(out, `${JSON.stringify({ at: new Date().toISOString(), ...r })}\n`),
  });
  console.log(`http://${arg('host', '127.0.0.1')}:${port}/v1`);
}

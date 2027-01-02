// The same as chaos.mjs for the other way of working (large models, several tools at once), through the real router and a
// server that breaks down at random: `node tests/providers/chaos-server.mjs 2000`.
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { AIRouter } from '../../server/ai/router.mjs';
import { LocalDB } from '../../server/db.mjs';
import { dice, malformed } from './chaos.mjs';

const TOOLS = ['code_shell', 'code_read_file', 'code_edit_file'].map((name) => ({ name, description: name, parameters: { type: 'object', properties: { command: { type: 'string' }, path: { type: 'string' } } } }));
const WORDS = ['Fait.', 'Done, all is well.', '', ' ', 'Je regarde :', '\u0000é✓', '<tool_call>{"name":"code_shell"}</tool_call>', '```bash\nls\n```'];

export async function arena() {
  // A small folder of its own: the one of the computer, looked at whole at each game, took a minute on Windows.
  const folder = fs.mkdtempSync(path.join(os.tmpdir(), 'chaos-'));
  fs.writeFileSync(path.join(folder, 'a.py'), 'x = 1\n');
  let game = null;
  const server = http.createServer(async (req, res) => {
    let b = '';
    for await (const c of req) b += c;
    game?.reply(JSON.parse(b || '{}'), res);
  });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const db = new LocalDB(fs.mkdtempSync(path.join(os.tmpdir(), 'chaos-')));
  for (const [id, kind] of [['near', 'local'], ['far', 'cloud']]) db.upsertProvider({ id, name: id, type: 'openai-compat', base_url: `http://127.0.0.1:${server.address().port}/v1`, enabled: true, config: { kind } });
  const router = new AIRouter(db, async (name, args, more) => game.act(name, args, more), null, { waits: [1, 2] });
  // As with the user there, in Auto: without it every call was refused, and no action was ever tried.
  router.auto = () => ({ decision: 'allow', reason: 'test' });

  /** @returns {Promise<string>} what went wrong, or '' */
  const play = async (seed, strict = false) => {
    const r = dice(seed);
    const pick = (l) => l[Math.floor(r() * l.length)];
    const maxTurns = 4 + Math.floor(r() * 12);
    const calm = r() * 0.5;
    let [asked, ids, wrong, saved, ran] = [0, 0, '', null, 0];
    const crashAt = r() < 0.4 ? 1 + Math.floor(r() * 8) : 0;
    const done = new Map();
    const stop = new AbortController();
    game = {
      reply(body, res) {
        asked++;
        const bad = malformed(body.messages.map((m) => ({ ...m, content: m.content ?? '' })).filter((m) => m.role !== 'system' && !(m.role === 'assistant' && !m.tool_calls && !m.content)), true);
        if (bad) wrong ||= bad;
        const say = (o) => res.write(`data: ${typeof o === 'string' ? o : JSON.stringify(o)}\n\n`);
        const delta = (d, more = {}) => say({ choices: [{ index: 0, delta: d, ...more }] });
        const luck = r();
        if (luck < calm * 0.5) {
          const how = pick(['drop', '500', '503', '400', 'full', 'html', 'error', '429']);
          if (how === 'drop') return res.destroy();
          if (how === 'html') return res.writeHead(200, { 'content-type': 'text/html' }).end('<html></html>');
          if (how === 'error') {
            res.writeHead(200, { 'content-type': 'text/event-stream' });
            say({ error: { message: pick(['context length exceeded', 'boom']) } });
            return res.end();
          }
          return res.writeHead(how === 'full' ? 400 : Number(how), { 'content-type': 'application/json' }).end(JSON.stringify({ error: { message: how === 'full' ? 'the request exceeds the context size' : 'no' } }));
        }
        res.writeHead(200, { 'content-type': 'text/event-stream' });
        if (r() < 0.6) delta({ content: pick(WORDS) });
        if (r() < 0.75) {
          const n = 1 + Math.floor(r() * 4);
          for (let i = 0; i < n; i++) {
            const name = r() < 0.05 ? pick(['nothing', '', 'constructor']) : pick(TOOLS).name;
            const args = r() < 0.08 ? pick(['{"command":"l', 'null', '[]', '']) : JSON.stringify({ command: pick(['ls', 'pwd', 'node a.js', 'rm b']), path: 'a.py' });
            delta({ tool_calls: [{ index: i, id: `c${ids++}`, type: 'function', function: { name, arguments: args.slice(0, 5) } }] });
            delta({ tool_calls: [{ index: i, function: { arguments: args.slice(5) } }] });
          }
        }
        if (r() < calm * 0.2) return r() < 0.5 ? res.end() : res.destroy();
        delta({}, { finish_reason: r() < 0.05 ? 'length' : 'stop' });
        say('[DONE]');
        res.end();
      },
      async act(name, args) {
        ran++;
        const key = `${ran}`;
        done.set(key, args);
        if (crashAt && ran === crashAt) {
          stop.abort();
          await new Promise((x) => setTimeout(x, 2));
        }
        if (r() < 0.1) throw new Error('the tool failed');
        return r() < 0.1 ? { error: 'refused' } : { exitCode: 0, output: pick(['ok', '', 'x\n'.repeat(500), '\u0000']) };
      },
    };
    const options = {
      conversationId: `c${seed}`, messages: [{ role: 'user', content: 'Corrige le bug.' }], fullModelId: `${r() < 0.6 ? 'near' : 'far'}:m`, interactive: true, executionMode: 'Auto', tools: strict ? [] : TOOLS, maxTurns,
      ...(strict ? { strict: { folder, native: r() < 0.7 } } : {}),
      onCheckpoint: (s) => (saved = JSON.stringify(s)),
    };
    const go = async (more) => {
      let timer;
      const late = new Promise((_, no) => (timer = setTimeout(() => no(new Error('never ends')), 20_000)));
      try {
        const out = await Promise.race([router.streamChat({ ...options, ...more }), late]);
        if (typeof out.text !== 'string') return `text: ${typeof out.text}`;
        for (const t of out.toolCalls || []) if (t.output === undefined) return `a call without its result: ${t.name}`;
        return '';
      } catch (e) {
        // An error of its server is told to the user. One of the program is a defect.
        return e.providerStatus || e.status || /fetch failed|terminated|abort/i.test(e.message) ? '' : `${e.name}: ${e.message}`;
      } finally {
        clearTimeout(timer);
      }
    };
    const first = await go({ abortSignal: stop.signal });
    if (first || wrong) return first || wrong;
    if (stop.signal.aborted && saved) return (await go({ resume: JSON.parse(saved) })).replace(/^(?=.)/, 'after a stop: ') || (wrong && `after a stop: ${wrong}`);
    return asked > maxTurns * 12 + 20 ? `${asked} requests for ${maxTurns} turns` : '';
  };
  return { play, close: () => (server.close(), fs.rmSync(folder, { recursive: true, force: true })) };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const { play } = await arena();
  const found = new Map();
  const add = (w, seed) => found.set(w.replace(/\d+/g, 'N'), [...(found.get(w.replace(/\d+/g, 'N')) || []), seed]);
  let seed = 0;
  process.on('unhandledRejection', (e) => add(`not caught: ${e.message}`, seed));
  const [n, from, strict] = [Number(process.argv[2] || 500), Number(process.argv[3] || 0), process.argv[4] === 'strict'];
  for (seed = from; seed < from + n; seed++) {
    const wrong = await play(seed, strict);
    if (wrong) add(wrong, seed);
  }
  console.log(`${n} games`);
  for (const [what, seeds] of found) console.log(`${seeds.length} × ${what.slice(0, 300)} (seeds ${seeds.slice(0, 4).join(', ')})`);
  process.exit();
}

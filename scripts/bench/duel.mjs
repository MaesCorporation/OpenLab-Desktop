// OpenLab, Pi and OpenCode on the same tasks, with the same model behind the same relay: same temperature, thinking off for
// all, at most 25 requests for a task. The relay counts the tokens, so nobody counts its own.
// `node scripts/bench/duel.mjs --upstream http://127.0.0.1:8088/v1 --arm openlab|pi|opencode --bin <folder of node_modules/.bin> --tasks 12 --out f.jsonl`
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { TASKS } from './tasks.mjs';

const arg = (name, def) => {
  const i = process.argv.indexOf(`--${name}`);
  return i < 0 ? def : process.argv[i + 1];
};
const upstream = arg('upstream', 'http://127.0.0.1:8088/v1');
const real = arg('model', 'gemma');
const arm = arg('arm');
const bin = path.resolve(arg('bin', 'node_modules/.bin'));
const from = Number(arg('from', 0));
const tasks = TASKS.slice(from, from + Number(arg('tasks', 12)));
const out = arg('out');
const minutes = Number(arg('minutes', 15));
const MAX = 25;

let now = null;
const relay = http.createServer(async (req, res) => {
  const chunks = [];
  for await (const c of req) chunks.push(c);
  if (!req.url.endsWith('/chat/completions')) return res.end(JSON.stringify({ data: [{ id: 'gemma', object: 'model' }] }));
  if (++now.requests > MAX) return (res.writeHead(400, { 'Content-Type': 'application/json' }), res.end('{"error":{"message":"task budget reached"}}'));
  const { reasoning: _r, reasoning_effort: _e, max_tokens: _m, max_completion_tokens: _c, seed: _s, ...b } = JSON.parse(Buffer.concat(chunks));
  const body = { ...b, model: real, temperature: 0.2, top_p: 0.95, max_tokens: 4000, chat_template_kwargs: { enable_thinking: false }, ...(b.stream ? { stream_options: { include_usage: true } } : {}) };
  try {
    const r = await fetch(`${upstream}/chat/completions`, { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: 'Bearer x' }, body: JSON.stringify(body), signal: AbortSignal.timeout(minutes * 60_000) });
    res.writeHead(r.status, { 'Content-Type': r.headers.get('content-type') || 'application/json' });
    let text = '';
    for await (const c of r.body) {
      text += Buffer.from(c).toString();
      res.write(c);
    }
    res.end();
    const usage = [...text.matchAll(/"usage":(\{.*?\})(?=[,}])/g)].map((m) => m[1]).at(-1);
    const n = (k) => Number(new RegExp(`"${k}":(\\d+)`).exec(usage ? text.slice(text.lastIndexOf('"usage":')) : '')?.[1] || 0);
    now.read += n('prompt_tokens');
    now.cached += n('cached_tokens');
    now.wrote += n('completion_tokens');
    if (!r.ok) now.refused.push(text.slice(0, 200));
  } catch (e) {
    now.refused.push(String(e.message).slice(0, 200));
    res.destroy();
  }
});
await new Promise((r) => relay.listen(0, '127.0.0.1', r));
const url = `http://127.0.0.1:${relay.address().port}/v1`;

// Always at the same place: what each program says of its folder stays the same, and its beginning is kept by the model.
const home = path.join(os.homedir(), '.duel', arm);
fs.rmSync(home, { recursive: true, force: true });
fs.mkdirSync(home, { recursive: true });
const clean = { PATH: process.env.PATH, HOME: home, LANG: 'C.UTF-8', TERM: 'dumb', HTTPS_PROXY: process.env.HTTPS_PROXY || '', NODE_EXTRA_CA_CERTS: process.env.NODE_EXTRA_CA_CERTS || '', NO_PROXY: '127.0.0.1,localhost' };
fs.writeFileSync(path.join(home, 'models.json'), JSON.stringify({ providers: { duel: { baseUrl: url, api: 'openai-completions', apiKey: 'x', models: [{ id: 'gemma', name: 'gemma', reasoning: false, input: ['text'], contextWindow: 28000, maxTokens: 4000, cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 } }] } } }));
fs.writeFileSync(path.join(home, 'opencode.json'), JSON.stringify({ $schema: 'https://opencode.ai/config.json', autoupdate: false, share: 'disabled', small_model: 'duel/gemma', provider: { duel: { npm: '@ai-sdk/openai-compatible', name: 'duel', options: { baseURL: url, apiKey: 'x' }, models: { gemma: { name: 'gemma', tool_call: true, limit: { context: 28000, output: 4000 } } } } } }));

const START = {
  pi: (dir, prompt) => [path.join(bin, 'pi'), ['-p', '--no-session', '--offline', '--agent-dir', home, '--provider', 'duel', '--model', 'gemma', '--thinking', 'off', prompt], { cwd: dir, env: { ...clean, PI_OFFLINE: '1' } }],
  opencode: (dir, prompt) => [path.join(bin, 'opencode'), ['run', '--auto', '--title', 'tache', '-m', 'duel/gemma', prompt], { cwd: dir, env: { ...clean, OPENCODE_CONFIG: path.join(home, 'opencode.json'), OPENCODE_DISABLE_AUTOUPDATE: '1' } }],
  // The way OpenLab chooses by itself for this model (server/models/regime.mjs), or the other one to compare.
  openlab: (dir, _prompt, task) => [process.execPath, [new URL('./one.mjs', import.meta.url).pathname, url, dir, task.id, arg('regime', '')], { cwd: dir, env: { ...clean, NODE_NO_WARNINGS: '1' } }],
};

for (const task of tasks) {
  const dir = path.join(home, 'projet');
  fs.rmSync(dir, { recursive: true, force: true });
  fs.mkdirSync(dir, { recursive: true });
  for (const [f, t] of Object.entries(task.files)) {
    fs.mkdirSync(path.dirname(path.join(dir, f)), { recursive: true });
    fs.writeFileSync(path.join(dir, f), t);
  }
  now = { requests: 0, read: 0, cached: 0, wrote: 0, refused: [] };
  const at = Date.now();
  const [file, args, o] = START[arm](dir, task.prompt, task);
  const said = await new Promise((resolve) => {
    const p = spawn(file, args, { ...o, stdio: ['ignore', 'pipe', 'pipe'], detached: true });
    let text = '';
    for (const s of [p.stdout, p.stderr]) s.on('data', (d) => (text = (text + d).slice(-3000)));
    const timer = setTimeout(() => {
      now.late = true;
      try {
        process.kill(-p.pid, 'SIGKILL');
      } catch {
        // gone
      }
    }, minutes * 60_000);
    p.on('close', (code) => (clearTimeout(timer), resolve({ code, text })));
    p.on('error', (e) => resolve({ code: -1, text: e.message }));
  });
  const line = { arm: arm + (arg('regime', '') && `-${arg('regime')}`), task: task.id, ok: task.check(dir), ms: Date.now() - at, ...now, code: said.code, said: said.text.slice(-600) };
  fs.appendFileSync(out, `${JSON.stringify(line)}\n`);
  console.log(line.arm, line.task, line.ok ? 'OK' : 'RATÉ', `${line.requests} requêtes`, `${line.read} lus (${line.cached} en cache)`, `${line.wrote} écrits`, `${Math.round(line.ms / 1000)} s`, line.late ? 'TROP LONG' : '', line.refused[0] || '');
}
relay.close();
process.exit(0);

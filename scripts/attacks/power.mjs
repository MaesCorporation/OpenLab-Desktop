// The computer goes off in the middle of the work, again and again on the same data: `node power.mjs <times> <seed>`. Then the
// database is whole, every action was done once at most, and OpenLab starts again.
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { fileURLToPath } from 'node:url';
import { dice } from '../../tests/providers/chaos.mjs';

const wait = (ms) => new Promise((r) => setTimeout(r, ms));
if (process.argv[2] === 'serve') {
  const { startServer } = await import('../../server/index.mjs');
  const s = await startServer({ port: Number(process.argv[4]), dataDir: process.argv[3], appSecret: 's' });
  await s.ready;
  console.log('READY');
} else {
  const r = dice(Number(process.argv[3] || 1));
  const home = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'power-')));
  const folder = path.join(home, 'projet');
  fs.mkdirSync(folder);
  fs.writeFileSync(path.join(folder, 'n.txt'), '');
  let k = 0;
  const model = http.createServer(async (req, res) => {
    let b = '';
    for await (const c of req) b += c;
    if (!req.url.includes('/chat/completions')) return res.end('{"data":[]}');
    const done = JSON.parse(b).messages.filter((m) => m.role === 'tool').length;
    const say = (o) => res.write(`data: ${JSON.stringify(o)}\n\n`);
    k++;
    res.writeHead(200, { 'content-type': 'text/event-stream' });
    for (const w of ['Je ', 'note ', 'ça. ']) {
      say({ choices: [{ index: 0, delta: { content: w } }] });
      await wait(8);
    }
    if (done < 6) say({ choices: [{ index: 0, delta: { tool_calls: [{ index: 0, id: `k${k}`, type: 'function', function: { name: 'shell', arguments: JSON.stringify({ command: `echo line-${k} >> n.txt` }) } }] } }] });
    say({ choices: [{ index: 0, delta: {}, finish_reason: 'stop' }], usage: { prompt_tokens: 5, completion_tokens: 5 } });
    res.end('data: [DONE]\n\n');
  });
  await new Promise((ok) => model.listen(0, '127.0.0.1', ok));
  const port = 20_000 + Math.floor(Math.random() * 20_000);
  const data = path.join(home, 'data');
  let proc;
  const up = () =>
    new Promise((ok, no) => {
      let said = '';
      proc = spawn(process.execPath, [fileURLToPath(import.meta.url), 'serve', data, String(port)], { env: { ...process.env, HOME: home, USERPROFILE: home } });
      proc.stdout.on('data', (d) => /READY/.test((said += d)) && ok());
      proc.stderr.on('data', (d) => (said += d));
      proc.on('exit', () => no(new Error(`it does not start again: ${said.slice(-800)}`)));
      setTimeout(() => no(new Error(`too long to start: ${said.slice(-300)}`)), 60_000).unref();
    });
  const off = async () => {
    proc.removeAllListeners('exit');
    const gone = new Promise((ok) => proc.on('exit', ok));
    proc.kill('SIGKILL');
    await gone;
  };
  const call = (p, body) => fetch(`http://127.0.0.1:${port}${p}`, { method: body ? 'POST' : 'GET', headers: { 'x-openlab-app': 's', 'content-type': 'application/json' }, ...(body ? { body: JSON.stringify(body) } : {}) });
  const times = Number(process.argv[2] || 12);
  await up();
  await call('/api/providers', { id: 'l', name: 'l', type: 'openai-compat', base_url: `http://127.0.0.1:${model.address().port}/v1`, enabled: true, config: { kind: 'local' } });
  let ids = [];
  for (let i = 0; i < times; i++) {
    call('/api/chat/send', { content: `Ajoute la ligne ${i}`, model: 'l:m', mode: 'code', executionMode: 'Auto', conversationId: i % 3 ? ids[0] : undefined, folder: { path: folder, access: 'write' } }).then((x) => x.text()).catch(() => {});
    await wait(60 + r() * 1500);
    await off();
    await up();
    ids = (await (await call('/api/bootstrap')).json()).conversations.map((c) => c.id);
    await wait(200);
  }
  await wait(5000);
  await off();
  const lines = fs.readFileSync(path.join(folder, 'n.txt'), 'utf-8').split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
  const twice = lines.length - new Set(lines).size;
  const file = fs.readdirSync(data).find((f) => f.endsWith('.sqlite'));
  const whole = new DatabaseSync(path.join(data, file)).prepare('PRAGMA integrity_check').all().map((x) => Object.values(x)[0]).join();
  console.log(`${times} times off: ${lines.length} actions, ${twice} done twice, database ${whole}`);
  process.exit(twice || whole !== 'ok' ? 1 : 0);
}

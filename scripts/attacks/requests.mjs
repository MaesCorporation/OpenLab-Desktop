// Nonsense sent to every address of the server: `node requests.mjs <seconds> <seed>`. It must never fall, nor answer with an
// error of the program. Same seed, same calls.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { dice } from '../../tests/providers/chaos.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const home = fs.mkdtempSync(path.join(os.tmpdir(), 'requests-'));
os.homedir = () => home;
const { startServer } = await import('../../server/index.mjs');
const source = ['server/index.mjs', ...fs.readdirSync(path.join(root, 'server'), { withFileTypes: true }).filter((d) => d.isDirectory()).flatMap((d) => fs.readdirSync(path.join(root, 'server', d.name)).filter((f) => f.endsWith('.mjs')).map((f) => `server/${d.name}/${f}`))].map((f) => fs.readFileSync(path.join(root, f), 'utf-8')).join('\n');
const routes = [...new Set([...source.matchAll(/'(\/api\/[\w\-/]+)'/g)].map((m) => m[1]))];
const START = '/^\\/api';
/** The addresses written as expressions, `/^\/api\/x\/[^/]+$/`: cut at their end, without another expression. */
const shapes = [
  ...new Set(
    source.split(START).slice(1).flatMap((t) => {
      const line = t.slice(0, t.indexOf('\n'));
      const end = line.indexOf('$/');
      return end < 0 ? [] : [`\\/api${line.slice(0, end)}`];
    })
  ),
];
const fields = [...new Set([...source.matchAll(/\bbody\??\.(\w+)/g)].map((m) => m[1]))];
/** What leaves this computer, or stops it. */
const LEFT = /catalog|local-models|quit|restart|update|shutdown|\/engine|\/login|\/open|reset|wipe|\/setup|import-folder|subscriptions|tunnel/;

const bad = new Map();
const note = (what, how) => bad.set(what, [...(bad.get(what) || []), how]);
process.on('unhandledRejection', (e) => note(`not caught: ${String(e?.stack || e).slice(0, 300)}`, ''));
process.on('uncaughtException', (e) => note(`FELL: ${String(e?.stack || e).slice(0, 300)}`, ''));

const srv = await startServer({ port: 0, dataDir: path.join(home, 'data'), appSecret: 's' });
await srv.ready;
const base = `http://127.0.0.1:${srv.port}`;
const r = dice(Number(process.argv[3] || 1));
const pick = (l) => l[Math.floor(r() * l.length)];
const call = (method, p, body) => fetch(base + p, { method, headers: { 'x-openlab-app': 's', 'content-type': 'application/json' }, signal: AbortSignal.timeout(20_000), ...(method === 'GET' || body === undefined ? {} : { body: typeof body === 'string' ? body : JSON.stringify(body) }) });
const ODD = ['', 'x', 'undefined', '../../etc/passwd', 'a\u0000b', 'é'.normalize('NFD'), '😀'.repeat(50), '\ud800', "'; DROP TABLE messages;--", '"*(NEAR', '%s%n', '<script>alert(1)</script>', 'constructor', '__proto__', '\u202Eabc', '1e999', 'A'.repeat(20_000), '/', 'C:\\con\\nul', '\n\r\t'];
let ids = ['x'];
const value = (depth = 0) => {
  const k = r();
  if (k < 0.3) return pick(ODD);
  if (k < 0.4) return null;
  if (k < 0.5) return pick([0, -1, 1e308, 1.5]);
  if (k < 0.6) return r() < 0.5;
  if (k < 0.7 || depth > 1) return k < 0.7 ? [] : pick(ids);
  return k < 0.8 ? [value(depth + 1), value(depth + 1)] : Object.fromEntries(Array.from({ length: Math.floor(r() * 4) }, () => [pick([...fields, '__proto__', 'value']), value(depth + 1)]));
};
const refresh = async () => {
  const made = await (await call('POST', '/api/conversations', { title: 'essai' })).json().catch(() => ({}));
  const all = await (await call('GET', '/api/bootstrap')).json();
  ids = [made.conversation?.id, ...['conversations', 'projects', 'agents', 'providers', 'skills'].flatMap((k) => (all[k] || []).map((x) => x.id)), 'x', '..%2f..', '%00', '-1'].filter(Boolean);
};
await refresh();

const until = Date.now() + Number(process.argv[2] || 30) * 1000;
const codes = new Map();
let n = 0;
while (Date.now() < until) {
  if (++n % 200 === 0) await refresh().catch(() => {});
  const shaped = () => pick(shapes).replace(/\((?:\?:)?([^()]*)\)\??/g, (_, x) => (/\|/.test(x) && !/\[/.test(x) ? pick(x.split('|')) : pick(ids))).replace(/\[[^\]]*\][+*]?(\{[^}]*\})?/g, () => pick(ids)).replace(/\\(\w)\+?/g, () => pick(ids)).replace(/[\\?$+*()]/g, '');
  const p = r() < 0.55 ? pick(routes) : shaped();
  if (LEFT.test(p)) continue;
  const method = pick(['GET', 'POST', 'PUT', 'PATCH', 'DELETE']);
  const body = r() < 0.1 ? pick(['', '{', '[]', '3', '"x"', 'null']) : Object.fromEntries(Array.from({ length: Math.floor(r() * 6) }, () => [pick([...fields, 'value', 'id']), value()]));
  let status;
  let said = '';
  try {
    const res = await call(method, p, body);
    status = res.status;
    if (/event-stream/.test(res.headers.get('content-type') || '')) res.body.cancel().catch(() => {});
    else said = (await res.text()).slice(0, 400);
  } catch (e) {
    // Windows, or a Mac, has no door left for so many calls in a row: this program waits, OpenLab has nothing to do with it.
    if (e.cause?.code?.startsWith('EADDR')) {
      await new Promise((ok) => setTimeout(ok, 5000));
      continue;
    }
    status = e.name === 'TimeoutError' ? 'slow' : `cut ${e.cause?.code || e.message}`;
  }
  codes.set(status, (codes.get(status) || 0) + 1);
  if (status === 500 || typeof status === 'string' || /TypeError|Cannot read|is not a function|not iterable|SQLITE|constraint failed/.test(said)) note(`${status} ${method} ${p.replace(/[0-9a-f-]{36}/g, 'ID').slice(0, 70)} ${said.slice(0, 160)}`, JSON.stringify(body)?.slice(0, 200));
}
console.log(`${n} requests ${JSON.stringify([...codes])}`);
for (const [what, how] of bad) console.log(`${how.length} × ${what}\n      ${how[0]}`);
let alive;
for (let i = 0; i < 30 && alive !== 200; i++) {
  alive = await call('GET', '/api/bootstrap').then((x) => x.status, (e) => e.cause?.code || e.message);
  if (alive !== 200) await new Promise((ok) => setTimeout(ok, 5000));
}
console.log(`alive: ${alive}`);
process.exit(alive === 200 && ![...bad.keys()].some((k) => /^(FELL|not caught|500|cut|slow)/.test(k)) ? 0 : 1);

// What runs in the closed box of a generated application, copied beside it: it installs the exact packages of its lock file,
// builds its screens, runs its tests, or serves it. Usage: node inside.mjs <install|build|test|serve> [files or data folder].
// It never opens a port: the server is spoken to through the input and the output of this program (application.mjs).
import crypto from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { duplexPair } from 'node:stream';
import tls from 'node:tls';
import { pathToFileURL } from 'node:url';
import vm from 'node:vm';
import zlib from 'node:zlib';

const base = path.resolve(process.cwd());
const project = path.join(base, 'application');
const kept = path.join(base, '.openlab', 'packages');
const say = (o) => process.stdout.write(`${JSON.stringify(o)}\n`);
const [, , what, ...rest] = process.argv;

// --- Packages: those of package-lock.json, each one compared with its fingerprint. None of their scripts is ever run. ---

const suits = (list, mine) => !list || (list.some((x) => x === mine) && !list.includes(`!${mine}`));
const musl = process.platform === 'linux' && !process.report.getReport().header.glibcVersionRuntime;
const wanted = () =>
  Object.entries(JSON.parse(fs.readFileSync(path.join(project, 'package-lock.json'), 'utf8')).packages)
    .filter(([at, p]) => at && suits(p.os, process.platform) && suits(p.cpu, process.arch) && (!/-(gnu|musl)$/.test(at) || at.endsWith('-musl') === musl))
    .map(([at, p]) => ({ at, url: p.resolved, sum: p.integrity, script: Boolean(p.hasInstallScript) }));
const nameOf = (sum) => `${Buffer.from(sum.replace(/^sha512-/, ''), 'base64').toString('hex')}.tgz`;
const right = (data, sum) => `sha512-${crypto.createHash('sha512').update(data).digest('base64')}` === sum;

/** Through the proxy of OpenLab, the only way out: it lets the registry of npm pass, and nothing else. */
function download(url) {
  const { hostname, pathname, protocol } = new URL(url);
  if (protocol !== 'https:' || hostname !== 'registry.npmjs.org') throw new Error(`refused: ${url}`);
  const proxy = new URL(process.env.HTTPS_PROXY);
  return new Promise((resolve, reject) => {
    const door = http.request({
      host: proxy.hostname,
      port: proxy.port,
      method: 'CONNECT',
      path: `${hostname}:443`,
      headers: { host: `${hostname}:443`, 'proxy-authorization': `Basic ${Buffer.from(`${proxy.username}:${proxy.password}`).toString('base64')}` },
      timeout: 30_000,
    });
    door.on('timeout', () => door.destroy(new Error('timeout')));
    door.on('error', reject);
    door.on('connect', (answer, socket) => {
      if (answer.statusCode !== 200) return reject(Object.assign(new Error(`network refused (${answer.statusCode})`), { refused: true }));
      const safe = tls.connect({ socket, servername: hostname }, () => {
        const req = http.request({ createConnection: () => safe, method: 'GET', path: pathname, headers: { host: hostname, connection: 'close' } }, (res) => {
          const pieces = [];
          res.on('data', (d) => pieces.push(d));
          res.on('error', reject);
          res.on('end', () => (res.statusCode === 200 ? resolve(Buffer.concat(pieces)) : reject(new Error(`${res.statusCode} ${pathname}`))));
        });
        req.on('error', reject);
        req.end();
      });
      safe.on('error', reject);
    });
    door.end();
  });
}
/** Puts the files of an archive in a folder, and nothing elsewhere. */
function unpack(tgz, to) {
  const tar = zlib.gunzipSync(tgz);
  let long = '';
  for (let at = 0; at + 512 <= tar.length; ) {
    const head = tar.subarray(at, at + 512);
    if (!head[0]) break;
    const read = (from, size) => head.subarray(from, from + size).toString('utf8').replace(/\0.*$/s, '');
    const size = parseInt(read(124, 12).trim() || '0', 8);
    const body = tar.subarray(at + 512, at + 512 + size);
    const type = read(156, 1) || '0';
    at += 512 + Math.ceil(size / 512) * 512;
    if (type === 'x') {
      long = /\d+ path=([^\n]*)\n/.exec(body.toString('utf8'))?.[1] || '';
      continue;
    }
    const name = long || [read(345, 155), read(0, 100)].filter(Boolean).join('/');
    long = '';
    if (type !== '0') continue; // no link, no special file
    const file = path.join(to, ...name.split('/').slice(1));
    if (!file.startsWith(to + path.sep)) throw new Error(`refused: ${name}`);
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, body);
  }
}
async function install() {
  const list = wanted();
  fs.mkdirSync(kept, { recursive: true });
  let fetched = 0;
  for (const p of list) {
    const file = path.join(kept, nameOf(p.sum));
    let data = fs.existsSync(file) ? fs.readFileSync(file) : null;
    if (data && !right(data, p.sum)) data = null;
    if (!data) {
      // A connection that drops is tried again; a refusal is not.
      let why = null;
      for (let turn = 0; turn < 5 && !data; turn++) {
        try {
          data = await download(p.url);
        } catch (err) {
          why = err;
          if (err.refused) break;
          await new Promise((r) => setTimeout(r, 1000 * 2 ** turn));
        }
      }
      if (!data) {
        say({ error: `${p.at.replace(/^.*node_modules\//, '')}: ${why.message}`, refused: Boolean(why.refused), at: p.at });
        return 1;
      }
      if (!right(data, p.sum)) {
        say({ error: `wrong fingerprint: ${p.at}`, at: p.at });
        return 1;
      }
      fs.writeFileSync(file, data);
      fetched++;
    }
    unpack(data, path.join(project, ...p.at.split('/')));
    say({ package: p.at.replace(/^.*node_modules\//, '') });
  }
  say({ installed: list.length, fetched, scripts: list.filter((p) => p.script).map((p) => p.at) });
  return 0;
}

// --- Screens, tests, server ---------------------------------------------------------------------------------------

async function build() {
  process.chdir(project);
  const { build: make } = await import(pathToFileURL(path.join(project, 'node_modules', 'vite', 'dist', 'node', 'index.js')).href);
  try {
    await make({ configFile: path.join(project, 'vite.config.mjs'), configLoader: 'native', logLevel: 'warn' });
  } catch (err) {
    say({ error: String(err.message).slice(0, 2000) });
    return 1;
  }
  say({ built: fs.readdirSync(path.join(project, 'dist', 'assets')).length });
  return 0;
}
/** The first file of business/ whose words are not a program, and the line where reading stops. */
function misread() {
  for (const at of fs.readdirSync(path.join(project, 'business'), { recursive: true }).filter((f) => f.endsWith('.mjs') && !f.startsWith('index'))) {
    const text = fs.readFileSync(path.join(project, 'business', at), 'utf8');
    try {
      new vm.Script(text.replace(/^export /gm, '       '), { filename: 'x' });
    } catch (err) {
      const line = Number(/^x:(\d+)/.exec(String(err.stack))?.[1]) || 0;
      return { file: `business/${at.replaceAll('\\', '/')}`, line, code: (text.split('\n')[line - 1] || '').trim() };
    }
  }
  return null;
}
async function test() {
  process.chdir(project);
  const { run } = await import('node:test');
  const files = (rest.length ? rest : fs.readdirSync(path.join(project, 'tests')).filter((f) => f.endsWith('.test.mjs'))).map((f) => path.join(project, 'tests', path.basename(f)));
  let failed = 0;
  let passed = 0;
  // A file of business/ that cannot be read: said with its line, and nothing else is tried.
  try {
    if (fs.existsSync(path.join(project, 'business', 'index.mjs'))) await import(pathToFileURL(path.join(project, 'business', 'index.mjs')).href);
  } catch (err) {
    const { file = '', line = '', code = '' } = misread() || {};
    say({ test: 'business/index', file: 'business.test.mjs', ok: false, why: `${code && `${code} — `}${err?.message || err}`.slice(0, 700), line: file && `${file}:${line}` });
    say({ tests: 1, failed: 1 });
    return 1;
  }
  // In this same program: a box does not let one Node speak to another everywhere.
  for await (const e of run({ files, isolation: 'none', concurrency: 1 })) {
    if (!['test:pass', 'test:fail'].includes(e.type) || e.data.details?.type === 'suite') continue;
    const { name, skip, file } = e.data;
    const why = e.data.details?.error?.cause ?? e.data.details?.error;
    if (e.type === 'test:fail') failed++;
    else if (!skip) passed++;
    say({
      test: name,
      file: file && path.basename(file),
      ok: e.type === 'test:pass',
      ...(skip === undefined ? {} : { skip: String(skip) }),
      ...(e.type === 'test:fail' ? { why: String(why?.message ?? why).split('\n\n')[0].slice(0, 1200), line: /business[\\/][\w\\/.-]+:\d+/.exec(String(why?.stack || ''))?.[0]?.replaceAll('\\', '/') || '' } : {}),
    });
  }
  say({ tests: passed + failed, failed });
  return failed ? 1 : 0;
}
async function serve() {
  process.chdir(project);
  const data = path.resolve(base, rest[0] || 'application/data');
  const { openApp } = await import(pathToFileURL(path.join(project, 'server', 'app.mjs')).href);
  const app = openApp({ data });
  // What the server prints is not an answer.
  console.log = (...a) => process.stderr.write(`${a.join(' ')}\n`);
  let left = '';
  const stop = () => {
    try {
      app.close();
    } finally {
      process.exit(0);
    }
  };
  const answer = ({ id, method, url, headers, body }) => {
    const [near, far] = duplexPair();
    app.server.emit('connection', far);
    const data64 = body ? Buffer.from(body, 'base64') : null;
    const req = http.request({ createConnection: () => near, method, path: url, headers: { ...headers, connection: 'close', ...(data64 ? { 'content-length': data64.length } : {}) } }, (res) => {
      const pieces = [];
      res.on('data', (d) => pieces.push(d));
      res.on('end', () => (say({ id, status: res.statusCode, headers: res.headers, body: Buffer.concat(pieces).toString('base64') }), near.destroy()));
    });
    req.on('error', (err) => say({ id, status: 502, headers: {}, body: '', error: err.message }));
    req.end(data64 ?? undefined);
  };
  process.stdin.setEncoding('utf8');
  process.stdin.on('data', (d) => {
    left += d;
    const lines = left.split('\n');
    left = lines.pop();
    for (const l of lines) {
      if (!l.trim()) continue;
      const asked = JSON.parse(l);
      if (asked.stop) stop();
      else answer(asked);
    }
  });
  process.stdin.on('end', stop);
  say({ ready: true });
  return null;
}

const code = await { install, build, test, serve }[what]();
if (code !== null) process.stdout.write('', () => process.exit(code));

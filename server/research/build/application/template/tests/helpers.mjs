// What the tests share: the application on an empty folder, asked through its real server, without opening a port.
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { duplexPair } from 'node:stream';
import { openApp } from '../server/app.mjs';
import { loadExamples, readExamples } from '../server/examples.mjs';
import { locale } from '../shared/words.mjs';

export const root = path.resolve(import.meta.dirname, '..');
export const app = JSON.parse(fs.readFileSync(path.join(root, 'app.json'), 'utf8'));
export const say = (fr, en) => (locale.startsWith('en') ? en : fr);
export const table = (key) => app.tables.find((t) => t.key === key);
export const NONE = { rules: {}, computed: {}, actions: {}, indicators: [] };

const open = [];
export function start(more = {}) {
  const data = more.data || fs.mkdtempSync(path.join(process.env.TEMP || os.tmpdir(), 'app-'));
  const one = openApp({ data, ...more });
  open.push(one);
  return { ...one, data };
}
export function stopAll() {
  for (const one of open.splice(0))
    try {
      one.close();
    } catch {
      // already closed by the test
    }
}

/** A request to the server as a browser makes it. @returns {Promise<{status:number, json:any, text:string, headers:object}>} */
export function ask({ server }, method, url, body, headers = {}) {
  return new Promise((resolve, reject) => {
    const [near, far] = duplexPair();
    server.emit('connection', far);
    const sent = body === undefined ? null : typeof body === 'string' ? body : JSON.stringify(body);
    const req = http.request(
      { createConnection: () => near, method, path: url, headers: { host: '127.0.0.1:4300', ...(sent === null ? {} : { 'content-type': 'application/json', 'content-length': Buffer.byteLength(sent) }), ...headers } },
      (res) => {
        const pieces = [];
        res.on('data', (d) => pieces.push(d));
        res.on('end', () => {
          const text = Buffer.concat(pieces).toString('utf8');
          let json = null;
          try {
            json = JSON.parse(text);
          } catch {
            // a file, not an answer of the API
          }
          near.destroy();
          resolve({ status: res.statusCode, json, text, headers: res.headers });
        });
      }
    );
    req.on('error', reject);
    req.end(sent ?? undefined);
  });
}
/** Comes in with an account of each kind, when there are roles. @returns {Promise<Record<string, object>>} the headers of each */
export async function enter(one) {
  if (!app.roles.length) return { all: {} };
  const cookie = (r) => ({ cookie: String(r.headers['set-cookie']).split(';')[0] });
  const out = { all: cookie(await ask(one, 'POST', '/api/first', { name: 'Test all', password: 'test-only-1' })) };
  for (const role of app.roles.filter((r) => r.can !== 'all')) {
    await ask(one, 'POST', '/api/people', { name: `Test ${role.key}`, role: role.key, password: 'test-only-1' }, out.all);
    out[role.can] = cookie(await ask(one, 'POST', '/api/sign-in', { name: `Test ${role.key}`, password: 'test-only-1' }));
  }
  return out;
}
/** The examples, put in: what each table then holds. */
export const filled = (one) => loadExamples(one, readExamples());
/** The first example of a table that was accepted, as a form sends it. */
export function sample(one, key) {
  const { ids } = filled(one);
  const id = ids[key].find(Boolean);
  const record = id && one.db.get(key, id);
  return record && Object.fromEntries(table(key).fields.map((f) => [f.key, record[f.key]]));
}

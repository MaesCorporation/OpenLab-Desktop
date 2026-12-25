// The server: what each address does, who may ask for it, and the files of the screens. It never listens by itself: start.mjs
// does it, on 127.0.0.1 only.
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import * as made from '../business/index.mjs';
import { words } from '../shared/words.mjs';
import { openDb } from './db.mjs';
import { domain } from './domain.mjs';
import { loadExamples } from './examples.mjs';
import { people } from './people.mjs';

const root = path.resolve(import.meta.dirname, '..');
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.svg': 'image/svg+xml', '.json': 'application/json' };
const HEADERS = {
  'Content-Security-Policy': "default-src 'none'; script-src 'self'; style-src 'self'; img-src 'self' data:; connect-src 'self'; font-src 'self'; base-uri 'none'; form-action 'self'; frame-ancestors 'none'",
  'X-Content-Type-Options': 'nosniff',
  'Referrer-Policy': 'no-referrer',
  'Cache-Control': 'no-store',
};
const MOST = 1024 * 1024;
const refuse = (status, error, fields, rules) => Object.assign(new Error(error), { status, fields, rules });

/** @param {{data:string, business?:object, app?:object, dist?:string, day?:() => string}} p */
export function openApp({ data, business = made, app = JSON.parse(fs.readFileSync(path.join(root, 'app.json'), 'utf8')), dist = path.join(root, 'dist'), day }) {
  const db = openDb({ folder: data, migrations: path.join(root, 'server', 'migrations'), app });
  const logic = domain({ db, business, day });
  const team = people({ db, roles: app.roles });

  const described = () => ({ ...app, tables: app.tables.map((t) => ({ ...t, computed: logic.columns(t.key) })) });
  const tableFor = (key) => {
    const t = db.tableOf(key);
    if (!t) throw refuse(404, words.gone);
    return t;
  };
  const recordFor = (t, id) => {
    const r = /^\d{1,15}$/.test(id) ? db.get(t.key, id) : null;
    if (!r) throw refuse(404, words.gone);
    return r;
  };
  const cookie = (token) => `session=${token}; HttpOnly; SameSite=Strict; Path=/; Max-Age=${token ? 43_200 : 0}`;

  async function api({ method, parts, query, body, token }, send) {
    const [what, a, b, c, d] = parts;
    const person = team.needed ? team.who(token) : null;
    const may = (level) => {
      if (team.can(person, level)) return;
      throw person ? refuse(403, words.notAllowed) : refuse(401, words.signInFirst);
    };
    if (what === 'health' && method === 'GET') return { ok: true, version: app.version };
    if (what === 'app' && method === 'GET') {
      if (team.needed && !person) return { name: app.name, closed: team.none() ? 'first' : 'sign-in' };
      return { app: described(), person, examples: db.examples(), empty: app.tables.every((t) => !db.list(t.key, { size: 1 }).total) };
    }
    if (what === 'first' && method === 'POST' && team.needed) {
      if (!team.none()) throw refuse(403, words.notAllowed);
      const why = team.add({ ...body, role: app.roles.find((r) => r.can === 'all').key });
      if (why) throw refuse(422, words[why]);
      const made = team.enter(body);
      return send(200, { person: made.person }, { 'Set-Cookie': cookie(made.token) });
    }
    if (what === 'sign-in' && method === 'POST' && team.needed) {
      const r = team.enter(body);
      if (r.error) throw refuse(r.error === 'tooMany' ? 429 : 401, words[r.error]);
      return send(200, { person: r.person }, { 'Set-Cookie': cookie(r.token) });
    }
    if (what === 'sign-out' && method === 'POST') {
      team.leave(token);
      return send(200, { ok: true }, { 'Set-Cookie': cookie('') });
    }
    if (what === 'people' && team.needed) {
      may('all');
      if (method === 'GET') return { people: team.list() };
      const why = method === 'POST' ? team.add(body) : method === 'DELETE' ? team.remove(a, person) : 'gone';
      if (why) throw refuse(422, words[why]);
      return { people: team.list() };
    }
    if (what === 'home' && method === 'GET') {
      may('read');
      return { figures: logic.figures() };
    }
    if (what === 'examples') {
      may('all');
      if (method === 'POST') return loadExamples({ app, db, logic });
      if (method === 'DELETE') return { left: db.dropExamples() };
    }
    if (what === 'backup' && method === 'GET') {
      may('all');
      const file = db.backup();
      const content = fs.readFileSync(file);
      fs.rmSync(file, { force: true });
      return send(200, content, { 'Content-Type': 'application/octet-stream', 'Content-Disposition': `attachment; filename="${app.slug}-${new Date().toISOString().slice(0, 10)}.db"` });
    }
    if (what === 'choices' && method === 'GET') {
      may('read');
      const t = tableFor(a);
      return { choices: db.list(t.key, { size: 500, sort: t.title }).rows.map((r) => ({ id: r.id, label: db.title(t.key, r) })) };
    }
    if (what === 'records') {
      // Before anything is looked for: a stranger does not even learn what exists.
      may('read');
      const t = tableFor(a);
      if (method === 'GET' && !b) {
        const filters = Object.fromEntries(t.fields.map((f) => [f.key, query.get(`is.${f.key}`) ?? '']));
        const asked = Object.fromEntries(['q', 'sort', 'dir', 'page', 'from', 'to', 'day'].map((k) => [k, query.get(k) ?? '']));
        const { rows, total } = db.list(t.key, { ...asked, filters });
        return { rows: logic.dressed(t, rows), total };
      }
      if (method === 'POST' && !b) {
        may('write');
        const { record, errors, rules } = logic.accept(t, body);
        if (Object.keys(errors).length) throw refuse(422, words.fix, errors, rules);
        return send(201, { record: logic.dress(t, db.add(t.key, record)) });
      }
      const now = recordFor(t, b);
      if (method === 'GET' && !c) {
        return {
          record: logic.dress(t, now),
          holds: db.holders(t.key, now.id).map((x) => ({ table: x.table.key, field: x.field.key, total: x.rows.length, rows: logic.dressed(x.table, x.rows.slice(0, 20)) })),
        };
      }
      may('write');
      if (method === 'PUT' && !c) {
        const { record, errors, rules } = logic.accept(t, body, now);
        if (Object.keys(errors).length) throw refuse(422, words.fix, errors, rules);
        return { record: logic.dress(t, db.change(t.key, now.id, record)) };
      }
      if (method === 'DELETE' && !c) {
        const held = db.holders(t.key, now.id).filter((x) => x.rows.length);
        if (held.length) throw refuse(409, words.used(held.map((x) => `${x.rows.length} ${x.rows.length > 1 ? x.table.many : x.table.one}`).join(', ')));
        db.remove(t.key, now.id);
        return { ok: true };
      }
      if (method === 'POST' && c === 'actions') {
        const r = logic.act(t, now, d, body?.value);
        if (r.errors) throw refuse(422, r.errors._ || words.fix, r.errors, r.rules);
        return { record: logic.dress(t, r.record) };
      }
    }
    throw refuse(404, words.gone);
  }

  /** The files of the screens, and nothing above their folder. */
  function file(pathname, res) {
    const wanted = path.join(dist, path.normalize(decodeURIComponent(pathname)));
    const inside = wanted.startsWith(dist + path.sep) && fs.existsSync(wanted) && fs.statSync(wanted).isFile() ? wanted : path.extname(pathname) ? '' : path.join(dist, 'index.html');
    if (!inside || !fs.existsSync(inside)) return res.writeHead(404, { ...HEADERS, 'Content-Type': 'text/plain; charset=utf-8' }).end(words.notBuilt);
    return res.writeHead(200, { ...HEADERS, 'Content-Type': TYPES[path.extname(inside)] || 'application/octet-stream' }).end(fs.readFileSync(inside));
  }

  const server = http.createServer(async (req, res) => {
    const send = (status, value, more = {}) => {
      const raw = Buffer.isBuffer(value);
      res.writeHead(status, { ...HEADERS, 'Content-Type': 'application/json; charset=utf-8', ...more }).end(raw ? value : JSON.stringify(value));
    };
    try {
      const host = String(req.headers.host || '');
      // Another name that leads here, or a page of another site: neither is this application.
      if (!/^(127\.0\.0\.1|localhost)(:\d+)?$/.test(host)) throw refuse(403, words.notAllowed);
      const url = new URL(req.url, 'http://127.0.0.1');
      if (!url.pathname.startsWith('/api/')) {
        if (req.method !== 'GET' && req.method !== 'HEAD') throw refuse(405, words.gone);
        return file(url.pathname, res);
      }
      let body = null;
      if (req.method !== 'GET') {
        if (req.headers.origin && req.headers.origin !== `http://${host}`) throw refuse(403, words.notAllowed);
        const pieces = [];
        let size = 0;
        for await (const piece of req) {
          size += piece.length;
          if (size > MOST) throw refuse(413, words.tooLarge);
          pieces.push(piece);
        }
        if (size) {
          if (!/^application\/json\b/.test(req.headers['content-type'] || '')) throw refuse(415, words.failed);
          try {
            body = JSON.parse(Buffer.concat(pieces).toString('utf8'));
          } catch {
            throw refuse(400, words.failed);
          }
        }
        if (body !== null && (typeof body !== 'object' || Array.isArray(body))) throw refuse(400, words.failed);
      }
      const token = /(?:^|;\s*)session=([\w-]{20,})/.exec(req.headers.cookie || '')?.[1] || '';
      const parts = url.pathname.slice(5).split('/').map(decodeURIComponent);
      const out = await api({ method: req.method, parts, query: url.searchParams, body, token }, send);
      if (!res.headersSent) send(200, out);
    } catch (err) {
      const known = err.status ? err : err instanceof URIError ? refuse(400, words.failed) : null;
      if (!known) console.error(err);
      if (!res.headersSent) send(known?.status || 500, { error: known?.message || words.failed, ...(known?.fields ? { fields: known.fields } : {}), ...(known?.rules ? { rules: known.rules } : {}) });
    }
  });
  return {
    app,
    db,
    logic,
    team,
    server,
    close() {
      server.close();
      server.closeAllConnections();
      db.close();
    },
  };
}

// The map a model hands over with its own application (openlab.json): how it starts, and where each table, field, value, action and
// figure of the agreed sheet is, in its own words. It is only a way in: what is found there is judged by proof-free.mjs, with values
// OpenLab chose. An entry that is missing is said; one that lies does not hold what was written.
import path from 'node:path';
import { tr } from '../../../i18n.mjs';
import { none } from './template/server/forms.mjs';

export const MAP = 'openlab.json';
/** The packages of the screens, at the exact versions of template/lock.json and template/extras.json. */
export const ALLOWED = ['react', 'react-dom', 'lucide-react'];

const METHODS = ['POST', 'PUT', 'PATCH', 'DELETE'];
const obj = (v) => (v && typeof v === 'object' && !Array.isArray(v) ? v : {});
/** An address of the application itself, and nothing else. */
const near = (v) => typeof v === 'string' && /^\/(?![/\\])[^\s\\]*$/.test(v) && v.length < 300;
const words = (v) => (typeof v === 'string' && v.trim() && v.length < 200 ? v.trim() : '');

/** @returns {{map:object, missing:string[]}} `missing`: what the sheet has and the map does not say, by name */
export function cleanMap(raw, sheet) {
  const missing = [];
  const lack = (fr, en) => missing.push(tr(`${MAP} : il manque ${fr}`, `${MAP}: ${en} is missing`));
  const r = obj(raw);
  const inside = (v) => {
    const at = path.posix.normalize(String(v || ''));
    return at !== '.' && !at.startsWith('..') && !path.posix.isAbsolute(at) && !/[:\\]|node_modules/.test(at) ? at.replace(/^\.\/|\/$/g, '') : '';
  };
  const map = { start: inside(r.start), packages: [], tables: {}, values: {}, actions: {}, figures: {} };
  if (!/\.(?:mjs|js|ts)$/.test(map.start)) lack('« start », le fichier qui lance le serveur', '“start”, the file that starts the server');
  for (const p of Array.isArray(r.packages) ? r.packages : []) {
    if (ALLOWED.includes(p)) map.packages.push(p);
    else missing.push(tr(`${MAP} : le paquet « ${p} » n’est pas dans la liste permise (${ALLOWED.join(', ')})`, `${MAP}: the package “${p}” is not in the allowed list (${ALLOWED.join(', ')})`));
  }
  if (map.packages.length) {
    map.build = { from: inside(r.build?.from), to: inside(r.build?.to) };
    if (!map.build.from || !map.build.to || map.build.from === map.build.to || map.build.from.startsWith(`${map.build.to}/`)) lack('« build » { from, to }, pour des paquets', '“build” { from, to }, for packages');
  }
  const door = (v, name, write = false) => {
    const d = obj(typeof v === 'string' ? { url: v } : v);
    if (!near(d.url)) {
      lack(name, name);
      return null;
    }
    return { url: d.url, ...(write ? { method: METHODS.includes(String(d.method).toUpperCase()) ? String(d.method).toUpperCase() : 'POST', form: d.as === 'form' } : {}), at: words(d.at), id: words(d.id), ...(write ? { value: words(d.value) || 'value' } : {}) };
  };
  for (const t of sheet.tables) {
    const g = obj(obj(r.tables)[t.key]);
    const one = { fields: {}, inputs: {} };
    for (const k of ['create', 'change', 'remove']) one[k] = door(g[k], `tables.${t.key}.${k}`, true);
    for (const k of ['list', 'read']) one[k] = door(g[k], `tables.${t.key}.${k}`);
    for (const f of t.fields) {
      const x = obj(g.fields)[f.key];
      const name = words(typeof x === 'string' ? x : x?.name);
      if (!name) lack(`tables.${t.key}.fields.${f.key}`, `tables.${t.key}.fields.${f.key}`);
      one.fields[f.key] = { name, values: Object.fromEntries(Object.entries(obj(x?.values)).filter(([, v]) => ['string', 'number', 'boolean'].includes(typeof v))), times: Number(x?.times) > 0 ? Number(x.times) : 1 };
      one.inputs[f.key] = words(obj(g.screen?.inputs)[f.key]);
      if (!one.inputs[f.key]) lack(`tables.${t.key}.screen.inputs.${f.key}`, `tables.${t.key}.screen.inputs.${f.key}`);
    }
    for (const k of ['list', 'form']) if (!near((one[`${k}Screen`] = g.screen?.[k]))) lack(`tables.${t.key}.screen.${k}`, `tables.${t.key}.screen.${k}`);
    if (!(one.submit = words(g.screen?.submit))) lack(`tables.${t.key}.screen.submit`, `tables.${t.key}.screen.submit`);
    map.tables[t.key] = one;
  }
  const said = (kind, key, name) => obj(obj(r[kind])[key] ?? obj(r[kind])[name]);
  for (const c of sheet.computed) {
    const x = obj(r.values)[`${c.table}.${c.key}`];
    const at = words(typeof x === 'string' ? x : x?.at);
    if (!at) lack(`values["${c.table}.${c.key}"]`, `values["${c.table}.${c.key}"]`);
    map.values[`${c.table}.${c.key}`] = { at, url: near(x?.url) ? x.url : '', values: obj(x?.values) };
  }
  for (const a of sheet.actions) map.actions[`${a.table}.${a.key}`] = door(obj(r.actions)[`${a.table}.${a.key}`], `actions["${a.table}.${a.key}"]`, true);
  for (const i of sheet.indicators) {
    map.figures[i.label] = door(said('figures', i.label), `figures["${i.label}"]`);
    if (map.figures[i.label] && !map.figures[i.label].at) lack(`figures["${i.label}"].at`, `figures["${i.label}"].at`);
  }
  if (sheet.roles.length) {
    const a = obj(r.accounts);
    map.accounts = Object.fromEntries(['first', 'enter', 'add'].map((k) => [k, { ...door(a[k], `accounts.${k}`, true), name: words(a[k]?.name) || 'name', password: words(a[k]?.password) || 'password', role: words(a[k]?.role) || 'role' }]));
    map.accounts.roles = obj(a.roles);
    map.accounts.token = words(a.token);
    map.accounts.screen = { url: near(a.screen?.url) ? a.screen.url : '/', name: words(a.screen?.name), password: words(a.screen?.password), submit: words(a.screen?.submit) };
    if (!map.accounts.screen.name || !map.accounts.screen.password || !map.accounts.screen.submit) lack('accounts.screen', 'accounts.screen');
  }
  return { map, missing };
}

/** `a.b.0.c` in an answer; '' is the whole of it. */
export const pick = (v, at) => (at ? at.split('.').reduce((x, k) => (x === null || x === undefined ? undefined : Object.hasOwn(Object(x), k) ? x[k] : undefined), v) : v);
export const toOwn = (f, m, v) => (none(v) ? null : Object.hasOwn(m.values, String(v)) ? m.values[String(v)] : typeof v === 'number' && f.type !== 'link' ? v * m.times : v);
/** Is this what was written, or what the sheet expects? */
export function sameAs(f, m, got, want) {
  if (none(want)) return none(got);
  const own = toOwn(f, m, want);
  if (f.type === 'yesno') return Object.hasOwn(m.values, String(want)) ? String(got) === String(own) : (got === true || got === 1 || /^(?:true|1|oui|yes)$/i.test(String(got))) === want;
  if (none(got)) return false;
  if (['number', 'money'].includes(f.type)) return Math.abs(Number(got) - own) < 0.01;
  if (f.type === 'date') return String(got).slice(0, 10) === String(own);
  if (f.type === 'time') return String(got).slice(0, 5) === String(own);
  return String(got) === String(own) || (['text', 'long'].includes(f.type) && String(got).replace(/\s+/g, '') === String(own).replace(/\s+/g, ''));
}

/** Somebody who asks the application through its map. */
export function visitor(url, map) {
  let cookie = '';
  let bearer = '';
  const call = async (method, at, body, form = false) => {
    const headers = { ...(cookie ? { cookie } : {}), ...(bearer ? { authorization: `Bearer ${bearer}` } : {}), ...(body ? { 'content-type': form ? 'application/x-www-form-urlencoded' : 'application/json' } : {}) };
    const sent = body && (form ? new URLSearchParams(Object.entries(body).filter(([, v]) => !none(v) && v !== false).map(([k, v]) => [k, String(v)])).toString() : JSON.stringify(body));
    const r = await fetch(new URL(at, url), { method, headers, body: sent || undefined, redirect: 'manual', signal: AbortSignal.timeout(20_000) });
    const set = r.headers.getSetCookie?.() || [];
    if (set.length) cookie = set.map((x) => x.split(';')[0]).join('; ');
    const text = await r.text();
    let json = null;
    try {
      json = JSON.parse(text);
    } catch {
      // a page, not data
    }
    return { status: r.status, json, text };
  };
  const at = (u, id) => u.replaceAll('{id}', encodeURIComponent(String(id ?? '')));
  const body = (table, row) => Object.fromEntries(table.fields.filter((f) => row[f.key] !== undefined).map((f) => [map.tables[table.key].fields[f.key].name, toOwn(f, map.tables[table.key].fields[f.key], row[f.key])]));
  const self = {
    call,
    async lines(table) {
      const m = map.tables[table.key].list;
      const r = await call('GET', m.url);
      const l = pick(r.json, m.at);
      return Array.isArray(l) ? { status: r.status, ids: l.map((x) => String(pick(x, m.id || 'id'))) } : { status: r.status, ids: null };
    },
    async read(table, id) {
      const m = map.tables[table.key].read;
      const r = await call('GET', at(m.url, id));
      return r.status < 400 ? (pick(r.json, m.at) ?? null) : null;
    },
    /** What was asked is not believed: the list says whether a line is there. */
    async create(table, row) {
      const m = map.tables[table.key].create;
      const before = await self.lines(table);
      const r = await call(m.method, m.url, body(table, row), m.form);
      const now = await self.lines(table);
      if (!before.ids || !now.ids) return { ...r, broken: tr(`la liste de « ${table.many} » ne se lit pas (${now.status})`, `the list of “${table.many}” cannot be read (${now.status})`) };
      return { ...r, id: now.ids.find((x) => !before.ids.includes(x)) };
    },
    change: (table, id, row) => ((m) => call(m.method, at(m.url, id), body(table, row), m.form))(map.tables[table.key].change),
    remove: (table, id) => ((m) => call(m.method, at(m.url, id)))(map.tables[table.key].remove),
    act: (a, id, value) => ((m) => call(m.method, at(m.url, id), value === undefined ? (m.method === 'DELETE' ? undefined : {}) : { [m.value]: value }, m.form))(map.actions[`${a.table}.${a.key}`]),
    async value(c, table, id) {
      const m = map.values[`${c.table}.${c.key}`];
      if (!m.url) return pick(await self.read(table, id), m.at);
      return pick((await call('GET', at(m.url, id))).json, m.at);
    },
    figure: async (i) => pick((await call('GET', map.figures[i.label].url)).json, map.figures[i.label].at),
    async account(kind, name, password, role = null) {
      const m = map.accounts[kind];
      const r = await call(m.method, m.url, { [m.name]: name, [m.password]: password, ...(role ? { [m.role]: map.accounts.roles[role] ?? role } : {}) }, m.form);
      if (kind !== 'add' && map.accounts.token) bearer = String(pick(r.json, map.accounts.token) ?? '');
      return r.status < 400;
    },
  };
  return self;
}

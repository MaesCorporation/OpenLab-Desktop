// What makes this application its own (business/): each file has its shape, does what its own cases say, holds on ordinary data
// and on empty ones, and never names a field that does not exist.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { afterEach, test } from 'node:test';
import * as business from '../business/index.mjs';
import { helpers } from '../server/domain.mjs';
import { app, filled, NONE, root, say, start, stopAll, table } from './helpers.mjs';

afterEach(stopAll);
const DAY = '2026-06-15';
const TYPES = ['text', 'number', 'money', 'date', 'time', 'yesno'];
/** A record that says so when a field that does not exist is read or written. */
const strict = (t, given, id = null) => {
  const known = ['id', ...t.fields.map((f) => f.key)];
  const wrong = (k) => new Error(say(`Le champ « ${k} » n’existe pas dans ${t.key}. Champs : ${known.join(', ')}.`, `The field “${k}” does not exist in ${t.key}. Fields: ${known.join(', ')}.`));
  for (const k of Object.keys(given)) if (!known.includes(k)) throw wrong(k);
  const whole = { id, ...Object.fromEntries(t.fields.map((f) => [f.key, f.type === 'yesno' ? false : null])), ...given };
  return new Proxy(whole, { get: (o, k) => (typeof k === 'symbol' || k in o || ['toJSON', 'then'].includes(k) ? o[k] : assert.fail(wrong(k).message)) });
};
const world = (others = {}) => {
  for (const k of Object.keys(others)) if (!table(k)) throw new Error(say(`La table « ${k} » n’existe pas. Tables : ${app.tables.map((t) => t.key).join(', ')}.`, `The table “${k}” does not exist. Tables: ${app.tables.map((t) => t.key).join(', ')}.`));
  return helpers((k) => {
    if (!table(k)) throw new Error(say(`La table « ${k} » n’existe pas. Tables : ${app.tables.map((t) => t.key).join(', ')}.`, `The table “${k}” does not exist. Tables: ${app.tables.map((t) => t.key).join(', ')}.`));
    return (others[k] || []).map((r, i) => strict(table(k), r, r.id ?? i + 1));
  }, DAY);
};
const right = (type, v) =>
  v === null || v === undefined || (['number', 'money'].includes(type) ? typeof v === 'number' && Number.isFinite(v) : type === 'yesno' ? typeof v === 'boolean' : type === 'date' ? /^\d{4}-\d\d-\d\d$/.test(v) : typeof v === 'string');
const near = (a, b) => (typeof a === 'number' && typeof b === 'number' ? Math.abs(a - b) < 0.01 : JSON.stringify(a ?? null) === JSON.stringify(b ?? null));
const it = (kind, key, label, run) => test(`business/${key}${key && '.'}${kind} | ${label}`, run);
/** business/contract.json: what the sheet asked for, line by line. */
const wanted = JSON.parse(fs.readFileSync(path.join(root, 'business', 'contract.json'), 'utf8'));
const asked = (kind, key, list) => {
  named(list, kind);
  for (const w of wanted[kind].filter((x) => !key || x.table === key)) {
    const one = list.find((x) => (w.key ? x.key === w.key : (x.name ?? x.label) === w.label));
    assert.ok(one, say(`il manque « ${w.label} »${w.key ? ` (key: '${w.key}')` : ''}`, `“${w.label}” is missing${w.key ? ` (key: '${w.key}')` : ''}`));
    if (w.type) assert.equal(one.type, w.type, `${w.label}: type`);
  }
};
const named = (list, what) => assert.ok(Array.isArray(list) && list.length && list.every((x) => typeof x.name === 'string' || typeof x.label === 'string'), say(`« ${what} » doit être une liste d’objets avec leur nom`, `“${what}” must be a list of objects with their name`));
/** Ordinary data: the examples, put in without any rule. */
const ordinary = () => {
  const one = start({ business: NONE });
  filled(one);
  const read = (k) => one.db.all(k).map((r) => strict(table(k), Object.fromEntries(table(k).fields.map((f) => [f.key, r[f.key]])), r.id));
  return { read, h: helpers(read) };
};
const casesOf = (x) => assert.ok(Array.isArray(x.cases) && x.cases.length, say('il manque « cases »', '“cases” is missing'));

for (const [key, rules] of Object.entries(business.rules)) {
  it('rules', key, say('forme', 'shape'), () => asked('rules', key, rules));
  for (const r of rules) {
    it('rules', key, r.name, () => {
      casesOf(r);
      assert.equal(typeof r.check, 'function', say('il manque la fonction check', 'the function check is missing'));
      assert.ok(table(key).fields.some((f) => f.key === r.field), say(`field: « ${r.field} » n’est pas un champ de ${key}`, `field: “${r.field}” is not a field of ${key}`));
      assert.ok(r.cases.some((c) => c.refused) && r.cases.some((c) => !c.refused), say('il faut un cas accepté et un cas refusé', 'one accepted case and one refused case are needed'));
      r.cases.forEach((c, i) => {
        const said = r.check(strict(table(key), c.record), world(c.others));
        assert.ok(said === undefined || said === null || typeof said === 'string', say('check doit rendre un texte, vide si tout va bien', 'check must return a text, empty when all is well'));
        assert.equal(Boolean(said), Boolean(c.refused), say(`cas ${i + 1} : attendu ${c.refused ? 'refusé' : 'accepté'}, obtenu ${said ? `refusé (« ${said} »)` : 'accepté'}. record = ${JSON.stringify(c.record)}`, `case ${i + 1}: expected ${c.refused ? 'refused' : 'accepted'}, got ${said ? `refused (“${said}”)` : 'accepted'}. record = ${JSON.stringify(c.record)}`));
      });
    });
    it('rules', key, say(`${r.name} : données ordinaires et vides`, `${r.name}: ordinary and empty data`), () => {
      r.check(strict(table(key), {}), world());
      const { read, h } = ordinary();
      const rows = read(key);
      const refused = rows.map((x) => r.check(x, h)).filter(Boolean);
      assert.ok(!rows.length || refused.length <= rows.length / 2, say(`refuse ${refused.length} exemples ordinaires sur ${rows.length} : « ${refused[0]} »`, `refuses ${refused.length} ordinary examples of ${rows.length}: “${refused[0]}”`));
    });
  }
}
for (const [key, list] of Object.entries(business.computed)) {
  it('computed', key, say('forme', 'shape'), () => asked('computed', key, list));
  for (const c of list)
    it('computed', key, c.label, () => {
      casesOf(c);
      assert.ok(TYPES.includes(c.type), `type: ${TYPES.join(', ')}`);
      c.cases.forEach((x, i) => {
        const v = c.value(strict(table(key), x.record, x.record?.id ?? null), world(x.others));
        assert.ok(near(v, x.expected), say(`cas ${i + 1} : attendu ${JSON.stringify(x.expected)}, obtenu ${JSON.stringify(v)}. record = ${JSON.stringify(x.record)}`, `case ${i + 1}: expected ${JSON.stringify(x.expected)}, got ${JSON.stringify(v)}. record = ${JSON.stringify(x.record)}`));
      });
      const { read, h } = ordinary();
      for (const r of [strict(table(key), {}), ...read(key)]) {
        const v = c.value(r, h);
        assert.ok(right(c.type, v), say(`${c.type} attendu, obtenu ${JSON.stringify(v)} pour ${JSON.stringify(r)}`, `${c.type} expected, got ${JSON.stringify(v)} for ${JSON.stringify(r)}`));
      }
    });
}
for (const [key, list] of Object.entries(business.actions)) {
  it('actions', key, say('forme', 'shape'), () => asked('actions', key, list));
  for (const a of list)
    it('actions', key, a.label, () => {
      casesOf(a);
      a.cases.forEach((x, i) => {
        const record = strict(table(key), x.record, x.record?.id ?? 1);
        const h = world(x.others);
        assert.equal(Boolean(a.when(record, h)), true, say(`cas ${i + 1} : « when » dit que l’action n’est pas possible`, `case ${i + 1}: “when” says the action is not possible`));
        const out = a.run({ ...record }, h, x.value ?? null);
        assert.ok(out && typeof out === 'object' && (out.set || out.add), say('run doit rendre { set: {…} }', 'run must return { set: {…} }'));
        strict(table(key), out.set || {});
        for (const n of out.add || []) {
          world({ [n.table]: [] });
          strict(table(n.table), n.record);
        }
        for (const [k, v] of Object.entries(x.expected || {})) assert.ok(near(out.set?.[k], v), say(`cas ${i + 1} : ${k} attendu ${JSON.stringify(v)}, obtenu ${JSON.stringify(out.set?.[k])}`, `case ${i + 1}: ${k} expected ${JSON.stringify(v)}, got ${JSON.stringify(out.set?.[k])}`));
      });
      const { read, h } = ordinary();
      for (const r of read(key)) a.when(r, h);
    });
  // Really done, by the server, on a record of the database.
  it('actions', key, say('faites pour de vrai', 'really done'), () => {
    const one = start({ business: { ...NONE, actions: { [key]: list } } });
    filled(one);
    for (const a of list)
      for (const r of one.db.all(key)) {
        const now = one.db.get(key, r.id);
        if (!a.when(now, helpers((k) => one.db.all(k)))) continue;
        const { errors } = one.logic.act(table(key), now, a.key, a.ask ? { text: 'Essai', number: 1, money: 1, date: '2026-06-15', time: '10:00', yesno: true, choice: a.ask.choices?.[0] }[a.ask.type] : undefined);
        assert.equal(errors, undefined, `${a.label}: ${JSON.stringify(errors)}`);
        break;
      }
  });
}
if (business.indicators.length) {
  it('indicators', '', say('forme', 'shape'), () => asked('indicators', '', business.indicators));
  for (const i of business.indicators)
    it('indicators', '', i.label, () => {
      casesOf(i);
      assert.ok(TYPES.includes(i.type), `type: ${TYPES.join(', ')}`);
      i.cases.forEach((x, n) => {
        const v = i.value(world(x.others));
        assert.ok(near(v, x.expected), say(`cas ${n + 1} : attendu ${JSON.stringify(x.expected)}, obtenu ${JSON.stringify(v)}. others = ${JSON.stringify(x.others)}`, `case ${n + 1}: expected ${JSON.stringify(x.expected)}, got ${JSON.stringify(v)}. others = ${JSON.stringify(x.others)}`));
      });
      for (const h of [world(), ordinary().h]) assert.ok(right(i.type, i.value(h)), i.type);
    });
}
test(say('tout ensemble : la plupart des exemples passent les règles', 'all together: most examples pass the rules'), () => {
  const { added, refused } = filled(start());
  assert.ok(added > refused.length, JSON.stringify(refused.slice(0, 3)));
});

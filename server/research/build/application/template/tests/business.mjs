// What makes this application its own (business/): each file has its shape, does what its own cases say, holds on ordinary data
// and on empty ones, and never names a field that does not exist.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { afterEach, test } from 'node:test';
import * as business from '../business/index.mjs';
import { helpers, plain } from '../server/domain.mjs';
import { app, filled, NONE, root, say, start, stopAll, table } from './helpers.mjs';

afterEach(stopAll);
const DAY = '2026-06-15';
/** The kind of a value, in the words of the language it is written in. */
const KIND = { text: say('un texte', 'a text'), number: say('un nombre', 'a number'), money: say('un nombre', 'a number'), date: "'YYYY-MM-DD'", time: "'HH:MM'", yesno: 'true / false' };
/** A record that says so when a field that does not exist is read or written. */
const strict = (t, given, id = null) => {
  const known = ['id', ...t.fields.map((f) => f.key)];
  // Its own number, looked for under the name of the link that leads to it.
  const self = (k) => (app.tables.some((x) => x.fields.some((f) => f.key === k && f.to === t.key)) ? say(' L’id de cette ligne est record.id.', ' The id of this line is record.id.') : '');
  const wrong = (k) => new Error(say(`Le champ « ${k} » n’existe pas dans ${t.key}. Champs : ${known.join(', ')}.${self(k)}`, `The field “${k}” does not exist in ${t.key}. Fields: ${known.join(', ')}.${self(k)}`));
  for (const k of Object.keys(given)) if (!known.includes(k)) throw wrong(k);
  const whole = { id, ...Object.fromEntries(t.fields.map((f) => [f.key, f.type === 'yesno' ? false : null])), ...given };
  return new Proxy(whole, { get: (o, k) => (typeof k === 'symbol' || k in o || ['toJSON', 'then'].includes(k) ? o[k] : assert.fail(wrong(k).message)) });
};
const world = (others = {}) => {
  if (Array.isArray(others)) throw new Error(say('« others » s’écrit { nom_de_table: [ lignes ] }.', '“others” is written { table_name: [ lines ] }.'));
  for (const k of Object.keys(others)) if (!table(k)) throw new Error(say(`La table « ${k} » n’existe pas. Tables : ${app.tables.map((t) => t.key).join(', ')}.`, `The table “${k}” does not exist. Tables: ${app.tables.map((t) => t.key).join(', ')}.`));
  const h = helpers((k) => {
    if (!table(k)) throw new Error(say(`La table « ${k} » n’existe pas. Tables : ${app.tables.map((t) => t.key).join(', ')}.`, `The table “${k}” does not exist. Tables: ${app.tables.map((t) => t.key).join(', ')}.`));
    // One line alone is a list of one.
    return [others[k] || []].flat().map((r, i) => strict(table(k), r, r.id ?? i + 1));
  }, DAY, '10:00');
  return new Proxy(h, { get: (o, k) => (k in o ? o[k] : assert.fail(['ask', 'prompt'].includes(k) ? say('Une réponse se demande avec ask: { label, type }, à côté de when. run(record, h, value) la reçoit dans value.', 'An answer is asked for with ask: { label, type }, beside when. run(record, h, value) receives it in value.') : say(`L’aide h.${String(k)} n’existe pas. Aides : ${Object.keys(h).join(', ')}.`, `The helper h.${String(k)} does not exist. Helpers: ${Object.keys(h).join(', ')}.`))) });
};
const right = (type, v) =>
  v === null || v === undefined || (['number', 'money'].includes(type) ? typeof v === 'number' && Number.isFinite(v) : type === 'yesno' ? typeof v === 'boolean' || /^(?:oui|non|yes|no|true|false)$/i.test(v) : type === 'date' ? /^\d{4}-\d\d-\d\d$/.test(v) : typeof v === 'string');
/** A space or a line more in a sentence changes nothing of what it says. */
const flat = (v) => (typeof v === 'string' ? v.replace(/\s+/g, '') : (v ?? null));
const near = (a, b, type) => {
  if (type === 'yesno') return plain(type, a) === plain(type, b);
  if (typeof a === 'number' && typeof b === 'number') return Math.abs(a - b) < 0.01;
  return JSON.stringify(flat(a)) === JSON.stringify(flat(b));
};
/** business/contract.json: what the sheet asked for, one file each, in the order of business/index.mjs. */
const asked = JSON.parse(fs.readFileSync(path.join(root, 'business', 'contract.json'), 'utf8')).map((w, i, all) => {
  const place = all.slice(0, i).filter((x) => x.kind === w.kind && x.table === w.table).length;
  const it = (w.table ? business[w.kind][w.table] : business[w.kind])?.[place];
  // Examples that were agreed to on the sheet judge the file; those that the file brings itself do not count then.
  // `more`: found afterwards by the team, beside the others.
  const cases = w.examples || it?.cases;
  return { ...w, it: it && Array.isArray(cases) ? { ...it, cases: [...cases, ...(w.more || [])] } : it, at: w.file.replace('.mjs', '') };
});
/** What a case is made of, as it is told when it fails. */
const data = ({ record, others }) => [record && `record = ${JSON.stringify(record)}`, others && `others = ${JSON.stringify(others)}`].filter(Boolean).join(' ; ');
const need = (x, ...names) => {
  for (const n of names) assert.equal(typeof x?.[n], 'function', say(`il manque la fonction ${n}`, `the function ${n} is missing`));
  assert.ok(Array.isArray(x.cases) && x.cases.length, say('il manque « cases »', '“cases” is missing'));
};
/** Ordinary data: the examples, put in without any rule. */
const ordinary = () => {
  const one = start({ business: NONE });
  filled(one);
  const read = (k) => one.db.all(k).map((r) => strict(table(k), Object.fromEntries(table(k).fields.map((f) => [f.key, r[f.key]])), r.id));
  return { read, h: helpers(read) };
};

for (const { kind, table: key, label, type, it, at } of asked) {
  const t = key && table(key);
  if (kind === 'rules')
    test(`${at} | ${label}`, () => {
      need(it, 'check');
      assert.ok(it.cases.some((c) => c.refused) && it.cases.some((c) => !c.refused), say('il faut un cas accepté et un cas refusé', 'one accepted case and one refused case are needed'));
      it.cases.forEach((c, i) => {
        const said = it.check(strict(t, c.record), world(c.others));
        assert.ok(said === undefined || said === null || typeof said === 'string', say('check doit rendre un texte, vide si tout va bien', 'check must return a text, empty when all is well'));
        assert.equal(Boolean(said), Boolean(c.refused), say(`cas ${i + 1} : attendu ${c.refused ? 'refusé' : 'accepté'}, obtenu ${said ? `refusé (« ${said} »)` : 'accepté'}. ${data(c)}`, `case ${i + 1}: expected ${c.refused ? 'refused' : 'accepted'}, got ${said ? `refused (“${said}”)` : 'accepted'}. ${data(c)}`));
      });
      // On a line where nothing is written yet, and on ordinary ones.
      it.check(strict(t, {}), world());
      const { read, h } = ordinary();
      const rows = read(key);
      const refused = rows.map((x) => it.check(x, h)).filter(Boolean);
      assert.ok(!rows.length || refused.length < rows.length, say(`refuse les ${rows.length} exemples ordinaires : « ${refused[0]} »`, `refuses all ${rows.length} ordinary examples: “${refused[0]}”`));
    });
  if (kind === 'computed')
    test(`${at} | ${label}`, () => {
      need(it, 'value');
      it.cases.forEach((x, i) => {
        const v = it.value(strict(t, x.record, x.record?.id ?? null), world(x.others));
        const turned = typeof v === 'number' && v !== 0 && v === -x.expected ? say(' Le signe est à l’envers : h.days(a, b) compte de a à b.', ' The sign is the wrong way round: h.days(a, b) counts from a to b.') : '';
        assert.ok(near(v, x.expected, type), say(`cas ${i + 1} : attendu ${JSON.stringify(x.expected)}, obtenu ${JSON.stringify(v)}. ${data(x)}${turned}`, `case ${i + 1}: expected ${JSON.stringify(x.expected)}, got ${JSON.stringify(v)}. ${data(x)}${turned}`));
      });
      const { read, h } = ordinary();
      for (const r of [strict(t, {}), ...read(key)]) {
        const v = it.value(r, h);
        assert.ok(right(type, v), say(`${KIND[type]} attendu, obtenu ${JSON.stringify(v)} pour ${JSON.stringify(r)}`, `${KIND[type]} expected, got ${JSON.stringify(v)} for ${JSON.stringify(r)}`));
      }
    });
  if (kind === 'actions')
    test(`${at} | ${label}`, () => {
      need(it, 'when', 'run');
      it.cases.forEach((x, i) => {
        const record = strict(t, x.record, x.record?.id ?? 1);
        const h = world(x.others);
        // Expected to be nothing: the button must not be offered there.
        if ('expected' in x && !x.expected) return assert.ok(!it.when(record, h), say(`cas ${i + 1} : « when » propose l’action, alors que rien n’est attendu. record = ${JSON.stringify(x.record)}`, `case ${i + 1}: “when” offers the action, and nothing is expected. record = ${JSON.stringify(x.record)}`));
        assert.ok(it.when(record, h), say(`cas ${i + 1} : « when » dit que l’action n’est pas possible. record = ${JSON.stringify(x.record)}. Si c’est voulu, écris expected: null pour ce cas`, `case ${i + 1}: “when” says the action is not possible. record = ${JSON.stringify(x.record)}. When this is wanted, write expected: null for this case`));
        const out = it.run({ ...record }, h, x.value ?? null);
        assert.ok(out?.set && typeof out.set === 'object', say('run doit rendre { set: {…} }', 'run must return { set: {…} }'));
        strict(t, out.set);
        const after = { ...record, ...out.set, ...Object.fromEntries((out.also || []).flatMap((a) => Object.entries(a.set).map(([k, v]) => [`${a.link}.${k}`, v]))) };
        for (const [k, v] of Object.entries(x.expected?.set || x.expected || {}))
          assert.ok(near(after[k], v), say(`cas ${i + 1} : ${k} attendu ${JSON.stringify(v)}, obtenu ${JSON.stringify(after[k])}`, `case ${i + 1}: ${k} expected ${JSON.stringify(v)}, got ${JSON.stringify(after[k])}`));
        return undefined;
      });
      // Really done by the server, on the first line of the examples where it is possible.
      const one = start({ business: { ...NONE, actions: { [key]: [it] } } });
      filled(one);
      const h = helpers((k) => one.db.all(k));
      const row = one.db.all(key).find((r) => it.when(strict(t, Object.fromEntries(t.fields.map((f) => [f.key, r[f.key]])), r.id), h));
      if (!row) return;
      const { errors } = one.logic.act(t, row, it.key, it.ask ? { text: 'Essai', long: 'Essai', number: 1, money: 1, date: '2026-06-15', time: '10:00', yesno: true, choice: it.ask.choices?.[0] }[it.ask.type] : undefined);
      assert.equal(errors, undefined, `${say('refusé par la fiche', 'refused by the sheet')}: ${Object.values(errors || {}).join(' ')}`);
    });
  if (kind === 'indicators')
    test(`${at} | ${label}`, () => {
      need(it, 'value');
      it.cases.forEach((x, i) => {
        const v = it.value(world(x.others));
        assert.ok(near(v, x.expected, type), say(`cas ${i + 1} : attendu ${JSON.stringify(x.expected)}, obtenu ${JSON.stringify(v)}. ${data(x)}`, `case ${i + 1}: expected ${JSON.stringify(x.expected)}, got ${JSON.stringify(v)}. ${data(x)}`));
      });
      for (const h of [world(), ordinary().h]) assert.ok(right(type, it.value(h)), say(`${KIND[type]} attendu, obtenu ${JSON.stringify(it.value(h))}`, `${KIND[type]} expected, got ${JSON.stringify(it.value(h))}`));
    });
}
test(say('tout ensemble : les règles laissent passer des exemples de chaque liste', 'all together: the rules let examples of each list pass'), () => {
  const { ids, refused } = filled(start());
  for (const t of app.tables) assert.ok(ids[t.key].some(Boolean), `${t.many}: ${JSON.stringify(refused.find((r) => r.table === t.key)?.errors)}`);
});

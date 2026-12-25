// The real server, on a real database in an empty folder: write, read, change, find, sort, delete, start again.
import assert from 'node:assert/strict';
import http from 'node:http';
import net from 'node:net';
import { afterEach, test } from 'node:test';
import { fold } from '../server/db.mjs';
import { app, ask, enter, filled, NONE, sample, say, start, stopAll, table } from './helpers.mjs';

afterEach(stopAll);
const named = app.tables.find((t) => table(t.key).fields.find((f) => f.key === t.title).type === 'text') || app.tables[0];

for (const t of app.tables)
  test(say(`${t.many} : créer, lire, modifier, supprimer`, `${t.many}: create, read, change, delete`), async () => {
    const one = start({ business: NONE });
    const { all } = await enter(one);
    const input = sample(one, t.key);
    assert.ok(input, say('aucun exemple accepté', 'no example was accepted'));
    const made = await ask(one, 'POST', `/api/records/${t.key}`, input, all);
    assert.equal(made.status, 201, made.text);
    const { id } = made.json.record;
    const read = await ask(one, 'GET', `/api/records/${t.key}/${id}`, undefined, all);
    for (const f of t.fields) assert.deepEqual(read.json.record[f.key], input[f.key], f.key);
    const f = t.fields.find((x) => ['text', 'long'].includes(x.type));
    const changed = await ask(one, 'PUT', `/api/records/${t.key}/${id}`, { ...input, ...(f ? { [f.key]: 'Changé, « et » <b>gardé</b>' } : {}) }, all);
    assert.equal(changed.status, 200, changed.text);
    if (f) assert.equal(changed.json.record[f.key], 'Changé, « et » <b>gardé</b>');
    assert.equal((await ask(one, 'DELETE', `/api/records/${t.key}/${id}`, undefined, all)).status, 200);
    assert.equal((await ask(one, 'GET', `/api/records/${t.key}/${id}`, undefined, all)).status, 404);
  });

test(say('une saisie fausse est refusée, champ par champ, et rien n’est écrit', 'a wrong entry is refused, field by field, and nothing is written'), async () => {
  const one = start({ business: NONE });
  const { all } = await enter(one);
  for (const t of app.tables) {
    const wanted = t.fields.filter((f) => f.required && f.type !== 'yesno');
    const r = await ask(one, 'POST', `/api/records/${t.key}`, {}, all);
    if (wanted.length) assert.equal(r.status, 422);
    for (const f of wanted) assert.ok(r.json.fields[f.key], `${t.key}.${f.key}`);
    for (const f of t.fields.filter((x) => x.type === 'link')) {
      const lost = await ask(one, 'POST', `/api/records/${t.key}`, { ...sample(one, t.key), [f.key]: 999_999 }, all);
      assert.ok(lost.json.fields[f.key], `${t.key}.${f.key}: 999999`);
      one.db.dropExamples();
    }
  }
});
test(say('la recherche, le tri et les filtres', 'search, sort and filters'), async () => {
  const one = start({ business: NONE });
  const { all } = await enter(one);
  filled(one);
  const rows = one.db.all(named.key);
  // Without a name to look for, an amount or a day is only sorted.
  if (table(named.key).fields.find((f) => f.key === named.title).type === 'text') {
    const word = fold(String(rows[0][named.title])).split(/[^\p{L}\p{N}]+/u).filter((w) => w.length > 2)[0] || fold(rows[0][named.title]);
    const found = await ask(one, 'GET', `/api/records/${named.key}?q=${encodeURIComponent(word.toUpperCase())}`, undefined, all);
    assert.ok(found.json.rows.some((r) => r.id === rows[0].id), word);
    assert.equal((await ask(one, 'GET', `/api/records/${named.key}?q=zzqxj`, undefined, all)).json.total, 0);
  }
  const sorted = (await ask(one, 'GET', `/api/records/${named.key}?sort=${named.title}&dir=asc`, undefined, all)).json.rows.map((r) => (typeof r[named.title] === 'number' ? r[named.title] : fold(r[named.title])));
  assert.deepEqual(sorted, [...sorted].sort((a, b) => (a < b ? -1 : a > b ? 1 : 0)));
  for (const t of app.tables)
    for (const f of t.fields.filter((x) => ['choice', 'link'].includes(x.type))) {
      const row = one.db.all(t.key).find((r) => r[f.key] !== null);
      if (!row) continue;
      const list = (await ask(one, 'GET', `/api/records/${t.key}?is.${f.key}=${encodeURIComponent(row[f.key])}`, undefined, all)).json.rows;
      assert.ok(list.length && list.every((r) => r[f.key] === row[f.key]), `${t.key}.${f.key}`);
    }
});
test(say('ce qui sert encore ne s’efface pas', 'what is still used is not deleted'), async (t) => {
  const one = start({ business: NONE });
  const { all } = await enter(one);
  filled(one);
  const links = app.tables.flatMap((x) => x.fields.filter((f) => f.type === 'link').map((f) => ({ f, row: one.db.all(x.key).find((r) => r[f.key]) })));
  const link = links.find((l) => l.row);
  if (!link) return t.skip(say('aucun lien entre les données', 'no link between the data'));
  const { row } = link;
  const r = await ask(one, 'DELETE', `/api/records/${link.f.to}/${row[link.f.key]}`, undefined, all);
  assert.equal(r.status, 409);
  assert.ok(one.db.get(link.f.to, row[link.f.key]));
});
test(say('un texte piégé reste un texte', 'a trapped text stays a text'), async () => {
  const one = start({ business: NONE });
  const { all } = await enter(one);
  const input = sample(one, named.key);
  const trap = `x'); DROP TABLE "${named.key}"; -- <img src=x onerror=alert(1)>`;
  const f = named.fields.find((x) => x.type === 'text') || named.fields.find((x) => x.type === 'long');
  if (f) assert.equal((await ask(one, 'POST', `/api/records/${named.key}`, { ...input, [f.key]: trap }, all)).json.record[f.key], trap);
  for (const q of [trap, '%', '_', "' OR 1=1 --"]) assert.equal((await ask(one, 'GET', `/api/records/${named.key}?q=${encodeURIComponent(q)}&sort=${encodeURIComponent(q)}`, undefined, all)).status, 200);
  assert.equal((await ask(one, 'GET', `/api/records/${encodeURIComponent('sqlite_master')}`, undefined, all)).status, 404);
  assert.ok(one.db.all(named.key).length);
});
test(say('le serveur ne donne aucun fichier hors de ses écrans, et ne répond qu’à cet ordinateur', 'the server gives no file outside its screens, and only answers this computer'), async () => {
  const one = start({ business: NONE });
  for (const url of ['/../package.json', '/..%2f..%2fapp.json', '/%2e%2e/server/app.mjs', '/..%5c..%5capp.json']) {
    const r = await ask(one, 'GET', url);
    assert.ok(!r.text.includes('"tables"') && !r.text.includes('openApp'), url);
  }
  assert.equal((await ask(one, 'GET', '/api/health', undefined, { host: 'example.com' })).status, 403);
  assert.equal((await ask(one, 'POST', '/api/examples', {}, { origin: 'http://example.com' })).status, 403);
  assert.equal((await ask(one, 'POST', `/api/records/${named.key}`, 'pas du json')).status, 400);
});
test(say('les données sont là après un redémarrage, et une copie se fait', 'the data are there after a restart, and a copy is made'), async () => {
  const one = start({ business: NONE });
  filled(one);
  const before = app.tables.map((t) => one.db.all(t.key));
  one.close();
  const two = start({ data: one.data, business: NONE });
  assert.deepEqual(app.tables.map((t) => two.db.all(t.key)), before);
  const { all } = await enter(two);
  const copy = await ask(two, 'GET', '/api/backup', undefined, all);
  assert.ok(copy.text.startsWith('SQLite format 3'));
});
test(say('les exemples sont marqués et s’enlèvent', 'the examples are marked and go away'), async () => {
  const one = start({ business: NONE });
  const { all } = await enter(one);
  const put = await ask(one, 'POST', '/api/examples', {}, all);
  assert.equal(put.json.added, one.db.examples());
  assert.ok(put.json.added > 0);
  assert.equal((await ask(one, 'DELETE', '/api/examples', undefined, all)).json.left, 0);
  assert.ok(app.tables.every((t) => !one.db.all(t.key).length));
});
test(say('il n’écoute que sur cet ordinateur', 'it only listens on this computer'), async (t) => {
  const { server } = start({ business: NONE });
  const said = await new Promise((resolve) => server.once('error', resolve).listen(0, '127.0.0.1', () => resolve(null)));
  if (said) return t.skip(say('ouvrir un port n’est pas permis ici', 'opening a port is not allowed here'));
  const { address, port } = server.address();
  assert.equal(address, '127.0.0.1');
  const status = await new Promise((resolve, reject) => {
    http.get({ path: '/api/health', headers: { host: `127.0.0.1:${port}` }, createConnection: () => net.connect(port, '127.0.0.1') }, (res) => (res.resume(), resolve(res.statusCode))).on('error', reject);
  });
  assert.equal(status, 200);
});

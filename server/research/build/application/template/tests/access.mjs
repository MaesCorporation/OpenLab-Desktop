// Who may do what: the server decides, whatever the screen shows.
import assert from 'node:assert/strict';
import { afterEach, test } from 'node:test';
import { app, ask, enter, filled, NONE, say, start, stopAll } from './helpers.mjs';

afterEach(stopAll);
const key = app.tables[0].key;

test(say('sans compte, rien ne se lit ni ne s’écrit', 'without an account, nothing is read nor written'), async () => {
  const one = start({ business: NONE });
  await enter(one);
  filled(one);
  const id = one.db.all(key)[0].id;
  for (const [method, url] of [
    ['GET', `/api/records/${key}`],
    ['GET', `/api/records/${key}/${id}`],
    ['GET', `/api/choices/${key}`],
    ['GET', '/api/home'],
    ['GET', '/api/people'],
    ['GET', '/api/backup'],
    ['POST', `/api/records/${key}`],
    ['PUT', `/api/records/${key}/${id}`],
    ['DELETE', `/api/records/${key}/${id}`],
    ['POST', `/api/records/${key}/${id}/actions/x`],
    // Nor does it say what exists.
    ['GET', `/api/records/${key}/999999`],
    ['DELETE', `/api/records/${key}/999999`],
    ['GET', '/api/records/nothing'],
    ['POST', '/api/examples'],
  ])
    assert.equal((await ask(one, method, url, method === 'GET' ? undefined : {})).status, 401, `${method} ${url}`);
  assert.ok(!('app' in (await ask(one, 'GET', '/api/app')).json));
});
for (const role of app.roles.filter((r) => r.can !== 'all'))
  test(say(`« ${role.label} » ne fait que ce que son rôle permet`, `“${role.label}” only does what its role allows`), async () => {
    const one = start({ business: NONE });
    const as = (await enter(one))[role.can];
    filled(one);
    const id = one.db.all(key)[0].id;
    assert.equal((await ask(one, 'GET', `/api/records/${key}`, undefined, as)).status, 200);
    const write = await ask(one, 'PUT', `/api/records/${key}/${id}`, one.db.get(key, id), as);
    assert.equal(write.status, role.can === 'write' ? 200 : 403);
    if (role.can === 'read') assert.equal((await ask(one, 'DELETE', `/api/records/${key}/${id}`, undefined, as)).status, 403);
    for (const [method, url] of [['GET', '/api/people'], ['POST', '/api/people'], ['GET', '/api/backup'], ['DELETE', '/api/examples']])
      assert.equal((await ask(one, method, url, method === 'GET' ? undefined : {}, as)).status, 403, `${method} ${url}`);
  });
test(say('les mots de passe ne se lisent pas dans la base, et les essais sont limités', 'passwords cannot be read in the database, and tries are limited'), async () => {
  const one = start({ business: NONE });
  await enter(one);
  const kept = JSON.stringify(one.db.db.prepare('SELECT * FROM _people').all()) + JSON.stringify(one.db.db.prepare('SELECT * FROM _sessions').all());
  assert.ok(!kept.includes('test-only-1'));
  assert.equal((await ask(one, 'POST', '/api/first', { name: 'Autre', password: 'test-only-2' })).status, 403);
  for (let i = 0; i < 5; i++) assert.equal((await ask(one, 'POST', '/api/sign-in', { name: 'Test all', password: 'non' })).status, 401);
  assert.equal((await ask(one, 'POST', '/api/sign-in', { name: 'Test all', password: 'test-only-1' })).status, 429);
});
test(say('sortir ferme vraiment la session', 'signing out really closes the session'), async () => {
  const one = start({ business: NONE });
  const { all } = await enter(one);
  await ask(one, 'POST', '/api/sign-out', {}, all);
  assert.equal((await ask(one, 'GET', `/api/records/${key}`, undefined, all)).status, 401);
});

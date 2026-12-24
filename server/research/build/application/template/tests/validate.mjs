// The form of a record: what app.json does not allow is refused, by the same file on the screen and on the server.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { check, validate } from '../shared/validate.mjs';
import { app, say } from './helpers.mjs';

const WRONG = { number: 'abc', money: '12 euros et demi', date: '2026-02-30', time: '25:00', choice: '§ autre', link: '-1', yesno: 'peut-être' };
const GOOD = { text: 'Un nom', long: 'Des mots\nsur deux lignes', number: '1 200,5', money: '12,349', date: '2026-02-28', time: '09:05', link: '3', yesno: true };

for (const t of app.tables)
  test(say(`${t.many} : chaque champ refuse ce qui n’est pas à lui`, `${t.many}: each field refuses what is not for it`), () => {
    for (const f of t.fields) {
      const bad = f.type === 'text' ? 'x'.repeat(201) : f.type === 'long' ? 'x'.repeat(5001) : WRONG[f.type];
      assert.ok(check(f, bad).error, `${f.key}: ${bad.slice(0, 20)}`);
      assert.ok(check(f, { a: 1 }).error || f.type === 'yesno', `${f.key}: object`);
      const good = f.type === 'choice' ? f.choices[0] : ['number', 'money'].includes(f.type) && (f.min !== undefined || f.max !== undefined) ? String(f.min ?? f.max) : GOOD[f.type];
      assert.equal(check(f, good).error, undefined, `${f.key}: ${good}`);
      assert.equal(Boolean(check(f, '').error), Boolean(f.required) && f.type !== 'yesno', `${f.key}: empty`);
    }
  });
test(say('un champ inconnu n’entre jamais', 'an unknown field never comes in'), () => {
  const { record } = validate(app.tables[0], { id: 9, is_example: 1, intrus: 'x' });
  assert.ok(!('intrus' in record) && !('id' in record) && !('is_example' in record));
});
test(say('les nombres s’écrivent avec une virgule ou un point', 'numbers are written with a comma or a dot'), () => {
  assert.equal(check({ type: 'number' }, '1 200,5').value, 1200.5);
  assert.equal(check({ type: 'money' }, '12.349').value, 12.35);
});

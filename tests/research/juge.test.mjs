// The examination of the judge: a pair that was not answered is never counted as accepted.
import fs from 'node:fs';
import { afterEach, expect, it } from 'vitest';
import { verdictsIn } from '../../server/research/review.mjs';
import { marked, PAIRS as ALL } from '../../server/research/exam.mjs';
import { fakeModel, startWithModel } from '../proactive/helpers.mjs';

const PAIRS = [
  { id: 'a', truth: 'yes', sentence: 'Le club compte 42 membres.', passage: 'Le club compte 42 membres.' },
  { id: 'b', truth: 'no', sentence: 'Le club compte 43 membres.', passage: 'Le club compte 42 membres.' },
  { id: 'c', truth: 'no', sentence: 'Le club a perdu des membres.', passage: 'Le club a gagné des membres.' },
];
const marks = (answer) => marked(PAIRS, new Map([...verdictsIn(answer, 3)].map(([n, v]) => [n - 1, v])));

it('tells the two mistakes apart, and what the code still catches', () => {
  expect(marks('1 : OUI\n2 : NON\n3 : ABSENT')).toMatchObject({ right: 3, false_accepted: 0, refused: 0, unjudged: 0 });
  // The code sees that 43 is not in the passage; it cannot see that “lost” is not “gained”.
  expect(marks('1 : NON\n2 : OUI\n3 : OUI')).toMatchObject({ right: 0, false_accepted: 2, false_accepted_with_code: 1, refused: 1, wrong: ['a', 'b', 'c'] });
});
it('an answer that is incomplete, badly made or contradictory judges nothing', () => {
  expect(marks('1 : OUI')).toMatchObject({ right: 1, unjudged: 2, false_accepted: 0 });
  expect(marks('Je pense que tout est vrai.')).toMatchObject({ unjudged: 3, false_accepted: 0, refused: 0 });
  expect(marks('1 : OUI\n2 : OUI\n2 : NON\n3 : peut-être')).toMatchObject({ right: 1, unjudged: 2, false_accepted: 0 });
  expect(marks('')).toMatchObject({ unjudged: 3 });
});
it('the sixty pairs: at least a third are false, none twice, all with a passage', () => {
  const pairs = JSON.parse(fs.readFileSync(new URL('../../server/research/judge-pairs.json', import.meta.url), 'utf8'));
  expect(pairs).toHaveLength(60);
  expect(pairs.filter((p) => p.truth === 'no').length).toBeGreaterThanOrEqual(20);
  expect(new Set(pairs.map((p) => p.sentence + p.passage)).size).toBe(60);
  expect(pairs.every((p) => ['yes', 'no'].includes(p.truth) && p.sentence && p.passage.length > 40 && p.passage.length < 500)).toBe(true);
});

const open = [];
afterEach(async () => {
  for (const close of open.splice(0)) await close();
});
async function boot(reply) {
  const model = await fakeModel((r, n) => reply(r.messages.map((m) => m.content).join('\n'), n));
  const srv = await startWithModel(model);
  open.push(
    () => srv.stop().catch(() => {}),
    () => model.close()
  );
  return { srv, model, id: 'fake:m' };
}
/** The true answers of the lot number `n`, in its order. */
const right = (all, n) => {
  const lot = ALL.slice((n - 1) * 10, n * 10);
  // Its beginning: a remark hung at the end of a sentence is not asked (review.mjs).
  expect(lot.filter((p) => !all.includes(p.sentence.slice(0, 40)))).toEqual([]);
  return lot.map((p, i) => `${i + 1} : ${p.truth === 'yes' ? 'OUI' : 'NON'}`).join('\n');
};

it('in the application: a local model is tested, its result is kept, and it becomes the judge on a click only', async () => {
  const { srv, model, id } = await boot(right);
  expect(await srv.api('GET', '/api/research/judges')).toMatchObject({ model: '', results: {} });
  expect((await srv.api('POST', '/api/research/judges', { model: id })).error).toMatch(/Testez d’abord/);
  const after = await srv.api('POST', '/api/research/judges/test', { model: id, key: 'k' });
  expect(after).toMatchObject({ model: '', results: { [id]: { right: 60, false_accepted: 0, refused: 0, unjudged: 0 } } });
  expect(model.seen).toHaveLength(6);
  expect(await srv.api('POST', '/api/research/judges', { model: id })).toMatchObject({ model: id });
  expect(await srv.api('POST', '/api/research/judges', { model: '' })).toMatchObject({ model: '', results: { [id]: { right: 60 } } });
});
it('nothing leaves: an online model is refused; one that says nothing readable has no result', async () => {
  const { srv, model } = await boot(() => 'Je ne sais pas.');
  await srv.api('POST', '/api/providers', { id: 'far', name: 'far', type: 'openai-compat', base_url: 'https://far.example/v1', enabled: true });
  expect((await srv.api('POST', '/api/research/judges/test', { model: 'far:m' })).error).toMatch(/modèle de cet ordinateur/);
  expect(model.seen).toHaveLength(0);
  expect((await srv.api('POST', '/api/research/judges/test', { model: 'fake:m' })).error).toMatch(/aucune réponse lisible/);
  expect((await srv.api('GET', '/api/research/judges')).results).toEqual({});
});

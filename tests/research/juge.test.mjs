// The examination of the judge: a pair that was not answered is never counted as accepted.
import fs from 'node:fs';
import { expect, it } from 'vitest';
import { verdictsIn } from '../../server/research/review.mjs';
import { marked } from '../bench/juge.mjs';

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
  const pairs = JSON.parse(fs.readFileSync(new URL('../bench/juge.json', import.meta.url), 'utf8'));
  expect(pairs).toHaveLength(60);
  expect(pairs.filter((p) => p.truth === 'no').length).toBeGreaterThanOrEqual(20);
  expect(new Set(pairs.map((p) => p.sentence + p.passage)).size).toBe(60);
  expect(pairs.every((p) => ['yes', 'no'].includes(p.truth) && p.sentence && p.passage.length > 40 && p.passage.length < 500)).toBe(true);
});

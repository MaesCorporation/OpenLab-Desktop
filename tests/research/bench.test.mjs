// The twenty questions of the bench and the draw of sentences: what RESULTS.md stands on. No model, no web.
import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { dice, factsFound, sentencesOf, shuffled } from '../bench/sentences.mjs';

const bench = path.resolve(import.meta.dirname, '../bench');
const all = JSON.parse(fs.readFileSync(path.join(bench, 'cases.json'), 'utf8'));
const twenty = all.filter((c) => !c.apart);

describe('the questions of the bench', () => {
  it('are twenty, without doubles, five of each kind', () => {
    expect(twenty).toHaveLength(20);
    expect(new Set(all.map((c) => c.id)).size).toBe(all.length);
    expect(new Set(all.map((c) => c.question.toLowerCase())).size).toBe(all.length);
    for (const tag of ['usual', 'documents', 'figures', 'foreign'])
      expect(
        twenty.filter((c) => c.tags.includes(tag)),
        tag
      ).toHaveLength(5);
    expect(twenty.filter((c) => c.tags.includes('example'))).toHaveLength(10);
  });

  it('say what a good answer holds, the trap, and a source that can be opened', () => {
    for (const c of twenty) {
      expect(c.asks.length, c.id).toBeGreaterThan(0);
      expect(c.expects.length, c.id).toBeGreaterThan(0);
      expect(c.trap, c.id).toBeTruthy();
      expect(c.sources.length, c.id).toBeGreaterThan(0);
      for (const s of c.sources) expect(s.document ? c.documents.includes(s.document) : s.url.startsWith('https://'), c.id).toBe(true);
      for (const d of c.documents) expect(fs.existsSync(path.join(bench, 'documents', d)), d).toBe(true);
      expect(c.documents.length > 0, c.id).toBe(c.tags.includes('documents'));
    }
  });
});

describe('the draw', () => {
  const report = `# T

## En bref

La ville compte 12 000 habitants en 2024 [[4]](https://a.example/x). *(non vérifié)* Elle grandit depuis dix ans, selon la mairie. [S2]

## Estimations et avis

Écrit sans source, à prendre comme un avis :

- Le centre attire surtout des familles avec enfants. *(non vérifié)*

## Ce qu’on ne sait pas

- Le nombre exact de logements vides dans la ville.

## Sources

- [4] une page qui ne doit pas être lue comme une phrase`;

  it('takes what a model answered, with its marks, and nothing of what the code adds', () => {
    expect(sentencesOf(report)).toEqual([
      { text: 'La ville compte 12 000 habitants en 2024 [4].', flagged: true, part: 'En bref' },
      { text: 'Elle grandit depuis dix ans, selon la mairie [2].', flagged: false, part: 'En bref' },
      { text: 'Le centre attire surtout des familles avec enfants.', flagged: true, part: 'Estimations et avis' },
    ]);
  });

  it('looks for the expected facts in the answer only', () => {
    expect(factsFound(report, ['12 000', 'familles', 'logements vides', '13 000'])).toBe(2);
    for (const c of all) for (const m of c.must || []) expect(() => new RegExp(m, 'i')).not.toThrow();
  });

  it('is the same for the same seed', () => {
    const list = Array.from({ length: 30 }, (_x, i) => i);
    expect(shuffled(list, dice(7))).toEqual(shuffled(list, dice(7)));
    expect(shuffled(list, dice(7))).not.toEqual(shuffled(list, dice(8)));
    expect(shuffled(list, dice(7)).sort((a, b) => a - b)).toEqual(list);
  });
});

// Two versions of a table, compared the way somebody reads it.
import { describe, expect, it } from 'vitest';
import { align, compareTables } from '../../server/files/compare.mjs';

const book = (rows, more = {}) => ({ sheets: [{ name: 'Ventes', rows, ...more }] });
const SALES = [
  ['Mois', 'Ventes', 'Retours'],
  ['Janvier', 1200, 3],
  ['Février', 1430, 5],
  ['Mars', 990, 2],
];
const changes = (a, b) => compareTables(a, b).changes;

describe('two versions of a table', () => {
  it('names the line and the column of what changed, with its value before and after', () => {
    const now = structuredClone(SALES);
    now[2][1] = 1800;
    now[3][2] = '';
    expect(changes(book(SALES), book(now))).toEqual([
      { kind: 'cell', sheet: '', where: 'B3', row: 'Février', column: 'Ventes', before: 1430, after: 1800 },
      { kind: 'cell', sheet: '', where: 'C4', row: 'Mars', column: 'Retours', before: 2, after: '' },
    ]);
    expect(changes(book(SALES), book(SALES))).toEqual([]);
  });

  it('a line put in the middle, taken away or renamed is one change', () => {
    const added = [...SALES.slice(0, 2), ['Bonus', 50, 0], ...SALES.slice(2)];
    expect(changes(book(SALES), book(added))).toEqual([{ kind: 'row+', sheet: '', where: '3', values: ['Bonus', 50, 0] }]);
    expect(changes(book(added), book(SALES))).toEqual([{ kind: 'row-', sheet: '', where: '3', values: ['Bonus', 50, 0] }]);
    const renamed = structuredClone(SALES);
    renamed[1][0] = 'Janv.';
    expect(changes(book(SALES), book(renamed))).toEqual([{ kind: 'cell', sheet: '', where: 'A2', row: '', column: 'Mois', before: 'Janvier', after: 'Janv.' }]);
    // Added above a line that changed too: both are said, the line is still found by its name.
    const both = structuredClone(added);
    both[3][1] = 1500;
    expect(changes(book(SALES), book(both)).map((c) => [c.kind, c.where])).toEqual([
      ['row+', '3'],
      ['cell', 'B4'],
    ]);
  });

  it('a column put in the middle does not change the others', () => {
    const wide = SALES.map((r, i) => [r[0], ['Région', 'Nord', 'Sud', 'Est'][i], r[1], r[2]]);
    wide[3][2] = 1000;
    expect(changes(book(SALES), book(wide))).toEqual([
      { kind: 'column+', sheet: '', where: 'B', column: 'Région' },
      { kind: 'cell', sheet: '', where: 'C4', row: 'Mars', column: 'Ventes', before: 990, after: 1000 },
    ]);
    expect(changes(book(wide), book(SALES))[0]).toEqual({ kind: 'column-', sheet: '', where: 'B', column: 'Région' });
  });

  it('a total worked out again is not taken for something somebody wrote', () => {
    const a = [...SALES, ['Total', 3620, 10]];
    const b = [...SALES.slice(0, 3), ['Bonus', 50, 0], SALES[3], ['Total', 3670, 10]];
    const found = changes(book(a, { f: { '4,1': '=SOMME(B2:B4)' } }), book(b, { f: { '5,1': '=SOMME(B2:B5)' } }));
    expect(found.map((c) => [c.kind, c.where, c.computed || false])).toEqual([
      ['row+', '4', false],
      ['cell', 'B6', true],
    ]);
  });

  it('works without names of columns, with several sheets, and never shows an endless list', () => {
    expect(
      changes(
        book([
          [1, 2],
          [3, 4],
        ]),
        book([
          [1, 2],
          [3, 5],
        ])
      )
    ).toEqual([{ kind: 'cell', sheet: '', where: 'B2', row: '', column: '', before: 4, after: 5 }]);
    const two = {
      sheets: [
        { name: 'A', rows: [['x', 1]] },
        { name: 'B', rows: [['y', 1]] },
      ],
    };
    const other = {
      sheets: [
        { name: 'A', rows: [['x', 2]] },
        { name: 'C', rows: [['y', 1]] },
        { name: 'D', rows: [] },
      ],
    };
    expect(changes(two, other).map((c) => [c.kind, c.sheet])).toEqual([
      ['cell', 'A'],
      ['sheet+', 'C'],
      ['sheet+', 'D'],
      ['sheet-', 'B'],
    ]);
    const long = Array.from({ length: 500 }, (_, i) => [`p${i}`, i]);
    const all = compareTables(book(long), book(long.map(([n, v]) => [n, v + 1])));
    expect([all.changes.length, all.more]).toEqual([200, 300]);
    expect(compareTables({ kind: 'text' }, book([]))).toBeNull();
  });

  it('every line of both sides is there once, in its order', () => {
    let seed = 7;
    const rnd = (n) => (seed = (seed * 48271) % 2147483647) % n;
    for (let round = 0; round < 200; round++) {
      const [a, b] = [0, 0].map(() => Array.from({ length: rnd(12) }, () => 'abcde'[rnd(5)]));
      const pairs = align(a, b);
      for (const side of ['a', 'b']) {
        const places = pairs.map((p) => p[side]).filter((x) => x >= 0);
        expect(places).toEqual((side === 'a' ? a : b).map((_, i) => i));
      }
    }
  });
});

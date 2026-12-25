import { describe, expect, test } from 'vitest';
import { sumLimits } from '../../server/research/write.mjs';

const table = (head, ...rows) => [head, head.map(() => '---'), ...rows].map((r) => `| ${r.join(' | ')} |`).join('\n');
const two = (head, a, b, total) => table(['Poste', head], ['A', a], ['B', b], ['Total', total]);

describe('wrong totals of a report', () => {
  test('are said', () => {
    expect(sumLimits([two('Coût', '40,4', '25,5', '66,9')], 'fr')[0]).toContain('écrit 66,9 ; les lignes donnent 65,9');
    expect(sumLimits([two('Coût', '1,50', '2,04', '1,04')], 'fr')[0]).toContain('écrit 1,04 ; les lignes donnent 3,54');
    expect(sumLimits([two('Part', '60 %', '40 %', '0')], 'fr')[0]).toContain('écrit 0 ; les lignes donnent 100');
  });
  test('nothing is said of right tables, nor of columns that nobody adds up', () => {
    const quiet = [
      two('Coût', '40,4', '25,5', '65,9'),
      two('Part', '60 %', '40 %', '100 %'),
      two('Croissance', '12 %', '8 %', '10 %'),
      two('Prix unitaire', '12', '8', '10'),
      two('Moyenne', '12', '8', '10'),
      two('Prix €/kg', '12', '8', '10'),
    ];
    for (const md of quiet) expect(sumLimits([md], 'fr')).toEqual([]);
  });
});

// The small tools of the code that judge what a model says: numbers, expected answers, pages turned into text.
import { describe, expect, it } from 'vitest';
import { strayFigures, toCompute } from '../../server/ai/said.mjs';
import { checkAnswer, numbersIn } from '../../server/verify/numbers.mjs';
import { pageText } from '../../server/web/pages.mjs';

describe('checking an answer', () => {
  const is = (check, expected, answer, tolerance = 0) => checkAnswer({ check, expected, tolerance }, answer);
  it('takes a plain plural for the word, and nothing longer', () => {
    expect(is('contains', 'Sunday', 'The shop is closed on Sundays.')).toBe(true);
    expect(is('contains', 'gâteau', 'Des gateaux au chocolat')).toBe(true);
    expect(is('absent', 'fromage', 'Avec deux fromages')).toBe(false);
    expect(is('contains', 'port', 'le portail')).toBe(false);
    expect(is('contains', 'non', 'des nons')).toBe(false);
    expect(is('contains', '6', '16 et 60')).toBe(false);
  });
  it('finds whole words, whatever the accents and the case', () => {
    expect(is('contains', 'Évry|Paris', 'La réponse est EVRY.')).toBe(true);
    expect(is('contains', '6', 'Il y en a 16.')).toBe(false);
    expect(is('contains', 'or', 'Encore un essai.')).toBe(false);
    expect(is('contains', '', 'x')).toBe(false);
    expect(is('absent', 'Lyon', 'C’est Paris.')).toBe(true);
    expect(is('absent', 'Lyon', 'Lyon, je crois.')).toBe(false);
    expect(is('absent', 'Lyon', '')).toBe(false);
    expect(is('equals', 'oui', '« Oui. »')).toBe(true);
    expect(is('equals', 'oui', 'Oui, sans doute')).toBe(false);
    expect(is('human', '', 'x')).toBe(null);
  });
  it('reads the numbers of both languages', () => {
    expect(numbersIn('1 234,5 puis 1,234.5 puis -3 et 3.14, v2')).toEqual([1234.5, 1234.5, -3, 3.14]);
    expect(is('number', '42', 'Cela fait 42 euros.')).toBe(true);
    expect(is('number', '3,14', 'Environ 3.1416', 0.01)).toBe(true);
    expect(is('number', '42', 'Entre 41 et 43.')).toBe(false);
  });
});

it('a calculation is only looked for when there is something to compute', () => {
  expect(toCompute('Une boulangerie vend 300 € le premier mois, +5 % par mois : calcule 12 mois')).toBe(true);
  expect(toCompute('Où en sont les petites entreprises avec leur site internet ?')).toBe(false);
  expect(toCompute('Que s’est-il passé en 1789 et en 1815 ?')).toBe(false);
  expect(toCompute('Résume ce document dans un fichier Excel', 'a 12, b 15, c 18, d 22')).toBe(true);
});

it('a figure that is in nothing read is seen; plans, ranks, sizes and years are left alone', () => {
  const read = ['La région compte 17 522 entreprises.'];
  expect(strayFigures('La région compte 17 522 entreprises [S1].', read)).toEqual([]);
  expect(strayFigures('Le coût est de 15 % du chiffre d’affaires [S1].', read)).toEqual([15]);
  for (const t of ['Semaine 5-12 : lancer les campagnes.', 'TPE (≤ 10 salariés) et PME (10-49 salariés).', 'Le marché a commencé en 2024.']) expect(strayFigures(t, read)).toEqual([]);
});

it('a page is turned into text, without its code nor its menu', () => {
  const { title, text } = pageText('<html><head><title>Été &amp; hiver</title><script>alert(1)</script></head><body><nav>menu</nav><p>Prix : 3&nbsp;&euro;</p><p>Suite</p></body></html>');
  expect(title).toBe('Été & hiver');
  expect(text).toContain('Prix : 3 €\nSuite');
  expect(text).not.toMatch(/alert|menu/);
});

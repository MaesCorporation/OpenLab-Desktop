// The passage a sentence is compared with: the causes of true sentences marked « non vérifié », and what must stay marked.
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { setServerLang } from '../../server/i18n.mjs';
import { firstPass, judged } from '../../server/research/review.mjs';

beforeEach(() => setServerLang('fr'));
afterEach(() => setServerLang('fr'));

const fill = (n) => 'Texte sans rapport avec la question posée. '.repeat(n);
const file = (sources, known = [], own = []) => ({
  sources: sources.map((content, i) => ({ n: i + 1, content })),
  known: new Set(known),
  own: new Set(own),
  lang: 'fr',
});
const seen = (c) => c.read.map((r) => r.text).join(' ');

describe('the passage of a sentence', () => {
  it('holds the figure that a program worked out, though it is not asked of it', () => {
    const page = `${fill(20)}En 2023, 638 266 décès sont enregistrés. ${fill(20)}Le nombre total de décès, première estimation pour les décès. ${fill(20)}`;
    expect(seen(firstPass('Pour les décès, le nombre total enregistré en 2023 a été de 638 266 [S1].', file([page], [638266])))).toContain('638 266');
  });

  it('takes each source cited when no figure tells which one is enough', () => {
    const quotes = ['A : mars', 'B : février', 'C : avril'].map((x) => `${fill(20)}Démarrage possible du devis ${x} 2027. ${fill(20)}`);
    expect(
      firstPass('Le démarrage est possible en février pour B, en mars pour A et en avril pour C [S1][S2][S3].', file(quotes))
        .read.map((r) => r.n)
        .sort()
    ).toEqual([1, 2, 3]);
  });

  const far = `${fill(20)}L’éditeur annonce 51 modules inclus et un essai de 30 jours. ${fill(40)}Prix public : 1 € par bénévole accepté. ${fill(20)}`;
  it('brings together the figures of one source that are far from each other, and waits for a yes', () => {
    const c = firstPass('L’outil a 51 modules et un essai de 30 jours, pour un prix public de 1 € par bénévole accepté [S1].', file([far]));
    expect(c).toMatchObject({ verdict: 'unverified', why: 'places' });
    expect(seen(c)).toMatch(/51 modules[\s\S]*1 € par bénévole/);
    expect(judged(c, 'yes').verdict).toBe('confirmed');
    expect(judged(c, 'missing').verdict).toBe('unverified');
  });

  it('finds the figure in another source than the one cited, whose number is then given', () => {
    const pages = [`Un nouveau-né possède entre 275 et 300 os. ${fill(20)}`, `${fill(20)}Un nouveau-né possède environ 270 os à la naissance. ${fill(20)}`];
    const c = firstPass('Le nombre d’os chez un nouveau-né est entre 270 et 300 [S1].', file(pages));
    expect(c).toMatchObject({ verdict: 'unverified', why: 'places', cites: [1], add: 2 });
  });

  it('leaves marked, whatever a model says, a figure that is nowhere or that speaks of something else', () => {
    for (const s of ['Les visites ont augmenté de 19,8 % entre les deux bilans [S1].', 'L’outil a 51 modules et une remise de 1 % par bénévole accepté [S1].'])
      expect(judged(firstPass(s, file([far])), 'yes')).toMatchObject({ verdict: 'unverified', why: 'figure' });
  });

  it('does not take for a proof the words of a source that is said to be silent', () => {
    const page = 'Le taux de mortalité infantile et la répartition géographique des naissances sont détaillés.';
    expect(firstPass('Les documents, sur la mortalité infantile, n’ont pas la répartition géographique des naissances [S1].', file([page]))).toMatchObject({
      verdict: 'unverified',
    });
  });
});

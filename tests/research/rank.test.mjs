// What the code sorts, picks and replaces by itself, without a model.
import { describe, expect, it } from 'vitest';
import { cardOf, cardText, passagesFor, piecesOf } from '../../server/research/cards.mjs';
import { applyEdits, editsOf } from '../../server/research/edits.mjs';
import { bm25, dateOf, kindOf, rank, wordsOf } from '../../server/research/rank.mjs';

const now = new Date('2026-06-15T00:00:00Z');

describe('sorting without a model', () => {
  it('a rare word counts more than a common one, whatever its accents and its plural', () => {
    expect(wordsOf('Combien d’os compte le squelette des Bébés ?')).toEqual(['os', 'compte', 'squelette', 'bebe']);
    const [a, b, c] = bm25('prix des granulés', ['Le prix du gaz.', 'Le prix du granule.', 'La météo de demain.']);
    expect(b).toBeGreaterThan(a);
    expect(a).toBeGreaterThan(c);
    expect(c).toBe(0);
    expect(bm25('', ['x'])).toEqual([0]);
    expect(bm25('x', [])).toEqual([]);
  });

  it('reads the date a page gives, never one to come', () => {
    expect(dateOf({ url: 'https://a.example/2025/11/19/sujet' }, now)).toBe('2025-11-19');
    expect(dateOf({ content: 'Publié le 3 février 2024. Mis à jour le 12 août 2025. Le 1er janvier 1998, tout a changé.' }, now)).toBe('2025-08-12');
    expect(dateOf({ content: 'Updated March 5, 2026 by the team' }, now)).toBe('2026-03-05');
    expect(dateOf({ content: 'Publié le 3 mai 2031.' }, now)).toBe('');
    expect(dateOf({ title: 'Comparatif 2026', content: 'Sans date.' }, now)).toBe('2026');
    expect(dateOf({ content: `${'Texte. '.repeat(200)} Le 4 juin 2020, un fait.` }, now)).toBe('');
  });

  it('tells a public body, a study or an open site from its address only', () => {
    const kinds = [
      'https://www.exemple.gouv.fr/a',
      'https://data.gov.uk/',
      'https://ec.europa.eu/x',
      'https://www.lab.edu/p',
      'https://fr.wikipedia.org/wiki/X',
      'https://www.reddit.com/r/x',
    ];
    expect(kinds.map(kindOf)).toEqual(['official', 'official', 'official', 'study', 'reference', 'open']);
    expect(['https://gouv.exemple.com/', 'https://exemple.fr/gouv.fr', 'pas une adresse', undefined].map(kindOf)).toEqual(['', '', '', '']);
  });

  it('puts first what speaks of the subject, then the official and the recent; the rest keeps its order', () => {
    const page = (n, more = {}) => ({
      n,
      url: `https://site-${n}.example/`,
      title: 'Aides à la rénovation',
      snippet: 'Les aides à la rénovation du logement.',
      ...more,
    });
    const list = [
      page(1),
      page(2),
      page(3, { url: 'https://www.exemple.gouv.fr/aides' }),
      page(4, { title: 'Recette de cuisine', snippet: 'Une tarte.' }),
      page(5, { url: 'https://site.example/2026/02/01/aides' }),
    ];
    expect(rank(list, 'aides pour la rénovation d’un logement', { now }).map((x) => x.n)).toEqual([3, 5, 1, 2, 4]);
    expect(rank([], 'x')).toEqual([]);
  });
});

describe('the card of a source', () => {
  const page = `Accueil\nMenu\nNos offres\n${'Un paragraphe sans rapport avec le reste du site. '.repeat(30)}\nLe granulé de bois coûte 380 euros la tonne en 2026. Une chaudière à granulés dure vingt ans.\n${'Encore un texte de remplissage pour la page. '.repeat(30)}Le prix de la pose varie de 12 000 à 20 000 euros.\n${'Mentions légales du site. '.repeat(30)}`;
  const source = { n: 4, kind: 'web', title: 'Guide', url: 'https://a.example/2026/01/05/guide', content: page, snippet: '' };

  it('holds exact passages of the page, those of the subject, with the date and the limits', () => {
    const card = cardOf(source, 'Quel est le prix d’une chaudière à granulés ?');
    expect(card.passages.every((p) => page.includes(p))).toBe(true);
    expect(card.passages.join(' ')).toMatch(/380 euros la tonne[^]*12 000 à 20 000 euros/);
    expect(card.passages.join('').length).toBeLessThanOrEqual(600);
    expect(card).toMatchObject({ n: 4, date: '2026-01-05', limits: [] });
    expect(cardText(card)).toMatch(/^\[S4\] Guide — https:\/\/a\.example\/2026\/01\/05\/guide \(2026-01-05\)\n/);
    // The same from one call to the next.
    expect(cardOf(source, 'Quel est le prix d’une chaudière à granulés ?')).toEqual(card);
  });
  it('in another language, the words of the search engine lead to the right place', () => {
    const content = `${'General words about the company and its history. '.repeat(30)}The average shop spends 1,500 euros on its website. ${'More about the authors and their offices. '.repeat(30)}`;
    const card = cardOf(
      { n: 1, kind: 'web', title: 'Survey', content, snippet: 'How much a shop spends on its website' },
      'Combien une boutique dépense-t-elle ?'
    );
    expect(card.passages.join(' ')).toContain('1,500 euros');
  });
  it('says when the page was not read', () => {
    expect(cardText(cardOf({ n: 2, kind: 'web', title: 'T', url: '', content: '', snippet: 'Deux lignes.' }, 'x'))).toBe(
      '[S2] T (page non lue, extrait du moteur de recherche)\nDeux lignes.'
    );
  });
  it('cuts any text without losing a word, nor a figure in its middle', () => {
    for (const t of [page, 'x'.repeat(2000), 'mot '.repeat(500), 'Le taux est de 1.5 million. Fin.', '']) {
      expect(
        piecesOf(t)
          .map((p) => p.text)
          .join('')
          .replace(/\s/g, '')
      ).toBe(t.replace(/\s/g, ''));
      expect(piecesOf(t).every((p) => t.slice(p.at).startsWith(p.text))).toBe(true);
    }
    expect(piecesOf('Le taux est de 1.5 million. Fin.')).toHaveLength(1);
  });
  it('gives what speaks of a precise request, and not what is there already', () => {
    const sources = [source, { n: 5, content: 'La tonne de granulés se livre en palettes. Rien d’autre à dire sur ce point dans cette page.' }];
    expect(passagesFor(sources, 'livraison des palettes', 500)).toBe(
      '[S5] La tonne de granulés se livre en palettes. Rien d’autre à dire sur ce point dans cette page.'
    );
    expect(passagesFor(sources, 'livraison des palettes', 500, sources[1].content)).toBe('');
    expect(passagesFor(sources, 'astronomie', 500)).toBe('');
  });
});

describe('a correction that sends back only the lines that change', () => {
  const file = 'const a = 1;\nconst b = 2;\n\nfunction f() {\n  return a;\n}\n';
  const block = (before, after) => `<<<<<<< AVANT\n${before}\n=======\n${after}\n>>>>>>> APRÈS`;
  it('changes these lines and no other', () => {
    const edits = editsOf(`Voici :\n${block('const b = 2;', 'const b = 3;\nconst c = 4;')}\n\n${block('  return a;', '  return a + c;')}\nVoilà.`);
    expect(applyEdits(file, edits)).toEqual({ ok: true, text: 'const a = 1;\nconst b = 3;\nconst c = 4;\n\nfunction f() {\n  return a + c;\n}\n' });
    expect(applyEdits(file, editsOf('<<<<<<< AVANT\nconst b = 2;\n=======\n>>>>>>> APRÈS')).text).not.toContain('const b');
    expect(applyEdits('a\r\nb\r\n', [{ before: 'b', after: 'c' }]).text).toBe('a\r\nc\r\n');
    expect(applyEdits('prix $1', [{ before: 'prix $1', after: 'coût $& $1' }]).text).toBe('coût $& $1');
  });
  it('refuses all of it when one block is not found, or found twice: the file stays as it was', () => {
    const good = { before: 'const a = 1;', after: 'const a = 9;' };
    expect(applyEdits(file, [good, { before: 'const z = 0;', after: '' }])).toEqual({ ok: false, text: file, at: 1, why: 'missing' });
    expect(applyEdits('x\nx\n', [{ before: 'x', after: 'y' }])).toMatchObject({ ok: false, why: 'several' });
    expect(applyEdits(file, [{ before: ' ', after: 'y' }])).toMatchObject({ ok: false, why: 'empty' });
    expect(applyEdits(file, editsOf('Je n’ai rien changé.'))).toMatchObject({ ok: false, why: 'none' });
  });
});

it('just after midnight here, a page dated today is of today; one of the day after is not believed', () => {
  const now = new Date(2026, 11, 26, 0, 19);
  expect(dateOf({ content: 'Publié le 26/12/2026. Texte.' }, now)).toBe('2026-12-26');
  expect(dateOf({ content: 'Publié le 28/12/2026. Texte.' }, now)).toBe('');
});

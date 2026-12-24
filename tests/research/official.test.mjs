// A text of law is read whole, found by its article, and said when it could not be read.
import { afterEach, expect, it, vi } from 'vitest';
import { cardOf, passagesFor } from '../../server/research/cards.mjs';
import { unionText } from '../../server/research/pages.mjs';
import { roomFor } from '../../server/research/rank.mjs';
import { answers, boot, setDown } from './results.helpers.mjs';

afterEach(async () => {
  await setDown();
  vi.restoreAllMocks();
});
const filler = (n) => `Article ${n}\nDispositions générales\nLes États membres veillent à la bonne application du chapitre ${n} et en informent la Commission. ${'Chaque autorité nationale tient ses registres à jour et les conserve pendant dix ans. '.repeat(80)}\n`;
const LAW = `${Array.from({ length: 21 }, (_, i) => filler(i + 1)).join('')}Article 22\nObligations des places de marché en ligne\nLes fournisseurs de places de marché en ligne prennent les mesures nécessaires pour traiter les injonctions émises par une autorité et ils agissent sans retard injustifié, et en tout état de cause dans un délai de deux jours ouvrables à compter de la réception de l’injonction.\n${filler(23)}`;
const Q = 'Dans quel délai une place de marché en ligne traite-t-elle une injonction ?';

it('the answer at the end of a long text is given, whole and with its article', () => {
  expect(LAW.indexOf('deux jours ouvrables')).toBeGreaterThan(100_000);
  for (const said of [passagesFor([{ n: 1, content: LAW }], Q, 1500), cardOf({ n: 1, title: 'Règlement', content: LAW }, Q, 1500).passages.join('\n')]) {
    expect(said).toMatch(/Article 22/);
    expect(said).toMatch(/deux jours ouvrables/);
  }
  expect(roomFor('https://eur-lex.europa.eu/eli/reg/2023/988/oj')).toBeGreaterThan(1_000_000);
  expect(roomFor('https://blog.exemple/gpsr')).toBe(60_000);
});

it('asked for a time, the article that rules is found before an introduction that says the same words', () => {
  const talk = 'Les obligations des places de marché en ligne et leurs délais devraient être claires pour toutes les places de marché en ligne. '.repeat(60);
  const passages = cardOf({ n: 1, title: 'Règlement', content: `${talk}\n${LAW}` }, 'Quelles sont les obligations d’une place de marché en ligne, et dans quels délais ?').passages.join('\n');
  expect(passages).toMatch(/Article 22/);
  expect(passages).toMatch(/deux jours ouvrables/);
  expect(passages).not.toMatch(/devraient être claires/);
});

it('a text of the Union is asked to the office that gives it to programs', () => {
  const at = 'https://publications.europa.eu/resource/celex/32023R0988';
  expect(unionText('https://eur-lex.europa.eu/legal-content/EN/TXT/?uri=CELEX:32023R0988')).toEqual({ url: at, lang: 'en' });
  expect(unionText('https://eur-lex.europa.eu/legal-content/FR/TXT/HTML/?uri=CELEX%3A32023R0988')).toEqual({ url: at, lang: 'fr' });
  expect(unionText('https://eur-lex.europa.eu/eli/reg/2023/988/oj?locale=fr')).toEqual({ url: at, lang: 'fr' });
  expect(unionText('https://eur-lex.europa.eu/homepage.html')).toBe(null);
  expect(unionText('https://faux-eur-lex.europa.eu.exemple/?uri=CELEX:32023R0988')).toBe(null);
});

const lead = async (read) => {
  const url = 'https://eur-lex.europa.eu/legal-content/FR/TXT/?uri=CELEX:32023R0988';
  const srv = await boot(answers);
  srv.research.search = async () => ({ results: [{ title: 'Règlement (UE) 2023/988', url, snippet: 'Sécurité des produits' }] });
  srv.research.read = read;
  const s = await srv.study({ question: Q });
  return { s, law: srv.research.sources(s.id, { withText: true }).find((x) => x.url === url), report: srv.research.markdown(srv.research._row(s.id)) };
};
it('kept whole in a study', async () => {
  const { law, report } = await lead(async () => ({ title: 'Règlement', text: LAW }));
  expect(law.content).toBe(LAW);
  expect(report).not.toMatch(/Textes officiels non lus/);
}, 40_000);
it('not read: said at the head of the report', async () => {
  const { report } = await lead(async () => {
    throw new Error('HTTP 202');
  });
  expect(report.slice(0, 500)).toMatch(/Textes officiels non lus[^]*Règlement \(UE\) 2023\/988/);
}, 40_000);

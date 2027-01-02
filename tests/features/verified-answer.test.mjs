// « Réponse vérifiée »: the model never decides what is true. What it makes up is found, and said.
import { describe, expect, it } from 'vitest';
import { bare, check, choose, extract, queriesOf, verifiedAnswer } from '../../server/verify/answer.mjs';

const S = [
  { id: 1, title: 'Loi', url: 'https://loi.fr/jouets', read: true, text: 'Le droit de rétractation est de 14 jours pour un achat à distance. Le vendeur rembourse sous 14 jours.' },
  { id: 2, title: 'Marché', url: 'https://marche.fr/2024', read: true, text: 'En 2024, le marché français du jouet a pesé 4,3 milliards d’euros.' },
];

describe('what the writer wrote', () => {
  it('a sentence with its passage gets its link; the address comes from the code', () => {
    const r = check('Un acheteur à distance a 14 jours de rétractation [S1].', S);
    expect(r).toMatchObject({ state: 'verified', claims: [{ state: 'verified', source: 1, passage: expect.stringContaining('14 jours') }] });
    expect(r.markdown).toBe('Un acheteur à distance a 14 jours de rétractation. [[S1]](https://loi.fr/jouets)');
  });
  it('planted: a figure that is not in its source, a source that does not exist, a fact without a source', () => {
    const r = check('Le marché français du jouet a pesé 9,9 milliards d’euros en 2024 [S2]. La TVA sur les jouets est de 20 % en France [S7]. Les ventes de jouets en ligne ont doublé en trois ans.', S);
    expect(r.claims.map((c) => c.state)).toEqual(['unsupported', 'missing', 'uncited']);
    expect(r.markdown).toMatch(/9,9 milliards d’euros en 2024\. \[\[S2\]\]\(https:\/\/marche\.fr\/2024\) \*\(non vérifié\)\*/);
    expect(r.markdown).toMatch(/en France\. \*\(source introuvable\)\*/);
    expect(r.markdown).not.toContain('S7');
    expect(r.state).toBe('unchecked');
  });
  it('planted: its links, its tags, its own list of sources', () => {
    const t = bare('Voir [ici](https://pirate.fr/x) ou https://pirate.fr <script>x</script>[S1](https://pirate.fr).\n\nSources :\n- https://pirate.fr');
    expect(t).not.toMatch(/pirate|<script|Sources/);
    expect(t).toContain('[S1]');
  });
  it('what is not a fact is left alone, and « the sources do not say » is not blamed', () => {
    const r = check('## Prix\n\nVoici l’essentiel :\n\nLes sources lues ne disent pas combien coûte la certification.', S);
    expect(r.claims).toEqual([]);
    expect(r.markdown).not.toContain('non vérifié');
  });
  it('planted: a wrong calculation keeps the whole from being « verified »', () => {
    const r = check('Un acheteur à distance a 14 jours de rétractation [S1]. Soit 3 × 14 = 45.', S);
    expect(r.sums).toMatchObject([{ ok: false, is: 42 }]);
    expect(r.state).toBe('partial');
  });
});

describe('what to look for, and what to read', () => {
  it('takes the queries of a model as it writes them, or the question itself', () => {
    expect(queriesOf('Voici les requêtes :\n1. "règles jouet en ligne"\n- prix jouets 2026\n- prix jouets 2026', 'q')).toEqual(['règles jouet en ligne', 'prix jouets 2026']);
    expect(queriesOf('', 'Vendre un jouet en ligne')).toEqual(['Vendre un jouet en ligne']);
  });
  it('mixes the queries, one site not more than twice', () => {
    const l = (s, n) => Array.from({ length: n }, (_, i) => ({ url: `https://${s}/${i}` }));
    expect(choose([l('a.fr', 5), l('b.fr', 2)], 6).map((r) => r.url)).toEqual(['https://a.fr/0', 'https://b.fr/0', 'https://a.fr/1', 'https://b.fr/1']);
  });
  it('keeps the part of a long page that speaks of the question', () => {
    const page = `${'Menu et publicité sans rapport. '.repeat(400)}Le marquage CE est obligatoire pour vendre un jouet. ${'Pied de page. '.repeat(400)}`;
    const e = extract(page, 'marquage CE jouet');
    expect(e.length).toBeLessThan(2800);
    expect(e).toContain('marquage CE est obligatoire');
  });
});

describe('from the question to the screen', () => {
  const run = (answer, more = {}) =>
    verifiedAnswer({
      question: 'Combien de jours pour se rétracter ?',
      write: async ({ system }) => (/requêtes/.test(system) ? 'droit de rétractation achat à distance' : answer),
      search: async () => [{ url: 'https://loi.fr/jouets', title: 'Loi' }, { url: 'https://ferme.fr/x', title: 'Fermé', snippet: 'Le délai de rétractation pour un achat à distance est de quatorze jours.' }],
      read: async (url) => {
        if (url.includes('ferme')) throw new Error('403');
        return { title: 'Loi', text: S[0].text };
      },
      ...more,
    });
  it('two calls to the model, sources with what is known of each one', async () => {
    const r = await run('Vous avez 14 jours pour un achat à distance [S1].');
    expect(r.state).toBe('verified');
    expect(r.sources.map((s) => [s.id, s.url, s.state])).toEqual([[1, 'https://loi.fr/jouets', 'verified'], [2, 'https://ferme.fr/x', 'closed']]);
  });
  it('nothing was found: no answer is made up', async () => {
    expect(await run('Inventé.', { search: async () => [] })).toMatchObject({ state: 'blocked', markdown: '', sources: [] });
  });
});

it('a tag hidden in another one does not come out', async () => {
  const { bare } = await import('../../server/verify/answer.mjs');
  expect(bare('Oui <scr<b>ipt>alert(1)</scr</b>ipt> <img src=x onerror=y>.')).not.toMatch(/<\/?[a-z]/i);
});

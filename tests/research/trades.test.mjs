// The checks of a specialist made by the code: sums, references, texts of law. What fails is told, never corrected.
import fs from 'node:fs';
import path from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { TESTS, testsOf, lawsIn, speaksOfLaw, statusIn, studiesIn, sumsOf } from '../../server/research/proofs.mjs';
import { quoteIn, pointsIn, within } from '../../server/research/trades.mjs';
import { experts } from '../../server/research/roles.mjs';
import { packagesIn } from '../../server/research/sources/osv.mjs';
import { answer, bases } from './sources/helpers.mjs';
import { fakeModel, startWithModel, until } from '../proactive/helpers.mjs';

const open = [];
afterEach(async () => {
  for (const close of open.splice(0)) await close();
  vi.restoreAllMocks();
});
const wrong = (md, lang) =>
  sumsOf(md, lang)
    .filter((x) => !x.ok)
    .map((x) => [x.said, x.real]);

describe('sums', () => {
  const table = (rows, head = '| Poste | Montant (€) |\n|---|---|') => `${head}\n${rows.map((r) => `| ${r.join(' | ')} |`).join('\n')}`;
  it('a wrong total and a wrong share are found, right ones are not', () => {
    expect(
      wrong(
        table([
          ['Toit', '1 200'],
          ['Murs', '800'],
          ['Total', '2 100'],
        ])
      )
    ).toEqual([['2100', '2000']]);
    expect(
      wrong(
        table([
          ['Toit', '1 200 €'],
          ['Murs', '800 € [S2]'],
          ['**Total**', '**2 000 €**'],
        ])
      )
    ).toEqual([]);
    const shares = (b) =>
      table(
        [
          ['Toit', '1 200', '60 %'],
          ['Murs', '800', b],
          ['Total', '2 000', '100 %'],
        ],
        '| Poste | Montant | Part |\n|---|---|---|'
      );
    expect(wrong(shares('40 %'))).toEqual([]);
    expect(wrong(shares('45 %')).map(([said]) => said)).toEqual(expect.arrayContaining(['45 %']));
    expect(
      wrong(
        table(
          [
            ['Chaise', '3', '40', '120'],
            ['Table', '2', '150', '350'],
          ],
          '| Achat | Quantité | Prix unitaire | Montant |\n|---|---|---|---|'
        )
      )
    ).toEqual([['350', '300']]);
  });
  it('says nothing of what it cannot read, of rates, years and unit prices; a sub-total is not counted twice', () => {
    expect(
      sumsOf(
        table([
          ['Toit', 'à voir'],
          ['Murs', '800'],
          ['Total', '2 100'],
        ])
      )
    ).toEqual([]);
    expect(
      sumsOf(
        table(
          [
            ['A', '2 %'],
            ['B', '3 %'],
            ['Total', '9 %'],
          ],
          '| Poste | Taux |\n|---|---|'
        )
      )
    ).toEqual([]);
    expect(
      wrong(
        table([
          ['A', '100'],
          ['Sous-total', '100'],
          ['B', '50'],
          ['Total', '150'],
        ])
      )
    ).toEqual([]);
  });
  it('percentages of a sentence, in French and in English', () => {
    expect(wrong('Le loyer passe de 200 000 à 250 000 €, soit +25 %.')).toEqual([]);
    expect(wrong('45 foyers sur 180, soit 30 %.')).toEqual([['30 %', '25.0 %']]);
    expect(sumsOf('Le taux passe de 10 % à 15 %.')).toEqual([]);
    expect(wrong('45 homes out of 180, or 25%.', 'en')).toEqual([]);
    expect(wrong('The rent goes from 1,500 to 1,800 euros, up 40%.', 'en')).toEqual([['40 %', '20.0 %']]);
  });
});

describe('references', () => {
  it('texts of law with the code they belong to; an article of a contract is not one', () => {
    const laws = lawsIn(
      'L’article L. 1111-8 du code de la santé publique et l’article 9 du RGPD s’appliquent. Voir la loi n° 78-17 et le règlement (UE) 2016/679. L’article 4 du contrat dit autre chose.'
    );
    expect(laws.map((x) => [x.number, x.of, x.eu])).toEqual([
      ['L1111-8', 'code de la santé publique', false],
      ['9', 'RGPD', true],
      ['78-17', '', false],
      ['2016/679', '', true],
    ]);
    // What follows the name is not part of it.
    expect(lawsIn('L’article 6 du code civil s’applique ici.').map((x) => x.text)).toEqual(['article 6 du code civil']);
  });
  it('in force or repealed only when the page says it of that text', () => {
    const [ref] = lawsIn('article L. 123-4 du code du travail');
    const page = (t) => ({ title: 'Article L123-4 - Code du travail', url: 'https://www.legifrance.gouv.fr/x', content: t });
    expect(statusIn(ref, page('Article L123-4. Version en vigueur depuis le 1 mai 2020.'))).toBe('force');
    expect(statusIn(ref, page('Article L123-4. Abrogé par la loi n° 2020-1 du 2 janvier 2020.'))).toBe('repealed');
    expect(statusIn(ref, page('Article L123-4. Le salarié prévient son employeur.'))).toBe('');
    expect(speaksOfLaw(ref, { title: 'Code du travail', content: 'Article L123-45 du code du travail' })).toBe(false);
    expect(speaksOfLaw(ref, { title: 'Code de commerce', content: 'Article L123-4' })).toBe(false);
  });
  it('studies by their number, or by a name and a year', () => {
    expect(studiesIn('Voir doi:10.1234/abc.5, PMID: 1234567, NCT01234567 et Martin et al., 2020.').map((x) => [x.kind, x.text])).toEqual([
      ['doi', '10.1234/abc.5'],
      ['pmid', '1234567'],
      ['trial', 'NCT01234567'],
      ['authors', 'Martin et al., 2020'],
    ]);
  });
  it('a site is itself or a part of it, never a look-alike', () => {
    expect(within('https://www.cnil.fr/x', 'cnil.fr')).toBe(true);
    expect(within('https://cnil.fr.example.com/x', 'cnil.fr')).toBe(false);
    expect(within('https://notcnil.fr/x', 'cnil.fr')).toBe(false);
    expect(within('https://ec.europa.eu/eurostat/x', 'ec.europa.eu/eurostat')).toBe(true);
    expect(within('https://ec.europa.eu/info', 'ec.europa.eu/eurostat')).toBe(false);
  });
  it('a point without a clear line is not verifiable, never a yes', () => {
    expect(
      pointsIn('1 : OUI\n**2** : NON, la date manque.\n3 : NON VÉRIFIABLE, rien ne le dit\n5. peut-être', ['a', 'b', 'c', 'd', 'e']).map((p) => p.state)
    ).toEqual(['yes', 'no', 'unknown', 'unknown', 'unknown']);
  });
});

describe('in a report', () => {
  const NOTE = [
    'L’article L. 123-4 du code du travail fixe un délai de deux mois [S1].',
    'L’article L. 999-9 du code du travail impose une amende.',
    '45 dossiers sur 180, soit 30 %, sont refusés.',
  ].join('\n\n');
  async function boot({ fixed = null, read, search, doc, solo = false, role = 'law', bases } = {}) {
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    const searched = [];
    const opened = [];
    const model = await fakeModel((r) => {
      const all = r.messages.map((m) => m.content).join('\n');
      if (/Écris le rapport entier/.test(all)) return `## En bref\nDeux mois [S1].\n\n## Ce qui est établi\n${NOTE}\n\n## Estimations et avis\nAucun avis.\n\n## Ce qu’on ne sait pas\nLe pays.`;
      if (/recherches? web courtes/.test(all)) return 'délai recours salarié';
      if (/avec sa liste de contrôle/.test(all)) return '1 : OUI\n2 : NON, le pays manque';
      if (/Compare chaque phrase/.test(all)) return [...all.matchAll(/^(\d+)\. /gm)].map((m) => `${m[1]} : OUI`).join('\n');
      if (fixed && /Le code a trouvé ces fautes/.test(all)) return fixed(all);
      return /Tu es Droit et démarches,|Écris la partie/.test(all) ? NOTE : 'Le délai est de deux mois [S1].';
    });
    const law = 'https://www.legifrance.gouv.fr/article-1';
    const srv = await startWithModel(model, {
      researchOptions: {
        breath: 1,
        search: async (q) => {
          searched.push(q);
          const mine = search?.(q);
          if (mine) return { results: mine };
          return {
            results: q.startsWith('site:legifrance')
              ? [
                  { title: 'Article L123-4 - Code du travail', url: law, snippet: 'Délai' },
                  { title: 'Copie', url: 'https://legifrance.gouv.fr.copie.example/x', snippet: 'Article L999-9 code du travail' },
                ]
              : q.startsWith('site:')
                ? []
                : [{ title: 'Blog', url: 'https://blog.example/delai', snippet: 'Délai' }],
          };
        },
        read: async (url) => {
          opened.push(url);
          if (read?.(url)) return { title: '', text: read(url) };
          return {
            title: '',
            text:
              url === law
                ? `Article L123-4 du code du travail. Abrogé par la loi n° 2020-1. ${'Le délai est de deux mois. '.repeat(12)}`
                : `Le délai est de deux mois. ${'Texte du blog. '.repeat(20)}`,
          };
        },
      },
    });
    open.push(
      () => srv.stop().catch(() => {}),
      () => model.close()
    );
    const { study, error } = await srv.api('POST', '/api/research', {
      question: 'Quel délai pour un recours au travail ?',
      level: 'quick',
      start: false,
      team: ['researcher', role, 'writer'].map((role) => ({ role })),
      use: { web: true, seek: false, ...(solo ? { solo } : {}), ...(bases ? { bases } : {}) },
    });
    if (error) throw new Error(error);
    if (doc) await srv.api('POST', `/api/research/${study.id}/document`, doc);
    await srv.api('POST', `/api/research/${study.id}/start`, {});
    const get = async () => (await srv.api('GET', `/api/research/${study.id}`)).study;
    await until(async () => (await get()).status === 'done', 'done', 20_000);
    return { s: await get(), searched, opened, model };
  }
  const checks = (s) => s.markdown.split('## Contrôles propres aux spécialistes')[1].split('\n## ')[0];

  it('a rewriting that loses a citation is refused, and the mistake stays told', async () => {
    const { s } = await boot({
      fixed: (all) =>
        all
          .split('sans rien ajouter d’autre :')
          .at(-1)
          .split('\n')
          .filter((l) => /^\d+\. /.test(l))
          .map((l) => l.replace('30 %', '25 %').replace(/\s*\[S\d+\]/g, ''))
          .join('\n'),
    });
    // The line that lost its source stays as it was; the one that had none is corrected.
    const body = s.report.sections.find((x) => x.key.startsWith('by-')).body;
    expect(body).toContain('L’article L. 123-4 du code du travail fixe un délai de deux mois [S1].');
    expect(body).toContain('soit 25 %');
  }, 30_000);

  it('a wrong sum goes back to its specialist once; the code looks again, and both texts are in the report', async () => {
    let asked = 0;
    const { s } = await boot({
      fixed: (all) => {
        asked++;
        const lines = all.split('sans rien ajouter d’autre :').at(-1).split('\n').filter((l) => /^\d+\. /.test(l));
        return lines.map((l) => l.replace('30 %', '25 %')).join('\n');
      },
    });
    expect(asked).toBe(1);
    const part = s.report.sections.find((x) => x.key.startsWith('by-')).body;
    expect(part).toContain('45 dossiers sur 180, soit 25 %');
    expect(checks(s)).toMatch(/\*\*Corrigé après ce contrôle\*\* : «[^»]*30 %[^»]*» est devenu «[^»]*25 %/);
    expect(checks(s)).not.toMatch(/n’a pas pu être corrigé/);
  }, 30_000);

  it('one writer: the specialist has no part of its own, and what it finds wrong is corrected in the common one', async () => {
    const lines = (all) => all.split('sans rien ajouter d’autre :').at(-1).split('\n').filter((l) => /^\d+\. /.test(l));
    const { s, model } = await boot({ solo: true, fixed: (all) => lines(all).map((l) => l.replace('30 %', '25 %')).join('\n') });
    expect(s.report.sections.map((x) => x.key)).not.toContain('by-law');
    expect(model.seen.filter((x) => x.messages.some((m) => /Écris le rapport entier/.test(m.content)))).toHaveLength(1);
    expect(s.report.sections.find((x) => x.key === 'facts').body).toContain('soit 25 %');
    expect(checks(s)).toMatch(/Légifrance \(1 page/);
  }, 30_000);

  it('a base with nothing to ask is not replaced by pages of its site', async () => {
    const { s, searched } = await boot({ role: 'security', bases: ['osv'] });
    expect(searched.some((q) => q.startsWith('site:cert.ssi.gouv.fr'))).toBe(true);
    expect(searched.some((q) => q.startsWith('site:osv.dev'))).toBe(false);
    expect(Object.values(s.report.trades || {}).flatMap((t) => t.first || []).find((f) => f.name === 'OSV')).toMatchObject({ state: 'unsent', results: 0 });
  }, 30_000);

  it('its reference sites first, look-alikes dropped; a wrong percentage, an unknown article and a repealed one are told, and the text stays', async () => {
    const { s, searched } = await boot();
    const [site, general] = [searched.findIndex((q) => q.startsWith('site:legifrance.gouv.fr')), searched.lastIndexOf('délai recours salarié')];
    expect(site).toBeGreaterThanOrEqual(0);
    expect(searched).toEqual(expect.arrayContaining([expect.stringMatching(/^site:eur-lex\.europa\.eu /), expect.stringMatching(/^site:cnil\.fr /)]));
    expect(general).toBeGreaterThanOrEqual(0);
    expect(s.sources.some((x) => x.url.includes('copie.example'))).toBe(false);
    const said = checks(s);
    // What the web engine gave of a site, never « the site was asked »: it was not.
    expect(said).toMatch(
      /Légifrance \(1 page\(s\) de ce site trouvée\(s\) par le moteur web\).*EUR-Lex \(aucune page de ce site rendue par le moteur web : non vérifiable\)/
    );
    expect(said).not.toMatch(/interrogé/);
    expect(said).toMatch(/\*\*Calcul à revoir\*\* : « 45 dossiers sur 180, soit 30 % » donne 25\.0 %, et non 30 %\. Non prouvé : le texte n’a pas pu être corrigé/);
    expect(said).toMatch(/« article L\. 123-4 du code du travail » : retrouvée et ouverte ; \*\*abrogé\*\*, d’après sa page/);
    expect(said).toMatch(/« article L\. 999-9 du code du travail » : \*\*introuvable\*\*/);
    expect(said).toMatch(/oui\.\n {2}- [^\n]*\*\*non\*\*, le pays manque\.\n {2}- [^\n]*non vérifiable\./);
    // Told apart: the text itself is not touched, and nothing is called tested, safe or certified.
    expect(s.report.sections.map((x) => x.body).join('\n')).toContain('45 dossiers sur 180, soit 30 %');
    expect(said).not.toMatch(/certifi|testé|\bsûr/i);
  });

  it('a site that gives nothing proves nothing: not verifiable, never « not found »', async () => {
    const { s } = await boot({ search: (q) => (q.startsWith('site:') ? [] : null) });
    expect(checks(s)).not.toContain('introuvable');
    expect(checks(s)).toContain('la recherche n’a rendu aucune page de son site de référence');
  });

  it('no request left, or it came back empty-handed: each one has its own words', async () => {
    const down = await boot({
      search: () => {
        throw Object.assign(new Error('Le moteur est en panne.'), { status: 502 });
      },
    });
    expect(checks(down.s)).toContain('Légifrance (recherche web sans réponse : Le moteur est en panne)');
    const kept = await boot({
      search: () => {
        throw Object.assign(new Error('Mode local.'), { status: 502, sent: false });
      },
    });
    expect(checks(kept.s)).toContain('Légifrance (prévu, non interrogé : Mode local)');
  });

  it('a reference that is only in a document of the user is not sent', async () => {
    const { s, searched } = await boot({ doc: { name: 'contrat.txt', content: 'Le client invoque l’article L. 999-9 du code du travail contre nous.' } });
    expect(searched.join('\n')).not.toContain('999-9');
    expect(checks(s)).toMatch(/999-9 du code du travail » : non vérifiable, elle vient de vos documents, rien n’a été envoyé/);
  });
});

it('the exam of the specialists: five questions each, every fact with where it comes from', () => {
  const cases = JSON.parse(fs.readFileSync(path.resolve(import.meta.dirname, '../bench/exams.json'), 'utf-8'));
  expect(['law', 'health', 'finance'].map((t) => cases.filter((c) => c.tags.includes(t)).length)).toEqual([5, 5, 5]);
  for (const c of cases) {
    for (const m of c.must) expect(() => new RegExp(m, 'iu'), c.id).not.toThrow();
    for (const e of c.expects) expect(e.from, c.id).toMatch(/^(?:https:\/\/|calcul)/);
  }
});

describe('what a trade always asks of a line', () => {
  const CASES = {
    'rule-without-text': {
      bad: ['La vente de tabac aux mineurs est interdite [S1].', 'Le vendeur est tenu de rembourser sous quatorze jours [S2].', 'Displaying the price is mandatory [S1].'],
      good: ['La vente est interdite par l’article L. 3512-12 du code de la santé publique [S1].', 'Le RGPD rend cette information obligatoire [S2].', 'Le texte qui rend cet affichage obligatoire n’est pas connu [S1].'],
    },
    'text-without-date': {
      bad: ['La loi Hamon protège les acheteurs en ligne [S1].', 'La loi Évin limite la publicité [S2].', 'Cette directive Omnibus renforce les amendes [S3].'],
      good: ['La loi Hamon du 17 mars 2014 protège les acheteurs [S1].', 'La loi n° 91-32 limite la publicité [S2].', 'La loi protège les acheteurs [S1].'],
    },
    'study-without-size': {
      bad: ['Une étude montre une baisse de 30 % des douleurs [S1].', 'L’essai donne 12 % d’effets indésirables [S2].', 'The trial found a 15% fall [S1].'],
      good: ['Une étude sur 1 200 patients montre une baisse de 30 % [S1].', 'L’essai (n = 84) donne 12 % d’effets indésirables [S2].', 'Une étude montre une baisse, sans chiffre précis [S1].'],
    },
    'cause-from-observation': {
      bad: ['Cette étude observationnelle prouve que le café provoque des insomnies [S1].', 'L’étude de cohorte montre que le bruit entraîne une hausse de la tension [S2].', 'An observational study shows that screens cause myopia, so it causes harm [S1].'],
      good: ['Cette étude observationnelle trouve un lien entre café et insomnie [S1].', 'L’étude de cohorte ne prouve pas que le bruit cause l’hypertension [S2].', 'L’essai randomisé montre que le traitement entraîne une baisse [S1].'],
    },
    'vague-need': {
      bad: ['L’application doit gérer les membres, les prêts, etc.', 'Le système doit envoyer un mail et/ou un SMS.', 'The tool must warn the user as needed.'],
      good: ['L’application doit gérer les membres et les prêts.', 'Le système doit envoyer un mail.', 'Les membres apportent du matériel, des outils, etc.'],
    },
    'need-without-check': {
      bad: ['L’application doit être simple.', 'La page doit rester très rapide.', 'The screen must be easy to read.'],
      good: ['La page doit être rapide : moins de 2 secondes.', 'L’application doit être simple, ce que cinq personnes vérifient sans aide.', 'L’application doit garder les prêts pendant un an.'],
    },
  };
  it.each(Object.entries(CASES))('%s: three lines to point at, three to leave', (kind, { bad, good }) => {
    expect(bad.flatMap((l) => testsOf(l, [kind]).map((x) => x.text))).toEqual(bad);
    expect(good.flatMap((l) => testsOf(l, [kind]))).toEqual([]);
  });
  it('knows every check that a card names, and points at one sentence only', () => {
    const named = Object.values(experts()).flatMap((x) => x.tests || []);
    expect(named.length).toBeGreaterThan(5);
    for (const k of named) expect(TESTS).toContain(k);
    const line = '- La vente est interdite aux mineurs [S1]. L’article L. 3512-12 du code de la santé publique le dit [S2].';
    expect(testsOf(line, ['rule-without-text'])).toMatchObject([{ text: '- La vente est interdite aux mineurs [S1].' }]);
  });
  it('a reader who points at no real line is not followed', () => {
    const work = '- Le délai est de deux mois [S1].\n- La vente est interdite [S2].';
    expect(quoteIn('« La vente est interdite », sans texte', work)).toBe('- La vente est interdite [S2].');
    expect(quoteIn('« La vente est autorisée partout », faux', work)).toBe('');
    expect(quoteIn('le pays manque', work)).toBe('');
  });
});

describe('the reference sites of the cards, and their bases', () => {
  it('three at most for each card, each one a site and not an address', () => {
    const cards = Object.values(experts()).filter((c) => c.first);
    expect(cards.length).toBeGreaterThanOrEqual(19);
    for (const c of cards) {
      expect(c.first.length).toBeLessThanOrEqual(3);
      for (const f of c.first) {
        expect(f.name).toBeTruthy();
        expect(f.site).toMatch(/^[a-z0-9-]+(?:\.[a-z0-9-]+)+(?:\/[\w-]+)*$/i);
        expect(within(`https://www.${f.site}/x`, f.site)).toBe(true);
      }
    }
  });
  it('OSV is sent the name of a package and its version, never a sentence', async () => {
    expect(packagesIn('failles connues du paquet npm sharp 0.30.0 pour Marie Dupont')).toEqual([{ name: 'sharp', version: '0.30.0', ecosystem: 'npm' }]);
    expect(packagesIn('vulnerabilities of @babel/core@7.1.0')).toEqual([{ name: '@babel/core', version: '7.1.0', ecosystem: 'npm' }]);
    expect(packagesIn('le paquet pypi « requests » est-il sûr ?')).toEqual([{ name: 'requests', version: '', ecosystem: 'PyPI' }]);
    expect(packagesIn('comment protéger une application web contre le vol de session')).toEqual([]);
    const sent = [];
    const b = await bases(async (url, o) => (sent.push(o.body), answer({})));
    expect(await b.search('osv', 'comment protéger une application web', { test: true })).toMatchObject({ results: [], error: '', state: 'unsent' });
    expect(sent).toEqual([]);
  });
  it.each([
    ['osv', 'paquet npm minimist 1.2.0', {}],
    ['entreprises', 'boulangerie martin', { results: [] }],
  ])('%s: an empty answer gives nothing, one that never comes is a failure and no more', async (id, q, empty) => {
    const none = await bases(async () => answer(empty));
    expect(await none.search(id, q, { test: true })).toMatchObject({ results: [], error: '', state: 'answered' });
    const silent = await bases(() => new Promise(() => {}));
    silent.all = silent.all.map((x) => ({ ...x, wait: 60 }));
    const r = await silent.search(id, q, { test: true });
    expect(r).toMatchObject({ results: [], state: 'failed' });
    expect(r.error).toBeTruthy();
  });
});

// A whole server with a model that answers what it is told: one study, then the results made from it.
import fs from 'node:fs';
import { vi } from 'vitest';
import { fakeModel, startWithModel, until } from '../proactive/helpers.mjs';

/** The shared machines that build on GitHub are several times slower: they are given more time, and check the same things. */
export const SLOW = process.env.CI ? 3 : 1;

const open = [];
export async function setDown() {
  for (const close of open.splice(0)) await close();
}

const MORE = ' Cette page donne aussi des conseils pratiques, des adresses utiles et la liste des associations qui répondent aux questions. '.repeat(4);
const PAGES = {
  'https://insee.exemple/ville': 'Valenciennes compte 43 000 habitants en 2024. Les habitants font du sport chaque semaine dans les clubs de la ville.',
  'https://prix.exemple/abonnement': 'L’abonnement mensuel à une salle de sport coûte 24,99 € en moyenne dans la ville. Les clubs demandent aussi des frais.',
  'https://loyers.exemple/local': 'Le loyer d’un local commercial à Valenciennes est de 140 € par m² et par an selon la chambre de commerce.',
};
const askedOf = (r) => String(r.messages.at(-1).content).split('# Ce qu’on te demande').at(-1);
const NOTE =
  '- Valenciennes compte 43 000 habitants [S1].\n- L’abonnement mensuel à une salle de sport coûte 24,99 € [S2].\n- Il faudrait sans doute 650 abonnés.';

/** `more`: options of the server, a folder to open again for example. */
export async function boot(reply, more = {}) {
  vi.spyOn(console, 'warn').mockImplementation(() => {});
  const seen = [];
  const searched = [];
  const model = await fakeModel((r, n, res) => {
    const a = askedOf(r);
    seen.push({ a, model: r.model, all: r.messages.map((m) => String(m.content)).join('\n') });
    if (/recherches web courtes/.test(a)) return /loyer/i.test(a) ? '1 | loyer local commercial Valenciennes' : 'salle de sport Valenciennes';
    if (/Découpe ce sujet/.test(a)) return 'Combien d’habitants à Valenciennes ? | habitants Valenciennes\nQuel prix d’abonnement ? | prix abonnement salle';
    if (/Compare chaque phrase/.test(a)) return [...a.matchAll(/^(\d+)\. /gm)].map((m) => `${m[1]} : OUI`).join('\n');
    return reply(a, r, n, res) ?? NOTE;
  });
  const search = async (q) => {
    searched.push(q);
    return {
      results: /loyer/i.test(q)
        ? [{ title: 'Loyers', url: 'https://loyers.exemple/local', snippet: 'Loyer d’un local' }]
        : [
            { title: 'INSEE', url: 'https://insee.exemple/ville', snippet: 'Habitants' },
            { title: 'Prix', url: 'https://prix.exemple/abonnement', snippet: 'Abonnement' },
          ],
    };
  };
  const srv = await startWithModel(model, {
    ...more,
    researchOptions: { search, read: async (url) => ({ title: 'Page', text: PAGES[url] + MORE }), screen: { there: 60, done: 3000 } },
  });
  open.push(
    () => srv.stop().catch(() => {}),
    () => model.close()
  );
  const get = async (id) => (await srv.api('GET', `/api/research/${id}`)).study;
  const reach = async (id, what = (s) => s.status === 'done') => {
    await until(async () => what(await get(id)), 'study', 25_000 * SLOW).catch(async (err) => {
      const s = await get(id);
      throw new Error(`${err.message} ${s.status} ${JSON.stringify(s.steps.map((x) => [x.kind, x.state, x.error]))} ${s.note}`);
    });
    return get(id);
  };
  /** Started, and not waited for. */
  const begin = async (more = {}) => {
    const out = await srv.api('POST', '/api/research', {
      question: 'Ouvrir une salle de sport à Valenciennes ?',
      level: 'quick',
      team: ['researcher', 'writer'].map((role) => ({ role })),
      use: { web: true, check: true },
      ...more,
    });
    if (out.error) throw new Error(out.error);
    return out.study.id;
  };
  const study = async (more) => reach(await begin(more));
  const file = (id, name) => fs.readFileSync(srv.research.made.path(srv.research.made.last(`study:${id}`).find((x) => x.name === name).id));
  const facts = async (id) => (await srv.api('GET', `/api/research/${id}/facts`)).facts;
  const make = (id, recipe, answers) => srv.api('POST', `/api/research/${id}/result`, { recipe: { id: recipe, answers } });
  return { ...srv, seen, searched, get, reach, begin, study, file, facts, make };
}
const markOf = (all, value) => new RegExp(`(F\\d+) = ${value}`).exec(all)?.[1];
const BUDGET = (all) => ({
  start: [
    {
      name: 'Machines',
      price: markOf(all, '20 000 € · Machines') ? `{{fait:${markOf(all, '20 000 € · Machines')}}}` : 20000,
      quantity: 1,
      why: 'Matériel de base',
    },
  ],
  monthly: [{ name: 'Loyer', price: 2000, why: 'Local de 200 m²' }],
  sales: [{ name: 'Abonnement à la salle', price: `{{fait:${markOf(all, '24,99 €')}}}`, quantity: 300, why: 'Prix moyen de la ville' }],
  missing: ['Quel est le loyer d’un local commercial à Valenciennes ?', 'Combien de clubs pour 555 abonnés ?'],
});
const PLAN = (all) => {
  const f = (v) => `{{fait:${markOf(all, v)}}}`;
  return `## En résumé\nUn abonnement à ${f('24,99 €')} et un départ de ${f('20 000 €')}.\n## Le projet et ses clients\nUne salle pour les 43 000 habitants.\n## Le marché et la concurrence\nLa ville compte ${f('43 000')} habitants.\n## Se faire connaître et vendre\nVoir les clubs.\n## Les étapes\n- Trouver un local à {{manque:le loyer au m²}}\n## Les risques\n- Moins de 777 abonnés, voir {{fait:F999}}.`;
};
export const answers = (a, r) => {
  const all = r.messages.map((m) => String(m.content)).join('\n');
  if (/lignes du budget/.test(a)) return JSON.stringify(BUDGET(all));
  if (/business plan court/.test(a)) return PLAN(all);
  if (/diapositives exactement/.test(a))
    return Array.from(
      { length: 7 },
      (_, i) =>
        `# Idée ${i + 1}\n- L’abonnement coûte {{fait:${markOf(all, '24,99 €')}}}\n- Départ de {{fait:${markOf(all, '20 000 €') || 'F998'}}}\n- Environ 999 clients`
    ).join('\n\n');
  if (/fiche de construction/.test(a))
    return JSON.stringify({
      name: 'Ma salle',
      goal: 'Réserver une séance',
      who: 'des sportifs',
      data: { one: 'séance', many: 'séances', fields: [{ label: 'Nom' }, { label: 'Date', type: 'date' }] },
      screens: [
        { title: 'Accueil', kind: 'home' },
        { title: 'Séances', kind: 'list' },
        { title: 'Infos', kind: 'info' },
      ],
    });
  if (/textes courts/.test(a))
    return JSON.stringify({
      screens: [
        {
          id: 's3',
          intro: 'À savoir.',
          points: [
            { title: 'Le prix', text: `Un abonnement coûte {{fait:${markOf(all, '24,99 €')}}} dans la ville.` },
            { title: 'Le succès', text: 'Déjà 5 000 membres.' },
          ],
        },
      ],
    });
  if (/Invente 8/.test(a)) return '{"rows":[["Yoga, 45 places","2026-03-02"],["Boxe","2026-03-03"]]}';
};

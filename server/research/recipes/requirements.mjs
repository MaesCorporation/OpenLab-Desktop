// A requirements document: what is wanted, function by function, with a number for each and how to know that it is done. The
// numbers, the table and the parts that are left empty are the work of the code.
import { tr } from '../../i18n.mjs';
import { citesOf, say } from '../build/json.mjs';
import { markdownTable } from '../build/rows.mjs';

const RANKS = () => ({ must: tr('indispensable', 'must have'), should: tr('utile', 'useful'), could: tr('plus tard', 'later') });
const clean = (v, last) => {
  const list = (l, max) =>
    (Array.isArray(l) ? l : [])
      .map((x) => say(x?.text ?? x, 240))
      .filter(Boolean)
      .slice(0, max);
  const functions = (Array.isArray(v?.functions) ? v.functions : [])
    .map((f) => ({
      name: say(f?.name, 80),
      need: say(f?.need, 240),
      done: say(f?.done, 240),
      rank: Object.hasOwn(RANKS(), f?.rank) ? f.rank : 'should',
      cites: citesOf(f?.cites, last),
    }))
    .filter((f) => f.name && f.need)
    .slice(0, 20);
  if (functions.length < 2) return null;
  const order = ['must', 'should', 'could'];
  return {
    context: say(v.context, 700),
    users: list(v.users, 6),
    functions: functions.sort((a, b) => order.indexOf(a.rank) - order.indexOf(b.rank)),
    limits: list(v.limits, 10),
    outside: list(v.outside, 10),
    open: list(v.open, 10),
  };
};
const bullets = (l) => l.map((x) => `- ${x}`).join('\n');

export default {
  id: 'requirements',
  name: ['Cahier des charges', 'Requirements document'],
  help: [
    'Le besoin, les fonctions numérotées, et comment savoir que chacune est faite.',
    'The need, numbered functions, and how to know that each one is done.',
  ],
  gives: ['Word', 'Word'],
  words: {
    named: /\b(?:cahier des charges|requirements? (?:document|specification)|specifications? (?:fonctionnelles?|document)|functional spec(?:ification)?)\b/,
    clear: /\bcahier des charges\b/,
  },
  ask: [
    { id: 'who', text: ['Qui va s’en servir ?', 'Who will use it?'] },
    { id: 'limit', text: ['Un budget ou une date à tenir ?', 'A budget or a date to keep?'] },
  ],
  specialists: ['requirements'],
  level: 'quick',

  plan: (_study, kit) => kit.simple(tr('Cahier des charges', 'Requirements document')),
  code: { result: (study, kit) => study.report.build?.text || kit.notDone() },

  async build(ctx) {
    const given = [
      ctx.answer('who') && `${tr('Utilisateurs', 'Users')} : ${ctx.answer('who')}`,
      ctx.answer('limit') && `${tr('Budget ou date', 'Budget or date')} : ${ctx.answer('limit')}`,
    ]
      .filter(Boolean)
      .join('. ');
    const last = ctx.sources().at(-1)?.n || 0;
    const doc = await ctx.json(
      tr(
        `Prépare un cahier des charges à partir du sujet et du travail de l’équipe. ${given}
5 à 15 fonctions. « need » : ce que la personne doit pouvoir faire ; « done » : comment vérifier que c’est fait ; « rank » : "must", "should" ou "could" ; « cites » : numéros des sources qui le justifient, [] sinon. Ce que tu ne sais pas va dans « open », n’invente ni budget ni date.
Réponds seulement en JSON : {"context":"…","users":["…"],"functions":[{"name":"…","need":"…","done":"…","rank":"must","cites":[1]}],"limits":["…"],"outside":["ce qui n’est pas demandé"],"open":["…"]}`,
        `Prepare a requirements document from the subject and the work of the team. ${given}
5 to 15 functions. “need”: what the person must be able to do; “done”: how to check that it is done; “rank”: "must", "should" or "could"; “cites”: numbers of the sources that support it, [] otherwise. What you do not know goes in “open”; invent no budget and no date.
Answer only in JSON: {"context":"…","users":["…"],"functions":[{"name":"…","need":"…","done":"…","rank":"must","cites":[1]}],"limits":["…"],"outside":["what is not asked for"],"open":["…"]}`
      ),
      (v) => clean(v, last),
      { maxTokens: 4000 }
    );
    if (!doc) throw new Error(tr('le modèle n’a pas donné de fonctions utilisables.', 'the model gave no usable function.'));
    const ranks = RANKS();
    const none = tr('Non précisé.', 'Not specified.');
    const part = (title, l) => `### ${title}\n\n${l.length ? bullets(l) : none}`;
    const text = ctx.checked(
      [
        `### ${tr('Contexte et but', 'Context and goal')}\n\n${doc.context || ctx.study.question}`,
        part(tr('Utilisateurs', 'Users'), doc.users),
        `### ${tr('Fonctions attendues', 'Functions wanted')}\n\n${markdownTable({
          columns: ['N°', tr('Fonction', 'Function'), tr('Besoin', 'Need'), tr('C’est fait quand', 'It is done when'), tr('Priorité', 'Priority'), 'Source'],
          rows: doc.functions.map((f, i) => [`F${i + 1}`, f.name, f.need, f.done || none, ranks[f.rank], f.cites.map((n) => `[S${n}]`).join(' ') || '—']),
        })}`,
        part(tr('Contraintes', 'Constraints'), [...(ctx.answer('limit') ? [ctx.answer('limit')] : []), ...doc.limits]),
        part(tr('Hors du périmètre', 'Out of scope'), doc.outside),
        part(tr('Questions ouvertes', 'Open questions'), doc.open),
      ].join('\n\n')
    );
    ctx.keep({ text, unproved: doc.functions.flatMap((f, i) => (f.done ? [] : [`F${i + 1}`])) });
    await ctx.give(tr('cahier-des-charges.docx', 'requirements.docx'), `# ${ctx.study.title}\n\n${ctx.plain(text).replace(/^###/gm, '##')}`);
  },
  checks: [
    (ctx) =>
      ctx.build.unproved?.length
        ? [tr(`Sans moyen de vérifier : ${ctx.build.unproved.join(', ')}.`, `Without a way to check: ${ctx.build.unproved.join(', ')}.`)]
        : [],
  ],
};

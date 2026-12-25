// A business plan, from the facts of a study. A model says which lines a budget needs and what it supposes; the code adds
// everything up. What was found, with its source, and what is only supposed are never in the same table.
import { tr } from '../../i18n.mjs';
import { fold } from '../text.mjs';
import { budgetBook, budgetTables, closeBudget, makeBudget } from '../build/budget.mjs';

const PARTS = () => [
  [tr('En résumé', 'In short'), tr('le projet et ce que dit le budget, en quatre phrases', 'the project and what the budget says, in four sentences')],
  [tr('Le projet et ses clients', 'The project and its customers'), tr('ce qui est vendu, à qui, pour quel besoin', 'what is sold, to whom, for which need')],
  [
    tr('Le marché et la concurrence', 'The market and the competition'),
    tr('ce que l’étude a établi, avec ses chiffres', 'what the study established, with its figures'),
  ],
  [tr('Se faire connaître et vendre', 'Being known and selling'), tr('comment trouver les premiers clients', 'how to find the first customers')],
  [tr('Les étapes', 'The steps'), tr('ce qu’il faut faire, dans l’ordre', 'what must be done, in order')],
  [
    tr('Les risques', 'The risks'),
    tr('ce qui peut faire échouer le projet, et comment s’y préparer', 'what can make the project fail, and how to prepare for it'),
  ],
];
/** The parts of an answer, by their titles; what comes before the first one is left out. */
export function partsIn(text, titles) {
  const out = new Map();
  let now = '';
  for (const l of String(text).split('\n')) {
    const head = /^\s*(?:#{1,4}\s+|\*\*)(?:\d+[.)]\s*)?(.+?)\**\s*:?\s*$/.exec(l)?.[1];
    const title = head && titles.find((t) => fold(t) === fold(head) || fold(head).startsWith(fold(t).slice(0, 14)));
    if (title) out.set((now = title), '');
    else if (now) out.set(now, `${out.get(now)}${l}\n`);
  }
  return new Map([...out].map(([k, v]) => [k, v.trim()]).filter(([, v]) => v));
}

export default {
  id: 'business-plan',
  name: ['Business plan', 'Business plan'],
  help: [
    'Le projet, son marché et un budget de la première année. Ce qui est supposé est rangé à part, et OpenLab fait les additions.',
    'The project, its market and a budget for the first year. What is supposed is kept apart, and OpenLab does the sums.',
  ],
  gives: ['Word, PDF, Excel', 'Word, PDF, Excel'],
  words: {
    named: /\b(?:business[ -]?plan|plan d'affaires?|financial plan)\b/,
    clear: /\b(?:business[ -]?plan|plan d'affaires?)\b/,
  },
  ask: [
    {
      id: 'reader',
      text: ['Qui va le lire ?', 'Who will read it?'],
      hint: ['Par exemple : une banque, un associé', 'For example: a bank, a partner'],
    },
    {
      id: 'known',
      text: ['Des montants que vous connaissez déjà ?', 'Amounts you already know?'],
      hint: ['Par exemple : loyer 2 000 € par mois, apport 30 000 €', 'For example: rent $2,000 a month, own money $30,000'],
    },
  ],
  specialists: ['finance'],
  level: 'balanced',
  facts: true,
  limits: [
    'Un premier budget, pas un conseil financier : les hypothèses sont à vérifier avant de s’engager.',
    'A first budget, not financial advice: the hypotheses must be checked before committing.',
  ],

  // Written after the report: its facts are then checked.
  plan: (study, kit, title = 'Business plan') => {
    const { sections, steps } = kit.simple(title);
    const build = steps.find((x) => x.kind === 'build');
    return {
      sections,
      steps: [
        ...steps.filter((x) => x !== build),
        kit.step('proof', 'openlab', { all: true }),
        { ...build, member: kit.member('finance', 'writer', 'analyst') },
      ],
    };
  },
  code: { result: (study, kit) => study.report.build?.text || kit.notDone() },

  async build(ctx) {
    const laid = await makeBudget(ctx);
    const reader = ctx.answer('reader');
    const parts = PARTS();
    const body = await ctx.ask(
      [
        tr(
          `Écris un business plan court, avec exactement ces titres :\n${parts.map(([t, what]) => `## ${t}\n(${what})`).join('\n')}\nUn à deux paragraphes par titre, une liste pour les étapes et les risques. Le budget est déjà fait par OpenLab : ses totaux sont dans les faits, avec leur repère. N’ajoute aucun autre montant.`,
          `Write a short business plan, with exactly these titles:\n${parts.map(([t, what]) => `## ${t}\n(${what})`).join('\n')}\nOne to two paragraphs for each title, a list for the steps and the risks. The budget is already made by OpenLab: its totals are in the facts, with their mark. Add no other amount.`
        ),
        reader && tr(`Il sera lu par : ${reader}.`, `It will be read by: ${reader}.`),
      ]
        .filter(Boolean)
        .join('\n\n'),
      { maxTokens: 4000 }
    );
    const text = partsIn(
      ctx.checked(body),
      parts.map(([t]) => t)
    );
    if (!text.size) throw new Error(tr('le modèle n’a pas écrit le business plan.', 'the model did not write the business plan.'));

    const budget = closeBudget(ctx, laid);
    const whole = [...parts.filter(([t]) => text.has(t)).map(([t]) => `## ${t}\n\n${text.get(t)}`), ...budgetTables(budget)].join('\n\n');
    ctx.keep({ text: whole.replace(/^##/gm, '###'), sums: budget.sums, absent: parts.filter(([t]) => !text.has(t)).map(([t]) => t) });
    const page = `# ${ctx.study.title}\n\n${ctx.plain(whole)}`;
    await ctx.give('business-plan.docx', page);
    await ctx.give('business-plan.pdf', page).catch(() => null); // a sign the PDF fonts lack: the Word file has it
    await ctx.give('budget.xlsx', budgetBook(budget));
  },
  checks: [
    (ctx) =>
      ctx.build.absent?.length
        ? [tr(`Parties que le modèle n’a pas écrites : ${ctx.build.absent.join(', ')}.`, `Parts the model did not write: ${ctx.build.absent.join(', ')}.`)]
        : [],
  ],
};

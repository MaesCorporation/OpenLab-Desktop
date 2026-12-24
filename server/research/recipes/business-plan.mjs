// A business plan, from the facts of a study. A model says which lines a budget needs and what it supposes; the code adds
// everything up. What was found, with its source, and what is only supposed are never in the same table.
import { getServerLang, tr } from '../../i18n.mjs';
import { numbersIn } from '../../projects/studies.mjs';
import { figuresOf, GUESS, CHECKED, isMoney, shownOf, speaksOf, statusName, unitOf, UNSURE, written } from '../facts.mjs';
import { fold } from '../text.mjs';
import { say } from '../build/json.mjs';
import { markdownTable } from '../build/rows.mjs';

const GROUPS = () => ({
  start: { title: tr('Dépenses de départ', 'Starting costs'), total: tr('Total des dépenses de départ', 'Total of the starting costs') },
  monthly: { title: tr('Dépenses de chaque mois', 'Costs of each month'), total: tr('Total des dépenses par mois', 'Total of the costs per month') },
  sales: { title: tr('Ventes de chaque mois', 'Sales of each month'), total: tr('Total des ventes par mois', 'Total of the sales per month') },
});
export const round = (n) => Math.round((n + Number.EPSILON) * 100) / 100;
const MARK = /\{\{[^{}]*?F?\s?(\d{1,4})\s*\}\}/i;
const PERIOD = { month: /^(?:mois|months?)$/i, year: /^(?:ans?|année|years?)$/i };

/** The money of the plan: the one of the facts, else the usual one of the language. */
export const currencyOf = (facts) => {
  const seen = facts.filter((f) => f.value !== null && isMoney(f.unit)).map((f) => unitOf(f.unit).base);
  return (
    ['€', '$', '£'].sort((a, b) => seen.filter((x) => x === b).length - seen.filter((x) => x === a).length).find((c) => seen.includes(c)) ||
    (getServerLang() === 'en' ? '$' : '€')
  );
};

/** By how much a price is divided for a budget by the month. “The yearly rent is 200 €/m²”: the period can be in the words. */
export function periodOf(f, group) {
  const kinds = unitOf(f.unit).per.split(' ').filter(Boolean);
  const yearly =
    kinds.some((k) => PERIOD.year.test(k)) ||
    (!kinds.some((k) => PERIOD.month.test(k)) && /\b(?:annuel(?:le)?s?|par an|annual|yearly|per year)\b/i.test(f.label));
  return yearly && group !== 'start' ? 12 : 1;
}

/**
 * One line of the budget as a model wrote it, read by the code. A fact is taken only for what it is: an amount, in the right
 * unit, that speaks of this line.
 * @returns {{name:string, why:string, price:object, quantity:object, amount:number} | {name:string, refused:string} | null}
 */
export function lineOf(raw, group, facts) {
  const name = say(String(raw?.name ?? '').replace(MARK, ''), 70);
  if (!name) return null;
  const why = say(String(raw?.why ?? '').replace(new RegExp(MARK, 'gi'), ''), 200);
  const part = (v) => {
    const n = MARK.exec(String(v ?? ''))?.[1];
    if (n) return { fact: facts.find((f) => f.n === Number(n)) || null };
    const [f] = figuresOf(`${String(v ?? '')} €`.replace(/€\s*€/, '€'));
    const value = typeof v === 'number' ? v : (f?.value ?? Number(String(v ?? '').replace(/[^\d.-]/g, '') || NaN));
    return Number.isFinite(value) ? { value } : null;
  };
  const refuse = (why) => ({ name, refused: why });
  let price = part(raw.price ?? raw.amount);
  let quantity = raw.quantity === undefined || raw.quantity === '' || raw.quantity === null ? { value: 1 } : part(raw.quantity);
  if (!price) return refuse(tr('aucun montant', 'no amount'));
  // Copied by hand from a fact that speaks of this line: it is this fact, with its unit.
  if (!('fact' in price)) {
    const same = facts.find((f) => f.value === price.value && f.origin !== 'plan' && isMoney(f.unit) && speaksOf(`${name} ${why}`, f.label));
    if (same) price = { fact: same };
  }
  if (!quantity) quantity = { value: 1 };
  let by = 1;
  if ('fact' in price) {
    const f = price.fact;
    if (!f || f.value === null) return refuse(tr('le fait cité n’existe pas', 'the fact cited does not exist'));
    const { base, scale, per } = unitOf(f.unit);
    if (!isMoney(f.unit) || scale > 1000) return refuse(tr(`${shownOf(f)} n’est pas un prix`, `${shownOf(f)} is not a price`));
    if (!speaksOf(`${name} ${why}`, f.label)) return refuse(tr(`${shownOf(f)} parle d’autre chose`, `${shownOf(f)} speaks of something else`));
    if (f.how === 'sum') return refuse(tr(`${shownOf(f)} est déjà un total`, `${shownOf(f)} is already a total`));
    const kinds = per.split(' ').filter(Boolean);
    by = periodOf(f, group);
    if (kinds.some((k) => !PERIOD.year.test(k) && !PERIOD.month.test(k) && !/^(?:HT|TTC|net|brut)$/i.test(k)) && !('fact' in quantity) && quantity.value === 1)
      return refuse(tr(`${shownOf(f)} : il manque la quantité`, `${shownOf(f)}: the quantity is missing`));
    Object.assign(price, { value: f.value * scale, base });
  }
  if ('fact' in quantity) {
    const f = quantity.fact;
    if (!f || f.value === null || isMoney(f.unit) || f.unit.startsWith('%') || !speaksOf(`${name} ${why}`, f.label))
      return refuse(tr('la quantité ne vient pas du bon fait', 'the quantity does not come from the right fact'));
    quantity.value = f.value * unitOf(f.unit).scale;
  }
  if (price.value < 0 || quantity.value <= 0 || price.value * quantity.value === 0) return refuse(tr('aucun montant', 'no amount'));
  return { name, why, price, quantity, by, amount: round((price.value * quantity.value) / by) };
}

/** Worked out by the code, from the lines. `null`: it means nothing here. */
export function sumsOf(lines) {
  const total = (g) => round(lines[g].reduce((n, l) => n + l.amount, 0));
  return outcomeOf(...['start', 'monthly', 'sales'].map(total));
}
/** What three totals give. */
export function outcomeOf(start, monthly, sales) {
  const result = round(sales - monthly);
  return {
    start,
    monthly,
    sales,
    result,
    year: round(result * 12),
    share: sales > 0 && result >= 0 ? Math.round((monthly / sales) * 1000) / 10 : null,
    gap: result < 0 ? -result : null,
    months: result > 0 && start > 0 ? Math.ceil(start / result - 1e-9) : null,
  };
}

const TASK = (money) =>
  tr(
    `Prépare les lignes du budget de ce projet, pour la première année. OpenLab fait toutes les additions : n’écris aucun total.
- « start » : 3 à 8 dépenses de départ. « monthly » : 3 à 8 dépenses de chaque mois. « sales » : 1 à 4 ventes de chaque mois.
- « price » : si un fait ci-dessus donne ce prix précis, écris son repère entre guillemets, "{{fait:F…}}". Sinon, écris un nombre raisonnable en ${money} : ce sera une hypothèse, montrée comme telle.
- « quantity » : combien de fois. Pour une vente, le nombre de clients ou d’abonnés qui paient ce mois-là, jamais 1 par habitude ; pour une dépense, 1 le plus souvent. « why » : en dix mots, d’où vient ce choix.
- « missing » : 1 à 4 informations précises à chercher pour remplacer les hypothèses les plus lourdes, chacune en une question courte.
Réponds seulement en JSON : {"start":[{"name":"…","price":1000,"quantity":1,"why":"…"}],"monthly":[{"name":"…","price":100,"quantity":1,"why":"…"}],"sales":[{"name":"…","price":10,"quantity":50,"why":"…"}],"missing":["…"]}`,
    `Prepare the lines of the budget of this project, for the first year. OpenLab does all the sums: write no total.
- “start”: 3 to 8 starting costs. “monthly”: 3 to 8 costs of each month. “sales”: 1 to 4 sales of each month.
- “price”: if a fact above gives this very price, write its mark between quotes, "{{fact:F…}}". Otherwise write a reasonable number in ${money}: it will be a hypothesis, shown as such.
- “quantity”: how many times. For a sale, the number of customers or members who pay that month, never 1 by habit; for a cost, usually 1. “why”: in ten words, where this choice comes from.
- “missing”: 1 to 4 precise pieces of information to search, to replace the heaviest hypotheses, each as a short question.
Answer only in JSON: {"start":[{"name":"…","price":1000,"quantity":1,"why":"…"}],"monthly":[{"name":"…","price":100,"quantity":1,"why":"…"}],"sales":[{"name":"…","price":10,"quantity":50,"why":"…"}],"missing":["…"]}`
  );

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
    named: /\b(?:business[ -]?plan|plan d'affaires?|previsionnel financier|financial plan)\b/,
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
  plan: (study, kit) => {
    const { sections, steps } = kit.simple('Business plan');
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
    const facts = ctx.facts();
    const money = currencyOf(facts);
    const groups = GROUPS();
    const wish = [
      ctx.answer('known') &&
        tr(
          `Montants donnés par l’utilisateur, à reprendre tels quels : ${ctx.answer('known')}.`,
          `Amounts given by the user, to be used as they are: ${ctx.answer('known')}.`
        ),
    ].filter(Boolean);
    const lay = (more = '') =>
      ctx.json(
        [TASK(money), ...wish, more].filter(Boolean).join('\n'),
        (v) => {
          const lines = Object.fromEntries(
            Object.keys(groups).map((g) => {
              const list = (Array.isArray(v?.[g]) ? v[g] : [])
                // Its words go by the code too; its amounts are read just after.
                .map((l) => l && lineOf({ ...l, name: ctx.settle(l.name, { bare: true, cite: false }), why: ctx.settle(l.why, { bare: true }) }, g, facts))
                .filter(Boolean);
              return [g, list.filter((l, i) => list.findIndex((x) => fold(x.name) === fold(l.name)) === i).slice(0, 10)];
            })
          );
          return lines.monthly.some((l) => l.amount) && lines.sales.some((l) => l.amount) ? { lines, missing: v.missing } : null;
        },
        {
          marks: true,
          maxTokens: 3500,
          about: `${ctx.study.question} ${tr('prix tarif loyer coût budget abonnement investissement', 'price rent cost budget subscription investment')}`,
        }
      );
    let given = await lay();
    // One subscriber a month pays for nothing: small models leave 1 everywhere. Asked once more, never corrected by the code.
    const lone = (g) => g.lines.sales.filter((l) => !l.refused).every((l) => l.quantity.value === 1);
    if (given && lone(given)) {
      const again = await lay(
        tr(
          'Ta réponse précédente donnait une seule vente par mois partout. Donne dans « quantity » le nombre de clients attendus chaque mois, par exemple le nombre d’abonnés.',
          'Your previous answer gave a single sale a month everywhere. Give in “quantity” the number of customers expected each month, for example the number of members.'
        )
      );
      if (again && !lone(again)) given = again;
    }
    if (!given) throw new Error(tr('le modèle n’a pas donné de lignes de budget utilisables.', 'the model gave no usable line of budget.'));
    const refused = Object.values(given.lines).flatMap((l) => l.filter((x) => x.refused));
    const lines = Object.fromEntries(Object.entries(given.lines).map(([g, l]) => [g, l.filter((x) => !x.refused)]));

    // What nobody found: supposed, with a number of its own, and the same in the next results.
    const guesses = [];
    const own = new Set(numbersIn(ctx.answer('known')));
    for (const [g, list] of Object.entries(lines))
      for (const l of list) {
        const per = g === 'start' ? '' : tr(' par mois', ' per month');
        const key = `plan:${g}:${fold(l.name)}`;
        const guess = (part, what, unit) => {
          if ('fact' in part) {
            // Supposed by an earlier plan, and taken again: it stays, with its number.
            const { key, label, value, unit, why, how, origin } = part.fact;
            if (origin === 'plan' && !guesses.some((x) => x.key === key)) guesses.push({ key, label, value, unit, why, how });
            return;
          }
          part.key = `${key}:${what}`;
          const label = what === 'price' ? l.name : `${l.name}, ${g === 'start' ? tr('quantité', 'quantity') : tr('quantité par mois', 'quantity per month')}`;
          guesses.push({
            key: part.key,
            label,
            value: round(part.value),
            unit,
            why: own.has(part.value) ? tr('Donné par vous.', 'Given by you.') : l.why,
            how: 'guess',
            given: own.has(part.value),
          });
        };
        guess(l.price, 'price', l.quantity.value === 1 && !('fact' in l.quantity) ? `${money}${per}` : money);
        if (l.quantity.value !== 1 || 'fact' in l.quantity) guess(l.quantity, 'quantity', '');
      }
    const seen = ctx.assume(guesses);
    // What the user changed by hand in the study stays, whatever the model supposes this time.
    for (const l of Object.values(lines).flat()) {
      for (const part of [l.price, l.quantity]) part.value = seen.find((f) => f.key === part.key)?.value ?? part.value;
      l.amount = round((l.price.value * l.quantity.value) / l.by);
    }
    const sure = (part) => part.fact || seen.find((f) => f.key === part.key);
    const state = (l) => {
      const all = [sure(l.price), l.quantity.value !== 1 && sure(l.quantity)].filter(Boolean).map((f) => f.status);
      return all.includes(GUESS) ? GUESS : all.includes(UNSURE) ? UNSURE : CHECKED;
    };
    const sums = sumsOf(lines);
    // Line by line, a price then its quantity: the same facts add up to the same total again when one of them changes (living.mjs).
    const from = (...gs) =>
      gs.flatMap((g) => lines[g].flatMap((l) => [sure(l.price), l.quantity.value !== 1 && sure(l.quantity)].filter(Boolean).map((f) => f.n)));
    const worst = (...gs) => (gs.some((g) => lines[g].some((l) => state(l) !== CHECKED)) ? GUESS : CHECKED);
    const month = tr(' par mois', ' per month');
    const rows = [
      ['start', groups.start.total, sums.start, money, ['start']],
      ['monthly', groups.monthly.total, sums.monthly, `${money}${month}`, ['monthly']],
      ['sales', groups.sales.total, sums.sales, `${money}${month}`, ['sales']],
      ['result', tr('Résultat par mois (ventes moins dépenses)', 'Result per month (sales less costs)'), sums.result, `${money}${month}`, ['monthly', 'sales']],
      ['year', tr('Résultat de la première année', 'Result of the first year'), sums.year, money, ['monthly', 'sales']],
      [
        'share',
        tr('Part des ventes prévues qui couvre les dépenses du mois', 'Share of the planned sales that covers the costs of the month'),
        sums.share,
        '%',
        ['monthly', 'sales'],
      ],
      [
        'gap',
        tr('Ventes à ajouter chaque mois pour couvrir les dépenses', 'Sales to add each month to cover the costs'),
        sums.gap,
        `${money}${month}`,
        ['monthly', 'sales'],
      ],
      [
        'months',
        tr('Durée pour regagner les dépenses de départ', 'Time to earn back the starting costs'),
        sums.months,
        tr('mois', 'months'),
        ['start', 'monthly', 'sales'],
      ],
    ].filter(([, , value]) => value !== null);
    const all = ctx.assume(
      [
        ...guesses,
        ...rows.map(([key, label, value, unit, of]) => ({
          key: `plan:sum:${key}`,
          label,
          value,
          unit,
          how: 'sum',
          why: tr('Calculé par OpenLab.', 'Worked out by OpenLab.'),
          from: from(...of),
          status: worst(...of),
        })),
      ],
      true
    );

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

    const cites = (l) => [...new Set([l.price.fact, l.quantity.fact].filter(Boolean).flatMap((f) => f.sources))].map((n) => `[S${n}]`).join(' ');
    const budget = Object.entries(groups).flatMap(([g, { title, total }]) =>
      lines[g].length
        ? [
            `### ${title}`,
            markdownTable({
              columns: [tr('Ligne', 'Line'), tr('Prix', 'Price'), tr('Quantité', 'Quantity'), tr('Montant', 'Amount'), tr('État', 'State'), 'Source'],
              rows: [
                ...lines[g].map((l) => [
                  l.name,
                  l.price.fact ? shownOf(l.price.fact) : written(l.price.value, money),
                  written(l.quantity.value),
                  written(l.amount, money),
                  statusName(state(l)),
                  cites(l),
                ]),
                [`**${total}**`, '', '', `**${written(sums[g], money)}**`, statusName(worst(g)), ''],
              ],
            }),
          ]
        : []
    );
    const missing = [
      ...new Set(
        (Array.isArray(given.missing) ? given.missing : [])
          .map((m) => say(ctx.settle(m, { bare: true, cite: false }).replace(/ \((?:non vérifié|not verified|hypothèse|hypothesis)\)/g, ''), 160))
          .filter(Boolean)
      ),
    ].slice(0, 4);
    ctx.keep({
      missing: [...new Set([...(ctx.build.missing || []), ...missing])],
      used: [...new Set([...(ctx.build.used || []), ...from('start', 'monthly', 'sales'), ...all.map((f) => f.n)])],
    });
    const used = new Set(ctx.build.used);
    const found = facts.filter((f) => used.has(f.n) && f.origin !== 'plan');
    const supposed = all.filter((f) => f.how === 'guess');
    const tables = [
      `## ${tr('Budget de la première année', 'Budget of the first year')}`,
      tr(
        'Toutes les additions sont faites par OpenLab. Une ligne « hypothèse » n’a pas de source : un total qui en contient une est lui-même une hypothèse.',
        'All the sums are done by OpenLab. A line marked “hypothesis” has no source: a total that holds one is itself a hypothesis.'
      ),
      ...budget,
      `### ${tr('Ce que cela donne', 'What it gives')}`,
      markdownTable({
        columns: [tr('Résultat', 'Result'), tr('Valeur', 'Value'), tr('État', 'State')],
        rows: all.filter((f) => f.how === 'sum').map((f) => [f.label, shownOf(f), statusName(f.status)]),
      }),
      refused.length > 0 &&
        `${tr('Lignes proposées par le modèle et non comptées :', 'Lines the model proposed that are not counted:')}\n\n${refused.map((l) => `- ${l.name}${tr(' :', ':')} ${l.refused}`).join('\n')}`,
      supposed.length > 0 && `## ${tr('Hypothèses, à vérifier', 'Hypotheses, to be checked')}`,
      supposed.length > 0 &&
        markdownTable({
          columns: [tr('Hypothèse', 'Hypothesis'), tr('Valeur', 'Value'), tr('Pourquoi', 'Why')],
          rows: supposed.map((f) => [f.label, `${shownOf(f)} (${statusName(f.status)})`, f.why || '—']),
        }),
      found.length > 0 && `## ${tr('Faits de l’étude utilisés', 'Facts of the study used here')}`,
      found.length > 0 &&
        markdownTable({
          columns: [tr('Fait', 'Fact'), tr('Valeur', 'Value'), 'Date', tr('État', 'State'), 'Source'],
          rows: found.map((f) => [f.label, f.value === null ? '' : shownOf(f), f.date, statusName(f.status), f.sources.map((n) => `[S${n}]`).join(' ')]),
        }),
      missing.length > 0 && `## ${tr('Ce qu’il reste à chercher', 'What is left to search')}`,
      missing.length > 0 && missing.map((m) => `- ${m}`).join('\n'),
    ].filter(Boolean);
    const whole = [...parts.filter(([t]) => text.has(t)).map(([t]) => `## ${t}\n\n${text.get(t)}`), ...tables].join('\n\n');
    ctx.keep({ text: whole.replace(/^##/gm, '###'), sums, absent: parts.filter(([t]) => !text.has(t)).map(([t]) => t) });
    const page = `# ${ctx.study.title}\n\n${ctx.plain(whole)}`;
    await ctx.give('business-plan.docx', page);
    await ctx.give('business-plan.pdf', page).catch(() => null); // a sign the PDF fonts lack: the Word file has it
    await ctx.give(
      'budget.xlsx',
      [
        `# ${tr('Budget', 'Budget')}\n\n${markdownTable({
          columns: [
            tr('Partie', 'Part'),
            tr('Ligne', 'Line'),
            `${tr('Prix', 'Price')} (${money})`,
            tr('Quantité', 'Quantity'),
            `${tr('Montant', 'Amount')} (${money})`,
            tr('État', 'State'),
            'Source',
          ],
          rows: Object.entries(groups).flatMap(([g, { title, total }]) =>
            lines[g].length
              ? [
                  ...lines[g].map((l) => [
                    title,
                    l.name,
                    round(l.price.value / l.by),
                    l.quantity.value,
                    l.amount,
                    statusName(state(l)),
                    cites(l).replace(/[[\]]/g, ''),
                  ]),
                  [title, total, '', '', sums[g], statusName(worst(g)), ''],
                ]
              : []
          ),
        })}`,
        `# ${tr('Résultats', 'Results')}\n\n${markdownTable({
          columns: [tr('Résultat', 'Result'), tr('Valeur', 'Value'), tr('Unité', 'Unit'), tr('État', 'State')],
          rows: all.filter((f) => f.how === 'sum').map((f) => [f.label, f.value, f.unit, statusName(f.status)]),
        })}`,
        supposed.length > 0 &&
          `# ${tr('Hypothèses', 'Hypotheses')}\n\n${markdownTable({ columns: [tr('Hypothèse', 'Hypothesis'), tr('Valeur', 'Value'), tr('Unité', 'Unit'), tr('Pourquoi', 'Why')], rows: supposed.map((f) => [f.label, f.value, f.unit, f.why || '—']) })}`,
        found.length > 0 &&
          `# ${tr('Faits', 'Facts')}\n\n${markdownTable({
            columns: [tr('Fait', 'Fact'), tr('Valeur', 'Value'), tr('Unité', 'Unit'), 'Date', tr('État', 'State'), 'Source'],
            rows: found.map((f) => [f.label, f.value ?? '', f.unit, f.date, statusName(f.status), f.sources.map((n) => `S${n}`).join(' ')]),
          })}`,
      ]
        .filter(Boolean)
        .join('\n\n')
    );
  },
  checks: [
    (ctx) =>
      ctx.build.absent?.length
        ? [tr(`Parties que le modèle n’a pas écrites : ${ctx.build.absent.join(', ')}.`, `Parts the model did not write: ${ctx.build.absent.join(', ')}.`)]
        : [],
  ],
};

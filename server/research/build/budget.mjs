// The budget of a project, for the results that need one: the business plan and the financial Excel. A model says which lines
// it needs and what it supposes; the code reads them, adds everything up, and keeps them for the next result of the study.
import { quoted } from '../../files/formulas.mjs';
import { getServerLang, tr } from '../../i18n.mjs';
import { numbersIn } from '../../projects/studies.mjs';
import { figuresOf, GUESS, CHECKED, isMoney, shownOf, speaksOf, statusName, unitOf, UNSURE, written } from '../facts.mjs';
import { fold } from '../text.mjs';
import { say } from './json.mjs';
import { markdownTable } from './rows.mjs';

const GROUPS = () => ({
  start: { title: tr('Dépenses de départ', 'Starting costs'), total: tr('Total des dépenses de départ', 'Total of the starting costs') },
  monthly: { title: tr('Dépenses de chaque mois', 'Costs of each month'), total: tr('Total des dépenses par mois', 'Total of the costs per month') },
  sales: { title: tr('Ventes de chaque mois', 'Sales of each month'), total: tr('Total des ventes par mois', 'Total of the sales per month') },
});
/** What the code works out from the lines, by its key in `sumsOf`. */
const SUMS = () => {
  const { start, monthly, sales } = GROUPS();
  return {
    start: start.total,
    monthly: monthly.total,
    sales: sales.total,
    result: tr('Résultat par mois (ventes moins dépenses)', 'Result per month (sales less costs)'),
    year: tr('Résultat de la première année', 'Result of the first year'),
    share: tr('Part des ventes prévues qui couvre les dépenses du mois', 'Share of the planned sales that covers the costs of the month'),
    gap: tr('Ventes à ajouter chaque mois pour couvrir les dépenses', 'Sales to add each month to cover the costs'),
    months: tr('Durée pour regagner les dépenses de départ', 'Time to earn back the starting costs'),
  };
};
export const round = (n) => Math.round((n + Number.EPSILON) * 100) / 100;
const MARK = /\{\{[^{}]*?F?\s?(\d{1,4})\s*\}\}/i;
/** The same mark without its braces, as small models write it: “F1” is a fact, never one euro. */
const BARE = /^\W*(?:(?:fait|fact)\s*:\s*)?F\s?(\d{1,4})\W*$/i;
/** Money that is received is not a cost. */
const AID = /^(?:aides?|primes?|subventions?|grants?|subsid(?:y|ies))(?![\p{L}])(?!\s+(?:comptable|ménag|soign|à domicile))/iu;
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
 * unit, that speaks of this line. `money`: the currency of the budget; an amount in another one is refused.
 * @returns {{name:string, why:string, price:object, quantity:object, amount:number} | {name:string, refused:string} | null}
 */
export function lineOf(raw, group, facts, money = '') {
  const name = say(String(raw?.name ?? '').replace(MARK, ''), 70);
  if (!name) return null;
  const why = say(String(raw?.why ?? '').replace(new RegExp(MARK, 'gi'), ''), 200);
  const part = (v) => {
    const n = (MARK.exec(String(v ?? '')) || BARE.exec(String(v ?? '')))?.[1];
    if (n) return { fact: facts.find((f) => f.n === Number(n)) || null };
    const [f] = figuresOf(`${String(v ?? '')} €`.replace(/€\s*€/, '€'));
    const value = typeof v === 'number' ? v : (f?.value ?? Number(String(v ?? '').replace(/[^\d.-]/g, '') || NaN));
    return Number.isFinite(value) ? { value } : null;
  };
  const refuse = (why) => ({ name, refused: why });
  if (group !== 'sales' && AID.test(name)) return refuse(tr('une aide se reçoit : ce n’est pas une dépense', 'an aid is received: it is not a cost'));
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
    // Dollars are never added to euros: the rate is not known here.
    if (money && base !== money) return refuse(tr(`${shownOf(f)} : une autre monnaie que celle du budget`, `${shownOf(f)}: another currency than the budget`));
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
- « price » : si un fait ci-dessus donne ce prix précis en ${money}, écris son repère entre guillemets, "{{fait:F…}}". Sinon, écris un nombre raisonnable en ${money} : ce sera une hypothèse, montrée comme telle.
- « quantity » : combien de fois. Pour une vente, le nombre de clients ou d’abonnés qui paient ce mois-là, jamais 1 par habitude ; pour une dépense, 1 le plus souvent. « why » : en dix mots, d’où vient ce choix.
- « missing » : 1 à 4 informations précises à chercher pour remplacer les hypothèses les plus lourdes, chacune en une question courte.
Réponds seulement en JSON : {"start":[{"name":"…","price":1000,"quantity":1,"why":"…"}],"monthly":[{"name":"…","price":100,"quantity":1,"why":"…"}],"sales":[{"name":"…","price":10,"quantity":50,"why":"…"}],"missing":["…"]}`,
    `Prepare the lines of the budget of this project, for the first year. OpenLab does all the sums: write no total.
- “start”: 3 to 8 starting costs. “monthly”: 3 to 8 costs of each month. “sales”: 1 to 4 sales of each month.
- “price”: if a fact above gives this very price in ${money}, write its mark between quotes, "{{fact:F…}}". Otherwise write a reasonable number in ${money}: it will be a hypothesis, shown as such.
- “quantity”: how many times. For a sale, the number of customers or members who pay that month, never 1 by habit; for a cost, usually 1. “why”: in ten words, where this choice comes from.
- “missing”: 1 to 4 precise pieces of information to search, to replace the heaviest hypotheses, each as a short question.
Answer only in JSON: {"start":[{"name":"…","price":1000,"quantity":1,"why":"…"}],"monthly":[{"name":"…","price":100,"quantity":1,"why":"…"}],"sales":[{"name":"…","price":10,"quantity":50,"why":"…"}],"missing":["…"]}`
  );

/** The lines as they are kept with the study: a fact by its number, a supposed amount by its value. */
const savedOf = ({ lines, missing }) => {
  const part = (p) => ({ value: p.value, ...(p.fact ? { n: p.fact.n } : {}) });
  return {
    lines: Object.fromEntries(
      Object.entries(lines).map(([g, list]) => [g, list.map((l) => (l.refused ? l : { ...l, price: part(l.price), quantity: part(l.quantity) }))])
    ),
    missing,
  };
};
/** The same lines, with the facts as they are now. */
const restored = ({ lines, missing }, facts) => {
  const part = ({ n, value }) => {
    const fact = n && facts.find((f) => f.n === n && f.value !== null);
    return fact ? { fact, value: fact.value * unitOf(fact.unit).scale } : { value };
  };
  const line = (l) => {
    if (l.refused) return l;
    const [price, quantity] = [part(l.price), part(l.quantity)];
    return { ...l, price, quantity, amount: round((price.value * quantity.value) / l.by) };
  };
  return { lines: Object.fromEntries(Object.entries(lines).map(([g, list]) => [g, list.map(line)])), missing };
};

/**
 * The lines, the totals and what is supposed, kept as facts of the study. `reuse`: the lines an earlier result laid are taken again.
 */
export async function makeBudget(ctx, { reuse = false } = {}) {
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
              .map((l) => l && lineOf({ ...l, name: ctx.settle(l.name, { bare: true, cite: false }), why: ctx.settle(l.why, { bare: true }) }, g, facts, money))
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
  const kept = ctx.common().budget;
  // Another result of the same launch has laid them already: the same lines, and no other request.
  const again = kept && (ctx.led || reuse) && restored(kept, facts);
  let given = again || (await lay());
  // One subscriber a month pays for nothing: small models leave 1 everywhere. Asked once more, never corrected by the code.
  const lone = (g) => g.lines.sales.filter((l) => !l.refused).every((l) => l.quantity.value === 1);
  if (given && !again && lone(given)) {
    const more = await lay(
      tr(
        'Ta réponse précédente donnait une seule vente par mois partout. Donne dans « quantity » le nombre de clients attendus chaque mois, par exemple le nombre d’abonnés.',
        'Your previous answer gave a single sale a month everywhere. Give in “quantity” the number of customers expected each month, for example the number of members.'
      )
    );
    if (more && !lone(more)) given = more;
  }
  if (!given) throw new Error(tr('le modèle n’a pas donné de lignes de budget utilisables.', 'the model gave no usable line of budget.'));
  if (!again) ctx.share({ budget: savedOf(given) });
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
  const names = SUMS();
  const rows = [
    ['start', money, ['start']],
    ['monthly', `${money}${month}`, ['monthly']],
    ['sales', `${money}${month}`, ['sales']],
    ['result', `${money}${month}`, ['monthly', 'sales']],
    ['year', money, ['monthly', 'sales']],
    ['share', '%', ['monthly', 'sales']],
    ['gap', `${money}${month}`, ['monthly', 'sales']],
    ['months', tr('mois', 'months'), ['start', 'monthly', 'sales']],
  ].filter(([key]) => sums[key] !== null);
  const all = ctx.assume(
    [
      ...guesses,
      ...rows.map(([key, unit, of]) => ({
        key: `plan:sum:${key}`,
        label: names[key],
        value: sums[key],
        unit,
        how: 'sum',
        why: tr('Calculé par OpenLab.', 'Worked out by OpenLab.'),
        from: from(...of),
        status: worst(...of),
      })),
    ],
    true
  );

  const cites = (l) => [...new Set([l.price.fact, l.quantity.fact].filter(Boolean).flatMap((f) => f.sources))].map((n) => `[S${n}]`).join(' ');
  const supposed = all.filter((f) => f.how === 'guess');
  return { money, groups, lines, refused, asked: given.missing, sums, all, facts, supposed, state, worst, cites, from };
}

/** Once the words are written too: what is left to search, and the facts that were used, in the lines or in the words. */
export function closeBudget(ctx, budget) {
  const missing = [
    ...new Set(
      (Array.isArray(budget.asked) ? budget.asked : [])
        .map((m) => say(ctx.settle(m, { bare: true, cite: false }).replace(/ \((?:non vérifié|not verified|hypothèse|hypothesis)\)/g, ''), 160))
        .filter(Boolean)
    ),
  ].slice(0, 4);
  ctx.keep({
    missing: [...new Set([...(ctx.build.missing || []), ...missing])],
    used: [...new Set([...(ctx.build.used || []), ...budget.from('start', 'monthly', 'sales'), ...budget.all.map((f) => f.n)])],
  });
  const used = new Set(ctx.build.used);
  return { ...budget, missing, found: budget.facts.filter((f) => used.has(f.n) && f.origin !== 'plan') };
}

/** The same budget in a text: its tables, what it gives, what is supposed, and the facts it uses. */
export function budgetTables({ money, groups, lines, refused, missing, sums, all, found, supposed, state, worst, cites }) {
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
  return [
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
}

/** The text of a workbook that recalculates: the amounts and the totals are formulas, what can be changed is in the first sheet. */
export function budgetBook({ money, groups, lines, all, found, supposed, state, worst, cites }, { months = false } = {}) {
  const names = { budget: 'Budget', results: tr('Résultats', 'Results'), guesses: tr('Hypothèses', 'Hypotheses') };
  const at = (sheet, cell) => `${quoted(names[sheet])}!${cell}`;
  const rows = [];
  const cells = new Map();
  const totals = {};
  const last = () => rows.length + 1;
  for (const [g, { title, total }] of Object.entries(groups)) {
    if (!lines[g].length) continue;
    const from = last() + 1;
    for (const l of lines[g]) {
      const r = last() + 1;
      for (const [part, column] of [
        [l.price, 'C'],
        [l.quantity, 'E'],
      ])
        cells.set(part.fact?.key || part.key, `${column}${r}`);
      rows.push([
        title,
        l.name,
        l.price.value,
        l.by > 1 ? tr('un an', 'one year') : g === 'start' ? tr('une fois', 'once') : tr('un mois', 'one month'),
        l.quantity.value,
        `=ROUND(C${r}*E${r}${l.by > 1 ? `/${l.by}` : ''},2)`,
        statusName(state(l)),
        cites(l).replace(/[[\]]/g, ''),
      ]);
    }
    totals[g] = `F${last() + 1}`;
    rows.push([title, total, '', '', '', `=SUM(F${from}:F${last()})`, statusName(worst(g)), '']);
  }
  const none = `"${tr('sans objet', 'not applicable')}"`;
  const month = `${money}${tr(' par mois', ' per month')}`;
  const total = (g) => (totals[g] ? `=${at('budget', totals[g])}` : 0);
  const labels = SUMS();
  const outcome = [
    ['start', total('start'), money],
    ['monthly', total('monthly'), month],
    ['sales', total('sales'), month],
    ['result', '=ROUND(B4-B3,2)', month],
    ['year', '=ROUND(B5*12,2)', money],
    ['share', `=IF(AND(B4>0,B5>=0),ROUND(B3/B4*100,1),${none})`, '%'],
    ['gap', `=IF(B5<0,-B5,${none})`, month],
    ['months', `=IF(AND(B5>0,B2>0),ROUNDUP(B2/B5,0),${none})`, tr('mois', 'months')],
  ].map(([key, value, unit]) => [
    labels[key],
    value,
    unit,
    statusName(all.find((f) => f.key === `plan:sum:${key}`)?.status || worst('start', 'monthly', 'sales')),
  ]);
  const sheet = (title, columns, body) => `# ${title}\n\n${markdownTable({ columns, rows: body })}`;
  const here = tr('ici', 'here');
  return [
    sheet(
      names.budget,
      [
        tr('Partie', 'Part'),
        tr('Ligne', 'Line'),
        `${tr('Prix', 'Price')} (${money})`,
        tr('Prix pour', 'Price for'),
        tr('Quantité', 'Quantity'),
        `${tr('Montant', 'Amount')} (${money})`,
        tr('État', 'State'),
        'Source',
      ],
      rows
    ),
    sheet(names.results, [tr('Résultat', 'Result'), tr('Valeur', 'Value'), tr('Unité', 'Unit'), tr('État', 'State')], outcome),
    months &&
      sheet(
        tr('12 mois', '12 months'),
        [
          tr('Mois', 'Month'),
          `${tr('Ventes', 'Sales')} (${money})`,
          `${tr('Dépenses du mois', 'Costs of the month')} (${money})`,
          `${tr('Résultat du mois', 'Result of the month')} (${money})`,
          `${tr('Dépenses de départ', 'Starting costs')} (${money})`,
          `${tr('Argent depuis le départ', 'Money since the start')} (${money})`,
        ],
        Array.from({ length: 12 }, (_, i) => {
          const r = i + 2;
          return [
            i + 1,
            i ? `=ROUND(B${r - 1}*(1+${at('guesses', '$B$2')}/100),2)` : `=${at('results', 'B4')}`,
            `=${at('results', '$B$3')}`,
            `=ROUND(B${r}-C${r},2)`,
            i ? 0 : `=${at('results', 'B2')}`,
            `=ROUND(${i ? `F${r - 1}+` : ''}D${r}-E${r},2)`,
          ];
        })
      ),
    (months || supposed.length > 0) &&
      sheet(
        names.guesses,
        [tr('Hypothèse', 'Hypothesis'), tr('Valeur', 'Value'), tr('Unité', 'Unit'), tr('Où la changer', 'Where to change it'), tr('Pourquoi', 'Why')],
        [
          ...(months
            ? [
                [
                  tr('Évolution des ventes d’un mois à l’autre', 'Change of the sales from one month to the next'),
                  0,
                  '%',
                  here,
                  tr('Aucune évolution supposée : à changer si vous en attendez une.', 'No change supposed: to be changed if you expect one.'),
                ],
              ]
            : []),
          ...supposed.map((f) => {
            const cell = cells.get(f.key);
            return [f.label, cell ? `=${at('budget', cell)}` : f.value, f.unit, cell ? `${names.budget}, ${cell}` : here, f.why || '—'];
          }),
        ]
      ),
    found.length > 0 &&
      sheet(
        tr('Faits', 'Facts'),
        [tr('Fait', 'Fact'), tr('Valeur', 'Value'), tr('Unité', 'Unit'), 'Date', tr('État', 'State'), 'Source'],
        found.map((f) => [f.label, f.value ?? '', f.unit, f.date, statusName(f.status), f.sources.map((n) => `S${n}`).join(' ')])
      ),
  ]
    .filter(Boolean)
    .join('\n\n');
}

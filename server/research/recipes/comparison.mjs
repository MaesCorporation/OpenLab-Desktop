// A comparison and a decision. The user's quotes are read and added up by the code; anything else is compared from the sources,
// one option at a time, and each figure is looked for in the source that is said to hold it.
import { getServerLang, tr } from '../../i18n.mjs';
import { numbersIn } from '../../projects/studies.mjs';
import { citesOf, say } from '../build/json.mjs';
import { errorsOf, groupLines, isQuote, marked, quoteOf } from '../build/quotes.mjs';
import { citations, figures, figuresIn } from '../text.mjs';

const money = (n) =>
  n
    .toLocaleString(getServerLang() === 'en' ? 'en-US' : 'fr-FR', { minimumFractionDigits: Number.isInteger(n) ? 0 : 2, maximumFractionDigits: 2 })
    .replace(/\s/g, ' ');
const cell = (v) => (typeof v === 'number' ? money(v) : String(v ?? '')).replace(/\|/g, '/');
const markdown = ({ columns, rows }) => [columns, columns.map(() => '---'), ...rows].map((r) => `| ${r.map(cell).join(' | ')} |`).join('\n');
const list = (title, l) => (l.length ? `**${title}**\n\n${l.map((x) => `- ${x}`).join('\n')}` : '');
const short = (name) => name.replace(/\.\w{2,5}$/, '');

/** The user's own quotes. */
async function fromQuotes(ctx, quotes) {
  const names = quotes.map((q) => short(q.name));
  const errors = quotes.flatMap((q, k) => errorsOf(q, `${names[k]} [S${q.n}]`, money));
  const given = await ctx.json(
    tr(
      `Voici les lignes de ${quotes.length} devis, avec leur repère. Regroupe celles qui parlent du même travail, même écrites autrement. Ne change aucun repère, n’en invente aucun ; une ligne sans équivalent reste seule.\nRéponds seulement en JSON : {"groups":[{"name":"nom court du poste","lines":["A1","B2"]}]}\n\n${marked(quotes, names)}`,
      `Here are the lines of ${quotes.length} quotes, with their marks. Group those that speak of the same work, even written another way. Change no mark, invent none; a line without an equivalent stays alone.\nAnswer only in JSON: {"groups":[{"name":"short name of the item","lines":["A1","B2"]}]}\n\n${marked(quotes, names)}`
    ),
    (v) => (Array.isArray(v?.groups) ? v.groups : null),
    { sources: false, notes: false }
  );
  const groups = groupLines(quotes, given);
  const absent = tr('absent', 'missing');
  const sum = (q) => Math.round((q.lines.reduce((n, l) => n + l.amount, 0) - q.less) * 100) / 100;
  const line = (label, f) => (quotes.some((q) => f(q) !== null) ? [[label, ...quotes.map((q) => f(q) ?? '')]] : []);
  const table = {
    columns: [tr('Poste', 'Item'), ...names],
    rows: [
      ...groups.map((g) => [g.name, ...g.amounts.map((n) => n ?? absent)]),
      ...line(tr('Remise', 'Discount'), (q) => (q.less ? -q.less : null)),
      [tr('Total des lignes, calculé par OpenLab', 'Total of the lines, worked out by OpenLab'), ...quotes.map(sum)],
      ...line(tr('Total écrit, hors taxes', 'Total written, without tax'), (q) => q.ht),
      ...line(tr('Taxes écrites', 'Tax written'), (q) => q.vat),
      ...line(tr('Total écrit, toutes taxes', 'Total written, with tax'), (q) => q.ttc),
    ],
  };
  const holes = groups.flatMap((g) =>
    g.amounts.flatMap((n, k) => (n === null ? [tr(`${names[k]} n’a pas : ${g.name}.`, `${names[k]} does not have: ${g.name}.`)] : []))
  );
  const order = quotes
    .map((q, k) => ({ name: names[k], sum: sum(q), holes: groups.filter((g) => g.amounts[k] === null).length }))
    .sort((a, b) => a.sum - b.sum);
  const [first] = order;
  const cheapest = first.holes
    ? tr(
        `${first.name} a le total de lignes le plus bas (${money(first.sum)}), mais il lui manque ${first.holes} poste(s) : les totaux ne se comparent pas tels quels.`,
        `${first.name} has the lowest total of lines (${money(first.sum)}), but ${first.holes} item(s) are missing from it: the totals cannot be compared as they are.`
      )
    : tr(
        `${first.name} a le total de lignes le plus bas (${money(first.sum)}), et aucun poste ne lui manque.`,
        `${first.name} has the lowest total of lines (${money(first.sum)}), and no item is missing from it.`
      );
  return {
    table,
    known: [
      ...table.rows.flat().filter((c) => typeof c === 'number'),
      ...errors.flatMap((e) => numbersIn(e)),
      ...order.flatMap((a) => order.map((b) => Math.round(Math.abs(a.sum - b.sum) * 100) / 100)),
    ],
    text: [
      markdown(table),
      errors.length
        ? list(tr('Erreurs de calcul dans les documents', 'Calculation errors in the documents'), errors)
        : tr('Les additions des documents sont justes, à un centime près par ligne.', 'The sums of the documents are right, within a cent for each line.'),
      list(tr('Ce qui manque dans un document et se trouve dans un autre', 'What one document lacks and another has'), holes),
      cheapest,
    ]
      .filter(Boolean)
      .join('\n\n'),
    facts: [cheapest, ...errors, ...holes],
  };
}

/** Options and criteria, from the sources. */
async function fromSources(ctx) {
  const wish = [
    ctx.answer('priority') && tr(`Ce qui compte le plus : ${ctx.answer('priority')}.`, `What matters most: ${ctx.answer('priority')}.`),
    ctx.answer('limit') && tr(`Limite : ${ctx.answer('limit')}.`, `Limit: ${ctx.answer('limit')}.`),
  ]
    .filter(Boolean)
    .join(' ');
  const plan = await ctx.json(
    tr(
      `${wish}\nChoisis ce qu’il faut comparer pour répondre au sujet : 2 à 5 options réelles, présentes dans les sources, et 4 à 8 critères utiles, les plus importants d’abord. Pour chaque critère, « better » vaut "low" si le plus petit chiffre est le mieux, "high" si c’est le plus grand, "" sinon.\nRéponds seulement en JSON : {"options":["…"],"criteria":[{"name":"…","unit":"€","better":"low"}]}`,
      `${wish}\nChoose what to compare to answer the subject: 2 to 5 real options, found in the sources, and 4 to 8 useful criteria, the most important first. For each criterion, “better” is "low" if the smallest figure is best, "high" if it is the largest, "" otherwise.\nAnswer only in JSON: {"options":["…"],"criteria":[{"name":"…","unit":"$","better":"low"}]}`
    ).trim(),
    (v) => {
      const options = [...new Set((Array.isArray(v?.options) ? v.options : []).map((o) => say(o?.name ?? o, 60)).filter(Boolean))].slice(0, 5);
      const criteria = (Array.isArray(v?.criteria) ? v.criteria : [])
        .map((c) => ({ name: say(c?.name ?? c, 60), unit: say(c?.unit, 12), better: ['low', 'high'].includes(c?.better) ? c.better : '' }))
        .filter((c) => c.name)
        .slice(0, 8);
      return options.length > 1 && criteria.length > 1 ? { options, criteria } : null;
    }
  );
  if (!plan) return null;
  const { options, criteria } = plan;
  const sources = ctx.sources();
  const none = tr('non trouvé', 'not found');
  const doubt = tr('non vérifié', 'not verified');
  const values = [];
  for (const option of options) {
    const got = await ctx.json(
      tr(
        `Pour « ${option} », donne la valeur de chaque critère, seulement si une source du dossier la donne, avec le numéro de cette source. Court : un chiffre avec son unité, ou six mots au plus. Sinon, laisse "".\nCritères : ${criteria.map((c, i) => `${i + 1}. ${c.name}${c.unit ? ` (${c.unit})` : ''}`).join(' ; ')}\nRéponds seulement en JSON : {"values":[{"n":1,"value":"…","source":"S2"}]}`,
        `For “${option}”, give the value of each criterion, only if a source of the file gives it, with the number of that source. Short: a figure with its unit, or six words at most. Otherwise leave "".\nCriteria: ${criteria.map((c, i) => `${i + 1}. ${c.name}${c.unit ? ` (${c.unit})` : ''}`).join('; ')}\nAnswer only in JSON: {"values":[{"n":1,"value":"…","source":"S2"}]}`
      ),
      (v) => (Array.isArray(v?.values) ? v.values : null),
      // Its marks are read below, each beside the source given for it.
      { notes: false, marks: true, about: `${option} ${criteria.map((c) => c.name).join(' ')}` }
    );
    values.push(
      criteria.map((_c, i) => {
        const x = (got || []).find((g) => Number(g?.n) === i + 1);
        const from = citesOf(x?.source, sources.at(-1)?.n || 0)
          .map((n) => ` [S${n}]`)
          .join('');
        const value = say(ctx.byFacts && say(x?.value, 80) ? ctx.settle(`${x.value}${from}`, { bare: true }) : x?.value, 120);
        if (
          !value ||
          /^(?:n\/?a|inconnu|unknown|none|aucun|-|\?|non (?:sp[ée]cifi|pr[ée]cis|trouv|renseign|disponible|indiqu)\p{L}*|not (?:specified|found|available|given))$/iu.test(
            value
          )
        )
          return { text: none, n: NaN, ok: false };
        const cites = ctx.byFacts ? citations(value) : citesOf(x.source, sources.at(-1)?.n || 0);
        const read = sources.filter((s) => cites.includes(s.n));
        // The code looks for the figure in the text of the source: nobody is taken at their word.
        const nums = numbersIn(value);
        const ok = read.length > 0 && figuresIn(nums.length ? nums : figures(value), read) === true;
        // Put by the code from a fact: its source and its state are there already.
        const told = citations(value);
        const state = /\((?:hypothèse|hypothesis|non vérifié|not verified)\)/.test(value);
        return {
          text: `${value}${cites
            .filter((n) => !told.includes(n))
            .map((n) => ` [S${n}]`)
            .join('')}${ok || state ? '' : ` (${doubt})`}`,
          n: ok && nums.length === 1 ? nums[0] : NaN,
          ok,
          nums,
        };
      })
    );
  }
  const best = criteria.map((c, i) => {
    const all = options.map((_o, k) => values[k][i].n);
    if (!c.better || all.filter(Number.isFinite).length < 2) return [];
    const top = (c.better === 'low' ? Math.min : Math.max)(...all.filter(Number.isFinite));
    return options.filter((_o, k) => all[k] === top);
  });
  const table = {
    columns: [tr('Critère', 'Criterion'), ...options, tr('Le mieux placé', 'Best placed')],
    rows: criteria.map((c, i) => [c.unit ? `${c.name} (${c.unit})` : c.name, ...options.map((_o, k) => values[k][i].text), best[i].join(', ') || '—']),
  };
  const wins = options.map((o) => ({ o, n: best.filter((b) => b.length === 1 && b[0] === o).length })).sort((a, b) => b.n - a.n);
  const empty = values.flat().filter((v) => v.text === none).length;
  const facts = [
    wins[0].n > 0 &&
      tr(
        `Sur les critères chiffrés et vérifiés, ${wins
          .filter((w) => w.n)
          .map((w) => `${w.o} est le mieux placé ${w.n} fois`)
          .join(', ')}.`,
        `On the criteria with a checked figure, ${wins
          .filter((w) => w.n)
          .map((w) => `${w.o} is best placed ${w.n} time(s)`)
          .join(', ')}.`
      ),
    empty > 0 &&
      tr(
        `${empty} case(s) sans réponse dans les sources : elles sont laissées vides, pas estimées.`,
        `${empty} cell(s) without an answer in the sources: they are left empty, not estimated.`
      ),
  ].filter(Boolean);
  return {
    table,
    known: [
      ...values
        .flat()
        .filter((v) => v.ok)
        .flatMap((v) => v.nums),
      ...wins.map((w) => w.n),
      empty,
    ],
    text: [markdown(table), ...facts].join('\n\n'),
    facts,
  };
}

export default {
  id: 'comparison',
  name: ['Comparatif et décision', 'Comparison and decision'],
  help: [
    'Un tableau, des critères, une recommandation. Les totaux de vos devis sont recalculés.',
    'A table, criteria, a recommendation. The totals of your quotes are worked out again.',
  ],
  gives: ['Tableau, Excel, recommandation', 'Table, Excel, recommendation'],
  words: {
    named: /\b(?:comparatif|comparaison|tableau comparatif|comparison)\b/,
    maybe:
      /^\s*(?:compare[rz]?|comparons)\b|\b(?:lequel|laquelle|lesquels|which (?:one|of)|quels?(?:le)?s? [\w' -]{2,40} (?:choisir|acheter|prendre)|vaut-il mieux|le meilleur|la meilleure|best)\b|^\s*quel(?:le)?s? [\w' -]{2,60}\b(?:pour|avec)\b[^?]{0,60}\d/,
  },
  ask: [
    {
      id: 'priority',
      text: ['Qu’est-ce qui compte le plus pour vous ?', 'What matters most to you?'],
      hint: ['Par exemple : le prix, la durée, la garantie', 'For example: the price, how long it lasts, the warranty'],
    },
    { id: 'limit', text: ['Une limite à respecter ?', 'A limit to respect?'], hint: ['Par exemple : 2 000 € au plus', 'For example: $2,000 at most'] },
  ],
  specialists: [],
  level: 'quick',
  file: ['comparatif', 'comparison'],

  plan: (study, kit) => ({
    sections: [
      { key: 'result', title: tr('Comparatif', 'Comparison'), code: true },
      { key: 'advice', title: tr('Recommandation', 'Recommendation') },
      ...kit.own,
      { key: 'unknown', title: tr('Ce qu’on ne sait pas', 'What is not known') },
      { key: 'brief', title: tr('En bref', 'In short') },
    ],
    steps: [
      ...kit.team,
      kit.step('build', kit.member('analyst', 'writer')),
      kit.write('advice', tr('Recommandation', 'Recommendation'), { part: 'advice' }),
      ...kit.own.map((x) => kit.write(x.key, x.title)),
      kit.write('unknown', tr('Ce qu’on ne sait pas', 'What is not known')),
      kit.write('brief', tr('En bref', 'In short'), { part: 'brief' }),
    ],
  }),

  writes(key, study, kit) {
    const { facts = [] } = study.report.build || {};
    if (!study.report.table) return key === 'brief' ? kit.assembledBrief() : kit.notDone();
    const wish = [kit.answer('priority'), kit.answer('limit')].filter(Boolean).join(' ; ');
    const about = [
      wish && tr(`Ce que veut l’utilisateur : ${wish}.`, `What the user wants: ${wish}.`),
      facts.length && `${tr('Constaté par OpenLab :', 'Noted by OpenLab:')}\n${facts.map((f) => `- ${f}`).join('\n')}`,
    ]
      .filter(Boolean)
      .join('\n\n');
    const task =
      key === 'brief'
        ? tr(
            'Écris « En bref » : quel choix, pourquoi, et la réserve principale, en trois à cinq phrases. N’emploie que les chiffres du tableau. Sans titre.',
            'Write “In short”: which choice, why, and the main reservation, in three to five sentences. Use only the figures of the table. No title.'
          )
        : tr(
            'Écris la recommandation à partir du tableau comparatif : le choix conseillé et ses raisons, dans quel cas en prendre un autre, et ce qu’il faut demander ou vérifier avant de s’engager. Si le tableau ne permet pas de trancher, dis-le. N’ajoute aucun chiffre qui n’est pas dans le tableau. Sans titre.',
            'Write the recommendation from the comparison table: the choice you advise and its reasons, when to take another one, and what to ask or check before committing. If the table does not allow a choice, say so. Add no figure that is not in the table. No title.'
          );
    return { task: [task, about].filter(Boolean).join('\n\n'), options: { notes: false, maxTokens: 2000 } };
  },
  code: { result: (study, kit) => study.report.build?.text || kit.notDone() },

  async build(ctx) {
    const quotes = ctx
      .sources()
      .filter((x) => x.kind === 'document' && x.found_by === 'user')
      .map((x) => ({ n: x.n, name: x.title, ...quoteOf(x.content) }));
    const read = quotes.filter(isQuote);
    const out = read.length > 1 ? await fromQuotes(ctx, read) : await fromSources(ctx);
    if (!out) throw new Error(tr('le modèle n’a pas donné de quoi comparer.', 'the model did not give what to compare.'));
    // A quote laid out in a way the code cannot read: said, never guessed.
    const unread =
      read.length > 1
        ? quotes
            .filter((q) => !isQuote(q))
            .map((q) =>
              tr(
                `« ${q.name} » n’a pas pu être lu ligne à ligne : il n’est pas dans le tableau.`,
                `“${q.name}” could not be read line by line: it is not in the table.`
              )
            )
        : [];
    ctx.keep({ text: [out.text, ...unread].join('\n\n'), facts: [...out.facts, ...unread] });
    ctx.table({ ...out.table, known: out.known });
    const listed = ctx.sources().map((s) => [`S${s.n}`, s.title, s.url || tr('votre document', 'your document')]);
    await ctx.give(
      tr('comparatif.xlsx', 'comparison.xlsx'),
      [
        `# ${tr('Comparatif', 'Comparison')}\n\n${markdown({ ...out.table, rows: out.table.rows.map((r) => r.map((c) => (typeof c === 'number' ? String(c) : c))) })}`,
        out.facts.length &&
          `# ${tr('Contrôles', 'Checks')}\n\n${markdown({ columns: [tr('Constaté par OpenLab', 'Noted by OpenLab')], rows: [...out.facts, ...unread].map((f) => [f]) })}`,
        listed.length && `# Sources\n\n${markdown({ columns: ['N°', tr('Titre', 'Title'), tr('Adresse', 'Address')], rows: listed })}`,
      ]
        .filter(Boolean)
        .join('\n\n')
    );
  },
  checks: [(ctx) => (ctx.study.report.table?.rows.length ? [] : [tr('Le tableau est vide.', 'The table is empty.')])],
};

// The only files of an application that a model writes: its rules, its computed values, its actions and its figures. Each one is a
// short file with a short contract, that only receives data and gives back data. Here: which files, what is asked for each of
// them, and what is refused before anything runs.
import crypto from 'node:crypto';
import { tr } from '../../../i18n.mjs';
import { humble } from '../sheet.mjs';
import { dated } from './cases.mjs';
import { namesOf } from './forms.mjs';
import { FORM_KINDS, nameFor, RESULT, tablesText } from './sheet.mjs';

/** What each file exports, by kind. */
const NAME = { rules: 'rule', computed: 'computed', actions: 'action', indicators: 'indicator' };
export const KINDS = Object.keys(NAME);

/** One file for each line of the sheet, in the order they are made: one that fails never takes another with it. */
export function modulesOf(sheet) {
  // A file is made again only when what it must do, or the data it reads, has changed.
  const seen = tablesText(sheet);
  return KINDS.flatMap((kind) => {
    const names = new Set();
    return sheet[kind].map((part) => ({
      file: `business/${kind}/${nameFor([part.table, part.key || part.label].filter(Boolean).join(' '), names, 'part')}.mjs`,
      kind,
      table: part.table || '',
      part,
      mark: crypto.createHash('sha256').update(JSON.stringify([seen, kind, { ...part, says: null }, part.form ? sheet.computed.map((c) => c.form || null) : null])).digest('hex').slice(0, 16),
      examples: part.judges ? dated(part.judges.list, kind, part, namesOf(sheet.tables)) : null,
    }));
  });
}
/** What the tests of business/ expect to find, for the files that are there. */
export const contractFile = (modules) => `${JSON.stringify(modules.map(({ file, kind, part: { table, label, key, type, how }, examples, more }) => ({ file, kind, table, label, key, type, how, ...(examples ? { examples } : {}), ...(more?.length ? { more } : {}) })), null, 2)}\n`;
/** business/index.mjs: which files are there, with the names that the sheet gave. */
export function businessIndex(modules) {
  const of = (kind) => modules.map((m, i) => ({ ...m, as: `part${i + 1}` })).filter((m) => m.kind === kind);
  const line = (m) => {
    const { label, key, type } = m.part;
    const own = { ...(m.kind === 'rules' ? { name: label } : { label }), ...(key ? { key } : {}), ...(type ? { type } : {}) };
    return `{ ...${m.as}, ${Object.entries(own).map(([k, v]) => `${k}: ${JSON.stringify(v)}`).join(', ')} }`;
  };
  const byTable = (kind) => {
    const tables = [...new Set(of(kind).map((m) => m.table))];
    return `export const ${kind} = {\n${tables.map((t) => `  ${t}: [\n${of(kind).filter((m) => m.table === t).map((m) => `    ${line(m)},\n`).join('')}  ],\n`).join('')}};`;
  };
  return `// What the business adds, gathered: one file for each rule, value, action and figure. Written by the code.
${modules.map((m, i) => `import { ${NAME[m.kind]} as part${i + 1} } from './${m.file.replace('business/', '')}';\n`).join('')}
${['rules', 'computed', 'actions'].map(byTable).join('\n')}
export const indicators = [\n${of('indicators').map((m) => `  ${line(m)},\n`).join('')}];
`;
}

const EXAMPLES = {
  rules: `export const rule = {
  field: 'arrivee',
  check(record, h) {
    const taken = h.others('reservations', record).some((r) => r.chambre === record.chambre && h.overlap(r.arrivee, r.depart, record.arrivee, record.depart));
    return taken ? 'Cette chambre est déjà réservée à ces dates.' : '';
  },
  cases: [
    { record: { chambre: 1, arrivee: '2026-06-20', depart: '2026-06-22' }, others: { reservations: [{ id: 9, chambre: 2, arrivee: '2026-06-20', depart: '2026-06-25' }] }, refused: false },
    { record: { chambre: 1, arrivee: '2026-06-20', depart: '2026-06-22' }, others: { reservations: [{ id: 9, chambre: 1, arrivee: '2026-06-21', depart: '2026-06-25' }] }, refused: true },
  ],
};`,
  computed: `export const computed = {
  value(record, h) {
    return (record.prix || 0) - h.sum(h.linked('paiements', 'reservation', record.id), 'montant');
  },
  cases: [
    { record: { id: 4, prix: 100 }, others: { paiements: [{ id: 1, reservation: 4, montant: 30 }, { id: 2, reservation: 5, montant: 99 }] }, expected: 70 },
    { record: { id: 4, prix: 100 }, expected: 100 },
  ],
};`,
  actions: `export const action = {
  when: (record) => record.etat === 'Demandée',
  run(record, h) {
    return { set: { etat: 'Confirmée', confirmee_le: h.today } };
  },
  cases: [
    { record: { etat: 'Demandée' }, expected: { etat: 'Confirmée', confirmee_le: '2026-06-15' } },
    { record: { etat: 'Partie' }, expected: null },
  ],
};`,
  asking: `export const action = {
  ask: { label: 'Combien de places en plus ?', type: 'number', min: 1 },
  when: (record) => record.etat !== 'Partie',
  run(record, h, value) {
    return { set: { places: (record.places || 0) + value } };
  },
  cases: [
    { record: { places: 2, etat: 'Demandée' }, value: 3, expected: { places: 5 } },
    { record: { places: 2, etat: 'Partie' }, value: 3, expected: null },
  ],
};`,
  indicators: `export const indicator = {
  value(h) {
    return h.all('reservations').filter((r) => r.arrivee && r.arrivee >= h.today && r.arrivee <= h.addDays(h.today, 6)).length;
  },
  cases: [{ others: { reservations: [{ id: 1, arrivee: '2026-06-16' }, { id: 2, arrivee: '2026-07-20' }] }, expected: 1 }],
};`,
};
/** An action that cannot do without an answer of the user: a quantity, an amount, some words. */
const ASKS = /quantit|montant|somme|nombre|saisi|note\b|texte|combien|ajout|augment|diminu|prolong|report|amount|number|enter|typed|text|add\b|increase|decrease|extend/i;
const SAYS = () => ({
  rules: tr(
    'Une règle : « check » rend un message simple si la saisie doit être refusée, sinon \'\'. « field » est le champ de cette table à côté duquel dire l’erreur. « cases » : au moins un cas accepté et un cas refusé. La ligne telle qu’elle était avant le changement : h.get(table, record.id), ou null si elle est nouvelle.',
    "A rule: “check” returns a plain message when the entry must be refused, otherwise ''. “field” is the field of this table beside which the error is said. “cases”: at least one accepted case and one refused case. The line as it was before the change: h.get(table, record.id), or null when it is new."
  ),
  computed: tr(
    'Une valeur calculée : « value » rend une valeur du type demandé, jamais NaN ; null si on ne peut pas savoir.',
    'A computed value: “value” returns a value of the type asked for, never NaN; null when it cannot be known.'
  ),
  actions: tr(
    'Une action : « when » dit si le bouton est utile pour cette ligne. « run » rend { set: { champ: valeur } }, seulement les champs qui changent. Une action change seulement sa ligne, jamais une autre table. « ask » (seulement s’il faut une réponse de la personne) est un objet { label, type } à côté de « when » : la réponse arrive dans « value ». Un choix est écrit exactement comme dans la liste. Dans « cases », expected: null veut dire que le bouton n’est pas proposé.',
    'An action: “when” says whether the button is useful for this line. “run” returns { set: { field: value } }, only the fields that change. An action only changes its own line, never another table. “ask” (only when an answer of the person is needed) is an object { label, type } beside “when”: the answer comes in “value”. A choice is written exactly as in the list. In “cases”, expected: null means that the button is not offered.'
  ),
  indicators: tr('Un chiffre pour l’écran d’accueil : « value » reçoit seulement h.', 'A figure for the first screen: “value” only receives h.'),
});

/** What a model is asked for one file. `before`: what it wrote, and what the tests said of it. */
export function askFor(m, sheet, before = null) {
  const rules = tr(
    `- Un seul bloc \`\`\`js, avec « export const ${NAME[m.kind]} = { … }; » et rien d’autre. Court et simple, sans commentaire. Aucun import, aucun accès au réseau, au disque ou à l’écran.
- Dans une ligne, un lien est l’id (un nombre) de l’autre table, une date est un texte 'AAAA-MM-JJ', une heure un texte 'HH:MM' (ils se comparent avec < et >). Un champ vide vaut null.
- Aides : h.today ; h.now = l’heure, 'HH:MM' ; h.all(table) ; h.get(table, id), par exemple h.get('chambres', record.chambre)?.prix ; h.linked(table, champ, id) = les lignes de la table dont ce champ lien vaut id ; h.others(table, record) = toutes sauf celle-ci ; h.late(date_prevue, date_reelle) = jours de retard, jusqu’à aujourd’hui si date_reelle est vide, 0 s’il n’y en a pas ; h.days('2026-06-10', '2026-06-15') = 5, négatif si la seconde date est avant ; h.minutes('09:00', '10:30') = 90 ; h.addDays(date, n) ; h.overlap(debut1, fin1, debut2, fin2) pour des dates ou des heures ; h.sum(lignes, champ).
- Un retard se compte jusqu’à h.today tant que ce n’est pas fini, puis jusqu’à la date réelle.
- Si un champ manque pour suivre la demande à la lettre, fais au plus simple avec ceux qui existent.
- « cases » : 2 ou 3 petits exemples vérifiés par un programme. Pour eux, h.today vaut '2026-06-15' et h.now '10:00'. « record » et « others » n’ont que les champs utiles, et 3 lignes au plus : elles se comptent d’un coup d’œil. Calcule le résultat attendu avec soin.
- Seulement les tables et les champs ci-dessus, avec leur nom exact.`,
    `- A single \`\`\`js block, with “export const ${NAME[m.kind]} = { … };” and nothing else. Short and simple, without a comment. No import, no access to the network, the disk or the screen.
- In a line, a link is the id (a number) of the other table, a date is a text 'YYYY-MM-DD', a time a text 'HH:MM' (they compare with < and >). An empty field is null.
- Helpers: h.today; h.now = the time, 'HH:MM'; h.all(table); h.get(table, id), for example h.get('chambres', record.chambre)?.prix; h.linked(table, field, id) = the lines of the table whose link field is id; h.others(table, record) = all but this one; h.late(planned, done) = days late, up to today when done is empty, 0 when it is not late; h.days('2026-06-10', '2026-06-15') = 5, negative when the second date comes before; h.minutes('09:00', '10:30') = 90; h.addDays(date, n); h.overlap(start1, end1, start2, end2) for dates or times; h.sum(lines, field).
- A delay is counted up to h.today as long as it is not finished, then up to the real date.
- When a field is missing to follow the request to the letter, do the simplest thing with those that exist.
- “cases”: 2 or 3 small examples checked by a program. For them, h.today is '2026-06-15' and h.now '10:00'. “record” and “others” only have the useful fields, and 3 lines at most: they are counted at a glance. Work out the expected result with care.
- Only the tables and the fields above, with their exact names.`
  );
  const agreed = m.examples && `${tr(`Ces exemples ont été acceptés d’avance : ton fichier doit donner exactement ces résultats, un jour où h.today vaut '2026-06-15'. Ils ne changent pas. N’écris pas « cases ».`, `These examples were agreed to beforehand: your file must give exactly these results, on a day when h.today is '2026-06-15'. They do not change. Do not write “cases”.`)}\n${m.examples.map((x, i) => `${i + 1}. ${JSON.stringify(x)}`).join('\n')}`;
  /** Without what is said of the cases, when the examples are already there. */
  const bare = (s) => (m.examples ? s.replace(/^- «? ?“?cases[^\n]*\n/m, '').replace(/ ?(?:« cases »|“cases”) ?:[^\n]*$/m, '').replace(/\n {2}cases: \[[^]*?\n {2}\],|\n {2}cases: \[.*\],/, '') : s);
  return [
    tr(`Application « ${sheet.name} ». Tables et champs :`, `Application “${sheet.name}”. Tables and fields:`),
    tablesText(sheet),
    `${tr('Écris le fichier', 'Write the file')} ${m.file}. ${bare(SAYS()[m.kind])}`,
    `${m.table ? tr(`À faire, pour la table ${m.table} :`, `To do, for the table ${m.table}:`) : tr('À faire :', 'To do:')} « ${m.part.label} »${m.part.type ? ` (${tr('rend', 'returns')} ${{ text: tr('un texte', 'a text'), number: tr('un nombre', 'a number'), money: tr('un nombre', 'a number'), date: "'AAAA-MM-JJ'", time: "'HH:MM'", yesno: 'true / false' }[m.part.type]})` : ''}. ${m.part.how}`,
    agreed,
    `${tr('Règles :', 'Rules:')}\n${bare(rules)}`,
    before?.code
      ? `${tr('Voici ce fichier :', 'Here is this file:')}\n\`\`\`js\n${before.code}\n\`\`\`\n\n${tr('Ce que ses tests disent :', 'What its tests say:')}\n${before.problems.map((p) => `- ${p}`).join('\n')}\n\n${tr(`Cherche pourquoi, puis change ce qui est faux : la fonction${m.examples ? '' : ', ou le cas s’il est mal calculé'}. Le même fichier échouera encore. Rends le fichier entier.`, `Find out why, then change what is wrong: the function${m.examples ? '' : ', or the case when it is badly worked out'}. The same file will fail again. Give the whole file back.`)}`
      : `${tr('Exemple de forme, pour une autre application :', 'Example of the form, for another application:')}\n\`\`\`js\n${bare(EXAMPLES[m.kind === 'actions' && ASKS.test(`${m.part.label} ${m.part.how}`) ? 'asking' : m.kind])}\n\`\`\``,
    before && !before.code && `${tr('Le premier essai a échoué deux fois. Repars de zéro, plus simplement : moins de conditions, des cas évidents. Ce qui n’allait pas :', 'A first try failed twice. Start again from nothing, more simply: fewer conditions, obvious cases. What was wrong:')}\n${before.problems.map((p) => `- ${p}`).join('\n')}`,
  ]
    .filter(Boolean)
    .join('\n\n');
}

/**
 * A result that is not the one the case expects: which of the two is wrong? Asked apart, from the data alone, without the
 * program: a small model often writes the right function and counts badly in its own example.
 * @returns {null | {task:string, verdict:(answer:string) => string}}
 */
export function askWho(m, sheet, problem) {
  const [, n, wanted, got, data] = /(?:cas|case) (\d+)[^:]*: (?:attendu|expected) (.+?), (?:obtenu|got) (.+?)\. ((?:record|others) = .*)$/s.exec(problem) || [];
  if (!data) return null;
  const plain = (x) => x.replace(/ \([«“].*$/s, '');
  const [a, b] = [plain(wanted), plain(got)];
  const what = { rules: tr('Cette saisie est-elle acceptée ou refusée ?', 'Is this entry accepted or refused?') }[m.kind] || tr('Quel est le résultat ?', 'What is the result?');
  return {
    task: tr(
      `${tablesText(sheet)}\n\n« ${m.part.label} » : ${m.part.how}\nExemple, un jour où nous sommes le 2026-06-15 à 10:00 :\n${data}\n\n${what} L’un dit ${a}, l’autre ${b}. Lis les lignes une par une, sans programme, en quelques mots chacune. Termine par une ligne « RÉPONSE : » suivie de ${a} ou de ${b}.`,
      `${tablesText(sheet)}\n\n“${m.part.label}”: ${m.part.how}\nExample, on a day that is 2026-06-15 at 10:00:\n${data}\n\n${what} One says ${a}, the other ${b}. Read the lines one by one, without a program, in a few words each. End with a line “ANSWER:” followed by ${a} or ${b}.`
    ),
    verdict: (answer) => {
      const last = [...String(answer).matchAll(/(?:R[ÉE]PONSE|ANSWER)\s*:\s*\**\s*([^\n*]+)/gi)].at(-1)?.[1].trim().replace(/[.\s«»“”]+$/g, '') || '';
      const same = (x) => last.replace(/["']/g, '').toLowerCase() === x.replace(/["']/g, '').toLowerCase();
      if (same(b)) return tr(`Vérifié à part : le cas ${n} est mal calculé, son bon résultat est ${b}. Garde la fonction, corrige ce cas.`, `Checked apart: case ${n} is badly worked out, its right result is ${b}. Keep the function, correct this case.`);
      if (same(a)) return tr(`Vérifié à part : le cas ${n} est juste, c’est la fonction qui se trompe.`, `Checked apart: case ${n} is right, the function is wrong.`);
      return '';
    },
  };
}

/** The program is right for all its examples: is there a case that breaks it? One at most, and an answer that finds none is a good one. */
export const askBreak = (m, sheet, code) =>
  `${tablesText(sheet)}\n\n« ${m.part.label} »${m.table ? ` (${m.table})` : ''} : ${m.part.how}\n\n\`\`\`js\n${code.trim()}\n\`\`\`\n\n${tr(
    `Ce programme passe ses essais. Cherche le cas qui le casse : une situation permise où il ne donne pas ce que la phrase demande (valeur vide, limite exacte, plusieurs lignes, date égale). Pas de compliment ni d’avis. Nous sommes le 2026-06-15, il est 10:00. Seulement les champs utiles, 3 lignes au plus, les noms exacts ; un lien est l’id d’une ligne. Donne le résultat que la phrase demande, pas celui du programme. Réponds seulement en JSON, un seul exemple :`,
    `This program passes its trials. Look for the case that breaks it: an allowed situation where it does not give what the sentence asks for (empty value, exact limit, several lines, equal date). No compliment, no opinion. Today is 2026-06-15, the time is 10:00. Only the useful fields, 3 lines at most, the exact names; a link is the id of a line. Give the result that the sentence asks for, not the one of the program. Answer only in JSON, a single example:`
  )} {"example":{${m.table ? '"record":{…},' : ''}"others":{"table":[{"id":1}]},${RESULT[m.kind]}}} ${tr('ou, si tu n’en trouves pas,', 'or, when you find none,')} {"example":null}`;

/** Another way for a line that failed twice in the same way: no program, only its strict form. */
export const askForm = (m, sheet) =>
  `${tablesText(sheet)}\n\n« ${m.part.label} »${m.table ? ` (${m.table})` : ''} : ${m.part.how}\n${(m.examples || []).map((x) => `- ${JSON.stringify(x)}`).join('\n')}\n\n${FORM_KINDS()}\n\n${tr(`Dis cette ligne (${m.kind}) avec une de ces formes, sans programme. Réponds seulement en JSON : {"kind": …}, ou {"kind":"other"} si aucune ne dit exactement cela.`, `Say this line (${m.kind}) with one of these forms, without a program. Answer only in JSON: {"kind": …}, or {"kind":"other"} when none says exactly this.`)}`;

/** The file in an answer: its longest block of code. */
export function codeIn(answer) {
  const text = String(answer ?? '');
  const blocks = [...text.matchAll(/```[^\n]*\n([\s\S]*?)(?:```|$)/g)].map((x) => x[1]);
  const code = blocks.sort((a, b) => b.length - a.length)[0] ?? text.slice(Math.max(0, text.search(/export const /)));
  return `${code.replace(/\r\n/g, '\n').trim()}\n`;
}
/** What a business file never needs: with it, it is not even tried. The closed box is the wall; this is only a first look. */
const forbidden = () => [
  [/\bimport\b|\brequire\s*\(/, 'import'],
  [/\b(?:process|globalThis|global|window|document|Deno|Bun)\b\s*[.[]/, 'process, window…'],
  [/\b(?:eval|Function|fetch|XMLHttpRequest|WebSocket|setTimeout|setInterval)\s*\(/, 'eval, fetch, setTimeout…'],
  [/\bconstructor\b|__proto__|\bprototype\b/, 'constructor, prototype'],
  [/\bwhile\s*\(\s*(?:true|1)\s*\)|\bfor\s*\(\s*;\s*;/, 'while (true)'],
  [/\bnew Date\s*\(\s*\)|\bDate\.now\b|\bMath\.random\b/, tr('la date du jour se lit dans h.today, et rien n’est tiré au sort', 'today is read in h.today, and nothing is drawn at random')],
];
/** @returns {string[]} what is wrong before it runs */
export function faultsIn(code, m) {
  const bare = code.replace(/\/\*[\s\S]*?\*\/|\/\/[^\n]*/g, '').replace(/'(?:[^'\\\n]|\\.)*'|"(?:[^"\\\n]|\\.)*"/g, "''");
  const out = forbidden()
    .filter(([re]) => re.test(bare)).map(([, what]) => tr(`Interdit dans ce fichier : ${what}.`, `Not allowed in this file: ${what}.`));
  if (!new RegExp(`export const ${NAME[m.kind]}\\s*=\\s*\\{`).test(code)) out.push(tr(`Il manque « export const ${NAME[m.kind]} = { ».`, `“export const ${NAME[m.kind]} = {” is missing.`));
  if (code.length > 20_000) out.push(tr('Ce fichier est bien trop long.', 'This file is far too long.'));
  return out;
}
/** The same error, whatever the values in it. */
export const signOf = (problem) =>
  String(problem)
    .replace(/record = .*|others = .*/s, '')
    .replace(/«[^»]*»|“[^”]*”|"[^"]*"|\d+/g, '#')
    .slice(0, 160);

// --- Words and examples ---------------------------------------------------------------------------------------------

export const askTexts = (sheet) =>
  tr(
    `Écris les petites phrases de l’application « ${sheet.name} ». But : ${sheet.goal}
« home » : une phrase d’accueil simple, qui dit à quoi sert l’application. Pour chaque liste : « intro », une phrase qui dit ce qu’on y trouve ; « add », le bouton pour ajouter, 2 à 4 mots, avec un verbe ; « empty », ce qu’on lit quand il n’y a rien encore.
Les mots du métier, le vouvoiement, aucun chiffre, aucune promesse.
Listes : ${sheet.tables.map((t) => `${t.key} = ${t.many}`).join(' ; ')}
Réponds seulement en JSON : ${JSON.stringify({ home: '…', ...Object.fromEntries(sheet.tables.map((t) => [t.key, { intro: '…', add: '…', empty: '…' }])) })}`,
    `Write the small sentences of the application “${sheet.name}”. Goal: ${sheet.goal}
“home”: one simple welcome sentence, that says what the application is for. For each list: “intro”, a sentence that says what is found there; “add”, the button to add one, 2 to 4 words, with a verb; “empty”, what is read when there is nothing yet.
The words of the trade, no figure, no promise.
Lists: ${sheet.tables.map((t) => `${t.key} = ${t.many}`).join('; ')}
Answer only in JSON: ${JSON.stringify({ home: '…', ...Object.fromEntries(sheet.tables.map((t) => [t.key, { intro: '…', add: '…', empty: '…' }])) })}`
  );
export function cleanAppTexts(raw, sheet, known = '') {
  const home = humble(raw?.home?.intro ?? raw?.home, 200, known) || sheet.goal;
  return {
    home: { intro: home },
    ...Object.fromEntries(
      sheet.tables.map((t) => {
        const x = raw?.[t.key] || {};
        const words = Object.fromEntries([['intro', 160], ['add', 34], ['empty', 160]].map(([k, most]) => [k, humble(x[k], most, known)]).filter(([, v]) => v));
        return [t.key, words];
      })
    ),
  };
}
export const askExamples = (sheet) => {
  const typed = (f) =>
    f.type === 'choice'
      ? f.choices.join(' / ')
      : f.type === 'link'
        ? tr(`numéro de la ligne dans ${f.to}, à partir de 1`, `number of the line in ${f.to}, from 1`)
        : f.type === 'date'
          ? tr('nombre de jours à partir d’aujourd’hui : -3, 0, 5', 'number of days from today: -3, 0, 5')
          : { long: tr('texte', 'text'), money: tr('nombre', 'number'), number: tr('nombre', 'number'), yesno: 'true / false', time: 'HH:MM', text: tr('texte', 'text') }[f.type];
  const rules = sheet.rules.map((r) => `- ${r.how}`).join('\n');
  return [
    tr(
      `Invente des exemples réalistes pour l’application « ${sheet.name} » : 5 lignes par table, des noms ordinaires, jamais une vraie personne ni une vraie marque. Des situations variées, dont une ou deux en retard ou à surveiller.`,
      `Invent realistic examples for the application “${sheet.name}”: 5 lines for each table, ordinary names, never a real person nor a real brand. Varied situations, one or two of them late or to be watched.`
    ),
    rules && `${tr('Aucune ligne ne casse ces règles :', 'No line breaks these rules:')}\n${rules}`,
    `${tr('Réponds seulement en JSON, avec exactement ces clés. Voici la forme d’une ligne de chaque table, où chaque valeur dit ce qu’il faut y mettre :', 'Answer only in JSON, with exactly these keys. Here is the form of a line of each table, where each value says what to put there:')}\n${JSON.stringify(
      Object.fromEntries(sheet.order.map((k) => [k, [Object.fromEntries(sheet.tables.find((t) => t.key === k).fields.map((f) => [f.key, typed(f)]))]])),
      null,
      1
    )}`,
  ]
    .filter(Boolean)
    .join('\n\n');
};

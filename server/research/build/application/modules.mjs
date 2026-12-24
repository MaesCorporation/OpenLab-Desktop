// The only files of an application that a model writes: its rules, its computed values, its actions and its figures. Each one is a
// short file with a short contract, that only receives data and gives back data. Here: which files, what is asked for each of
// them, and what is refused before anything runs.
import crypto from 'node:crypto';
import { getServerLang, tr } from '../../../i18n.mjs';
import { humble } from '../sheet.mjs';
import { tablesText } from './sheet.mjs';

const KINDS = ['rules', 'computed', 'actions'];

/** The files the sheet asks for, in the order they are made. @returns {{file:string, kind:string, table:string, parts:object[], mark:string}[]} */
export function modulesOf(sheet) {
  const out = [];
  for (const kind of KINDS)
    for (const table of sheet.order) {
      const parts = sheet[kind].filter((x) => x.table === table);
      if (parts.length) out.push({ file: `business/${table}.${kind}.mjs`, kind, table, parts });
    }
  if (sheet.indicators.length) out.push({ file: 'business/indicators.mjs', kind: 'indicators', table: '', parts: sheet.indicators });
  // A file is made again only when what it must do, or the data it reads, has changed.
  const seen = tablesText(sheet);
  return out.map((m) => ({ ...m, mark: crypto.createHash('sha256').update(JSON.stringify([seen, m.kind, m.parts])).digest('hex').slice(0, 16) }));
}
/** What the tests of business/ expect to find, for the files that are there. */
export const contractFile = (modules) =>
  `${JSON.stringify(Object.fromEntries([...KINDS, 'indicators'].map((k) => [k, modules.filter((m) => m.kind === k).flatMap((m) => m.parts)])), null, 2)}\n`;

const EXAMPLES = {
  rules: `export const rules = [
  {
    name: 'Une chambre, une seule réservation à la fois',
    field: 'arrivee',
    check(record, h) {
      const taken = h.others('reservations', record).some((r) => r.chambre === record.chambre && h.overlap(r.arrivee, r.depart, record.arrivee, record.depart));
      return taken ? 'Cette chambre est déjà réservée à ces dates.' : '';
    },
    cases: [
      { record: { chambre: 1, arrivee: '2026-06-20', depart: '2026-06-22' }, others: { reservations: [{ id: 9, chambre: 2, arrivee: '2026-06-20', depart: '2026-06-25' }] }, refused: false },
      { record: { chambre: 1, arrivee: '2026-06-20', depart: '2026-06-22' }, others: { reservations: [{ id: 9, chambre: 1, arrivee: '2026-06-21', depart: '2026-06-25' }] }, refused: true },
    ],
  },
];`,
  computed: `export const computed = [
  {
    key: 'nuits',
    label: 'Nuits',
    type: 'number',
    value(record, h) {
      return h.days(record.arrivee, record.depart);
    },
    cases: [{ record: { arrivee: '2026-06-10', depart: '2026-06-13' }, expected: 3 }],
  },
  {
    key: 'reste_a_payer',
    label: 'Reste à payer',
    type: 'money',
    value(record, h) {
      return (record.prix || 0) - h.sum(h.linked('paiements', 'reservation', record.id), 'montant');
    },
    cases: [{ record: { id: 4, prix: 100 }, others: { paiements: [{ id: 1, reservation: 4, montant: 30 }, { id: 2, reservation: 5, montant: 99 }] }, expected: 70 }],
  },
];`,
  actions: `export const actions = [
  {
    key: 'confirmer',
    label: 'Confirmer',
    when: (record) => record.etat === 'Demandée',
    run(record, h) {
      return { set: { etat: 'Confirmée', confirmee_le: h.today } };
    },
    cases: [{ record: { etat: 'Demandée' }, expected: { etat: 'Confirmée', confirmee_le: '2026-06-15' } }],
  },
  {
    key: 'ajouter_des_places',
    label: 'Ajouter des places',
    ask: { label: 'Combien de places ?', type: 'number', min: 1 },
    when: () => true,
    run(record, h, value) {
      return { set: { places: (record.places || 0) + value } };
    },
    cases: [{ record: { places: 2 }, value: 3, expected: { places: 5 } }],
  },
];`,
  indicators: `export const indicators = [
  {
    label: 'Arrivées cette semaine',
    type: 'number',
    value(h) {
      return h.all('reservations').filter((r) => r.arrivee && r.arrivee >= h.today && r.arrivee <= h.addDays(h.today, 6)).length;
    },
    cases: [{ others: { reservations: [{ arrivee: '2026-06-16' }, { arrivee: '2026-07-20' }] }, expected: 1 }],
  },
];`,
};
const SAYS = () => ({
  rules: tr(
    'Un fichier de règles. « check » rend un message simple si la saisie doit être refusée, sinon \'\'. « field » est le champ où dire l’erreur. Chaque règle a au moins un cas accepté et un cas refusé.',
    "A file of rules. “check” returns a plain message when the entry must be refused, otherwise ''. “field” is the field where the error is said. Each rule has at least one accepted case and one refused case."
  ),
  computed: tr(
    'Un fichier de valeurs calculées. « value » rend une valeur du type demandé, jamais NaN : null si on ne peut pas savoir.',
    'A file of computed values. “value” returns a value of the type asked for, never NaN: null when it cannot be known.'
  ),
  actions: tr(
    'Un fichier d’actions. « when » dit si le bouton est utile pour cette ligne. « run » rend { set: { champ: valeur } } : seulement les champs qui changent. « ask » (facultatif) demande une valeur avant, reçue dans « value ». Un choix est écrit exactement comme dans la liste.',
    'A file of actions. “when” says whether the button is useful for this line. “run” returns { set: { field: value } }: only the fields that change. “ask” (optional) asks for a value first, received in “value”. A choice is written exactly as in the list.'
  ),
  indicators: tr('Un fichier de chiffres pour l’écran d’accueil. « value » reçoit seulement h.', 'A file of figures for the first screen. “value” only receives h.'),
});
const linesOf = (m) =>
  m.parts
    .map((p) =>
      m.kind === 'rules'
        ? `- name: ${JSON.stringify(p.label)} → ${p.how}`
        : m.kind === 'indicators'
          ? `- label: ${JSON.stringify(p.label)}, type: '${p.type}' → ${p.how}`
          : `- key: '${p.key}', label: ${JSON.stringify(p.label)}${p.type ? `, type: '${p.type}'` : ''} → ${p.how}`
    )
    .join('\n');

/** What a model is asked for one file. `before`: what it wrote, and what the tests said of it. */
export function askFor(m, sheet, before = null) {
  const rules = tr(
    `- Un seul bloc \`\`\`js, avec « export const ${m.kind} = [ … ]; » et rien d’autre. Aucun import, aucun accès au réseau, au disque ou à l’écran.
- Dans une ligne, un lien est l’id (un nombre) de l’autre table, une date est un texte 'AAAA-MM-JJ' (elles se comparent avec < et >). Un champ vide vaut null.
- Aides : h.today ; h.all(table) ; h.get(table, id) ; h.linked(table, champ, id) = les lignes de la table dont ce champ lien vaut id ; h.others(table, record) = toutes sauf celle-ci ; h.days(a, b) = jours de a à b ; h.addDays(date, n) ; h.overlap(debut1, fin1, debut2, fin2) ; h.sum(lignes, champ).
- « cases » : de petits exemples vérifiés par un programme. Pour eux, h.today vaut '2026-06-15'. « record » et « others » n’ont que les champs utiles. Calcule le résultat attendu avec soin.
- Seulement les tables et les champs ci-dessus, avec leur nom exact.`,
    `- A single \`\`\`js block, with “export const ${m.kind} = [ … ];” and nothing else. No import, no access to the network, the disk or the screen.
- In a line, a link is the id (a number) of the other table, a date is a text 'YYYY-MM-DD' (they compare with < and >). An empty field is null.
- Helpers: h.today; h.all(table); h.get(table, id); h.linked(table, field, id) = the lines of the table whose link field is id; h.others(table, record) = all but this one; h.days(a, b) = days from a to b; h.addDays(date, n); h.overlap(start1, end1, start2, end2); h.sum(lines, field).
- “cases”: small examples checked by a program. For them, h.today is '2026-06-15'. “record” and “others” only have the useful fields. Work out the expected result with care.
- Only the tables and the fields above, with their exact names.`
  );
  return [
    tr(`Application « ${sheet.name} ». Tables et champs :`, `Application “${sheet.name}”. Tables and fields:`),
    tablesText(sheet),
    `${tr('Écris le fichier', 'Write the file')} ${m.file}. ${SAYS()[m.kind]}`,
    `${m.table ? tr(`À faire, pour la table ${m.table} :`, `To do, for the table ${m.table}:`) : tr('À faire :', 'To do:')}\n${linesOf(m)}`,
    `${tr('Règles :', 'Rules:')}\n${rules}`,
    before
      ? `${tr('Voici ce fichier, et ce que ses tests disent. Corrige seulement ce qui est faux (la fonction, ou le cas s’il est mal calculé), et rends le fichier entier.', 'Here is this file, and what its tests say. Correct only what is wrong (the function, or the case when it is badly worked out), and give the whole file back.')}\n${before.problems.map((p) => `- ${p}`).join('\n')}\n\n\`\`\`js\n${before.code}\n\`\`\``
      : `${tr('Exemple de forme, pour une autre application :', 'Example of the form, for another application:')}\n\`\`\`js\n${EXAMPLES[m.kind]}\n\`\`\``,
  ].join('\n\n');
}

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
  if (!new RegExp(`export const ${m.kind}\\s*=\\s*\\[`).test(code)) out.push(tr(`Il manque « export const ${m.kind} = [ ».`, `“export const ${m.kind} = [” is missing.`));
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
  const en = getServerLang() === 'en';
  const typed = (f) =>
    f.type === 'choice'
      ? f.choices.join(' / ')
      : f.type === 'link'
        ? tr(`numéro de la ligne dans ${f.to}, à partir de 1`, `number of the line in ${f.to}, from 1`)
        : f.type === 'date'
          ? tr('nombre de jours à partir d’aujourd’hui, comme -3, 0 ou 5', 'number of days from today, such as -3, 0 or 5')
          : { long: tr('texte', 'text'), money: tr('nombre', 'number'), number: tr('nombre', 'number'), yesno: 'true / false', time: 'HH:MM', text: tr('texte', 'text') }[f.type];
  return `${tr(
    `Invente des exemples réalistes pour l’application « ${sheet.name} » : 5 lignes par table, des noms ordinaires, jamais une vraie personne ni une vraie marque. Des situations variées, dont une ou deux en retard ou à surveiller. Aucune ligne ne doit casser ces règles : ${sheet.rules.map((r) => r.how).join(' ') || '–'}`,
    `Invent realistic examples for the application “${sheet.name}”: 5 lines for each table, ordinary names, never a real person nor a real brand. Varied situations, one or two of them late or to be watched. No line may break these rules: ${sheet.rules.map((r) => r.how).join(' ') || '–'}`
  )}
${tr('Chaque ligne est une liste, dans cet ordre :', 'Each line is a list, in this order:')}
${sheet.order
  .map((k) => sheet.tables.find((t) => t.key === k))
  .map((t) => `- ${t.key}${en ? ':' : ' :'} ${t.fields.map((f) => `${f.label} (${typed(f)})`).join(', ')}`)
  .join('\n')}
${tr('Réponds seulement en JSON :', 'Answer only in JSON:')} ${JSON.stringify(Object.fromEntries(sheet.order.map((k) => [k, [['…']]])))}`;
};

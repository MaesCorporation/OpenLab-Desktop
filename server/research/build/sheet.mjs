// The construction sheet of a prototype: one goal, three to five screens, one kind of data, what can be done with it. A model
// proposes it, the code checks every field, and the user validates it before anything is built.
import { numbersIn } from '../../projects/studies.mjs';
import { tr } from '../../i18n.mjs';
import { short } from '../common.mjs';
import { figures, fold } from '../text.mjs';
import { citesOf, say } from './json.mjs';

/** What the template of OpenLab can show (template/app.js). */
export const KINDS = () => ({
  home: tr('Accueil', 'Home'),
  list: tr('Liste', 'List'),
  form: tr('Formulaire', 'Form'),
  stats: tr('Chiffres', 'Figures'),
  agenda: tr('Calendrier', 'Calendar'),
  info: tr('Informations', 'Information'),
  contact: tr('Demande', 'Request'),
});
export const ACCENTS = { blue: '#1d4ed8', green: '#166534', violet: '#6d28d9', orange: '#9a3412', teal: '#115e59' };
const SITE = /\bsites?\b|\bboutique|vitrine|\bwebsite|\bshop\b|\bstore\b|page web|web page/i;
const TYPES = [
  ['date', /date|jour|day/],
  ['number', /nombre|number|prix|price|montant|amount|quantit|entier|integer|euro|€/],
  ['yesno', /oui|yes|bool|vrai|true/],
  ['choice', /choix|choice|liste|list|statut|status|cat[ée]gorie|category|select|enum/],
];
const typeOf = (v, choices) => (choices.length > 1 ? 'choice' : TYPES.find(([, re]) => re.test(fold(v)))?.[0] || 'text');
/** A list of states is gone through, a list of categories is not. */
const STAGE = /\b(?:etat|statut|status|state|etape|stage|avancement|progress)/;
const capital = (s) => s.replace(/^\p{Ll}/u, (c) => c.toUpperCase());

/** A sheet without a model: enough to build something that works. */
function plainSheet(question) {
  const site = SITE.test(question);
  return {
    name: tr('Prototype', 'Prototype'),
    goal: short(question, 300),
    who: '',
    site,
    accent: 'blue',
    data: {
      one: tr('élément', 'item'),
      many: tr('éléments', 'items'),
      fields: [
        { key: 'f0', label: tr('Nom', 'Name'), type: 'text' },
        { key: 'f1', label: tr('Date', 'Date'), type: 'date' },
        { key: 'f2', label: tr('État', 'State'), type: 'choice', choices: [tr('À faire', 'To do'), tr('En cours', 'In progress'), tr('Terminé', 'Done')] },
      ],
    },
    screens: [],
    choices: [],
  };
}

/**
 * Whatever comes in, a sheet that can be built comes out.
 * @param {any} raw  the answer of a model, or what the user changed
 * @param {string} question
 * @param {number} last  the number of the last source: a choice never cites another
 */
export function cleanSheet(raw, question, last = 0) {
  const base = plainSheet(question);
  const r = raw && typeof raw === 'object' ? raw : {};
  const seen = new Set();
  const fields = (Array.isArray(r.data?.fields) ? r.data.fields : [])
    .map((f) => {
      const label = capital(say(f?.label ?? f?.name ?? f, 40));
      const choices = [...new Set((Array.isArray(f?.choices) ? f.choices : []).map((c) => say(c, 30)).filter(Boolean))].slice(0, 6);
      return { label, type: typeOf(f?.type, choices), ...(choices.length > 1 ? { choices } : {}) };
    })
    // A choice with nothing to choose from is a text.
    .map((f) => (f.type === 'choice' && !f.choices ? { ...f, type: 'text' } : f))
    .filter((f) => f.label && !seen.has(fold(f.label)) && seen.add(fold(f.label)));
  // The first one is the name of a line: it is always words.
  const named = fields.findIndex((f) => f.type === 'text');
  const ordered =
    fields.length < 2 ? base.data.fields : named < 0 ? [base.data.fields[0], ...fields] : [fields[named], ...fields.filter((_f, i) => i !== named)];
  const data = {
    one: say(r.data?.one, 30).toLowerCase() || base.data.one,
    many: say(r.data?.many, 30).toLowerCase() || base.data.many,
    fields: ordered
      .slice(0, 7)
      .map(({ label, type, choices }, i) => ({
        key: `f${i}`,
        label,
        type,
        ...(choices ? { choices } : {}),
        ...(choices && STAGE.test(fold(label)) ? { step: true } : {}),
      })),
  };
  const site = typeof r.site === 'boolean' ? r.site : base.site;
  const kinds = KINDS();
  const titles = new Set();
  const dated = data.fields.some((f) => f.type === 'date');
  const screen = (x) => {
    let kind = Object.hasOwn(kinds, x?.kind) ? x.kind : /\b(?:ajout|nouveau|cr[ée]er|add|new|saisi)/i.test(x?.title) ? 'form' : 'info';
    if (kind === 'agenda' && !dated) kind = 'list';
    // To write to somebody is not to add a line of data.
    if (kind === 'form' && /^contact/i.test(String(x?.title).trim())) kind = 'contact';
    const title = capital(say(x?.title, 28)) || kinds[kind];
    if (titles.has(fold(title))) return null;
    titles.add(fold(title));
    return { title, kind, why: say(x?.why, 200), cites: citesOf(x?.cites ?? x?.source, last) };
  };
  const screens = (Array.isArray(r.screens) ? r.screens : []).map(screen).filter(Boolean).slice(0, 5);
  // Three at least, and one where the data are seen: else nothing can be tried.
  if (!screens.some((x) => ['list', 'agenda'].includes(x.kind))) {
    if (screens.length > 4) screens.pop();
    const list = screen({ kind: 'list', title: capital(data.many) }) || screen({ kind: 'list', title: tr('Tout voir', 'See all') });
    if (list) screens.push(list);
  }
  for (const kind of ['form', 'home', site ? 'contact' : 'stats', 'info'])
    if (screens.length < 3 && !screens.some((x) => x.kind === kind)) {
      const more = screen({ kind });
      if (more) screens[kind === 'home' ? 'unshift' : 'push'](more);
    }
  return {
    name: say(r.name, 40) || base.name,
    goal: say(r.goal, 300) || base.goal,
    who: say(r.who, 200),
    site,
    accent: Object.hasOwn(ACCENTS, r.accent) ? r.accent : base.accent,
    data,
    screens: screens.map((x, i) => ({ id: `s${i + 1}`, ...x })),
    choices: (Array.isArray(r.choices) ? r.choices : [])
      .map((c) => ({ what: say(c?.what, 160), why: say(c?.why, 240), cites: citesOf(c?.cites ?? c?.source, last) }))
      .filter((c) => c.what)
      .slice(0, 8),
    // No model gave anything: never built without the user.
    ...(raw && typeof raw === 'object' ? {} : { plain: true }),
  };
}

/** What can be done, said from what the template really does. */
export function actionsOf(sheet) {
  const { one, many } = sheet.data;
  const does = {
    home: tr(`voir l’essentiel et aller aux ${many}`, `see the essential and go to the ${many}`),
    list: tr(`chercher, filtrer, trier, ouvrir et retirer (${many})`, `search, filter, sort, open and remove (${many})`),
    form: tr(`ajouter (${one})`, `add (${one})`),
    stats: tr('lire les totaux et leur répartition', 'read the totals and how they are split'),
    agenda: tr('passer d’une semaine à l’autre', 'go from one week to another'),
    info: tr('ouvrir chaque information', 'open each piece of information'),
    contact: tr('écrire une demande, gardée dans la page seulement', 'write a request, kept in the page only'),
  };
  return sheet.screens.map((x) => `${x.title}${tr(' :', ':')} ${does[x.kind]}`);
}

const cited = (cites) => (cites?.length ? ` ${cites.map((n) => `[S${n}]`).join(' ')}` : '');
/** The sheet in the report, with the source of each big choice. */
export function sheetText(sheet, { validated = false } = {}) {
  const kinds = KINDS();
  const types = { text: tr('texte', 'text'), number: tr('nombre', 'number'), date: tr('date', 'date'), yesno: tr('oui ou non', 'yes or no') };
  const cell = (s) => String(s).replace(/\|/g, '/');
  const none = tr('Choix de l’équipe, sans source.', 'Choice of the team, without a source.');
  const reasons = [
    ...sheet.choices,
    ...sheet.screens.filter((x) => x.why).map((x) => ({ what: tr(`Écran « ${x.title} »`, `Screen “${x.title}”`), why: x.why, cites: x.cites })),
  ];
  return [
    `**${tr('But', 'Goal')}${tr(' :', ':')}** ${sheet.goal}`,
    sheet.who && `**${tr('Pour qui', 'For whom')}${tr(' :', ':')}** ${sheet.who}`,
    `**${tr('Écrans', 'Screens')}**\n\n| ${tr('Écran', 'Screen')} | ${tr('Sorte', 'Kind')} | ${tr('Ce qu’on y fait', 'What is done there')} |\n| --- | --- | --- |\n${sheet.screens
      .map(
        (x, i) =>
          `| ${cell(x.title)} | ${kinds[x.kind]} | ${cell(
            actionsOf(sheet)
              [i].slice(x.title.length)
              .replace(/^\s*:\s*/, '')
          )} |`
      )
      .join('\n')}`,
    `**${tr('Données', 'Data')} (${sheet.data.many})**\n\n${sheet.data.fields.map((f) => `- ${f.label}${tr(' :', ':')} ${f.choices ? f.choices.join(', ') : types[f.type]}`).join('\n')}`,
    reasons.length &&
      `**${tr('Les grands choix et leur source', 'The big choices and their source')}**\n\n${reasons
        .map((c) => `- ${c.what}${c.why ? `${tr(' :', ':')} ${c.why.replace(/[\s.]+$/, '')}` : ''}.${cited(c.cites) || ` *${none}*`}`)
        .join('\n')}`,
    validated
      ? tr('Fiche validée par vous avant la construction.', 'Sheet validated by you before the construction.')
      : tr('Fiche pas encore validée.', 'Sheet not validated yet.'),
  ]
    .filter(Boolean)
    .join('\n\n');
}

/** Invented praise, or a figure that nobody gave: a prototype never shows them as true. */
const PRAISE =
  /t[ée]moignage|avis (?:des |de nos )?clients?|clients? satisfaits?|satisfaction garantie|testimonial|customer reviews?|happy (?:customers|clients|users)|[★⭐]|num[ée]ro 1\b|\bleader\b/i;
export const boasts = (s) => PRAISE.test(String(s ?? ''));
/** Words of a screen: kept only when they claim nothing that has no source. */
export const humble = (v, max, known = '') => {
  const t = say(v, max);
  const given = new Set(numbersIn(known));
  return boasts(t) || figures(t).some((n) => !given.has(n)) ? '' : t;
};

const day = (n) => new Date(Date.UTC(new Date().getFullYear(), new Date().getMonth(), new Date().getDate() + n)).toISOString().slice(0, 10);
const dateIn = (v) => {
  const t = String(v ?? '');
  const iso = /\b(\d{4})-(\d\d)-(\d\d)/.exec(t)?.[0] || /\b(\d\d)\/(\d\d)\/(\d{4})\b/.exec(t)?.slice(1).reverse().join('-') || '';
  return iso && !Number.isNaN(Date.parse(iso)) ? iso : '';
};
/** Sample lines of the right kind, whatever the model gave: a cell that cannot be read gets an example of its own. */
export function cleanRecords(raw, data, count = 8) {
  const list = Array.isArray(raw) ? raw : Array.isArray(raw?.records) ? raw.records : Array.isArray(raw?.rows) ? raw.rows : [];
  const value = (f, v, i) => {
    if (f.type === 'number') return numbersIn(String(v ?? ''))[0] ?? (i + 1) * 10;
    if (f.type === 'date') return dateIn(v) || day(i * 2 - 3);
    if (f.type === 'yesno') return v === undefined ? i % 3 === 0 : /^(?:oui|yes|true|vrai|1)$/i.test(String(v).trim());
    if (f.type === 'choice') return f.choices.find((c) => fold(c) === fold(v ?? '')) || f.choices[i % f.choices.length];
    return (
      say(v, 80).replace(/[\w.+-]+@[\w.-]+/g, tr('nom@exemple.fr', 'name@example.com')) || (f.key === 'f0' ? '' : tr(`Exemple ${i + 1}`, `Example ${i + 1}`))
    );
  };
  const pick = (row, f, k) =>
    Array.isArray(row) ? row[k] : (row?.[f.key] ?? row?.[f.label] ?? Object.entries(row || {}).find(([name]) => fold(name) === fold(f.label))?.[1]);
  const out = list
    .filter((row) => row && typeof row === 'object')
    .map((row, i) => Object.fromEntries(data.fields.map((f, k) => [f.key, value(f, pick(row, f, k), i)])))
    .filter((row) => row.f0 && !boasts(row.f0))
    .slice(0, 12);
  for (let i = out.length; i < Math.min(5, count); i++)
    out.push(Object.fromEntries(data.fields.map((f) => [f.key, f.key === 'f0' ? `${capital(data.one)} ${i + 1}` : value(f, undefined, i)])));
  return out;
}

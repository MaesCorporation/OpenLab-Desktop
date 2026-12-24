// The construction sheet of a complete application: its tables and their links, its screens, its rules, what is computed, its
// actions, and who uses it. A model proposes it, the code makes something that can be built out of whatever comes in, and the
// user agrees to it. Every name of the code comes from here, made by `nameFor`: never a word of a model as it is.
import { numbersIn } from '../../../projects/studies.mjs';
import { tr } from '../../../i18n.mjs';
import { short } from '../../common.mjs';
import { fold } from '../../text.mjs';
import { citesOf, provisional, say } from '../json.mjs';
import { ACCENTS } from '../sheet.mjs';

export const MOST = { tables: 5, fields: 10, rules: 5, computed: 5, actions: 5, indicators: 4, out: 6, roles: 3 };
export const TYPES = () => ({
  text: tr('texte', 'text'),
  long: tr('texte long', 'long text'),
  number: tr('nombre', 'number'),
  money: tr('montant en euros', 'amount in euros'),
  date: tr('date', 'date'),
  time: tr('heure', 'time'),
  yesno: tr('oui ou non', 'yes or no'),
  choice: tr('choix', 'choice'),
  link: tr('lien', 'link'),
});
const GUESS = [
  ['long', /long|description|note|comment|remarque/],
  ['money', /money|montant|amount|prix|price|euro|€|tarif|cout|cost/],
  ['time', /^(?:time|heure|hour)/],
  ['date', /date|jour|day/],
  ['number', /nombre|number|quantit|entier|integer|int|float|decimal|numeri/],
  ['yesno', /oui|yes|bool|vrai|true|case/],
  ['choice', /choix|choice|liste|list|statut|status|etat|enum|select/],
  ['link', /lien|link|ref|relation|foreign/],
];
export const VALUE_TYPES = ['text', 'number', 'money', 'date', 'time', 'yesno'];
const list = (v, most = 20) => (Array.isArray(v) ? v : []).slice(0, most);
/** One line of words, where the names of the fields stay as they are written. */
const line = (v, max) => {
  const t = typeof v === 'string' ? v.replace(/<[^>]*>|[`*]+/g, ' ').replace(/\s+/g, ' ').trim() : '';
  return provisional(t) ? '' : short(t, max);
};
const capital = (s) => s.replace(/^\p{Ll}/u, (c) => c.toUpperCase());
const lower = (s) => s.replace(/^\p{Lu}(?=\p{Ll})/u, (c) => c.toLowerCase());

/** Words that would stand for something else in the database, the addresses or the code. */
const TAKEN = new Set(
  'id is_example created_at updated_at value people home new change actions constructor prototype __proto__ all today get linked others days add_days overlap sum rowid oid _rowid_ sqlite then to_json index default class function return delete import export'.split(' ')
);
/** A name the code can use, from any words: letters without accents, digits and _, never empty, never twice. */
export function nameFor(words, taken = new Set(), otherwise = 'champ') {
  let base = fold(String(words ?? ''))
    .replace(/œ/g, 'oe')
    .replace(/æ/g, 'ae')
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 30)
    .replace(/_+$/, '');
  if (!/^[a-z]/.test(base)) base = `${otherwise}${base ? `_${base}` : ''}`;
  if (TAKEN.has(base)) base = `${base}_1`;
  let name = base;
  for (let n = 2; taken.has(name); n++) name = `${base}_${n}`;
  taken.add(name);
  return name;
}

/** Something that works when nothing usable came: said to be so, and never built without the user. */
const plainTables = () => [
  {
    one: tr('élément', 'item'),
    many: tr('éléments', 'items'),
    fields: [
      { label: tr('Nom', 'Name'), type: 'text', required: true },
      { label: 'Date', type: 'date' },
      { label: tr('État', 'State'), type: 'choice', choices: [tr('À faire', 'To do'), tr('En cours', 'In progress'), tr('Terminé', 'Done')] },
      { label: 'Notes', type: 'long' },
    ],
  },
];

/** The table a link leads to, from the words of a model: its key, its name, or a word close to it. */
const targetOf = (words, tables) => {
  const w = fold(String(words ?? '')).replace(/[^a-z0-9]+/g, ' ').trim();
  if (!w) return null;
  const names = (t) => [t.key, t.one, t.many].map((x) => fold(x).replace(/[^a-z0-9]+/g, ' ').trim());
  return tables.find((t) => names(t).includes(w)) || tables.find((t) => names(t).some((n) => n.length > 3 && (n.startsWith(w) || w.startsWith(n)))) || null;
};
/** Do these words name several lines of a table, where one would be linked? */
const listOf = (label, t) => {
  const flat = (x) => ` ${fold(x).replace(/[^a-z0-9]+/g, ' ').trim()} `;
  return fold(t.one) !== fold(t.many) && flat(label).includes(flat(t.many));
};
/** The longest way to say one single idea, in characters. */
const LONG = 170;
const boundOf = (v) => (v === undefined || v === null || v === '' || !Number.isFinite(Number(v)) ? undefined : Number(v));

/** @param {any} given  @param {any[]} before the tables of the version in use: their names never change */
function tablesFrom(given, before) {
  const keys = new Set();
  const usable = list(given)
    .map((t) => ({ raw: t, one: lower(say(t?.one ?? t?.name ?? t?.many, 30)), many: lower(say(t?.name ?? t?.many ?? t?.one, 30)) }))
    .filter((t) => t.one && list(t.raw.fields).length)
    .slice(0, MOST.tables);
  const source = usable.length ? usable : plainTables().map((t) => ({ raw: t, one: t.one, many: t.many }));
  const tables = source.map((t) => {
    const same = before.find((b) => b.key === t.raw.key);
    if (same) keys.add(same.key);
    return { ...t, same, key: same?.key };
  });
  for (const t of tables) t.key ??= nameFor(t.many, keys, 'table');
  const made = tables.map((t) => {
    const seen = new Set();
    const names = new Set((t.same?.fields || []).map((f) => f.key));
    const fields = list(t.raw.fields, 30)
      .map((f) => {
        const label = capital(say(f?.label ?? f?.name ?? f, 40));
        const choices = [...new Set(list(f?.choices ?? f?.options).map((c) => say(c, 40)).filter(Boolean))].slice(0, 10);
        const word = fold(String(f?.type ?? '')).trim();
        let type = Object.hasOwn(TYPES(), word) ? word : GUESS.find(([, re]) => re.test(word))?.[0] || (choices.length > 1 ? 'choice' : 'text');
        let to = null;
        if (type === 'link' || (type === 'text' && f?.to)) {
          to = targetOf(f?.to ?? f?.table, tables) || targetOf(label, tables);
          type = to ? 'link' : 'text';
        }
        if (type === 'choice' && choices.length < 2) type = 'text';
        const [min, max] = [boundOf(f?.min), boundOf(f?.max)];
        const bounded = ['number', 'money'].includes(type) && !(min !== undefined && max !== undefined && min >= max);
        return {
          was: f?.key,
          label,
          type,
          ...(f?.required === true && type !== 'yesno' ? { required: true } : {}),
          ...(type === 'choice' ? { choices } : {}),
          ...(to ? { to: to.key } : {}),
          ...(bounded && min !== undefined ? { min } : {}),
          ...(bounded && max !== undefined ? { max } : {}),
        };
      })
      .filter((f) => f.label && !seen.has(fold(f.label)) && seen.add(fold(f.label)))
      // “The bookings” of a room are not something to fill in: they are read from the other side.
      .filter((f) => !f.to || !listOf(f.label, tables.find((x) => x.key === f.to)))
      // The number that the database gives to each record is not something to fill in.
      .filter((f) => !(/^(?:id|identifiant|identifier|n°|numero)$/.test(fold(f.label)) && ['number', 'text'].includes(f.type)))
      .slice(0, MOST.fields)
      .map(({ was, ...f }) => {
        // Kept when it is still the same kind of value: what was written there is still read. Otherwise it is another field.
        const same = t.same?.fields.find((x) => x.key === was && x.type === f.type && x.to === f.to);
        return { key: same?.key || nameFor(f.label, names), ...f };
      });
    if (!fields.length) fields.push({ key: nameFor(tr('Nom', 'Name'), names), label: tr('Nom', 'Name'), type: 'text', required: true });
    // What a line is called: its first words, its own or those of what it is about.
    const title = fields.find((f) => ['text', 'link'].includes(f.type)) || fields[0];
    title.required = true;
    if (title.type === 'yesno') delete title.required;
    return { key: t.key, one: t.one, many: t.many, title: title.key, fields };
  });
  // Two tables that lead to each other say the same link twice. The one that names what it leads to is kept: the other side is
  // a list (« history »), that the application shows by itself.
  const names = (f, t) => fold(f.label).includes(fold(t.one));
  for (const a of made)
    for (const f of a.fields.filter((x) => x.type === 'link' && x.to !== a.key)) {
      const b = made.find((t) => t.key === f.to);
      const back = b.fields.find((x) => x.to === a.key);
      if (back && !names(f, b) && names(back, a) && a.fields.length > 1 && a.title !== f.key) a.fields = a.fields.filter((x) => x !== f);
    }
  return made;
}
/** Those that others lead to come first. A circle of links is opened: one of them is no longer required. */
export function orderOf(tables) {
  const out = [];
  while (out.length < tables.length) {
    const left = tables.filter((t) => !out.includes(t.key));
    const ready = left.find((t) => t.fields.every((f) => f.type !== 'link' || f.to === t.key || out.includes(f.to)));
    out.push((ready || left[0]).key);
  }
  for (const t of tables)
    for (const f of t.fields) if (f.type === 'link' && out.indexOf(f.to) >= out.indexOf(t.key)) delete f.required;
  return out;
}

const roleKind = (r) => {
  const w = fold(String(r?.can ?? r?.rights ?? ''));
  if (/^(?:all|tout|admin|gerer|manage)/.test(w)) return 'all';
  return /^(?:read|voir|lire|lecture|see|view)/.test(w) && !/modif|change|write|ecri/.test(w) ? 'read' : 'write';
};
function rolesFrom(given) {
  const names = new Set();
  const seen = new Set();
  const roles = list(given)
    .map((r) => ({ label: capital(say(r?.name ?? r?.label ?? r, 30)), can: roleKind(r) }))
    .filter((r) => r.label && !seen.has(fold(r.label)) && seen.add(fold(r.label)))
    // One role of each kind: two with the same rights are one role.
    .filter((r, i, all) => all.findIndex((x) => x.can === r.can) === i)
    .slice(0, MOST.roles);
  if (!roles.length) return [];
  if (!roles.some((r) => r.can === 'all')) roles.unshift({ label: tr('Responsable', 'Manager'), can: 'all' });
  // One role alone says nothing that no account at all would not say.
  if (roles.length < 2) return [];
  return ['all', 'write', 'read'].flatMap((can) => roles.filter((r) => r.can === can)).map((r) => ({ key: nameFor(r.label, names, 'role'), ...r }));
}

function screensFrom(given, tables) {
  const names = new Set(tables.map((t) => t.key));
  const asked = list(given).map((x) => ({ title: capital(say(x?.title, 28)), kind: fold(String(x?.kind ?? '')), table: targetOf(x?.table, tables) || targetOf(x?.title, tables) }));
  const titles = new Set();
  const once = (title, otherwise) => {
    const t = title && !titles.has(fold(title)) ? title : otherwise;
    titles.add(fold(t));
    return t;
  };
  const home = asked.find((x) => x.kind === 'home');
  const out = [{ key: nameFor(tr('accueil', 'start'), names), title: once(home?.title, tr('Accueil', 'Home')), kind: 'home' }];
  const dated = tables.filter((t) => t.fields.some((f) => f.type === 'date'));
  const agenda = asked.find((x) => ['agenda', 'calendar', 'calendrier', 'planning'].includes(x.kind));
  // A calendar is there when it was asked for and when something has a date.
  const on = agenda && (dated.find((t) => t === agenda.table) || dated.toSorted((a, b) => b.fields.filter((f) => f.type === 'link').length - a.fields.filter((f) => f.type === 'link').length)[0]);
  if (on) {
    const day = on.fields.find((f) => f.type === 'date').key;
    const time = on.fields.find((f) => f.type === 'time')?.key;
    out.push({ key: nameFor('agenda', names), title: once(agenda.title, tr('Agenda', 'Calendar')), kind: 'agenda', table: on.key, day, ...(time ? { time } : {}) });
  }
  // Every table has its list: nothing is kept that cannot be seen.
  const lists = asked.filter((x) => x.kind === 'list' && x.table).map((x) => x.table);
  for (const t of new Set([...lists, ...tables]))
    out.push({ key: t.key, title: once(asked.find((x) => x.kind === 'list' && x.table === t)?.title, capital(t.many)), kind: 'list', table: t.key });
  return out;
}

/** The fields that a sentence names. */
const fieldsIn = (how, tables) => {
  const words = new Set(fold(how).match(/[a-z0-9_]+/g) || []);
  return [...new Set(tables.flatMap((t) => t.fields.map((f) => f.key)))].filter((k) => words.has(k));
};
/**
 * Where a rule, a value or an action can really be worked out: the table it was given, or the one that holds its fields, its own
 * and those of what it is linked to. null: a field is nowhere, or too far; it could only be invented.
 */
function placed(on, uses, tables, alone = false) {
  const key = (u) => {
    const last = String(u).trim().split('.').at(-1);
    return tables.some((t) => t.key === last || t.fields.some((f) => f.key === last)) ? last : nameFor(last, new Set(), '_');
  };
  const wanted = uses.filter((u) => typeof u === 'string' && !/^(?:id|today|now|h\.\w+)$/.test(u.trim())).map(key);
  const own = (t) => [t.key, ...t.fields.map((f) => f.key)];
  const up = (t) => [...own(t), ...t.fields.filter((f) => f.to).flatMap((f) => own(tables.find((x) => x.key === f.to)))];
  const around = (t) => [...up(t), ...tables.filter((x) => x.fields.some((f) => f.to === t.key)).flatMap(own)];
  const holds = (names) => wanted.every((w) => names.includes(w));
  // An action only writes in its own line.
  if (alone) return [on, ...tables].find((t) => holds(own(t))) || null;
  if (!on) return holds(tables.flatMap(own)) ? {} : null;
  return [on, ...tables].find((t) => holds(up(t))) || (holds(around(on)) ? on : null);
}

/** What the business adds: for each line, the table it speaks of, its name and what it must do, in words. */
function partsFrom(given, tables, most, { typed = false, table = true, alone = false, proposed = false } = {}) {
  const seen = new Set();
  return list(given)
    .map((x) => {
      const on = table && (targetOf(x?.table, tables) || (tables.length === 1 ? tables[0] : null));
      const word = fold(String(x?.type ?? ''));
      const type = VALUE_TYPES.includes(word) ? word : GUESS.find(([k, re]) => VALUE_TYPES.includes(k) && re.test(word))?.[0] || 'text';
      const how = line(x?.how ?? x?.text ?? x?.rule, 300);
      // What a model needs three sentences to say, it does not manage to write. What the user wrote is always kept.
      if (proposed && how.length > LONG) return null;
      const uses = list(x?.uses);
      // A model that names no field is still read: its sentence says which table it speaks of.
      const place = placed(on, uses.length || !proposed ? uses : fieldsIn(how, tables), tables, alone) || (uses.length ? null : on);
      if (!place) return null;
      return { ...(on ? { table: place.key } : {}), label: capital(say(x?.label ?? x?.name, 70) || short(how, 60)), how, ...(typed ? { type } : {}) };
    })
    .filter((x) => x?.label && x.how && (!table || x.table) && !seen.has(fold(`${x.table}${x.label}`)) && seen.add(fold(`${x.table}${x.label}`)))
    .slice(0, most);
}
/** To add a line is what the form does already: a button cannot do it on another line. */
const ADDS = /\b(?:ajout\w*|cr[ée]+\w*|enregistr\w*|add\w*|creat\w*|record\w*)\s+(?:une?|a|an|the|la)?\s*(?:nouvelle\s+|new\s+)?(?:ligne|line|entr[ée]e de|row|entry)\b/i;
/** The names the code gives to what is computed and to the actions: never the one of a field of the same table. */
function keyed(parts, tables, kind) {
  const said = (x) => tables.find((t) => t.key === x.table).fields.some((f) => fold(f.label) === fold(x.label));
  const taken = new Map(tables.map((t) => [t.key, new Set(t.fields.map((f) => f.key))]));
  // What is already written in a field is not computed beside it, under the same name.
  return parts.filter((x) => kind !== 'valeur' || !said(x)).map((x) => ({ key: nameFor(x.label, taken.get(x.table), kind), ...x }));
}

/**
 * Whatever comes in, a sheet that can be built comes out.
 * @param {any} raw  the answer of a model, or what the user changed
 * @param {string} question
 * @param {number} last  the number of the last source
 * @param {any} [before] the sheet of the version in use
 * @param {{proposed?:boolean}} [o] `proposed`: by a model, and not by the user, whose words stay where they put them
 */
export function cleanAppSheet(raw, question, last = 0, before = null, { proposed = false } = {}) {
  const r = raw && typeof raw === 'object' ? raw : {};
  const tables = tablesFrom(r.tables, before?.tables || []);
  const order = orderOf(tables);
  const words = (l) => JSON.stringify(l.map((t) => [t.many, t.fields.map((f) => f.label)]));
  // Agreed to as it was, a sheet that says nothing of the subject still says nothing of it.
  const usable = list(r.tables).some((t) => list(t?.fields).length) && !(before?.plain && words(before.tables) === words(tables));
  const links = (t) => t.fields.filter((f) => f.type === 'link').length;
  return {
    form: 'application',
    name: say(r.name, 40) || tr('Mon application', 'My application'),
    goal: say(r.goal, 300) || short(question, 300),
    who: say(r.who, 200),
    accent: Object.hasOwn(ACCENTS, r.accent) ? r.accent : 'blue',
    tables,
    order,
    main: tables.toSorted((a, b) => links(b) - links(a))[0].key,
    screens: screensFrom(r.screens, tables),
    roles: rolesFrom(r.roles),
    rules: partsFrom(r.rules, tables, MOST.rules, { proposed }),
    computed: keyed(partsFrom(r.computed, tables, MOST.computed, { typed: true, proposed }), tables, 'valeur'),
    actions: keyed(partsFrom(r.actions, tables, MOST.actions, { alone: true, proposed }).filter((x) => !ADDS.test(x.how)), tables, 'action'),
    indicators: partsFrom(r.indicators, tables, MOST.indicators, { typed: true, table: false }),
    out: list(r.out)
      .map((x) => say(x, 160))
      .filter(Boolean)
      .slice(0, MOST.out),
    choices: list(r.choices)
      .map((c) => ({ what: say(c?.what, 160), why: say(c?.why, 240), cites: citesOf(c?.cites ?? c?.source, last) }))
      .filter((c) => c.what)
      .slice(0, 6),
    // Nothing usable came: OpenLab never builds it by itself.
    ...(usable ? {} : { plain: true }),
  };
}

const typeText = (f, tables) =>
  f.type === 'choice' ? f.choices.join(', ') : f.type === 'link' ? tr(`lien vers « ${tables.find((t) => t.key === f.to).many} »`, `link to “${tables.find((t) => t.key === f.to).many}”`) : TYPES()[f.type];
/** The tables as a model reads them: the exact names, and what each field holds. */
export const tablesText = (sheet) =>
  sheet.tables
    .map(
      (t) =>
        `${t.key} (${t.one}): ${t.fields
          .map((f) => `${f.key} [${f.type === 'choice' ? f.choices.map((c) => JSON.stringify(c)).join(' | ') : f.type === 'link' ? `id ${tr('de', 'of')} ${f.to}` : { long: 'text', money: 'number', yesno: 'true | false', date: '"YYYY-MM-DD"', time: '"HH:MM"' }[f.type] || f.type}]`)
          .join(', ')}`
    )
    .join('\n');

/** For a person: the names of the code become the words of the fields. */
export const inWords = (how, tables) => {
  const names = new Map(tables.flatMap((t) => [...t.fields.map((f) => [f.key, lower(f.label)]), [t.key, t.many]]).filter(([k]) => k.includes('_')));
  return how.replace(/[a-z][a-z0-9]*(?:_[a-z0-9]+)+/g, (k) => (names.has(k) ? `« ${names.get(k)} »` : k));
};

/** The sheet in the report. */
export function appSheetText(sheet, { validated = false, auto = false } = {}) {
  const c = tr(' :', ':');
  const cell = (s) => String(s).replace(/\|/g, '/');
  const bullets = (title, lines) => lines.length > 0 && `**${title}**\n\n${lines.map((l) => `- ${l}`).join('\n')}`;
  const nameOf = (key) => sheet.tables.find((t) => t.key === key)?.many;
  const kinds = { home: tr('Accueil', 'Home'), list: tr('Liste, fiche et formulaire', 'List, record and form'), agenda: tr('Calendrier', 'Calendar') };
  const can = { all: tr('tout faire', 'everything'), write: tr('voir et modifier', 'see and change'), read: tr('voir seulement', 'see only') };
  const part = (x) => `${x.label}${x.table ? ` (${nameOf(x.table)})` : ''}${c} ${inWords(x.how, sheet.tables)}`;
  const cited = (cites) => (cites.length ? ` ${cites.map((n) => `[S${n}]`).join(' ')}` : ` *${tr('Choix de l’équipe, sans source.', 'Choice of the team, without a source.')}*`);
  return [
    `**${tr('But', 'Goal')}${c}** ${sheet.goal}`,
    sheet.who && `**${tr('Pour qui', 'For whom')}${c}** ${sheet.who}`,
    `**${tr('Écrans', 'Screens')}**\n\n| ${tr('Écran', 'Screen')} | ${tr('Sorte', 'Kind')} |\n| --- | --- |\n${sheet.screens.map((x) => `| ${cell(x.title)} | ${kinds[x.kind]} |`).join('\n')}`,
    ...sheet.tables.map((t) => bullets(`${tr('Données', 'Data')}${c} ${t.many}`, t.fields.map((f) => `${f.label}${c} ${typeText(f, sheet.tables)}${f.required ? `, ${tr('obligatoire', 'required')}` : ''}`))),
    bullets(tr('Règles', 'Rules'), sheet.rules.map(part)),
    bullets(tr('Calculé tout seul', 'Computed by itself'), sheet.computed.map(part)),
    bullets(tr('Actions', 'Actions'), sheet.actions.map(part)),
    bullets(tr('Chiffres de l’accueil', 'Figures of the first screen'), sheet.indicators.map(part)),
    bullets(tr('Comptes et rôles', 'Accounts and roles'), sheet.roles.map((r) => `${r.label}${c} ${can[r.can]}`)),
    bullets(tr('Hors périmètre', 'Out of scope'), sheet.out),
    bullets(tr('Les grands choix et leur source', 'The big choices and their source'), sheet.choices.map((x) => `${x.what}${x.why ? `${c} ${x.why.replace(/[\s.]+$/, '')}` : ''}.${cited(x.cites)}`)),
    validated
      ? auto
        ? tr('Construite sans attendre d’accord : liberté totale choisie pour cette étude.', 'Built without waiting for an agreement: total freedom was chosen for this study.')
        : tr('Fiche validée par vous avant la construction.', 'Sheet validated by you before the construction.')
      : tr('Fiche pas encore validée.', 'Sheet not validated yet.'),
  ]
    .filter(Boolean)
    .join('\n\n');
}

// --- Asking for it ------------------------------------------------------------------------------------------------

/** A whole example, of another trade: a small model follows it far better than a form to fill. */
const SHAPE = () => ({
  name: tr('Chambres du gîte', 'Rooms of the inn'),
  goal: tr('Savoir quelle chambre est libre, et qui arrive.', 'Know which room is free, and who arrives.'),
  who: tr('la personne qui tient le gîte', 'the person who runs the inn'),
  accent: 'teal',
  tables: [
    {
      name: tr('chambres', 'rooms'),
      one: tr('chambre', 'room'),
      fields: [
        { label: tr('Nom', 'Name'), type: 'text', required: true },
        { label: tr('Lits', 'Beds'), type: 'number', min: 1 },
        { label: tr('Prix de la nuit', 'Price of a night'), type: 'money' },
      ],
    },
    {
      name: tr('réservations', 'bookings'),
      one: tr('réservation', 'booking'),
      fields: [
        { label: tr('Chambre', 'Room'), type: 'link', to: tr('chambres', 'rooms'), required: true },
        { label: tr('Voyageur', 'Guest'), type: 'text', required: true },
        { label: tr('Arrivée', 'Arrival'), type: 'date', required: true },
        { label: tr('Départ', 'Departure'), type: 'date', required: true },
        { label: tr('État', 'State'), type: 'choice', choices: [tr('Demandée', 'Asked'), tr('Confirmée', 'Confirmed'), tr('Partie', 'Left')] },
      ],
    },
  ],
  screens: [
    { title: tr('Accueil', 'Home'), kind: 'home' },
    { title: tr('Calendrier', 'Calendar'), kind: 'agenda', table: tr('réservations', 'bookings') },
  ],
  roles: [],
  out: [tr('Payer en ligne', 'Pay online')],
  choices: [{ what: tr('Un calendrier', 'A calendar'), why: tr('On cherche d’abord une date.', 'A date is looked for first.'), cites: [1] }],
});
const BUSINESS = () => ({
  rules: [{ table: 'reservations', label: tr('Une chambre, une réservation à la fois', 'A room, one booking at a time'), uses: ['chambre', 'arrivee', 'depart'], how: tr('refuser si une autre ligne de reservations a la même chambre et une période arrivee-depart qui se croise', 'refuse when another line of reservations has the same chambre and a period arrivee-depart that crosses') }],
  computed: [{ table: 'reservations', label: tr('Nuits', 'Nights'), type: 'number', uses: ['arrivee', 'depart'], how: tr('jours de arrivee à depart', 'days from arrivee to depart') }],
  actions: [{ table: 'reservations', label: tr('Confirmer', 'Confirm'), uses: ['etat'], how: tr('possible si etat vaut Demandée ; etat devient Confirmée', 'possible when etat is Demandée; etat becomes Confirmée') }],
  indicators: [{ label: tr('Arrivées aujourd’hui', 'Arrivals today'), type: 'number', uses: ['arrivee'], how: tr('nombre de reservations dont arrivee est aujourd’hui', 'number of reservations whose arrivee is today') }],
});

/** Two short requests: the data and the screens, then what the business does with them, once their exact names are known. */
export async function askAppSheet(ctx) {
  const last = ctx.sources().at(-1)?.n || 0;
  const wish = [ctx.answer('who') && tr(`Pour : ${ctx.answer('who')}.`, `For: ${ctx.answer('who')}.`), ctx.answer('must') && tr(`Indispensable : ${ctx.answer('must')}.`, `Must have: ${ctx.answer('must')}.`)].filter(Boolean).join(' ');
  const raw = await ctx.json(
    `${wish}\n${tr(
      `Écris la fiche de construction d’une vraie application, complète mais simple, qui garde ses données sur un ordinateur. Elle doit coller au métier décrit dans le sujet : ses mots, ses objets, ses états.
- « tables » : 2 ou 3 sortes de choses à garder (4 au plus), chacune avec 3 à 7 champs utiles. « name » est le nom de ces choses au pluriel, « one » le même nom au singulier. Une chose réelle par table (par exemple les objets, les personnes, puis ce qui les relie).
- Un lien va de la ligne qui dépend vers celle dont elle dépend : une réservation a un lien vers sa chambre. La chambre n’a pas de champ « réservations » : l’application les montre toute seule.
- Types de champ : "text", "long", "number", "money", "date", "time", "yesno", "choice" (avec "choices", par exemple les états par lesquels on passe), "link" (vers une autre table, avec "to" = son « name »). "min" et "max" possibles pour un nombre. Ce qui dure a deux champs, son début et sa fin. Pas de photo, de fichier, de carte ni de signature : seulement ces types.
- « screens » : un "home", un "list" par table, et un "agenda" si les dates comptent.
- « roles » : [] pour une personne seule ou une équipe où tout le monde a les mêmes droits. Sinon 2 ou 3 rôles : {"name":"…","can":"all|write|read"}.
- « out » : 2 à 4 choses que cette application ne fera pas.
- « cites » : les numéros des sources du dossier qui justifient le choix ; [] s’il n’y en a pas.
Réponds seulement en JSON. Exemple complet, pour un tout autre métier :`,
      `Write the construction sheet of a real application, complete but simple, that keeps its data on one computer. It must fit the trade described in the subject: its words, its objects, its states.
- “tables”: 2 or 3 kinds of things to keep (4 at most), each with 3 to 7 useful fields. “name” is the plural name of these things, “one” the same name in the singular. One real thing per table (for example the objects, the people, then what links them).
- A link goes from the line that depends to the one it depends on: a booking has a link to its room. The room has no field “bookings”: the application shows them by itself.
- Types of field: "text", "long", "number", "money", "date", "time", "yesno", "choice" (with "choices", for example the states gone through), "link" (to another table, with "to" = its “name”). "min" and "max" are possible for a number. What lasts has two fields, its start and its end. No photo, file, map nor signature: these types only.
- “screens”: one "home", one "list" per table, and an "agenda" if dates matter.
- “roles”: [] for one person or a team where everyone has the same rights. Otherwise 2 or 3 roles: {"name":"…","can":"all|write|read"}.
- “out”: 2 to 4 things this application will not do.
- “cites”: the numbers of the sources of the file that support the choice; [] if there is none.
Answer only in JSON. A whole example, for quite another trade:`
    )}\n${JSON.stringify(SHAPE())}`.trim(),
    (v) => (list(v?.tables).some((t) => list(t?.fields).length) ? v : null),
    { about: ctx.study.question, maxTokens: 3500, cite: false }
  );
  const first = cleanAppSheet(raw, ctx.study.question, last);
  if (first.plain) return first;
  const more = await ctx.json(
    tr(
      `Voici l’application « ${first.name} ». But : ${first.goal}
Ses tables et leurs champs :
${tablesText(first)}

Dis ce qui la rend vraiment utile à ce métier, avec ces tables et ces champs seulement :
- « rules » : 1 à 3 règles qui empêchent une vraie erreur du métier (deux fois la même chose en même temps, une date avant une autre, plus que ce qu’il y a), avec des champs qui existent. Pas « champ obligatoire ».
- « computed » : 1 à 3 valeurs que l’application calcule seule pour une ligne d’une table (un retard en jours, un reste, un total, une disponibilité). type : "number", "money", "text", "date" ou "yesno".
- « actions » : 1 à 3 boutons qui font avancer une ligne en un clic (changer son état et mettre la date du jour, ajouter une quantité). Une action ne change que sa propre ligne. Le nom commence par un verbe.
- « indicators » : 2 ou 3 chiffres de l’écran d’accueil, qui disent quoi faire aujourd’hui. Pas seulement « nombre de … ».
« uses » : les champs qui servent, avec leur nom exact pris ci-dessus. S’il manque un champ pour le faire, propose autre chose. « how » dit comment en une phrase de 20 mots au plus, avec une seule condition, avec ces champs et les mots exacts des choix ; un seuil est un nombre écrit là. « label » : 2 à 6 mots, comme sur un bouton ou un titre. Rien qui demande Internet, un e-mail, un fichier ou un paiement.
Réponds seulement en JSON. Exemple de forme, pour une autre application :`,
      `Here is the application “${first.name}”. Goal: ${first.goal}
Its tables and their fields:
${tablesText(first)}

Say what makes it really useful for this trade, with these tables and these fields only:
- “rules”: 1 to 3 rules that prevent a real mistake of the trade (the same thing twice at the same time, a date before another, more than there is), with fields that exist. Not “required field”.
- “computed”: 1 to 3 values the application works out by itself for a line of a table (days late, what is left, a total, an availability). type: "number", "money", "text", "date" or "yesno".
- “actions”: 1 to 3 buttons that move a line forward in one click (change its state and put today's date, add a quantity). An action only changes its own line. The name begins with a verb.
- “indicators”: 2 or 3 figures of the first screen, that say what to do today. Not only “number of …”.
“uses”: the fields that serve, with their exact names taken above. When a field is missing to do it, propose something else. “how” says how in one sentence of 20 words at most, with a single condition, with these fields and the exact words of the choices; a threshold is a number written there. “label”: 2 to 6 words, as on a button or a title. Nothing that needs the Internet, an e-mail, a file or a payment.
Answer only in JSON. Example of the form, for another application:`
    ) + `\n${JSON.stringify(BUSINESS())}`,
    (v) => (['rules', 'computed', 'actions', 'indicators'].some((k) => list(v?.[k]).length) ? v : null),
    { sources: false, notes: false, figures: false, maxTokens: 2500, cite: false }
  );
  return cleanAppSheet({ ...raw, tables: first.tables, screens: first.screens, roles: raw.roles, ...more }, ctx.study.question, last, first, { proposed: true });
}

// --- Invented lines ------------------------------------------------------------------------------------------------

/** The examples, whatever a model gave: a cell that cannot be used gets one that can. A date is a number of days from today. */
export function cleanExamples(raw, sheet, count = 6) {
  const out = {};
  for (const key of sheet.order) {
    const t = sheet.tables.find((x) => x.key === key);
    const given = list(raw?.[key], 12).filter((x) => x && typeof x === 'object');
    const dates = t.fields.filter((f) => f.type === 'date');
    const rows = Array.from({ length: Math.max(4, Math.min(count, given.length || 4)) }, (_, i) => {
      const row = given[i];
      const v = (f, k) => (Array.isArray(row) ? row[k] : (row?.[f.key] ?? row?.[f.label]));
      return Object.fromEntries(
        t.fields.map((f, k) => {
          const x = v(f, k);
          if (f.type === 'choice') return [f.key, f.choices.find((c) => fold(c) === fold(String(x ?? ''))) || f.choices[i % f.choices.length]];
          if (f.type === 'yesno') return [f.key, /^(?:oui|yes|true|vrai|1)$/i.test(String(x ?? '').trim())];
          if (f.type === 'link') {
            const there = out[f.to]?.length || 0;
            const n = Number(numbersIn(String(x ?? ''))[0]);
            return [f.key, there ? (Number.isInteger(n) && n >= 1 && n <= there ? n - 1 : i % there) : null];
          }
          if (f.type === 'date') {
            const n = /^[+-]?\d{1,4}$/.test(String(x ?? '').trim()) ? Number(x) : null;
            // Not given: the second date of a line comes after the first one.
            if (n === null && !f.required && row) return [f.key, null];
            return [f.key, n === null || Math.abs(n) > 1000 ? i * 3 - 4 + dates.indexOf(f) * 5 : n];
          }
          if (f.type === 'time') return [f.key, /^([01]\d|2[0-3]):[0-5]\d$/.test(String(x ?? '')) ? x : `${String(8 + ((i * 2) % 10)).padStart(2, '0')}:00`];
          if (['number', 'money'].includes(f.type)) {
            const n = numbersIn(String(x ?? ''))[0];
            const wanted = n === undefined ? (i + 1) * (f.type === 'money' ? 15 : 2) : Number(n);
            return [f.key, Math.min(f.max ?? Infinity, Math.max(f.min ?? -Infinity, wanted))];
          }
          const words = say(x, f.type === 'long' ? 300 : 80).replace(/[\w.+-]+@[\w.-]+/g, tr('nom@exemple.fr', 'name@example.com'));
          return [f.key, words || (f.key === t.title ? `${capital(t.one)} ${i + 1}` : f.required ? tr(`Exemple ${i + 1}`, `Example ${i + 1}`) : null)];
        })
      );
    });
    out[key] = rows;
  }
  return out;
}

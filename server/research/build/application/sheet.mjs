// The construction sheet of a complete application: its tables and their links, its screens, its rules, what is computed, its
// actions, and who uses it. A model proposes it, the code makes something that can be built out of whatever comes in, and the
// user agrees to it. Every name of the code comes from here, made by `nameFor`: never a word of a model as it is.
import { numbersIn } from '../../../projects/studies.mjs';
import { tr } from '../../../i18n.mjs';
import { short } from '../../common.mjs';
import { fold } from '../../text.mjs';
import { citesOf, provisional, say } from '../json.mjs';
import { ACCENTS } from '../sheet.mjs';
import { askForm } from './modules.mjs';
import { caseWords, casesOf, clashesOf, cleanCase, dated, DAY, enough, NOW } from './cases.mjs';
import { cleanForm, flat, namesOf, wordsOf } from './forms.mjs';
import { doubts, remarksOf } from '../../readers.mjs';
import { changesOf, mendSheet, TURNS, wished } from './mend.mjs';
import { askReal, realOf, realText } from './real.mjs';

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
  if (alone) return on || wanted.length ? [on, ...tables].find((t) => t && holds(own(t))) || null : null;
  if (!on) return holds(tables.flatMap(own)) ? {} : null;
  return [on, ...tables].find((t) => holds(up(t))) || (holds(around(on)) ? on : null);
}

const NOTHING = () => tr('elle demande un champ qui n’existe pas, ou qui est trop loin', 'it needs a field that does not exist, or that is too far');
/**
 * What the business adds: for each line, the table it speaks of, its name, what it must do in words, and its strict form when it
 * has one. What cannot be built is never lost in silence: it goes to `refused`, with the reason.
 */
function partsFrom(kind, given, tables, most, { names, refused, typed = false, table = true, alone = false, proposed = false }) {
  const seen = new Set();
  const no = (x, why) => {
    const label = capital(say(x?.label ?? x?.name, 70) || short(line(x?.how, 300), 60));
    if (label) refused.push({ kind, label, how: line(x?.how, 300), why, ...(proposed ? {} : { yours: true }) });
    return null;
  };
  const parts = list(given)
    .map((x) => {
      const on = table && (targetOf(x?.table, tables) || (tables.length === 1 ? tables[0] : null));
      const word = fold(String(x?.type ?? ''));
      const type = VALUE_TYPES.includes(word) ? word : GUESS.find(([k, re]) => VALUE_TYPES.includes(k) && re.test(word))?.[0] || 'text';
      const how = line(x?.how ?? x?.text ?? x?.rule, 300);
      const label = capital(say(x?.label ?? x?.name, 70) || short(how, 60));
      const own = namesOf(tables, names.computed.filter((c) => fold(c.label) !== fold(label)));
      const asked = x?.form && typeof x.form === 'object' ? x.form : x;
      // The form of a line is kept as long as its words are still the ones it was read with.
      let why = '';
      for (const t of asked?.kind ? (proposed && on ? [on, ...tables.filter((y) => y !== on)] : [on || null]) : []) {
        const r = cleanForm(kind, asked, t, own);
        if (!r.form) {
          why ||= r.gone ? r.why : '';
          continue;
        }
        const words = wordsOf(r.form, t, own);
        if (!proposed && flat(how) !== flat(words)) break;
        const part = { ...(t && table ? { table: t.key } : {}), label, how: words, ...(typed ? { type: resultOf(r.form, type) } : {}), form: r.form, ...(r.beside ? { beside: r.beside } : {}) };
        const cases = casesOf(kind, part, own);
        if (!cases) break;
        const was = say(x?.was, 300);
        return { ...part, ...(was ? { was } : {}), says: [...(was ? [yours(was)] : []), ...cases.slice(0, 6).map((c) => caseWords(kind, part, own, c))] };
      }
      if (why && proposed) return no(x, why);
      if (!label || !how) return null;
      // What a model needs three sentences to say, it does not manage to write. What the user wrote is always kept.
      if (proposed && how.length > LONG) return no(x, tr('elle dit trop de choses à la fois', 'it says too many things at once'));
      if (kind === 'actions' && ADDS.test(how)) return no(x, tr('ajouter une ligne se fait avec le formulaire, pas avec un bouton', 'a line is added with the form, not with a button'));
      const uses = list(x?.uses);
      // A model that names no field is still read: its sentence says which table it speaks of.
      const place = placed(on, uses.length || !proposed ? uses : fieldsIn(how, tables), tables, alone) || (uses.length ? null : on);
      if (!place || (table && !place.key)) return no(x, NOTHING());
      const part = { ...(table && place.key ? { table: place.key } : {}), label, how, ...(typed ? { type } : {}) };
      // Agreed examples stay with the words they were made for.
      const list2 = x?.judges?.how === how ? list(x.judges.list).map((c) => cleanCase(kind, part, own, c)).filter(Boolean) : [];
      if (enough(kind, list2)) return { ...part, judges: { how, list: list2 }, says: list2.map((c) => caseWords(kind, part, own, c)) };
      // Read again already, without any sure example: it is said there, and not asked for ever.
      return x?.asked === how ? { ...part, asked: how, says: [tr('aucun exemple sûr n’a été trouvé : dites cette phrase autrement, ou relisez ce point en premier dans l’application', 'no sure example was found: say this sentence otherwise, or check this point first in the application')] } : part;
    })
    .filter((x) => x && !seen.has(fold(`${x.table}${x.label}`)) && seen.add(fold(`${x.table}${x.label}`)));
  for (const x of parts.slice(most)) no(x, tr(`pas plus de ${most} à la fois`, `no more than ${most} at once`));
  return parts.slice(0, most);
}
const yours = (was) => tr(`votre phrase : ${was}`, `your sentence: ${was}`);
/** The kind of what a form gives back is known: a model does not choose it. */
const resultOf = (form, type) => ({ late: 'number', between: 'number', test: 'yesno', words: 'text', count: 'number' })[form.kind] || (type === 'money' ? 'money' : 'number');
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
  let refused = [];
  // A value can be made of another one: read again until all those that hold are there.
  let computed = [];
  for (let turn = 0; turn < 3; turn++) {
    refused = [];
    computed = keyed(partsFrom('computed', r.computed, tables, MOST.computed, { names: namesOf(tables, computed), refused, typed: true, proposed }), tables, 'valeur');
  }
  const names = namesOf(tables, computed);
  const parts = (kind, o = {}) => partsFrom(kind, r[kind], tables, MOST[kind], { names, refused, proposed, ...o });
  const made = { rules: parts('rules'), computed, actions: keyed(parts('actions', { alone: true }), tables, 'action'), indicators: parts('indicators', { typed: true, table: false }) };
  const clashes = clashesOf({ tables, ...made });
  // Said before, and still true: what was set aside stays on the sheet.
  const before2 = list(r.refused).filter((x) => x?.label && x.why && !Object.values(made).flat().some((y) => fold(y.label) === fold(String(x.label))));
  const aside = [...refused, ...before2.map((x) => ({ kind: Object.hasOwn(made, x.kind) ? x.kind : 'rules', label: say(x.label, 70), how: line(x.how, 300), why: say(x.why, 200), ...(x.yours ? { yours: true } : {}) }))].filter((x, i, all) => all.findIndex((y) => fold(y.label) === fold(x.label)) === i).slice(0, 12);
  // What nobody said: shown to the person, who corrects it before anything is built.
  const assumed = list(r.assumed, 3)
    .map((x) => ({ what: say(x?.what ?? x, 200), asked: say(x?.asked, 200) }))
    .filter((x) => x.what)
    .map(({ what, asked }) => (asked && fold(asked) !== fold(what) ? { what, asked } : { what }));
  return {
    form: 'application',
    name: say(r.name, 40) || tr('Mon application', 'My application'),
    goal: say(r.goal, 300) || short(question, 300),
    who: say(r.who, 200),
    ...(say(r.need, 500) ? { need: say(r.need, 500) } : {}),
    ...(list(r.remarks).length ? { remarks: remarksOf({ remarks: r.remarks }, 3) } : {}),
    accent: Object.hasOwn(ACCENTS, r.accent) ? r.accent : 'blue',
    tables,
    order,
    main: tables.toSorted((a, b) => links(b) - links(a))[0].key,
    screens: screensFrom(r.screens, tables),
    roles: rolesFrom(r.roles),
    ...made,
    ...(aside.length ? { refused: aside } : {}),
    ...(clashes.length ? { clashes } : {}),
    ...(Array.isArray(r.real) ? { real: realOf(r.real, { tables, ...made }) } : {}),
    ...(['guided', 'supple', 'free'].includes(r.way) ? { way: r.way } : {}),
    out: list(r.out)
      .map((x) => say(x, 160))
      .filter(Boolean)
      .slice(0, MOST.out),
    ...(assumed.length ? { assumed } : {}),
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

export const clashText = ({ a, b }) => (a === b ? tr(`« ${a} » refuse toutes les lignes`, `“${a}” refuses every line`) : tr(`« ${a} » et « ${b} » : aucune ligne ne peut suivre les deux`, `“${a}” and “${b}”: no line can follow both`));

/** The sheet in the report. */
export function appSheetText(sheet, { validated = false, auto = false } = {}) {
  const c = tr(' :', ':');
  const cell = (s) => String(s).replace(/\|/g, '/');
  const bullets = (title, lines) => lines.length > 0 && `**${title}**\n\n${lines.map((l) => `- ${l}`).join('\n')}`;
  const nameOf = (key) => sheet.tables.find((t) => t.key === key)?.many;
  const kinds = { home: tr('Accueil', 'Home'), list: tr('Liste, fiche et formulaire', 'List, record and form'), agenda: tr('Calendrier', 'Calendar') };
  const can = { all: tr('tout faire', 'everything'), write: tr('voir et modifier', 'see and change'), read: tr('voir seulement', 'see only') };
  const part = (x) => `${x.label}${x.table ? ` (${nameOf(x.table)})` : ''}${c} ${inWords(x.how, sheet.tables)}${x.says?.length ? `\n${x.says.map((e) => `  - *${tr('Exemple', 'Example')}${c} ${e}*`).join('\n')}` : ''}`;
  const cited = (cites) => (cites.length ? ` ${cites.map((n) => `[S${n}]`).join(' ')}` : ` *${tr('Choix de l’équipe, sans source.', 'Choice of the team, without a source.')}*`);
  return [
    sheet.need && `**${tr('Votre besoin', 'Your need')}${c}** ${sheet.need}`,
    `**${tr('But', 'Goal')}${c}** ${sheet.goal}`,
    sheet.who && `**${tr('Pour qui', 'For whom')}${c}** ${sheet.who}`,
    `**${tr('Écrans', 'Screens')}**\n\n| ${tr('Écran', 'Screen')} | ${tr('Sorte', 'Kind')} |\n| --- | --- |\n${sheet.screens.map((x) => `| ${cell(x.title)} | ${kinds[x.kind]} |`).join('\n')}`,
    ...sheet.tables.map((t) => bullets(`${tr('Données', 'Data')}${c} ${t.many}`, t.fields.map((f) => `${f.label}${c} ${typeText(f, sheet.tables)}${f.required ? `, ${tr('obligatoire', 'required')}` : ''}`))),
    bullets(tr('Règles', 'Rules'), sheet.rules.map(part)),
    bullets(tr('Calculé tout seul', 'Computed by itself'), sheet.computed.map(part)),
    bullets(tr('Actions', 'Actions'), sheet.actions.map(part)),
    bullets(tr('Chiffres de l’accueil', 'Figures of the first screen'), sheet.indicators.map(part)),
    bullets(tr('Comptes et rôles', 'Accounts and roles'), sheet.roles.map((r) => `${r.label}${c} ${can[r.can]}`)),
    bullets(tr('Se contredisent', 'Contradict each other'), (sheet.clashes || []).map(clashText)),
    bullets(tr('Cas réels, écrits sans voir les règles', 'Real cases, written without seeing the rules'), (sheet.real || []).map(realText)),
    bullets(tr('Proposé, puis écarté par OpenLab', 'Proposed, then set aside by OpenLab'), (sheet.refused || []).map((x) => `${x.label}${c} ${x.why}`)),
    bullets(tr('Supposé par l’équipe, à vérifier', 'Supposed by the team, to be checked'), (sheet.assumed || []).map((x) => x.what)),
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
  assumed: [tr('Une réservation prend une seule chambre', 'A booking takes a single room')],
  choices: [{ what: tr('Un calendrier', 'A calendar'), why: tr('On cherche d’abord une date.', 'A date is looked for first.'), cites: [1] }],
});
const BUSINESS = () => ({
  rules: [
    { table: 'reservations', label: tr('Une chambre, une réservation à la fois', 'A room, one booking at a time'), kind: 'apart', same: ['chambre'], from: 'arrivee', to: 'depart', when: [`etat != ${tr('Partie', 'Left')}`] },
    { table: 'reservations', label: tr('Départ après arrivée', 'Departure after arrival'), kind: 'order', first: 'arrivee', next: 'depart', same: false },
  ],
  computed: [{ table: 'reservations', label: tr('Nuits', 'Nights'), type: 'number', kind: 'between', from: 'arrivee', to: 'depart' }],
  actions: [{ table: 'reservations', label: tr('Confirmer', 'Confirm'), kind: 'set', when: [`etat = ${tr('Demandée', 'Asked')}`], set: { etat: tr('Confirmée', 'Confirmed') } }],
  indicators: [{ label: tr('Arrivées aujourd’hui', 'Arrivals today'), type: 'number', kind: 'count', of: 'reservations', when: ['arrivee = today'] }],
});
/** The strict forms, one line each: what a small model fills in instead of writing a program. */
export const FORM_KINDS = () =>
  tr(
    `Chaque ligne a « label » (2 à 6 mots), « table » et une « kind » prise dans cette liste, avec ses champs :
rules, ce que l’application refuse :
- order : une date, une heure ou un nombre vient après un autre. {first, next, same: true si égal est permis} ; avec une date et une heure : first: ["date", "heure"], next: ["date", "heure"]
- apart : deux lignes ne se croisent pas dans le temps. {same: [champs identiques], from, to, when} ; avec une date et une heure : from: ["date", "heure"], to: ["date", "heure"]
- once : pas deux lignes pareilles. {same: [champs identiques], when}
- most : un total ne dépasse pas une limite. {same: [lien], of: champ additionné ou 1 pour compter les lignes, max: nombre ou lien.champ, month: champ date si la limite vaut par mois, when}
- locked : ce qui ne change plus. {once: [conditions], field}
- refuse : tout autre refus. {when: [conditions]}
computed, ce qui est calculé pour une ligne :
- late : jours de retard, jusqu’à aujourd’hui tant que ce n’est pas fini. {planned: date prévue, done: date réelle, when}
- between : jours ou minutes entre deux champs, ou "today". {from, to}
- total : un reste, un stock, une somme. {plus: [champs], minus: [champs]} ; les lignes liées : {"sum": champ ou 1, "of": table, "when": […]} ; un produit : "quantite * prix"
- test : oui ou non. {when} ; avec des lignes liées : {some: [{of, when}]} ou {none: [{of, when}]}
- words : un texte selon le cas. {cases: [{when, say}], otherwise}
actions, un bouton : set : {when, set: {champ: valeur, "today" pour la date du jour, "+1"}} ; pour demander une réponse : ask: {field, how: "add", "take" ou "append"}
indicators, un chiffre de l’accueil : count : {of: table, when, some} ; sum : {of: table, field, when}
Une condition est un texte : "etat = Sorti | Rendu", "etat != Rendu", "retour < today", "quantite <= seuil", "retour empty", "retour filled". Un champ de la ligne liée : "chambre.etat". « when » est une liste : tout doit être vrai.
Si aucune ne convient : "kind": "other", avec "how" : une phrase de 20 mots au plus, une seule idée, et ce qui est refusé si c’est une règle.`,
    `Each line has “label” (2 to 6 words), “table” and a “kind” taken from this list, with its fields:
rules, what the application refuses:
- order: a date, a time or a number comes after another. {first, next, same: true when equal is allowed}; with a date and a time: first: ["date", "time"], next: ["date", "time"]
- apart: two lines do not cross in time. {same: [identical fields], from, to, when}; with a date and a time: from: ["date", "time"], to: ["date", "time"]
- once: never two lines alike. {same: [identical fields], when}
- most: a total does not exceed a limit. {same: [link], of: field added up or 1 to count the lines, max: number or link.field, month: date field when the limit is for a month, when}
- locked: what no longer changes. {once: [conditions], field}
- refuse: any other refusal. {when: [conditions]}
computed, what is worked out for a line:
- late: days late, up to today as long as it is not finished. {planned: planned date, done: real date, when}
- between: days or minutes between two fields, or "today". {from, to}
- total: what is left, a stock, a sum. {plus: [fields], minus: [fields]}; the linked lines: {"sum": field or 1, "of": table, "when": […]}; a product: "quantity * price"
- test: yes or no. {when}; with linked lines: {some: [{of, when}]} or {none: [{of, when}]}
- words: a text that depends. {cases: [{when, say}], otherwise}
actions, a button: set: {when, set: {field: value, "today" for today's date, "+1"}}; to ask for an answer: ask: {field, how: "add", "take" or "append"}
indicators, a figure of the first screen: count: {of: table, when, some}; sum: {of: table, field, when}
A condition is a text: "state = Out | Back", "state != Back", "return < today", "quantity <= threshold", "return empty", "return filled". A field of the linked line: "room.state". “when” is a list: all must be true.
When none fits: "kind": "other", with "how": one sentence of 20 words at most, a single idea, and what is refused when it is a rule.`
  );
const COUNTED = { sources: false, notes: false, figures: false, cite: false };
const kindsOf = (v) => (['rules', 'computed', 'actions', 'indicators'].some((k) => list(v?.[k]).length) ? v : null);

export const by = (ctx, role) => ctx.as?.(role) ?? ctx;
const askedOf = (sheet, part) => `${tablesText(sheet)}\n\n« ${part.label} »${part.table ? ` (${part.table})` : ''} : ${part.how}`;
/** How an example of each kind says its result, in JSON. */
export const RESULT = { rules: '"refused": true', computed: '"expected": 3', actions: '"value": 2, "expected": {"champ": "valeur"}', indicators: '"expected": 3' };
async function firstExamples(ctx, sheet, names, { kind, part }) {
  const got = await ctx.json(
    `${askedOf(sheet, part)}\n\n${tr(
      `Donne 3 petits exemples qui montrent ce que cette phrase veut dire, dont un juste à la limite. Nous sommes le ${DAY}, il est ${NOW}. ${kind === 'rules' ? 'Au moins un accepté et un refusé.' : kind === 'actions' ? '« expected » : les champs qui changent, ou null si le bouton n’est pas proposé.' : ''} Seulement les champs utiles, 3 lignes au plus, les noms exacts des tables et des champs ; un lien est l’id d’une ligne. Réponds seulement en JSON :`,
      `Give 3 small examples that show what this sentence means, one of them just at the limit. Today is ${DAY}, the time is ${NOW}. ${kind === 'rules' ? 'At least one accepted and one refused.' : kind === 'actions' ? '“expected”: the fields that change, or null when the button is not offered.' : ''} Only the useful fields, 3 lines at most, the exact names of the tables and fields; a link is the id of a line. Answer only in JSON:`
    )} {"examples":[{${part.table ? '"record":{…},' : ''}"others":{"table":[{"id":1}]},${RESULT[kind]}}]}`,
    (v) => (list(v?.examples).length ? v.examples : null),
    { ...COUNTED, maxTokens: 1500 }
  );
  return list(got, 4).map((c) => cleanCase(kind, part, names, c)).filter(Boolean);
}
/** The same situations worked out again from the data alone, without the first results nor any program: only those that agree stay. */
export async function secondReading(ctx, sheet, names, { kind, part }, cases) {
  const shown = dated(cases, kind, part, names).map((c, i) => `${i + 1}. ${JSON.stringify(Object.fromEntries(Object.entries(c).filter(([k]) => !['expected', 'refused'].includes(k))))}`);
  const second = await ctx.json(
    `${askedOf(sheet, part)}\n\n${tr(`Nous sommes le ${DAY}, il est ${NOW}. Pour chaque situation, donne le résultat, en lisant les lignes une par une. ${kind === 'rules' ? 'true si c’est refusé, false si c’est accepté.' : kind === 'actions' ? 'Les champs qui changent, ou null si le bouton n’est pas proposé.' : ''} Réponds seulement en JSON : {"results":[…]}, dans l’ordre.`, `Today is ${DAY}, the time is ${NOW}. For each situation, give the result, reading the lines one by one. ${kind === 'rules' ? 'true when it is refused, false when it is accepted.' : kind === 'actions' ? 'The fields that change, or null when the button is not offered.' : ''} Answer only in JSON: {"results":[…]}, in order.`)}\n${shown.join('\n')}`,
    (v) => (Array.isArray(v?.results) ? v.results : null),
    { ...COUNTED, maxTokens: 1200 }
  );
  return cases.filter((c, i) => {
    const other = second && i < second.length && cleanCase(kind, part, names, { ...c, expected: second[i], refused: second[i] });
    return other && JSON.stringify([other.expected, other.refused]) === JSON.stringify([c.expected, c.refused]);
  });
}

/**
 * What has no form is judged by examples written before any program, and looked at twice from the data alone: by the checker,
 * then by the critic, when they are in the team. Who writes the program never writes its exam.
 */
export async function settleJudges(ctx, sheet) {
  const names = namesOf(sheet.tables, sheet.computed);
  const open = ['rules', 'computed', 'actions', 'indicators'].flatMap((kind) => sheet[kind].filter((p) => !p.form && !p.judges).map((part) => ({ kind, part })));
  const [writer, reader] = [by(ctx, 'checker'), by(ctx, 'critic')];
  const read = async (x, cases) => {
    const kept = cases.length ? await secondReading(reader, sheet, names, x, cases) : [];
    if (enough(x.kind, kept)) x.part.judges = { how: x.part.how, list: kept };
    return kept.length;
  };
  // One model after the other rather than back and forth: on a computer, each change of model is a load.
  let made = 0;
  let kept = 0;
  const first = async (x) => {
    const cases = await firstExamples(writer, sheet, names, x);
    made += cases.length;
    return cases;
  };
  if (writer.model !== reader.model) {
    const all = [];
    for (const x of open) all.push(await first(x));
    for (const [i, x] of open.entries()) kept += await read(x, all[i]);
  } else for (const x of open) kept += await read(x, await first(x));
  if (made) {
    if (writer !== ctx) writer.say(tr(`J’ai écrit ${made} exemple(s) pour ${open.length} ligne(s) de la fiche, avant tout programme.`, `I wrote ${made} example(s) for ${open.length} line(s) of the sheet, before any program.`));
    if (reader !== ctx) reader.say(tr(`J’ai recalculé ces exemples à part : ${kept} gardé(s) sur ${made}.`, `I worked these examples out again apart: ${kept} of ${made} kept.`));
  }
  return sheet;
}

/** What the person corrected among the suppositions: said to the model, that gives only the lines and the fields to change. */
async function followed(ctx, sheet) {
  const told = (sheet.assumed || []).filter((x) => x.asked);
  if (!told.length) return sheet;
  const asked = `${tr('La personne a corrigé ce qui avait été supposé :', 'The person corrected what had been supposed:')}\n${told.map((x) => `- ${tr('supposé', 'supposed')} : ${x.asked}\n  ${tr('en vrai', 'in fact')} : ${x.what}`).join('\n')}`;
  const next = (await patched(ctx, sheet, asked)) || structuredClone(sheet);
  return cleanAppSheet({ ...next, assumed: sheet.assumed.map(({ what }) => ({ what })) }, ctx.study.question, ctx.sources().at(-1)?.n || 0, sheet, { proposed: true });
}

/**
 * A sheet with only what must change: the model gives the fields and the lines, the code puts them in.
 * @param {{kinds?:string[], table?:string, all?:boolean}} [o] `table`: only what the sheet says of it is shown and changed;
 *   `all`: the person asked for it, their own lines may change too
 * @returns {Promise<object|null>} null: nothing readable came
 */
export async function patched(ctx, sheet, asked, { kinds = LINES, table = '', all = false } = {}) {
  const near = table && new Set([table, ...sheet.tables.find((t) => t.key === table).fields.filter((f) => f.to).map((f) => f.to)]);
  const seen = near ? { ...sheet, tables: sheet.tables.filter((t) => near.has(t.key)) } : sheet;
  const lines = (k) => sheet[k].filter((p) => !table || p.table === table).map((p) => `- ${k} « ${p.label} »${p.table ? ` (${p.table})` : ''} : ${p.how}`);
  const given = await ctx.json(
    `${tablesText(seen)}\n\n${kinds.flatMap(lines).join('\n')}\n\n${asked}\n\n${tr(
      'Donne seulement ce qui doit changer dans cette fiche, sinon des listes vides. « fields » : les champs à ajouter. « gone » : les noms des lignes à retirer. « rules », « computed », « actions », « indicators » : les lignes nouvelles ou changées, avec les champs ci-dessus et ceux que tu ajoutes.',
      'Give only what must change in this sheet, otherwise empty lists. “fields”: the fields to add. “gone”: the names of the lines to take out. “rules”, “computed”, “actions”, “indicators”: the new or changed lines, with the fields above and those you add.'
    )}\n${FORM_KINDS()}\n${tr('Réponds seulement en JSON :', 'Answer only in JSON:')} {"fields":[{"table":"…","label":"…","type":"text"}],"gone":[],"rules":[],"computed":[],"actions":[],"indicators":[]}`,
    (v) => (v && typeof v === 'object' && !Array.isArray(v) ? v : null),
    { ...COUNTED, maxTokens: 1500 }
  );
  if (!given) return null;
  const next = structuredClone(sheet);
  for (const f of list(given.fields, 4)) {
    const t = next.tables.find((x) => [x.key, fold(x.many), fold(x.one)].includes(fold(String(f?.table ?? ''))));
    if (t && f.label && !t.fields.some((x) => fold(x.label) === fold(String(f.label)))) t.fields.push(f);
  }
  const gone = list(given.gone).map((x) => fold(String(x)));
  for (const k of kinds) {
    const more = list(given[k]).filter((x) => x?.label && (!table || !x.table || targetOf(x.table, sheet.tables)?.key === table)).map((x) => (table ? { ...x, table } : x));
    // A line that the person wrote is theirs: it is neither taken out nor replaced.
    const mine = (p) => (!all && p.asked && p.asked !== p.how) || (table && p.table !== table);
    const taken = (p) => gone.includes(fold(p.label)) || more.some((x) => fold(String(x.label)) === fold(p.label));
    const kept = next[k].filter((p) => mine(p) || !taken(p));
    next[k] = [...kept, ...more.filter((x) => !kept.some((p) => fold(p.label) === fold(String(x.label))))];
  }
  return cleanAppSheet(next, ctx.study.question, ctx.sources().at(-1)?.n || 0, sheet, { proposed: true });
}

const LINES = ['rules', 'computed', 'actions', 'indicators'];
/** Did the user write or change a sentence whose examples are still to be made? */
export const sentencesChanged = (sheet, before) =>
  (sheet.assumed || []).some((x) => x.asked) ||
  LINES.some((k) => sheet[k].some((p) => !p.form && !p.judges && p.asked !== p.how && !before?.[k]?.some((y) => flat(y.how) === flat(p.how) && y.label === p.label && y.table === p.table)));
/** The sentences of the user, read again: a strict form when one says the same, otherwise new examples. All of it is shown again. */
export async function rereadSheet(ctx, now) {
  const sheet = await followed(ctx, structuredClone(now));
  for (const kind of LINES)
    for (const part of sheet[kind].filter((p) => !p.form && !p.judges && p.asked !== p.how)) {
      const names = namesOf(sheet.tables, sheet.computed.filter((c) => c !== part));
      const given = await ctx.json(askForm({ kind, part, table: part.table }, sheet), (v) => (v && typeof v === 'object' ? v : null), { ...COUNTED, maxTokens: 900 });
      const table = part.table && names.tableOf(part.table);
      const r = cleanForm(kind, given, table, names);
      const read = r.form && { ...part, ...r };
      if (read && casesOf(kind, read, names)) Object.assign(part, r, { was: part.how, how: wordsOf(r.form, table, names) });
    }
  await settleJudges(ctx, sheet);
  for (const kind of LINES) for (const p of sheet[kind]) if (!p.form && !p.judges) p.asked = p.how;
  return cleanAppSheet(sheet, ctx.study.question, ctx.sources().at(-1)?.n || 0, now);
}

/** Two short requests: the data and the screens, then what the business does with them, once their exact names are known. */
export async function askAppSheet(ctx) {
  if (ctx.build.want?.text) {
    const { sheet, note = '', changed = [] } = await wished(ctx, ctx.build.sheet, ctx.build.want.text);
    ctx.keep({ changed, note });
    return cleanAppSheet(sheet, ctx.study.question, ctx.sources().at(-1)?.n || 0, ctx.build.sheet);
  }
  if (ctx.build.want?.said) {
    const { sheet } = ctx.build;
    const c = sheet.real?.find((x) => x.said === ctx.build.want.said);
    let why = '';
    for (let turn = 0; c?.gap && turn < TURNS; turn++) {
      const r = await mendSheet(ctx, sheet, c, why);
      if (r.sheet) {
        ctx.keep({ changed: changesOf(sheet, r.sheet), note: '' });
        return r.sheet;
      }
      why = r.why;
    }
    ctx.keep({ changed: [], note: tr(`« ${ctx.build.want.said} » n’a pas pu être corrigé en ${TURNS} essais : ${why}. La fiche n’a pas changé.`, `“${ctx.build.want.said}” could not be corrected in ${TURNS} tries: ${why}. The sheet has not changed.`) });
    return sheet;
  }
  if (ctx.build.reread) return rereadSheet(ctx, ctx.build.sheet);
  const last = ctx.sources().at(-1)?.n || 0;
  const wish = [ctx.answer('who') && tr(`Pour : ${ctx.answer('who')}.`, `For: ${ctx.answer('who')}.`), ctx.answer('must') && tr(`Indispensable : ${ctx.answer('must')}.`, `Must have: ${ctx.answer('must')}.`)].filter(Boolean).join(' ');
  // The product manager, when there is one, frames the need; the data and the screens come with it, in the same call.
  const pm = by(ctx, 'requirements');
  const framed = pm !== ctx || ctx.study.team?.some((m) => m.role === 'requirements');
  const raw = await pm.json(
    `${wish}\n${tr(
      `Écris la fiche de construction d’une vraie application, complète mais simple, qui garde ses données sur un ordinateur. Elle doit coller au métier décrit dans le sujet : ses mots, ses objets, ses états.
- « tables » : 2 ou 3 sortes de choses à garder (4 au plus), chacune avec 3 à 7 champs utiles. « name » est le nom de ces choses au pluriel, « one » le même nom au singulier. Une chose réelle par table (par exemple les objets, les personnes, puis ce qui les relie).
- Un lien va de la ligne qui dépend vers celle dont elle dépend : une réservation a un lien vers sa chambre. La chambre n’a pas de champ « réservations » : l’application les montre toute seule.
- Types de champ : "text", "long", "number", "money", "date", "time", "yesno", "choice" (avec "choices", par exemple les états par lesquels on passe), "link" (vers une autre table, avec "to" = son « name »). "min" et "max" possibles pour un nombre. Ce qui dure a deux champs, son début et sa fin. Pas de photo, de fichier, de carte ni de signature : seulement ces types.
- « screens » : un "home", un "list" par table, et un "agenda" si les dates comptent.
- « roles » : [] pour une personne seule ou une équipe où tout le monde a les mêmes droits. Sinon 2 ou 3 rôles : {"name":"…","can":"all|write|read"}.
- « out » : 2 à 4 choses que cette application ne fera pas.
- Une limite (budget, places, stock) est un champ de ce qu’elle limite, et ce qui la consomme a un lien vers lui : une dépense a un lien vers sa catégorie, qui a sa limite. Un montant qui ne peut pas être négatif a "min": 0.
- « assumed » : 3 choses au plus que tu as supposées sans que le sujet les dise et qui changeraient l’application, une phrase courte chacune ; [] s’il n’y en a pas.
- « cites » : les numéros des sources du dossier qui justifient le choix ; [] s’il n’y en a pas.${framed ? '\n- « need » : le besoin redit en 2 ou 3 phrases simples, avec les mots de la personne, sans rien inventer.' : ''}
Réponds seulement en JSON. Exemple complet, pour un tout autre métier :`,
      `Write the construction sheet of a real application, complete but simple, that keeps its data on one computer. It must fit the trade described in the subject: its words, its objects, its states.
- “tables”: 2 or 3 kinds of things to keep (4 at most), each with 3 to 7 useful fields. “name” is the plural name of these things, “one” the same name in the singular. One real thing per table (for example the objects, the people, then what links them).
- A link goes from the line that depends to the one it depends on: a booking has a link to its room. The room has no field “bookings”: the application shows them by itself.
- Types of field: "text", "long", "number", "money", "date", "time", "yesno", "choice" (with "choices", for example the states gone through), "link" (to another table, with "to" = its “name”). "min" and "max" are possible for a number. What lasts has two fields, its start and its end. No photo, file, map nor signature: these types only.
- “screens”: one "home", one "list" per table, and an "agenda" if dates matter.
- “roles”: [] for one person or a team where everyone has the same rights. Otherwise 2 or 3 roles: {"name":"…","can":"all|write|read"}.
- “out”: 2 to 4 things this application will not do.
- A limit (budget, places, stock) is a field of what it limits, and what uses it up has a link to it: an expense has a link to its category, that has its limit. An amount that cannot be negative has "min": 0.
- “assumed”: 3 things at most that you supposed without the subject saying them and that would change the application, one short sentence each; [] if there is none.
- “cites”: the numbers of the sources of the file that support the choice; [] if there is none.${framed ? '\n- “need”: the need said again in 2 or 3 simple sentences, with the words of the person, inventing nothing.' : ''}
Answer only in JSON. A whole example, for quite another trade:`
    )}\n${JSON.stringify(SHAPE())}`.trim(),
    (v) => (list(v?.tables).some((t) => list(t?.fields).length) ? v : null),
    { about: ctx.study.question, maxTokens: 3500, cite: false }
  );
  const first = cleanAppSheet(raw, ctx.study.question, last);
  if (first.plain) return first;
  const known = `${tr(`Voici l’application « ${first.name} ». But : ${first.goal}\nSes tables et leurs champs :`, `Here is the application “${first.name}”. Goal: ${first.goal}\nIts tables and their fields:`)}\n${tablesText(first)}`;
  const more = await ctx.json(
    `${known}

${tr(
      `Dis ce qui la rend vraiment utile à ce métier, avec ces tables et ces champs seulement, écrits exactement ainsi : 1 à 3 « rules » qui empêchent une vraie erreur du métier (pas « champ obligatoire »), 1 à 3 « computed », 1 à 3 « actions » qui font avancer une ligne en un clic, 2 ou 3 « indicators » qui disent quoi faire aujourd’hui. S’il manque un champ, propose autre chose.`,
      `Say what makes it really useful for this trade, with these tables and these fields only, written exactly like this: 1 to 3 “rules” that prevent a real mistake of the trade (not “required field”), 1 to 3 “computed”, 1 to 3 “actions” that move a line forward in one click, 2 or 3 “indicators” that say what to do today. When a field is missing, propose something else.`
    )}
${FORM_KINDS()}
${tr('Réponds seulement en JSON. Exemple de forme, pour une autre application :', 'Answer only in JSON. Example of the form, for another application:')}
${JSON.stringify(BUSINESS())}`,
    kindsOf,
    { ...COUNTED, maxTokens: 2500 }
  );
  const all = { ...raw, tables: first.tables, screens: first.screens, roles: raw.roles };
  const read = (given) => cleanAppSheet({ ...all, ...given }, ctx.study.question, last, first, { proposed: true });
  let sheet = read(more);
  // Two rules that no line can follow together: the second one goes, and it is said.
  const settled = (x) => {
    const gone = (x.clashes || []).map((y) => y.b);
    if (!gone.length) return x;
    const { clashes, ...rest } = x;
    return { ...rest, rules: x.rules.filter((y) => !gone.includes(y.label)), refused: [...(x.refused || []), ...clashes.map((y) => ({ kind: 'rules', label: y.b, how: x.rules.find((z) => z.label === y.b).how, why: clashText(y) }))] };
  };
  sheet = settled(sheet);
  // What names a field that is nowhere goes back once, with the reason.
  if (sheet.refused) {
    const again = await ctx.json(
      `${known}\n\n${tr('Ces lignes ne peuvent pas être construites :', 'These lines cannot be built:')}\n${sheet.refused.map((x) => `- ${x.kind} « ${x.label} » : ${x.why}`).join('\n')}\n${tr('Redonne seulement celles que les champs ci-dessus permettent, corrigées. Laisse tomber les autres.', 'Give again only those that the fields above allow, corrected. Leave the others out.')}\n${FORM_KINDS()}\n${tr('Réponds seulement en JSON, avec', 'Answer only in JSON, with')} "rules", "computed", "actions", "indicators".`,
      kindsOf,
      { ...COUNTED, maxTokens: 1500 }
    );
    if (again) {
      const both = Object.fromEntries(['rules', 'computed', 'actions', 'indicators'].map((k) => [k, [...sheet[k], ...list(again[k]).filter((x) => !sheet[k].some((y) => fold(y.label) === fold(String(x?.label))))]]));
      sheet = settled(read({ ...both, refused: sheet.refused }));
    }
  }
  await settleJudges(ctx, sheet);
  const real = await askReal(ctx, sheet, { writer: by(ctx, 'checker'), reader: by(ctx, 'critic'), tablesText: tablesText(sheet) });
  const whole = cleanAppSheet({ ...sheet, real, need: first.need }, ctx.study.question, last, first);
  // Read by someone who did not write it, before the person does.
  const remarks = ctx.study.use?.readers ? await doubts(by(ctx, 'critic'), ctx.study.question, appSheetText({ ...whole, choices: [], refused: [], assumed: [] })) : [];
  return remarks.length ? { ...whole, remarks } : whole;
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

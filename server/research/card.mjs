// The card of a specialist: what it may hold, what a model reads of it, and what the code checks in its work.
// Whoever wrote it (the user, a model, an imported file), a card never gives a tool, a level or a permission.
import yaml from 'js-yaml';
import { tr } from '../i18n.mjs';
import { CHECKS } from '../projects/studies.mjs';
import { fail } from './common.mjs';
import { akaOf } from './specialists/index.mjs';
import { wordsIn } from './text.mjs';

/** What a card may add to a call, in characters: well under 300 tokens. */
export const CARD_MAX = 900;
export const STEPS = { min: 3, max: 7 };
export const TRIALS = 3;
const MAX_FILE = 200_000;

const string = (v) => (typeof v === 'string' || typeof v === 'number' ? String(v) : '');
const line = (v, max) => string(v).replace(/\s+/g, ' ').trim().slice(0, max);
const lines = (v, count, max) =>
  (Array.isArray(v) ? v : [])
    .map((x) => line(x, max).replace(/^(?:\d+[.)]|[-*•])\s+/, ''))
    .filter(Boolean)
    .slice(0, count);

/** Nobody checked a diploma, and no measure was made with and without it: a specialist is never said to be certified nor tested. */
const PROUD = '(?:certifié|agréé|accrédité|diplômé|testé|éprouvé|validé|vérifié|approuvé)e?s?(?!\\p{L})';
const PROUD_EN = '(?:certified|accredited|licensed|tested|proven|verified|approved)';
const TRADE = '(?:experte?s?|spécialistes?|conseill(?:er|ère)s?|professionnel(?:le)?s?)';
const modest = (s) =>
  s
    .replace(new RegExp(`(?<!\\p{L})(${TRADE})\\s+${PROUD}(?:\\s+et\\s+${PROUD})?`, 'giu'), '$1')
    .replace(new RegExp(`\\b${PROUD_EN}\\s+(?:and\\s+${PROUD_EN}\\s+)?(experts?|specialists?|advis[eo]rs?|professionals?)\\b`, 'gi'), '$1');
/** In a name, whatever the trade. */
const plainName = (s) =>
  modest(s)
    .replace(new RegExp(`[\\s(,–-]+${PROUD}\\)?`, 'giu'), '')
    .replace(new RegExp(`\\b${PROUD_EN}\\b\\s*`, 'gi'), '')
    .trim();

/** Subjects where a word too many can hurt: these limits are always on the card. */
const LIMITS = [
  [
    /(?<!\p{L})(?:sant[ée]|m[ée]dic|maladi|patient|th[ée]rap|nutrition|diagnos|health|clinic|h[oô]pita|hospital)/iu,
    'Jamais de diagnostic ni de traitement personnalisé.',
    'Never a diagnosis or a personal treatment.',
  ],
  [
    /(?<!\p{L})(?:droits?(?!\p{L})|juridi|jurist|avocat|r[ée]glement|l[ée]gal|lois?(?!\p{L})|laws?(?!\p{L})|lawyer|regulat)/iu,
    'Ne remplace pas un avocat.',
    'Does not replace a lawyer.',
  ],
  [
    /(?<!\p{L})(?:financ|invest|bours(?:e|ier)|cr[ée]dit|banqu|bank|fiscal|imp[oô]ts?(?!\p{L})|tax)/iu,
    'Pas de conseil d’investissement personnalisé.',
    'No personalised investment advice.',
  ],
];

const refsOf = (v) =>
  (Array.isArray(v) ? v : []).slice(0, 20).flatMap((r) => {
    let url;
    try {
      url = new URL(string(r?.url));
    } catch {
      return [];
    }
    if (!/^https?:$/.test(url.protocol) || url.username || url.password || url.href.length > 1000) return [];
    const day = (d) => /^\d{4}-\d{2}-\d{2}/.exec(string(d))?.[0] || '';
    return [
      {
        title: line(r.title, 160) || url.hostname,
        url: url.href,
        ...(day(r.found) ? { found: day(r.found) } : {}),
      },
    ];
  });

/** The characters it adds to a call: its line in the team, what it reads of itself, and the reminder of its method. */
export const sizeOf = (card) => card.name.length + (card.does || '').length + cardWords(card).length + (card.method?.length ? stepsAsk().length : 0);

/** Shortened until it fits: the checks first, then the mission, then the steps. The limits stay. */
function fitted(card) {
  const c = { ...card };
  const cut = (s, max) => (s.length <= max ? s : `${s.slice(0, Math.max(20, max)).replace(/\s+\S*$/, '')}…`);
  while (sizeOf(c) > CARD_MAX && c.checks?.length) c.checks = c.checks.slice(0, -1);
  if (sizeOf(c) > CARD_MAX) c.mission = cut(c.mission, Math.max(120, c.mission.length - (sizeOf(c) - CARD_MAX)));
  if (sizeOf(c) > CARD_MAX && c.method) c.method = c.method.map((x) => cut(x, 40));
  return c;
}

/**
 * Only what a card may hold, whatever was sent. Empty fields are left out. A skill or a server is never read here, so a
 * file someone shares cannot attach one: only the user does, on the screen of the launch (`_given` in team.mjs).
 * @param {{byModel?: boolean}} [o] written by a model: no address, no source, and it is made to fit
 */
export function cleanCard(raw, { byModel = false } = {}) {
  const r = raw && typeof raw === 'object' && !Array.isArray(raw) ? raw : {};
  const said = (s) =>
    byModel
      ? s
          .replace(/\b(?:https?:\/\/|www\.)\S+/gi, '')
          .replace(/ {2,}/g, ' ')
          .trim()
      : s;
  const name = plainName(line(r.name, 60)).replace(/@/g, ' ').trim();
  const mission = modest(said(string(r.mission).trim().slice(0, 1500)));
  const does = modest(said(line(r.does, 160))) || line(mission, 160);
  const gives = modest(said(line(r.gives, 120)));
  const trade = lines(r.words, 3, 20).filter((w) => /^[a-z][a-z-]{2,19}$/.test(w));
  const method = lines(r.method, byModel ? STEPS.max : 20, 90).map(said);
  const checks = lines(r.checks, 5, 90).map(said);
  const always = LIMITS.filter(([re, fr, en]) => re.test(`${name} ${does} ${mission}`) && !string(r.limits).includes(fr) && !string(r.limits).includes(en));
  const limits = [...always.map(([, fr, en]) => tr(fr, en)), said(line(r.limits, 280))].filter(Boolean).join(' ');
  const sources = byModel ? [] : [...new Set(lines(r.sources, 20, 40).map((x) => x.toLowerCase()))].filter((x) => /^[a-z0-9][a-z0-9_-]*$/.test(x));
  const refs = byModel ? [] : refsOf(r.refs);
  const card = {
    name,
    does,
    mission,
    ...(gives ? { gives } : {}),
    ...(trade.length ? { words: trade } : {}),
    ...(method.length && !(byModel && method.length < STEPS.min) ? { method } : {}),
    ...(checks.length ? { checks } : {}),
    ...(limits ? { limits } : {}),
    ...(sources.length ? { sources } : {}),
    ...(refs.length ? { refs } : {}),
  };
  return byModel ? fitted(card) : card;
}

/** What a card needs to work in a study. */
export function usable(card) {
  if (!card.name || !card.mission) throw fail(tr('Un spécialiste a besoin d’un nom et d’une mission.', 'A specialist needs a name and a mission.'));
  const n = card.method?.length || 0;
  if (n && (n < STEPS.min || n > STEPS.max))
    throw fail(tr('Une méthode a de 3 à 7 étapes. Laissez-la vide pour une fiche simple.', 'A method has 3 to 7 steps. Leave it empty for a simple card.'));
  return card;
}
/** Before it is kept: said to the user, never shortened behind their back. */
export function checkCard(card) {
  usable(card);
  const over = sizeOf(card) - CARD_MAX;
  if (over > 0)
    throw fail(
      tr(
        `La fiche est trop longue de ${over} caractères : elle serait relue à chaque appel. Raccourcissez-la.`,
        `The card is ${over} characters too long: it would be read again at each call. Shorten it.`
      )
    );
  return card;
}

const cardWords = (c) =>
  [
    c.mission || c.does || '',
    c.gives && `${tr('Résultat attendu de toi : ', 'Result expected of you: ')}${c.gives}`,
    c.method?.length && `${tr('Ta méthode :', 'Your method:')}\n${c.method.map((x, i) => `${i + 1}. ${x}`).join('\n')}`,
    c.checks?.length && `${tr('Tes contrôles : ', 'Your checks: ')}${c.checks.join(' ; ')}`,
    c.limits && `${tr('Tes limites : ', 'Your limits: ')}${c.limits}`,
  ]
    .filter(Boolean)
    .join('\n');

/** What a member reads of itself. */
export const cardText = (m) => cardWords(m.role === 'custom' ? fitted(m) : m);
/** Asked with its own work only: a list of searches needs no steps. */
export const stepsAsk = () =>
  tr(
    'Suis ta méthode, une ligne « Étape N : … » par étape. Dis celles que tu n’as pas pu faire.',
    'Follow your method, one line “Step N: …” for each step. Say those you could not do.'
  );

const NOT_DONE = /non trait|non faite|pas (?:été )?(?:pu|trait|faite)|impossible|not (?:be )?(?:done|covered|possible)|could not|couldn.t|unable/i;
/**
 * The steps of its method that left no trace in what it wrote: neither under their number, nor, when it numbered
 * nothing, by their words. One it says it could not do is not covered either.
 */
export function missedSteps(method, body) {
  const text = String(body);
  const marks = [...text.matchAll(/(?<!\p{L})(?:étapes?|etapes?|steps?)\s+(\d(?:\s*(?:,|et|and|&|à|to|-|–)\s*\d)*)(?!\d)/giu)];
  if (!marks.length) return method.filter((x) => wordsIn(x, text) === false);
  const done = new Set();
  marks.forEach((m, i) => {
    const said = text.slice(m.index + m[0].length, marks[i + 1]?.index ?? text.length).trim();
    if ((said.match(/\p{L}/gu) || []).length < 12 || NOT_DONE.test(said.slice(0, 100))) return;
    const [first, ...more] = m[1].match(/\d/g).map(Number);
    done.add(first);
    for (const n of more) done.add(n);
    if (/à|to|-|–/.test(m[1])) for (let n = first; n < more[0]; n++) done.add(n);
  });
  return method.filter((_x, i) => !done.has(i + 1));
}

// --- Is it one that exists? ----------------------------------------------------------------------------------

const EMPTY =
  /^(?:experte?|specialiste?|specialist|conseill\w*|consultant\w*|advis[eo]r|professionnel\w*|professional|en|de|du|des?|d|la|les?|l|une?|et|a|au|aux|pour|sur|in|of|for|the|an|and)$/;
const words = (name) => [
  ...new Set(
    String(name)
      .normalize('NFD')
      .replace(/[̀-ͯ]/g, '')
      .toLowerCase()
      .split(/[^a-z0-9]+/)
      .map((w) => w.replace(/(?<=\w{3})[sx]$/, ''))
      .filter((w) => w && !EMPTY.test(w))
  ),
];
/** Plainly the same: every word of the new name is in the name of the other, or it is another name of it. */
export function sameAs(name, known) {
  const mine = words(name);
  if (!mine.length) return null;
  const within = (other) => mine.every((w) => other.includes(w));
  const equal = (other) => within(other) && other.length === mine.length;
  return (
    known.find((k) => equal(words(k.name))) ||
    known.find((k) => (k.role ? akaOf(k.role) : []).some((x) => equal(words(x)))) ||
    known.find((k) => within(words(k.name))) ||
    null
  );
}

// --- A file to share -----------------------------------------------------------------------------------------

/** The names of the plan, and those of an English file. */
const KEYS = {
  name: ['nom', 'name'],
  does: ['fait', 'does'],
  mission: ['mission'],
  gives: ['resultat', 'résultat', 'result'],
  method: ['methode', 'méthode', 'method'],
  checks: ['controles', 'contrôles', 'checks'],
  limits: ['limites', 'limits'],
  sources: ['sources'],
  refs: ['references', 'références'],
  cases: ['essais', 'trials'],
};
/** Said about the file, without giving anything. */
const TOLD = ['documents', 'openlab'];

export const cleanCases = (list) =>
  (Array.isArray(list) ? list : [])
    .slice(0, TRIALS)
    .map((c) => ({
      question: string(c?.question).trim().slice(0, 1000),
      check: CHECKS.includes(c?.check) && c.check !== 'human' ? c.check : 'contains',
      expected: line(c?.expected ?? c?.attendu, 300),
    }))
    .filter((c) => c.question || c.expected);

export function toMarkdown(card, { cases = [], documents = [] } = {}) {
  const k = (key) => tr(KEYS[key][0], KEYS[key].at(-1));
  const front = {
    openlab: 'specialist',
    [k('name')]: card.name,
    [k('does')]: card.does,
    ...(card.gives ? { [k('gives')]: card.gives } : {}),
    ...(card.method ? { [k('method')]: card.method } : {}),
    ...(card.checks ? { [k('checks')]: card.checks } : {}),
    ...(card.limits ? { [k('limits')]: card.limits } : {}),
    ...(card.sources ? { sources: card.sources } : {}),
    ...(card.refs ? { references: card.refs } : {}),
    // Their names only: a document of the user never leaves with the card.
    ...(documents.length ? { documents: documents.map((d) => d.name) } : {}),
    ...(cases.length ? { [k('cases')]: cases } : {}),
  };
  return `---\n${yaml.dump(front, { lineWidth: -1, schema: yaml.JSON_SCHEMA })}---\n\n${card.mission}\n`;
}

/** What a file holds, cleaned, and the names of what was left aside. Nothing is kept yet. */
export function fromMarkdown(source) {
  const raw = string(source);
  if (raw.length > MAX_FILE) throw fail(tr('Ce fichier est trop long pour une fiche.', 'This file is too long for a card.'));
  const m = /^---[ \t]*\n([\s\S]*?)\n---[ \t]*(?:\n([\s\S]*))?$/.exec(raw.replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n'));
  let front = null;
  try {
    front = m && yaml.load(m[1], { schema: yaml.JSON_SCHEMA });
  } catch {
    // said just below
  }
  if (!front || typeof front !== 'object' || Array.isArray(front))
    throw fail(
      tr(
        'Ce fichier n’est pas la fiche d’un spécialiste : il lui faut un en-tête avec un nom.',
        'This file is not the card of a specialist: it needs a header with a name.'
      )
    );
  const by = Object.fromEntries(Object.entries(KEYS).flatMap(([key, names]) => names.map((n) => [n, key])));
  const found = {};
  const ignored = [];
  for (const [k, v] of Object.entries(front)) {
    const key = Object.hasOwn(by, k.toLowerCase()) ? by[k.toLowerCase()] : '';
    if (key) found[key] = v;
    else if (!TOLD.includes(k.toLowerCase())) ignored.push(line(k, 40));
  }
  const card = cleanCard({ ...found, mission: string(found.mission).trim() || m[2] });
  if (!card.name || !card.mission) throw fail(tr('Un spécialiste a besoin d’un nom et d’une mission.', 'A specialist needs a name and a mission.'));
  return { card, cases: cleanCases(found.cases), ignored: ignored.slice(0, 20) };
}

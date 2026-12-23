// What OpenLab decides itself when an agent is made from a sentence, whatever the model: its tools, what is missing
// from the sentence, and the exact shape of the card. A model only fills in a name, a mission and its steps.
import { parseNaturalSchedule } from '../scheduler/cron.mjs';
import { tr } from '../i18n.mjs';

/** Tools a sentence can ask for, in plain words. Nothing here acts without the freedom its user gives. */
export const TOOLS = {
  web: ['connector_web_search', 'connector_http_fetch'],
  files: ['connector_fs_'],
  browser: ['browser_'],
  code: ['sandbox_'],
  send: ['channel_send'],
};
const word = (list) => new RegExp(`(?<![\\p{L}\\p{N}])(?:${list})`, 'iu');
const READS = word('lis|lire|lit|résum|class|rang|tri|extrai|analys|read|summar|sort|extract');
export const ASKS = {
  web: word('web|internet|cherch|recherch|surveill|veille|actualit|prix|offre|site|news|search|watch|monitor|price|find|compar|météo|weather'),
  files: word('dossiers?|fichiers?|mes documents|mes pdf|factures?|folders?|files?|my documents|invoices?'),
  code: word(
    'calcul|analys|tableur|tableau|excel|xlsx|csv|graphi|statisti|script|programme|python|code|word|docx|pdf|powerpoint|pptx|diaporama|présentation|rapport|spreadsheet|table|chart|comput|program|slides|report'
  ),
  browser: word('navigateur|formulaire|réserv|achet|achat|command[eé]|pay(?:er|e|ez|ement|ment)?(?![\\p{L}])|browser|form(?![a-z])|book|buy|order|purchase'),
  send: word('envo|écri[st]? à|messag|telegram|whatsapp|slack|discord|signal(?![\\p{L}])|e-?mails?|mails?|courriel|send|text me'),
};
/** Words that need nothing but the model itself. */
const WRITES = word('tradui|corrig|reformul|rédig|translat|rewrite|proofread|draft');
/** A step done in the closed box: nothing leaves it, so nobody has to agree first. */
export const COMPUTES = word('calcul|comput|programme|program|script|python|csv|excel|tableau|table|graphi|chart|word|pdf|rapport|report');
export const REPEATS = word('surveill|veille|chaque|tous les|toutes les|quotidien|hebdo|every|daily|weekly|watch|monitor');
/** Done one time, on a date. */
export const ONCE = word('réserv|achet|command[eé]|book|buy|order');
const SENDS = word('envo|send');
/** The user asks to be sent something: they are the one it goes to. */
const TO_ME = /(?<!\p{L})(me|m['’]|moi|nous)(?!\p{L})/iu;
const TO_WHOM = /@|(?<!\p{L})(à|aux?|to)\s+(?!moi|me\b|chaque|partir|\d)\p{L}/iu;
const FORMAT = word('excel|xlsx|csv|pdf|word|docx|powerpoint|pptx|html|texte|text|markdown');
const MAKES_FILE = word('tableau|tableur|rapport|document|présentation|graphi|table|spreadsheet|report|chart|slides');

/** Always the same tools for the same sentence. */
export function toolsFor(wish) {
  const w = String(wish);
  // The table of a restaurant is not a spreadsheet.
  const keys = Object.keys(TOOLS).filter((k) => ASKS[k].test(k === 'code' && ONCE.test(w) ? w.replace(/(?<!\p{L})tables?(?!\p{L})/giu, '') : w));
  // "Make a PDF" is not "read my files".
  if (!keys.includes('files') && /(?<!\p{L})(documents?|pdf)/iu.test(w) && READS.test(w)) keys.push('files');
  if (!keys.length && !WRITES.test(w)) keys.push('web');
  return [...new Set(keys.flatMap((k) => TOOLS[k]))];
}

/**
 * What the sentence leaves open, and that nobody should make up. Two questions at most, short, with ready answers.
 * @returns {{id:string, text:string, choices:string[]}[]}
 */
export function questionsFor(wish) {
  const w = String(wish).trim();
  const out = [];
  const known = Object.values(ASKS).some((re) => re.test(w)) || WRITES.test(w);
  if (!known || w.split(/\s+/).length < 4)
    out.push({
      id: 'result',
      text: tr('Que doit-il vous donner à la fin ?', 'What must it give you at the end?'),
      choices: [
        tr('Un message court', 'A short message'),
        tr('Un tableau Excel', 'An Excel table'),
        tr('Un document à lire', 'A document to read'),
      ],
    });
  if (SENDS.test(w) && !TO_ME.test(w) && !TO_WHOM.test(w))
    out.push({ id: 'to', text: tr('À qui doit-il l’envoyer ?', 'Who must it send it to?'), choices: [tr('À moi seulement', 'To me only')] });
  if (REPEATS.test(w) && !parseNaturalSchedule(w))
    out.push({
      id: 'when',
      text: tr('À quel moment ?', 'When?'),
      choices: [tr('tous les jours à 8h', 'every day at 8am'), tr('chaque lundi à 9h', 'every monday at 9am'), tr('Quand je le lui demande', 'When I ask it')],
    });
  if (MAKES_FILE.test(w) && !FORMAT.test(w) && !out.some((q) => q.id === 'result'))
    out.push({ id: 'format', text: tr('Dans quel format ?', 'In which format?'), choices: ['Excel', 'PDF', 'Word'] });
  return out.slice(0, 2);
}

/** The sentence with the answers of the user written in it. `when` stays apart: it is a schedule, not words. */
export function withAnswers(wish, answers = {}) {
  const say = { result: tr('À la fin : ', 'At the end: '), to: tr('Destinataire : ', 'Recipient: '), format: tr('Format du fichier : ', 'File format: ') };
  const more = Object.entries(say)
    .map(([id, label]) => [label, String(answers[id] || '').trim().slice(0, 200)])
    .filter(([, v]) => v)
    .map(([label, v]) => `${label}${v}.`);
  return [String(wish).trim().replace(/([^.!?])$/, '$1.'), ...more].join(' ');
}

/** The steps when no model wrote any: the order the tools ask for. */
export function plainSteps(tools) {
  const has = (k) => TOOLS[k].some((t) => tools.includes(t));
  return [
    has('files') && ['read', tr('lire les fichiers concernés', 'read the files it is about')],
    has('web') && ['search', tr('chercher sur le web ce que demande la mission', 'search the web for what the mission asks')],
    has('code') && ['act', tr('calculer avec un programme et créer les fichiers demandés', 'compute with a program and make the files asked for')],
    has('browser') && ['act', tr('faire sur le site ce que demande la mission', 'do on the site what the mission asks')],
    ['tell', tr('vous dire le résultat', 'tell you the result')],
  ]
    .filter(Boolean)
    .map(([kind, text]) => ({ kind, text }));
}

/** A mission that lost a number, a date, a name or a format of the sentence: the sentence itself is better. */
export function keepsAll(mission, wish) {
  const m = mission.toLowerCase();
  const must = [
    ...(wish.match(/\d+(?:[.,]\d+)?/g) || []),
    ...(wish.match(new RegExp(FORMAT.source, 'giu')) || []),
    ...[...wish.matchAll(/(?<=\S\s)(?:\p{Lu}[\p{L}\p{N}'’-]+)/gu)].map((x) => x[0]),
    ...[...wish.matchAll(/[\w.+-]+@[\w.-]+|https?:\/\/\S+/g)].map((x) => x[0]),
  ];
  return must.every((x) => m.includes(x.toLowerCase()));
}

export const KINDS = ['read', 'search', 'decide', 'ask', 'act', 'tell'];
/** The only shape accepted. Tools and times are not in it: they are not left to a model. */
export const CARD = {
  type: 'object',
  additionalProperties: false,
  required: ['name', 'mission', 'steps'],
  properties: {
    name: { type: 'string', minLength: 2, maxLength: 60 },
    mission: { type: 'string', minLength: 15, maxLength: 600 },
    steps: {
      type: 'array',
      minItems: 2,
      maxItems: 6,
      items: {
        type: 'object',
        additionalProperties: false,
        required: ['kind', 'text'],
        properties: { kind: { type: 'string', enum: KINDS }, text: { type: 'string', minLength: 4, maxLength: 300 } },
      },
    },
  },
};

const line = (v, max) => (typeof v === 'string' ? v.replace(/\s+/g, ' ').replace(/^["«\s]+|["»\s]+$/g, '').slice(0, max) : '');
/** The object in an answer, even with words around it or a comma too many. */
export function objectIn(answer) {
  const t = String(answer || '');
  const s = t.slice(t.indexOf('{'), t.lastIndexOf('}') + 1);
  for (const x of [s, s.replace(/,\s*([}\]])/g, '$1').replace(/[“”]/g, '"')])
    try {
      const v = JSON.parse(x);
      if (v && typeof v === 'object' && !Array.isArray(v)) return v;
    } catch {
      // not an object yet
    }
  return null;
}

/** Field by field: what is right is kept, what is not is named, to be asked again. */
export function checkCard(v) {
  const name = line(v?.name, 60);
  const mission = line(v?.mission, 600);
  const steps = (Array.isArray(v?.steps) ? v.steps : [])
    .slice(0, 6)
    .map((s) => ({ kind: String(s?.kind || '').toLowerCase(), text: line(s?.text, 300) }))
    .filter((s) => KINDS.includes(s.kind) && s.text.length >= 4);
  const wrong = [];
  // A model that copies the instructions instead of filling them in.
  const copied = /^(\.{2,}|…|string|name|nom|mission|text|(mon |my |un |an )?(agent|assistant|bot))$/i;
  if (name.length < 2 || copied.test(name)) wrong.push('name');
  if (mission.length < 15 || copied.test(mission)) wrong.push('mission');
  if (steps.length < 2) wrong.push('steps');
  return {
    card: { name: wrong.includes('name') ? '' : name, mission: wrong.includes('mission') ? '' : mission, steps: wrong.includes('steps') ? [] : steps },
    wrong,
  };
}

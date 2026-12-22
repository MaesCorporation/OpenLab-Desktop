// "A one-page PDF", "four slides": what the user asked for is counted in the file itself, whoever made it.
import { tr } from '../i18n.mjs';

const NUMBERS = {
  un: 1,
  une: 1,
  one: 1,
  a: 1,
  deux: 2,
  two: 2,
  trois: 3,
  three: 3,
  quatre: 4,
  four: 4,
  cinq: 5,
  five: 5,
  six: 6,
  sept: 7,
  seven: 7,
  huit: 8,
  eight: 8,
  neuf: 9,
  nine: 9,
  dix: 10,
  ten: 10,
};
const N = `(\\d{1,2}|${Object.keys(NUMBERS)
  .filter((w) => w !== 'a')
  .join('|')})`;
const ONLY = '(?:seules?\\s+|single\\s+|only\\s+)?';
const SLIDES = new RegExp(`(?<![\\p{L}\\p{N}])${N}[\\s-]+${ONLY}(?:diapositives?|diapos?|slides?)(?!\\p{L})`, 'giu');
// Not "a document of 12 pages, as a PDF": the length of what is read is not the length of what is made.
const PAGES = [
  new RegExp(`(?<=pdf[^.;\\n]{0,40}(?:d[’']|de\\s|en\\s|sur\\s|of\\s|on\\s|in\\s|with\\s))${N}\\s+${ONLY}pages?(?!\\p{L}|\\s+(?:web|html))`, 'giu'),
  new RegExp(`(?<=(?<!\\p{L})(?:en|sur|in|on)\\s)${N}\\s+${ONLY}pages?(?!\\p{L}|\\s+(?:web|html))`, 'giu'),
  new RegExp(`(?<![\\p{L}\\p{N}])${N}-page(?!\\p{L}|\\s+(?:web|html))`, 'giu'),
];
const read = (text, patterns) => {
  const all = new Set(patterns.flatMap((p) => [...text.matchAll(p)].map((m) => NUMBERS[m[1].toLowerCase()] || Number(m[1]))));
  return all.size === 1 ? [...all][0] : 0; // two lengths: which one is meant is not guessed
};

/**
 * @param {string} asked the user's own words
 * @returns {number} slides wanted, or the most pages; 0 when it was not said
 */
export const countAsked = (asked, ext) => (ext === 'pptx' ? read(asked, [SLIDES]) : ext === 'pdf' ? read(asked, PAGES) : 0);

/** What is really in the file; 0 when it cannot be read. */
export async function countIn(name, data) {
  try {
    if (/\.pdf$/i.test(name)) {
      const { getDocumentProxy } = await import('unpdf');
      const pdf = await getDocumentProxy(new Uint8Array(data));
      const { numPages } = pdf;
      await pdf.destroy?.();
      return numPages;
    }
    if (/\.pptx$/i.test(name)) {
      const { default: JSZip } = await import('jszip');
      return Object.keys((await JSZip.loadAsync(data)).files).filter((f) => /^ppt\/slides\/slide\d+\.xml$/.test(f)).length;
    }
  } catch {
    // A file that cannot be opened is said elsewhere.
  }
  return 0;
}

const extOf = (name) => String(name).split('.').at(-1).toLowerCase();
const same = (a, b) => String(a).toLowerCase() === String(b).toLowerCase();
/** What was asked of this file: its own line, else the one that names no file. */
const lineOf = (wanted, name) => {
  const sized = wanted.filter((f) => f.count && f.ext === extOf(name));
  return sized.find((f) => f.name && same(f.name, name)) || sized.find((f) => !f.name);
};
/** A PDF may be shorter: the user gave the most it can take. */
const right = (ext, is, asked) => (ext === 'pdf' ? is <= asked : is === asked);
const length = (n, ext) => (ext === 'pdf' ? `${n} page${n > 1 ? 's' : ''}` : tr(`${n} diapositive${n > 1 ? 's' : ''}`, `${n} slide${n > 1 ? 's' : ''}`));
const how = (ext, n) =>
  ext === 'pdf'
    ? tr(`une page tient environ 350 mots, donc ${n * 350} mots au plus`, `one page holds about 350 words, so ${n * 350} words at most`)
    : tr(
        `un seul appel, avec ${n} titres « # » dans « content », un par diapositive, et 3 à 8 lignes sous chacun`,
        `one call only, with ${n} “#” headings in “content”, one for each slide, and 3 to 8 lines under each`
      );

/** What makeFile() is asked. */
export const limitsOf = (wanted, name) => {
  const line = lineOf(wanted, name);
  return !line ? {} : line.ext === 'pdf' ? { pages: line.count } : { slides: line.count };
};

/** Said with the question, so that the first try is the right one. */
export const sizeHint = (wanted) => {
  const sized = wanted.filter((f) => f.count);
  if (!sized.length) return '';
  const list = sized.map((f) => `${f.name || `.${f.ext}`} : ${length(f.count, f.ext)} (${how(f.ext, f.count)})`).join(' ; ');
  return tr(`Longueurs demandées, vérifiées par OpenLab. ${list}.`, `Lengths asked for, checked by OpenLab. ${list}.`);
};

/**
 * The files whose length is not the one asked for.
 * @param {{wanted:{name:string, ext:string, count?:number}[], files:{name:string, data:Buffer}[]}} p
 * @returns {Promise<{name:string, ext:string, asked:number, is:number}[]>}
 */
export async function wrongSizes({ wanted, files }) {
  const out = [];
  // Made twice under one name: only the last one is given.
  for (const f of new Map(files.map((f) => [f.name, f])).values()) {
    const line = lineOf(wanted, f.name);
    if (!line) continue;
    const is = await countIn(f.name, f.data);
    if (is && !right(line.ext, is, line.count)) out.push({ name: f.name, ext: line.ext, asked: line.count, is });
  }
  return out;
}

const refusals = new WeakMap(); // of one answer: its list of wanted files → name → what was refused
/**
 * A file of the wrong length is not joined, and the model is told at once what to change; twice, then it is taken as it is.
 * One that is already right is never written over by a wrong one.
 * @param {{wanted:object[], name:string, is:number, content?:string, files:{name:string, data:Buffer}[]}} p `files`: made so far in this answer
 * @returns {Promise<string>} why it is refused, or ''
 */
export async function refusedSize({ wanted, name, is, content, files }) {
  const ext = extOf(name);
  const line = lineOf(wanted, name);
  if (!line) {
    // One deck was asked for, by its name: a model that makes one file for each slide.
    const asked = wanted.filter((f) => f.count && f.ext === ext);
    if (!asked.length || wanted.some((f) => f.ext === ext && (!f.name || same(f.name, name)))) return '';
    return tr(
      `Fichier non créé : l’utilisateur a demandé ${asked.map((f) => `${f.name}, ${length(f.count, ext)} dans ce seul fichier`).join(' ; ')}. Ne crée pas ${name}. ${asked[0].name} : ${how(ext, asked[0].count)}.`,
      `File not made: the user asked for ${asked.map((f) => `${f.name}, ${length(f.count, ext)} in this one file`).join('; ')}. Do not make ${name}. ${asked[0].name}: ${how(ext, asked[0].count)}.`
    );
  }
  if (!is || right(ext, is, line.count)) return '';
  const before = files.findLast((f) => same(f.name, name));
  if (before && right(ext, await countIn(before.name, before.data), line.count))
    return tr(
      `Fichier non remplacé : ${name} existe déjà et il est bon (${length(line.count, ext)}). Celui-ci en aurait ${is}. N’y touche plus, et termine ta réponse.`,
      `File not replaced: ${name} is already there and right (${length(line.count, ext)}). This one would have ${is}. Leave it, and end your answer.`
    );
  const seen = refusals.get(wanted) || new Map();
  refusals.set(wanted, seen);
  const { times = 0, text = null } = seen.get(name.toLowerCase()) || {};
  // The same text once more: it will not do better. A file of the wrong length, and said so, is better than none.
  if (times >= 2 || text === content) return '';
  seen.set(name.toLowerCase(), { times: times + 1, text: content });
  return tr(
    `Fichier non créé : ${name} aurait ${length(is, ext)}, l’utilisateur en veut ${line.count}. Recommence maintenant, sous le même nom : ${how(ext, line.count)}.`,
    `File not made: ${name} would have ${length(is, ext)}, the user wants ${line.count}. Do it again now, under the same name: ${how(ext, line.count)}.`
  );
}

const each = (list) =>
  list
    .map((f) => tr(`${f.name} fait ${length(f.is, f.ext)}, au lieu de ${f.asked}`, `${f.name} has ${length(f.is, f.ext)}, instead of ${f.asked}`))
    .join(' ; ');
/** Said to the model at the end of its answer, once. */
export const askSize = (list) =>
  tr(
    `[Rappel d’OpenLab] ${each(list)}. Refais-le maintenant avec l’outil sandbox_file, sous le même nom : ${list.map((f) => `${f.name}, ${how(f.ext, f.asked)}`).join(' ; ')}. Garde les mêmes chiffres. Redonne ensuite ta réponse entière à l’utilisateur, sans parler de ce rappel.`,
    `[Reminder from OpenLab] ${each(list)}. Make it again now with the sandbox_file tool, under the same name: ${list.map((f) => `${f.name}, ${how(f.ext, f.asked)}`).join('; ')}. Keep the same figures. Then give your whole answer to the user again, without speaking of this reminder.`
  );
/** Said to the user when it is still so. */
export const stillWrong = (list) => list.length > 0 && tr(`**Vérifié par OpenLab :** ${each(list)}.`, `**Checked by OpenLab:** ${each(list)}.`);

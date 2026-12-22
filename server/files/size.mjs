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

/**
 * The files whose length is not the one asked for. A PDF may be shorter: the user gave the most it can take.
 * @param {{sizes:{pdf?:number, pptx?:number}, files:{name:string, data:Buffer}[]}} p
 * @returns {Promise<{name:string, ext:string, asked:number, is:number}[]>}
 */
export async function wrongSizes({ sizes, files }) {
  const out = [];
  // Made twice under one name: only the last one is given.
  for (const f of new Map(files.map((f) => [f.name, f])).values()) {
    const ext = f.name.split('.').at(-1).toLowerCase();
    const asked = sizes[ext];
    if (!asked) continue;
    const is = await countIn(f.name, f.data);
    if (is && (ext === 'pdf' ? is > asked : is !== asked)) out.push({ name: f.name, ext, asked, is });
  }
  return out;
}

const length = (n, ext) =>
  ext === 'pdf'
    ? tr(`${n} page${n > 1 ? 's' : ''}`, `${n} page${n > 1 ? 's' : ''}`)
    : tr(`${n} diapositive${n > 1 ? 's' : ''}`, `${n} slide${n > 1 ? 's' : ''}`);

/** Said to the model, once. */
export const askSize = (list) =>
  tr(
    `[Rappel d’OpenLab] ${list.map((f) => `${f.name} fait ${length(f.is, f.ext)}, l’utilisateur en a demandé ${f.asked}`).join(' ; ')}. Refais-le maintenant avec l’outil sandbox_file, sous le même nom${list.some((f) => f.ext === 'pptx') ? ' (une diapositive par titre « ## », la première avec « # »)' : ''}${list.some((f) => f.ext === 'pdf') ? ' (texte plus court : une page tient environ 350 mots)' : ''}. Garde les mêmes chiffres. Redonne ensuite ta réponse entière à l’utilisateur, sans parler de ce rappel.`,
    `[Reminder from OpenLab] ${list.map((f) => `${f.name} has ${length(f.is, f.ext)}, the user asked for ${f.asked}`).join('; ')}. Make it again now with the sandbox_file tool, under the same name${list.some((f) => f.ext === 'pptx') ? ' (one slide for each “##” heading, the first one with “#”)' : ''}${list.some((f) => f.ext === 'pdf') ? ' (a shorter text: one page holds about 350 words)' : ''}. Keep the same figures. Then give your whole answer to the user again, without speaking of this reminder.`
  );
/** Said to the user when it is still so. */
export const stillWrong = (list) =>
  list.length > 0 &&
  tr(
    `**Vérifié par OpenLab :** ${list.map((f) => `${f.name} fait ${length(f.is, f.ext)}, vous en demandiez ${f.asked}`).join(' ; ')}.`,
    `**Checked by OpenLab:** ${list.map((f) => `${f.name} has ${length(f.is, f.ext)}, you asked for ${f.asked}`).join('; ')}.`
  );

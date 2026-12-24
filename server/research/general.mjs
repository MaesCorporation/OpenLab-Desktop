// The sentences of a report that state something with neither a source nor a figure. The code tells apart those that state
// nothing (an announcement, a question, an advice…), compares the quantities said in words with the figures that were
// checked, and finds the passage of the sources that speaks most of the others. In doubt, a sentence is a fact.
import { aboutFile, fold } from './text.mjs';
import { piecesOf } from './cards.mjs';
import { bm25, wordsOf } from './rank.mjs';

export const flat = (s) => fold(s).replace(/[’]/g, "'").replace(/\s+/g, ' ');
const stems = (s) => [
  ...new Set(
    wordsOf(s)
      .filter((w) => !/^\d+$/.test(w))
      .map((w) => w.slice(0, 6))
  ),
];

const LINK =
  '^(?:(?:cependant|toutefois|neanmoins|en revanche|par contre|de plus|en outre|par ailleurs|enfin|egalement|ainsi|donc|pour (?:autant|finir)|however|moreover|also|finally|therefore|in addition),? )?';
const rule = (x) => new RegExp(LINK + x);
/** What it says is about the report, its plan or its tables. */
const ANNOUNCES = [
  // Written by OpenLab itself when no model could.
  /^(?:resume (?:provisoire, )?assemble|(?:provisional )?summary,? put together|parties (?:non )?traitees|parts (?:not )?covered)\b/,
  rule(
    '(?:ce|cette|le present|la presente|this|the present) (?:rapport|etude|partie|section|chapitre|synthese|document|note|report|study|part|chapter|summary)\\b'
  ),
  rule(
    '(?:le|les|ce|ces|the|this|these) (?:tableau|tableaux|graphique|graphiques|schema|liste|points?|tables?|charts?|lists?) (?:ci-dessous|ci-dessus|ci-apres|suivants?|below|above|following|qui suit|qui suivent)\\b'
  ),
  rule("(?:voici|voyons|passons|abordons|examinons|rappelons|here (?:is|are)|let us|let's)\\b"),
  /\b(?:ci-dessous|ci-dessus|ci-apres)\b.{0,60}(?:presente|resume|synthetise|detaille|recapitule)|(?:presente|resume|synthetise|detaille|recapitule)\w*\b.{0,40}\b(?:ci-dessous|ci-dessus|ci-apres)\b/,
];
const GOES_ON = rule(
  '(?:il|elle|ils|elles|it|they) (?:\\w+ )?(?:examine|presente|detaille|aborde|traite|couvre|analyse|decrit|explique|compare|precise|donne|mentionne|identifie|covers?|describes?|presents?|examines?|explains?|details?)'
);
const NOT_FILE = rule("(?:il|elle|ils|elles|it|they) (?:ne |n')(?:\\w+ ){0,2}?(?:detaill|precis|mentionn|indiqu|donn|dis|fourni|permett)");
/** The sources seen as documents: “the sources allow to compare…”. */
const OF_FILE = [
  rule(
    '(?:les|ces|the) (?:sources|documents|textes|extraits|extracts|texts)(?: \\w+)? (?:permettent|suffisent|se contentent|se limitent|se concentrent|allow|focus)\\b'
  ),
  rule('(?:le|the) (?:dossier|file) (?:permet|contient|allows|holds)\\b'),
  // “…are not detailed (in the sources)”, at the end: what the file lacks.
  /\b(?:ne sont pas|n'est pas|n'ont pas ete|n'a pas ete|are not|is not) (?:\w+ )?(?:detaill|precis|fourni|mentionn|disponible|indiqu|detailed|specified|provided|mentioned|available|given)\w*(?: (?:dans|par|in|by) (?:les |le |ces |the |these )?(?:sources|extraits|documents|textes|dossier|extracts|texts|file)\b[^.]{0,30})?\.?$/,
];
const ADVICE = [
  rule(
    '(?:pour [^,.;]{3,120}, )?(?:il (?:est|serait|parait|semble) (?:donc |ainsi |vivement |fortement )?(?:essentiel|important|recommande|conseille|preferable|prudent|utile|imperatif|necessaire|judicieux|souhaitable|indispensable) d|il (?:faut|faudrait|convient|vaut mieux|reste a)\\b|it (?:is|would be) (?:essential|important|advisable|better|wise|useful|necessary|best) to\\b|(?:you|we) should\\b)'
  ),
  rule(
    '(?:nous (?:recommandons|conseillons|suggerons|proposons)|we (?:recommend|suggest|advise|propose)|mieux vaut|pensez a|verifiez|demandez|comparez|privilegiez|evitez)\\b'
  ),
  /^[^.:]{2,60} : (?:il (?:est (?:essentiel|imperatif|recommande|conseille|important)|faut|convient)\b|pensez|evitez|veillez)/,
];
const OPINION =
  /\b(?:a notre avis|a mon avis|selon nous|nous (?:estimons|pensons|jugeons)|l'equipe (?:estime|pense|juge|considere)\w*|on peut (?:penser|supposer|estimer|en deduire)|in our (?:view|opinion)|we (?:think|believe|estimate)|the team (?:thinks|believes|estimates|considers))\b/;

/**
 * Why a sentence needs no proof: '' when it states a fact.
 * @param {string} text  without its marks
 * @param {{part?:string, before?:string}} [o]  its part of the report; why the sentence just before needed none
 */
export function needsNone(text, { part = '', before = '' } = {}) {
  const t = flat(text);
  if (!/\p{L}{2}/u.test(t) || /[:：]\s*\**$/.test(text) || /^\*?(?:voir|see) [«“"]/.test(t)) return 'lead';
  if (/[?？]\s*$/.test(text)) return 'question';
  // A subtitle: a few words, no end of sentence.
  if (!/[.!…;]["»”)\s]*$/.test(text) && t.split(' ').length <= 8) return 'title';
  if (/^(?:manque|missing)\s*:/.test(t) || aboutFile(text) || OF_FILE.some((re) => re.test(t)) || (before === 'file' && NOT_FILE.test(t))) return 'file';
  if (ANNOUNCES.some((re) => re.test(t)) || (before === 'announcement' && GOES_ON.test(t))) return 'announcement';
  // A share said in words is a figure: neither an opinion nor an introduction makes it true.
  if (quantityOf(text)) return '';
  if (ADVICE.some((re) => re.test(t))) return 'advice';
  if (OPINION.test(t) || part === 'estimates') return 'opinion';
  return part === 'intro' ? 'introduction' : '';
}

// --- Quantities said in words -------------------------------------------------------------------------------------

const QUANTITIES = [
  [/\b(?:plus|davantage) de la moitie\b|\bmore than half\b|\bover half\b/, [50.01, 100]],
  [/\b(?:moins de|pas) la moitie\b|\bless than half\b|\bunder half\b/, [0, 49.99]],
  [/\b(?:pres|proche) de la moitie\b|\b(?:nearly|almost|close to) half\b/, [40, 50]],
  [/\b(?:deux|2) tiers\b|\btwo[ -]thirds\b/, [62, 71]],
  [/\b(?:trois|3) quarts\b|\bthree[ -]quarters\b/, [71, 79]],
  [/\bplus d'un tiers\b|\bmore than a third\b/, [33, 50]],
  [/\bmoins d'un tiers\b|\bless than a third\b/, [0, 33.5]],
  [/\bun tiers\b|\b(?:a|one)[ -]third\b/, [29, 37]],
  [/\bplus d'un quart\b|\bmore than a quarter\b/, [25, 40]],
  [/\bmoins d'un quart\b|\bless than a quarter\b/, [0, 25]],
  [/\bun quart\b|\b(?:a|one)[ -]quarter\b/, [21, 29]],
  [/\bla moitie\b|\bhalf (?:of|the)\b/, [45, 55]],
  [/\b(?:la plupart|la (?:grande |large )?majorite|majoritairement)\b|\b(?:most of|(?:the|a) (?:large |vast )?majority)\b/, [50.01, 100]],
  [/\b(?:une (?:petite |faible )?minorite)\b|\ba (?:small )?minority\b/, [0, 49.99]],
  [/\b(?:a|ont|avait|avaient) (?:plus que |presque |quasiment )?double\b|\bdoubled\b/, [85, 125], 'growth'],
  [/\b(?:a|ont|avait|avaient) (?:plus que |presque |quasiment )?triple\b|\btripled\b/, [180, 230], 'growth'],
];
const GROWS = /(?:hausse|progress|augment|croissance|bond|baisse|recul|chut|diminu|increas|\bris(?:e|en)\b|\brose\b|grew|growth|fell|drop|declin|passe\w* de)/;
/** The words that say the quantity, not what is counted. */
const SAYING =
  /\b(?:plus|moins|davantage|pres|proche|de la|moitie|tiers|quarts?|deux|trois|plupart|majorite|minorite|majoritairement|grande|large|petite|faible|double|triple|half|thirds?|quarters?|most|majority|minority|vast|small|doubled|tripled|nearly|almost|over)\b/g;
export const denied = (t) =>
  /\bn(?:e |')(?:[\w']+ ){1,3}?(?:pas|plus|aucun|jamais|guere)\b|\bn(?:e |')\w+ encore\b|\b(?:sans|not|without|never|no longer|none)\b|n't\b/.test(t);

/** @returns {{range:number[], growth:boolean}|null} */
export function quantityOf(text) {
  const t = flat(text);
  const found = QUANTITIES.find(([re]) => re.test(t));
  return found ? { range: found[1], growth: found[2] === 'growth' } : null;
}

/** “This means that…”: it says again what the sentence before it says. */
export const followsOn = (text) =>
  /^(?:cela|ceci|c'est|soit|autrement dit|en d'autres termes|ce(?:t|tte|s)? [^,.]{2,60}?|this|that|in other words|these [^,.]{2,60}?)\b[^,.]{0,20}\b(?:signifie|indique|montre|veut dire|represente|implique|dire|termes|means|shows|indicates|suggests)\b/.test(
    flat(text)
  );

/**
 * A quantity in words beside a sentence with a percentage on the same thing: 'yes', 'no', or '' when nothing can be
 * compared. “More than half has no access” beside “52 % have access” is 48 %: no.
 * @param {boolean} [near]  the other sentence is just before and this one goes on from it: the words may differ
 */
export function agrees(text, other, near = false) {
  const q = quantityOf(text);
  const [a, b] = [flat(text), flat(other)];
  const all = [...b.matchAll(/([+-]?\d+(?:[.,]\d+)?)\s*(?:%|pour ?cent|per ?cent)/g)].map((m) => Number(m[1].replace(',', '.')));
  if (!q || all.length !== 1 || GROWS.test(b) !== q.growth) return '';
  const [mine, theirs] = [stems(a.replace(SAYING, ' ')), new Set(stems(b))];
  const same = mine.filter((w) => theirs.has(w)).length;
  if (!near && (same < 2 || same < mine.length * 0.5)) return '';
  const x = q.growth || denied(a) === denied(b) ? all[0] : 100 - all[0];
  return x >= q.range[0] && x <= q.range[1] ? 'yes' : 'no';
}

/** The checked sentence that already says it, in almost the same words. */
export function saidIn(text, checks) {
  const mine = stems(text);
  if (mine.length < 3) return null;
  let best = null;
  for (const c of checks) {
    const there = new Set(stems(c.text));
    const part = mine.filter((w) => there.has(w)).length / mine.length;
    if (part >= 0.75 && denied(flat(text)) === denied(flat(c.text)) && (!best || part > best.part)) best = { c, part };
  }
  return best?.c || null;
}

// --- Its passage --------------------------------------------------------------------------------------------------

/** The sources cut in pieces, once for all the sentences. */
export const pagesOf = (sources) =>
  sources
    .filter((x) => x.content)
    .flatMap((x) => {
      const pieces = piecesOf(x.content);
      return pieces.map((p, i) => ({
        n: x.n,
        text: p.text,
        words: new Set(stems(p.text)),
        whole: () => [pieces[i - 1]?.text, p.text, pieces[i + 1]?.text].filter(Boolean).join(' ').replace(/\s+/g, ' '),
      }));
    });

const NEAR = 30;
/**
 * The passage that speaks most of a sentence, with what is around it; null when none holds half of its words.
 * @param {number} [few]  how many words are enough, when the figures of the sentence already point at these pages
 */
export function passageFor(text, pages, few = 0) {
  const mine = stems(text);
  const least = few || Math.max(2, Math.ceil(mine.length / 2));
  const close = pages
    .map((p) => ({ p, same: mine.filter((w) => p.words.has(w)).length }))
    .filter((x) => x.same >= Math.max(2, least - 2))
    .sort((a, b) => b.same - a.same)
    .slice(0, NEAR);
  if (!close.length) return null;
  const scores = bm25(
    text,
    close.map((x) => x.p.text)
  );
  const [best] = close
    .map((x, i) => {
      const whole = x.p.whole();
      const words = new Set(stems(whole));
      return { n: x.p.n, text: whole.slice(0, 900), same: mine.filter((w) => words.has(w)).length, score: scores[i] };
    })
    .filter((x) => x.same >= least)
    .sort((a, b) => b.score - a.score);
  // `close`: it speaks of the same thing for sure; else it can confirm, it cannot contradict.
  return best ? { n: best.n, text: best.text, close: best.same >= mine.length * 0.7 } : null;
}

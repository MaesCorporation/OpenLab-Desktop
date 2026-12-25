// Everything OpenLab checks or builds by itself in a study: reading a page, finding who speaks to whom, comparing
// a sentence with its source, writing the page of the report. No model decides anything here.
import { tr } from '../i18n.mjs';
import { numbersIn } from '../projects/studies.mjs';

// --- A web page as text: a scan of its tags, never shown as a page ---

const SKIP = new Set(['script', 'style', 'noscript', 'svg', 'template', 'nav', 'footer', 'form', 'iframe', 'button', 'select']);
const BLOCK = new Set([
  'p',
  'div',
  'br',
  'li',
  'ul',
  'ol',
  'tr',
  'table',
  'h1',
  'h2',
  'h3',
  'h4',
  'h5',
  'h6',
  'section',
  'article',
  'header',
  'main',
  'aside',
  'dt',
  'dd',
  'blockquote',
  'pre',
  'title',
]);
const ENTITY = {
  nbsp: ' ',
  amp: '&',
  lt: '<',
  gt: '>',
  quot: '"',
  apos: "'",
  euro: '€',
  eacute: 'é',
  egrave: 'è',
  agrave: 'à',
  ecirc: 'ê',
  ccedil: 'ç',
  ugrave: 'ù',
  ocirc: 'ô',
  icirc: 'î',
  acirc: 'â',
  rsquo: '’',
  lsquo: '‘',
  laquo: '«',
  raquo: '»',
  hellip: '…',
  ndash: '–',
  mdash: '—',
  deg: '°',
  middot: '·',
};
const decode = (s) =>
  s.replace(/&(#x[0-9a-f]{1,6}|#\d{1,7}|[a-z]{2,8});/gi, (all, e) => {
    if (e[0] !== '#') return ENTITY[e.toLowerCase()] ?? all;
    const code = e[1].toLowerCase() === 'x' ? parseInt(e.slice(2), 16) : Number(e.slice(1));
    return code > 31 && code < 0x110000 ? String.fromCodePoint(code) : ' ';
  });

export function pageText(html) {
  const s = String(html || '');
  let out = '';
  let title = '';
  let inTitle = false;
  let i = 0;
  while (i < s.length) {
    const lt = s.indexOf('<', i);
    const piece = lt < 0 ? s.slice(i) : s.slice(i, lt);
    if (inTitle) title += piece;
    else out += piece;
    if (lt < 0) break;
    if (s.startsWith('<!--', lt)) {
      const end = s.indexOf('-->', lt + 4);
      i = end < 0 ? s.length : end + 3;
      continue;
    }
    const gt = s.indexOf('>', lt);
    if (gt < 0) break;
    const closing = s[lt + 1] === '/';
    const name = /^[a-z][a-z0-9]*/i.exec(s.slice(lt + (closing ? 2 : 1), lt + 14))?.[0].toLowerCase() || '';
    i = gt + 1;
    if (name === 'title') inTitle = !closing;
    if (BLOCK.has(name)) out += '\n';
    if (!closing && SKIP.has(name) && s[gt - 1] !== '/') {
      const end = s.toLowerCase().indexOf(`</${name}`, i);
      i = end < 0 ? s.length : s.indexOf('>', end) + 1 || s.length;
    }
  }
  const tidy = (t) =>
    decode(t)
      .replace(/[^\S\n]+/g, ' ')
      .replace(/ ?\n ?/g, '\n')
      .replace(/\n{2,}/g, '\n')
      .trim();
  return { title: tidy(title).slice(0, 200), text: tidy(out) };
}

// --- What a member of the team wrote ---

/** Without the thinking some models leave in their answer. */
export const spoken = (s) => {
  const t = String(s || '');
  const end = t.lastIndexOf('</think>');
  return (end >= 0 ? t.slice(end + 8) : t).trim();
};

const REQUEST =
  /^(?:fai(?:s|tes)|[ée]cri(?:s|vez)|r[ée]digez?|pr[ée]parez?|donnez?|write|make|prepare|give|do)(?:[- ](?:moi|nous|me|us))? (?:une?|an?) [^.:?!]{0,30}?(?:rapport|[ée]tude|dossier|report|study)\b[^.:?!]{0,40}? (?:sur|about|on) (?=\p{L}{2})/iu;
/** The subject without the request: “Write a very detailed report on X” speaks of X. */
export const subjectOf = (question) => {
  const s = String(question ?? '')
    .trim()
    .replace(REQUEST, '');
  return s.charAt(0).toUpperCase() + s.slice(1);
};

export const fold = (s) => String(s).normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().trim();

/**
 * Lines addressed to someone: "@Analyste : …" asks, "DÉSACCORD @Analyste : …" contradicts.
 * @param {{key:string, name:string}[]} team
 */
export function addressed(body, team) {
  const names = [...team].sort((a, b) => b.name.length - a.name.length);
  const out = { asks: [], disagreements: [], rest: [] };
  for (const line of String(body || '').split('\n')) {
    const bare = line.replace(/^[\s>*\-•\d.)]+/, '').replace(/\*\*/g, '');
    const m = /^(D[ÉE]SACCORD|DISAGREEMENT)?\s*:?\s*@\s*(.+)$/i.exec(bare);
    const who = m && names.find((n) => fold(m[2]).startsWith(fold(n.name)));
    if (!who) {
      out.rest.push(line);
      continue;
    }
    const said = m[2]
      .slice(who.name.length)
      .replace(/^[\s:,\-–—]+/, '')
      .trim();
    if (said.length < 6) continue;
    (m[1] ? out.disagreements : out.asks).push({ to: who.key, text: said.slice(0, 900) });
  }
  return { ...out, rest: out.rest.join('\n').trim() };
}

/** Files written in an answer: ```csv fichier=prix.csv … ```. They are kept as text, never run. */
export function filesOf(body) {
  const files = [];
  const rest = String(body || '').replace(/```[\w+-]*[ \t]+(?:fichier|file)=([\w.-]{1,80})[ \t]*\n([\s\S]*?)```/g, (_all, name, content) => {
    if (/^\.|\.(exe|bat|cmd|ps1|msi|scr|com|vbs)$/i.test(name) || !content.trim()) return '';
    files.push({ name, content: content.slice(0, 400_000) });
    return `(${name})`;
  });
  return { files, rest };
}

// --- Sentences and their sources ---

const CITE = /\[\s*(?:S\s*)?\d+(?:\s*[,;]\s*(?:S\s*)?\d+)*\s*\]/gi;
export const citations = (s) => [...new Set([...String(s).matchAll(CITE)].flatMap((m) => [...m[0].matchAll(/\d+/g)].map((d) => Number(d[0]))))];
/** Not after a word cut short: “env. 300 €” is one sentence, “article R. 181-16” too. */
const sentences = (s) =>
  String(s)
    .split(
      /(?<=[.!?…](?:\s*\[[^\]]*\])*)(?<!(?:^|[\s(])(?:env|approx|cf|ex|art|fig|vs|av|p|no|M|MM|Mme|Dr|Mr|Mrs|Ms|St|e\.g|i\.e)\.)(?<![\s(][RLD]\.(?=\s+\d))\s+(?=[\p{Lu}«"(\d*-])|\n+/u
    )
    .map((x) => x.trim())
    .filter(Boolean);

/** Figures worth a source: a share, a price, a count. Not a year, a rank, a week of a plan or a size of company. */
export const figures = (s) => {
  const t = String(s)
    .replace(CITE, ' ')
    .replace(/^\s*(?:[-*•]|\d+[.)])\s+/, '')
    .replace(/(?:[≤≥<>]\s*|\b(?:semaines?|weeks?|jours?|days?|étapes?|steps?)\s+)\d+(?:\s*[-–‑]\s*\d+)?/gi, ' ')
    .replace(/\d+\s*[-–‑]\s*\d+\s*(?:salariés|employees|jours|days|semaines|weeks|mois|months)/gi, ' ');
  const strong = new Set([...t.matchAll(/([-−]?\d[\d\s.,]*)\s*(?:%|€|\$|euros?|dollars?|millions?|milliards?|billions?)/gi)].flatMap((m) => numbersIn(m[1])));
  return numbersIn(t).filter((n) => strong.has(n) || !Number.isInteger(n) || (Math.abs(n) > 12 && !(n >= 1900 && n <= 2100)));
};

/** The ways models write a source, all turned into [S3]. */
export const tidyCites = (s, max = 999) =>
  String(s)
    .replace(/【\s*(S?\d+(?:\s*[,;]\s*S?\d+)*)[^】]*】/gi, '[$1]')
    // A list between brackets stays one list, however its commas are written; a bare “S3” gets its brackets.
    .replace(/\[[^[\]\n]{1,200}\]|\(S(\d{1,3})\)|(?<![\w[])S(\d{1,3})\b(?!\])/g, (all, a, b) => {
      if (a || b) return Number(a || b) > max ? all : `[S${a || b}]`;
      if (!/S\s?\d/i.test(all) || all.slice(1, -1).replace(/S?\s?\d{1,3}|\b(?:et|and)\b|[\s,;&]/gi, '')) return all;
      return `[${[...all.matchAll(/\d+/g)].map((d) => `S${d[0]}`).join(', ')}]`;
    })
    .replace(/(\[S\d+\])\(https?:[^)\s]*\)/g, '$1');

const LEAD =
  '^(?:(?:cependant|toutefois|neanmoins|pourtant|en revanche|par contre|de plus|en outre|par ailleurs|enfin|de meme|egalement|ainsi|or|mais|et|malheureusement|en conclusion|par consequent|however|moreover|also|finally|likewise|similarly|in addition|unfortunately|but|and|yet|therefore|besides),? )?(?:(?:bien que|although|though|while) (?:le sujet|la question|the subject|the question) [^,.]{1,120}, )?';
const OF_FILE =
  '(?: (?:(?:du|dans le|dans ce|de ce) dossier|in the file|of the file|from the file|disponibles?|consulte(?:e|es|s)?|fourni(?:e|es|s)?|citees?|officielles?|available|provided|consulted|cited|official))*';
const NOT_FR = "(?: ne | n')(?:(?:les?|la|nous|en|y|a|est|sont|ont|ete|l'|pas|donc|clairement|directement) ?)*";
const GIVE_FR =
  '(?:fourni|precis|detaill|donne|mentionn|indiqu|dit\\b|disent|parl|perme|quantifi|traite|cite|evoqu|abord|contien|couvr|repond|distingu|expliqu|compar|trouv|disponible)';
const GIVE_EN =
  '(?:give|detail|specif|mention|say|state|provide|cover|quantif|explain|allow|indicate|tell|cite|address|discuss|contain|describe|compare|distinguish|clarif)';
const ABOUT_FILE = [
  `aucune (?:autre |des )?sources?${OF_FILE}${NOT_FR}${GIVE_FR}`,
  // “No data shows that…” is a claim about the world: only what is not given, or not in the file, speaks of the file.
  `aucune? (?:donnee|information|chiffre|element)\\b[^,.;:]{0,60}?${NOT_FR}(?:fourni|disponible|detaill|precis|donnee?s?\\b|trouv|mentionn|cite)`,
  `aucune? (?:donnee|information|chiffre|element)\\b[^,.;:]{0,40}? (?:dans|du|de) (?:(?:les?|ce|ces) )?(?:dossier|sources|documents)\\b[^,.;:]{0,40}?${NOT_FR}${GIVE_FR}`,
  `(?:le|ce) dossier${NOT_FR}${GIVE_FR}`,
  `(?:les|ces) (?:sources|documents|textes)${OF_FILE}${NOT_FR}${GIVE_FR}`,
  `(?:no|none of the) (?:other |available |official )?sources?${OF_FILE} (?:\\w+ly )?${GIVE_EN}`,
  `no (?:\\w+ ){0,2}(?:data|information|figures?) (?:in the (?:file|sources|documents)\\b|(?:is|are|was|were|has been|have been) (?:\\w+ly )?(?:available|provided|given|found)\\b)`,
  `the (?:file|sources?|documents?)${OF_FILE} (?:(?:do|does|did) not|don't|doesn't) (?:\\w+ly )?${GIVE_EN}`,
  `the (?:file|sources?|documents?)${OF_FILE} (?:gives?|provides?|contains?|offers?|ha(?:s|ve)) no\\b`,
].map((x) => new RegExp(`${LEAD}${x}`));
/**
 * “No source of the file details…”, “The sources do not say…”: it speaks of the file, not of the world. There is nothing to
 * compare with a passage. Not when it goes on with a fact: “…, but sales grew”.
 */
export const aboutFile = (s) => {
  const t = fold(s).replace(/’/g, "'").replace(/\s+/g, ' ');
  return (
    ABOUT_FILE.some((re) => re.test(t)) && !/[,;] ?(?:mais|tandis que|alors que|but|while|whereas) (?!(?:ne|aucun|sans|no|do|does|not|without)\b|n')/.test(t)
  );
};

/** Claims that carry a source, those with figures first. */
export function claimsOf(notes, max) {
  const seen = new Set();
  const all = [];
  for (const n of notes)
    for (const s of sentences(n.body)) {
      const cites = citations(s);
      const text = s
        .replace(CITE, '')
        .replace(/\*\*/g, '')
        .replace(/\s+/g, ' ')
        .replace(/^[-*•\s]+/, '')
        .trim();
      const key = fold(text);
      const nums = figures(s);
      if (!cites.length || text.length < 20 || seen.has(key) || (!nums.length && aboutFile(text))) continue;
      seen.add(key);
      all.push({ text: text.slice(0, 500), cites, by: n.author, figures: nums });
    }
  return all.sort((a, b) => Number(b.figures.length > 0) - Number(a.figures.length > 0)).slice(0, max);
}

/** The part of a source that speaks of a claim: around its figures, else around its rarest words. */
export function excerptFor(claim, source, size = 700) {
  const text = source.content || source.snippet || '';
  if (text.length <= size) return text;
  const low = fold(text);
  // Windows that say as much one after the other: the middle one, so that what was looked for is not at the edge.
  const step = Math.max(1, Math.floor(size / 4));
  let best = { at: 0, end: 0, score: 0 };
  const words = fold(claim.text)
    .split(/[^a-z0-9]+/)
    .filter((w) => w.length > 3);
  for (let at = 0; at < text.length; at += step) {
    const w = low.slice(at, at + size);
    const near = claim.figures.length ? readings(text.slice(at, at + size)) : null;
    // The same word in another language, or with another ending, often begins the same way.
    const score =
      words.reduce((sum, x) => sum + (w.includes(x) ? 1 : x.length > 5 && w.includes(x.slice(0, 5)) ? 0.5 : 0), 0) +
      claim.figures.filter((f) => near.has(f)).length * 4;
    if (score > best.score) best = { at, end: at, score };
    else if (score === best.score && at === best.end + step) best.end = at;
  }
  const from = best.score ? Math.min(Math.round((best.at + best.end) / 2), text.length - size) : 0;
  return text.slice(from, from + size);
}

const SCALES = [
  [/^\s*(?:millions?\b|M\s?[€$])/i, 1e6],
  [/^\s*(?:milliards?\b|billions?\b|Md\s?€|bn\b)/i, 1e9],
];
/** Every way to read a figure: “1,500” is 1.5 in French and 1500 in English, “1.5 million” is also 1,500,000. */
export function readings(s) {
  const t = String(s ?? '');
  const out = new Set();
  for (const m of t.matchAll(/(?<![\p{L}\p{N}.,])[-−]?\d+(?:[ \u00a0\u202f]\d{3}(?!\d))*(?:[.,]\d+)*/gu)) {
    const scale = SCALES.find(([re]) => re.test(t.slice(m.index + m[0].length, m.index + m[0].length + 12)))?.[1];
    for (const n of [...numbersIn(m[0]), ...(/^[-−]?\d{1,3}(?:[.,]\d{3})+$/.test(m[0]) ? [Number(m[0].replace('−', '-').replace(/[.,]/g, ''))] : [])]) {
      out.add(n);
      if (scale) out.add(n * scale);
    }
  }
  return out;
}

/** Every figure of the claim is in the text that was read. null when no text was read. */
export function figuresIn(claimFigures, sources) {
  if (!claimFigures.length) return true;
  const read = sources.filter((s) => s.content || s.snippet);
  if (!read.length) return null;
  const there = read.map((s) => readings(`${s.content} ${s.snippet}`));
  return claimFigures.every((f) => there.some((x) => x.has(f)));
}

/** Half of the meaning words of the sentence are in this passage. null when the sentence has none. */
export function wordsIn(sentence, passage) {
  const words = [
    ...new Set(
      fold(
        String(sentence)
          .replace(CITE, ' ')
          .replace(/https?:\/\/\S+/g, ' ')
      ).split(/[^a-z0-9]+/)
    ),
  ].filter((w) => w.length > 4);
  const at = fold(passage);
  return words.length ? words.filter((w) => at.includes(w.slice(0, Math.max(5, w.length - 2)))).length >= words.length / 2 : null;
}

/** Does the source speak of this? Its words, in one and the same place of its text. */
export function supports(sentence, source) {
  if (!source.content && !source.snippet) return false;
  return wordsIn(sentence, excerptFor({ text: sentence, figures: figures(sentence) }, source, 900)) ?? true;
}

const COMMON = {
  fr: 'les des est une dans pour avec sont qui aux sur du et ce cette par pas plus ont',
  en: 'the and of is for with are that this from by was were has have not to in it',
  es: 'los las del una para con por el y es más como que son se al',
  de: 'der die und das ist mit für von den ein eine auf nicht sind im zu',
  it: 'il gli della che per è sono nel una di con più non dei alla',
  pt: 'os uma para não com são em do da mais por dos ao um foi',
  nl: 'het een van en dat voor met zijn op niet de is te bij',
};
const LISTS = Object.entries(COMMON).map(([lang, words]) => [lang, new Set(words.split(' '))]);
/** The language of a text, from its small words; '' when it cannot be told. */
export function langOf(s) {
  const t = String(s || '');
  const letters = t.match(/\p{L}/gu)?.length || 0;
  if (letters > 20 && (t.match(/\p{Script=Latin}/gu)?.length || 0) < letters / 2) return 'other';
  const words = t.toLowerCase().match(/\p{L}+/gu) || [];
  const [first, second] = LISTS.map(([lang, list]) => [lang, words.filter((w) => list.has(w)).length]).sort((a, b) => b[1] - a[1]);
  return first[1] >= 3 && first[1] > second[1] ? first[0] : '';
}

/** A formula as some models write it, for a page that has no such language: "\\frac{a}{b}" is a / b. Code is left alone. */
const formula = (s) =>
  s
    // “$N(t)=N_0(1+r)^t$”; a price has no such sign between its dollars.
    .replace(/(\${1,2})(?=[^$\n]*[\\^_=])([^\s$](?:[^$\n]{0,300}?[^\s$])?)\1(?!\w)/g, '$2')
    .replace(/\\(?:text|mathrm|mathbf|operatorname)\{([^{}]*)\}/g, '$1')
    .replace(/\\frac\{([^{}]*)\}\{([^{}]*)\}/g, '($1) / ($2)')
    .replace(/\\times/g, '×')
    .replace(/\\cdot/g, '·')
    .replace(/\\approx/g, '≈')
    .replace(/\\[,;:! ]/g, ' ')
    .replace(/([\^_])\{\s*([^{}]*?)\s*\}/g, (_m, sign, x) => (x.length > 1 ? `${sign}(${x})` : `${sign}${x}`))
    .replace(/^[ \t]*\\[[\]][ \t]*\n?/gm, '')
    .replace(/\\[[\]()]/g, '');
export const plainMath = (s) =>
  String(s)
    .split(/(```[\s\S]*?(?:```|$)|`[^`\n]*`)/)
    .map((part, i) => (i % 2 ? part : formula(part)))
    .join('');

/** A mark taken out leaves no hole in a sentence that leans on it: « décrite dans [3] ». */
const LEANS = /(?<!\p{L})(?:dans|par|selon|de|avec|sur|voir|d’après|d'après|in|by|from|per|see|to|on)\s*$/iu;
const instead = (all, at, words) => (LEANS.test(all.slice(0, at)) ? words() : '');

/**
 * A disputed source stays beside a sentence only when its text really speaks of what the sentence says.
 * @param {(sentence:string) => object|undefined} [find]  the verdict of a sentence, see review.mjs
 */
export function withoutDisputed(md, sources, disputed, find = () => undefined) {
  if (!disputed.length) return String(md);
  const keep = (s) => (c, at, all) => {
    const sure = find(s)?.verdict === 'confirmed' ? find(s).read.map((r) => r.n) : [];
    const kept = citations(c).filter((n) => !disputed.includes(n) || sure.includes(n) || sources.some((x) => x.n === n && supports(s, x)));
    return kept.length ? `[${kept.map((n) => `S${n}`).join(', ')}]` : instead(all, at, () => tr('une source contestée', 'a disputed source'));
  };
  return String(md)
    .split('\n')
    .map((l) => sentences(l).reduce((out, s) => out.replace(s, () => s.replace(CITE, keep(s))), l))
    .join('\n');
}

/** The figures of an answer that are in nothing that was read or asked: worked out, or made up. */
export function strayFigures(answer, texts) {
  const there = new Set(texts.flatMap((t) => numbersIn(String(t))));
  return [...new Set(sentences(String(answer).replace(/https?:\/\/\S+/g, ' ')).flatMap(figures))].filter((n) => !there.has(n));
}

/**
 * A part of the report as it was written: its own title is not said twice, its titles stay under that of the part, and
 * a title left with nothing under it goes away.
 */
export function tidyPart(md, title) {
  const plain = (s) =>
    fold(s)
      .replace(/[^a-z0-9]+/g, ' ')
      .trim();
  const lines = String(md ?? '').split('\n');
  const heads = []; // [line, level], out of the code; a whole line in bold counts as the lowest title
  let fence = false;
  lines.forEach((l, i) => {
    if (/^\s*```/.test(l)) fence = !fence;
    else if (!fence && /^#{1,6}\s+\S/.test(l)) heads.push([i, /^#+/.exec(l)[0].length]);
    else if (!fence && /^\s*\*\*[^*]+\*\*\s*:?\s*$/.test(l)) heads.push([i, 9]);
  });
  const first = lines.findIndex((l) => l.trim());
  const gone = new Set(first >= 0 && lines.length > 1 && plain(lines[first]) === plain(title) ? [first] : []);
  const top = Math.min(...heads.filter(([i, n]) => n < 9 && !gone.has(i)).map(([, n]) => n));
  for (let h = heads.length - 1; h >= 0; h--) {
    const [i, level] = heads[h];
    if (gone.has(i)) continue;
    const next = heads.slice(h + 1).find(([j, n]) => n <= level && !gone.has(j))?.[0] ?? lines.length;
    if (!lines.slice(i + 1, next).some((l, k) => l.trim() && !gone.has(i + 1 + k))) gone.add(i);
    else if (level < 9 && top < 3) lines[i] = lines[i].replace(/^#+/, '#'.repeat(Math.min(6, level + 3 - top)));
  }
  return lines
    .filter((_l, i) => !gone.has(i))
    .join('\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

/**
 * A text sentence by sentence: titles, tables and code are not sentences. A line left with nothing goes away.
 * @param {(sentence:string) => string} change  what takes its place, '' to take it out
 */
export function mapSentences(md, change, other = (line) => line) {
  let fence = false;
  return String(md)
    .split('\n')
    .map((line) => {
      if (/^\s*```/.test(line)) fence = !fence;
      if (fence || /^\s*(#|\||```)/.test(line) || !line.trim()) return other(line);
      const lead = /^\s*(?:(?:[-*•]|\d+[.)])\s+)?/.exec(line)[0];
      const out = sentences(line.slice(lead.length)).map(change).filter(Boolean);
      return out.length ? lead + out.join(' ') : null;
    })
    .filter((line) => line !== null)
    .join('\n');
}

/** A sentence alone: without its sources, its bold, nor the mark of OpenLab. */
export const plainOf = (s) =>
  String(s)
    .replace(CITE, ' ')
    .replace(/\*\((?:non vérifié|not verified|contredit par sa source|contradicted by its source)\)\*/g, ' ')
    .replace(/\*\*|`/g, '')
    .replace(/\s+/g, ' ')
    .replace(/ +([.,])/g, '$1')
    .trim();

/** Around a sentence of the report that can be opened on the screen: “⟦3⟧…⟦/⟧”. Never in a file. */
export const unmarked = (md) => md.replace(/⟦(?:\d+|\/)⟧/g, '');

/**
 * Last check of a text of the report, by the code: a source that does not exist is taken out, and a sentence with a
 * figure that no cited source contains is marked as not verified. A sentence that has its verdict is marked by it.
 * @param {Set<number>} [known]  figures of the subject, or worked out by a program: they need no source
 * @param {(sentence:string) => object|undefined} [find]  the verdict of a sentence, see review.mjs
 * @param {boolean} [marked]  with the signs that let the screen open a sentence
 */
export function seal(md, sources, mark, known = new Set(), find = () => undefined, marked = false) {
  const by = new Map(sources.map((s) => [s.n, s]));
  return mapSentences(
    md,
    (s) => {
      const cited = citations(s)
        .map((n) => by.get(n))
        .filter(Boolean);
      const f = figures(s).filter((n) => !known.has(n));
      const c = find(s);
      const bad = c && c.why !== 'none' ? c.verdict === 'unverified' : f.length > 0 && (!cited.length || figuresIn(f, cited) === false);
      const shown = cite(s, by).replace(/ +([.,])(?=\s|$)/g, '$1');
      return `${c && marked ? `⟦${c.i}⟧${shown}⟦/⟧` : shown}${bad && !s.includes(mark) ? ` *(${mark})*` : ''}`;
    },
    (line) => cite(line, by)
  );
}
/** Its marks become links, and nothing else changes. */
export const linked = (md, sources) => cite(md, new Map(sources.map((s) => [s.n, s])));
/** Each mark becomes a link. A number that no source has goes away. */
const cite = (s, by) => s.replace(CITE, (c, at, all) => link(c, by) || instead(all, at, () => tr('une source introuvable', 'a source that was not found')));
const link = (marks, by) =>
  [...marks.matchAll(/\d+/g)]
    .map((d) => by.get(Number(d[0])))
    .filter(Boolean)
    .map((s) => (s.url ? `[[${s.n}]](${s.url})` : `[${s.n}]`))
    .join(' ');

// --- The report as a page ---

const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const inline = (s) => {
  const kept = [];
  const keep = (h) => `\uE000${kept.push(h) - 1}\uE001`;
  const t = String(s)
    .replace(/`([^`]+)`/g, (_m, c) => keep(`<code>${esc(c)}</code>`))
    .replace(/\[((?:\[[^[\]]*\]|[^[\]])+)\]\((https?:\/\/[^\s)]+)\)/g, (_m, text, url) => keep(`<a href="${esc(url)}" rel="noreferrer">${esc(text)}</a>`));
  return esc(t)
    .replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>')
    .replace(/(^|[\s(])\*([^*\s][^*]*)\*/g, '$1<em>$2</em>')
    .replace(/\uE000(\d+)\uE001/g, (_m, n) => kept[Number(n)]);
};

export function toHtml(md) {
  const out = [];
  const lines = String(md).split('\n');
  let list = '';
  const close = () => {
    if (list) out.push(`</${list}>`);
    list = '';
  };
  for (let i = 0; i < lines.length; i++) {
    const l = lines[i];
    if (/^\s*```/.test(l)) {
      close();
      const code = [];
      while (++i < lines.length && !/^\s*```/.test(lines[i])) code.push(lines[i]);
      out.push(`<pre><code>${esc(code.join('\n'))}</code></pre>`);
      continue;
    }
    const h = /^(#{1,4})\s+(.*)$/.exec(l);
    const item = /^\s*([-*•]|\d+[.)])\s+(.*)$/.exec(l);
    if (h) {
      close();
      out.push(`<h${h[1].length}>${inline(h[2])}</h${h[1].length}>`);
    } else if (/^\s*\|.*\|\s*$/.test(l)) {
      close();
      const rows = [];
      while (i < lines.length && /^\s*\|.*\|\s*$/.test(lines[i]))
        rows.push(
          lines[i++]
            .trim()
            .slice(1, -1)
            .split('|')
            .map((c) => c.trim())
        );
      i--;
      const head = rows[1]?.every((c) => /^:?-+:?$/.test(c));
      out.push(
        `<table>${rows
          .filter((_r, k) => !(head && k === 1))
          .map((r, k) => `<tr>${r.map((c) => (head && k === 0 ? `<th>${inline(c)}</th>` : `<td>${inline(c)}</td>`)).join('')}</tr>`)
          .join('')}</table>`
      );
    } else if (item) {
      const kind = /\d/.test(item[1]) ? 'ol' : 'ul';
      if (list !== kind) {
        close();
        out.push(`<${(list = kind)}>`);
      }
      out.push(`<li>${inline(item[2])}</li>`);
    } else if (l.trim()) {
      close();
      out.push(`<p>${inline(l)}</p>`);
    } else close();
  }
  close();
  return out.join('\n');
}

export const page = (title, md, lang) => `<!doctype html>
<html lang="${lang}"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>${esc(title)}</title>
<style>body{font:16px/1.6 system-ui,sans-serif;color:#1a1a1a;background:#fff;max-width:44rem;margin:0 auto;padding:2.5rem 1.25rem;text-align:left}h1{font-size:1.7rem;line-height:1.25}h2{font-size:1.2rem;margin-top:2rem}h3{font-size:1rem}a{color:#5b21b6}table{border-collapse:collapse;width:100%;font-size:.92rem}td,th{border:1px solid #ddd;padding:.4rem .6rem;text-align:left}pre{background:#f6f6f6;padding:.8rem;overflow-x:auto}em{color:#555}@media print{body{padding:0}}</style></head>
<body>
${toHtml(md)}
</body></html>
`;

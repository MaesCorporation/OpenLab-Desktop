// What the code can check by itself in the work of a specialist: totals and percentages worked out again, the references
// it names, and whether a text of law is in force when its page says so. Texts in, findings out: nothing is corrected.
import { tr } from '../i18n.mjs';
import { doiOf, flat } from './sources/_help.mjs';

const SPACES = /[\s\u00a0\u202f]/g;
const bare = (s) =>
  String(s ?? '')
    .replace(/\[\s*S?\d+(?:\s*[,;]\s*S?\d+)*\s*\](?:\([^)]*\))?/gi, ' ')
    .replace(/\*|`/g, '')
    .replace(/[ \u00a0\u202f]+/g, ' ')
    .trim();

/** One figure as it is written. null when it can be read in two ways. */
function numberOf(written, lang) {
  const t = String(written).replace(SPACES, '').replace('−', '-');
  const marks = t.match(/[.,]/g) || [];
  let n = t;
  if (new Set(marks).size === 2)
    n = t
      .split(marks.at(-1) === '.' ? ',' : '.')
      .join('')
      .replace(marks.at(-1), '.');
  else if (marks.length > 1) n = t.replace(/[.,]/g, '');
  else if (marks[0] === ',') n = lang === 'en' && /^[-+]?\d{1,3},\d{3}$/.test(t) ? t.replace(',', '') : t.replace(',', '.');
  else if (marks[0] === '.' && lang !== 'en' && /^[-+]?[1-9]\d{0,2}\.\d{3}$/.test(t)) return null;
  const value = Number(n);
  return Number.isFinite(value) ? { n: value, d: (/\.(\d+)$/.exec(n)?.[1] || '').length } : null;
}
/** A cell that holds one figure and its unit, nothing else. */
function cellOf(cell, lang) {
  const t = bare(cell);
  const m = /^[^\d]{0,3}?([-−+]?\d[\d\s\u00a0\u202f.,]*\d|[-−+]?\d)\s*([^\d\s.,]{0,8})$/.exec(t);
  const v = m && numberOf(m[1], lang);
  return v ? { ...v, pc: m[2].startsWith('%') } : null;
}
const half = (d) => 0.5 * 10 ** -d;
const said = (n) => String(Math.round(n * 1e4) / 1e4);

function tablesOf(md) {
  const out = [];
  let rows = [];
  for (const l of [...String(md).split('\n'), '']) {
    if (/^\s*\|.*\|\s*$/.test(l))
      rows.push(
        l
          .trim()
          .slice(1, -1)
          .split('|')
          .map((c) => c.trim())
      );
    else {
      if (rows.length > 2 && rows[1].every((c) => /^:?-+:?$/.test(c))) out.push({ head: rows[0].map(bare), body: rows.slice(2) });
      rows = [];
    }
  }
  return out;
}

const TOTAL = /^(?:total|totaux|somme|sum|ensemble)(?!\p{L})/iu;
const PART = /^(?:sous[- ]total|sub[- ]?total)/i;
/** Columns that nobody adds up. */
const NEVER = /unit|moyen|average|mean|taux|\brate|ann[ée]e|\byear|^n°|\brang|\brank|prix (?:au|par)|price per|\/\s?(?:kg|l|m²|h|km)(?![\p{L}])|date/iu;
const COUNT = /quantit|\bqt[ée]\b|\bqty\b|^nombre/i;
const EACH = /prix unitaire|\bp\.? ?u\.?(?![\p{L}])|unit price|price per unit/iu;
const AMOUNT = /^(?:total|montant|co[uû]t total|amount)/i;

function inTables(md, lang) {
  const out = [];
  for (const { head, body } of tablesOf(md)) {
    const cells = body.map((r) => r.map((c) => cellOf(c, lang)));
    const label = (i) => bare(body[i][0]);
    const at = (re) => head.findIndex((h, k) => k > 0 && re.test(h));
    let from = 0;
    body.forEach((row, i) => {
      if (!TOTAL.test(label(i))) return;
      const above = body.map((_r, k) => k).filter((k) => k >= from && k < i && !PART.test(label(k)));
      from = i + 1;
      row.forEach((_c, k) => {
        const stated = cells[i][k];
        if (!k || !stated || NEVER.test(head[k] || '')) return;
        const list = above.map((r) => cells[r][k]);
        // A cell that cannot be read: nothing is said of this column.
        if (list.length < 2 || list.some((v) => !v)) return;
        const real = list.reduce((n, v) => n + v.n, 0);
        const exact = !stated.pc && [stated, ...list].every((v) => !v.d);
        const near = exact ? 0.5 : [stated, ...list].reduce((n, v) => n + half(v.d), 0);
        const ok = Math.abs(real - stated.n) <= near + 1e-9;
        // Percentages that are no shares of one whole (growth, discount) have no sum: nothing is said of them.
        const pc = list.some((v) => v.pc);
        if (!ok && pc && stated.n && Math.abs(real - 100) > 5 && !/(?<!\p{L})(?:part|share|répartition)/iu.test(head[k] || '')) return;
        out.push({ kind: 'total', ok, text: `${label(i)}, ${head[k]}`, said: said(stated.n), real: said(real) });
        // The shares beside it, when there is one column of shares and this one only.
        const shares = head.flatMap((h, c) => (c > 0 && c !== k && /%|\bpart\b|\bshare\b/i.test(h) ? [c] : []));
        if (!ok || shares.length !== 1 || cells[i].filter((v, c) => c > 0 && v && c !== shares[0]).length !== 1 || !stated.n || stated.pc) return;
        for (const r of above) {
          const share = cells[r][shares[0]];
          if (!share) continue;
          const pc = (cells[r][k].n / stated.n) * 100;
          out.push({
            kind: 'share',
            ok: Math.abs(pc - share.n) <= half(share.d) + 0.05,
            text: `${label(r)}, ${head[shares[0]]}`,
            said: `${said(share.n)} %`,
            real: `${pc.toFixed(share.d || 1)} %`,
          });
        }
      });
    });
    const [q, p, t] = [at(COUNT), at(EACH), at(AMOUNT)];
    if (q > 0 && p > 0 && t > 0)
      cells.forEach((r, i) => {
        if (!r[q] || !r[p] || !r[t] || TOTAL.test(label(i))) return;
        const real = r[q].n * r[p].n;
        out.push({
          kind: 'total',
          ok: Math.abs(real - r[t].n) <= half(r[t].d) + 1e-9,
          text: `${label(i)}, ${head[t]}`,
          said: said(r[t].n),
          real: said(real),
        });
      });
  }
  return out;
}

const NUM = '[-−+]?(?:\\d{1,3}(?:[ \\u00a0\\u202f]\\d{3})+|\\d+)(?:[.,]\\d+)*';
const SCALE = '(?:\\s*(millions?|milliards?|billions?))?';
const ABOUT = "(?<about>environ|près de|autour de|à peu près|about|around|nearly|almost|≈|~)?\\s*(?:une? |of |de |d['’])?";
const UNIT = "(?: ?(?!%)[\\p{L}€$£²³/'’-]+){0,3}";
const OUT_OF = new RegExp(
  `(?<![\\d.,/])(?<x>${NUM})(?<xs>${SCALE})${UNIT} (?:sur|out of)(?: un total de| a total of)? (?<y>${NUM})(?<ys>${SCALE})(?!\\s*%)[^.;\\n%]{0,40}?(?:soit|représent\\w*|\\(|=|,|i\\.e\\.|or)\\s*${ABOUT}(?<p>${NUM})\\s*%`,
  'giu'
);
const FROM_TO = new RegExp(
  `(?<!\\p{L})(?:de|from) (?<x>${NUM})(?<xs>${SCALE})${UNIT} (?:à|to) (?<y>${NUM})(?<ys>${SCALE})(?!\\s*%)(?<more>[^.;\\n%]{0,60}?(?:soit|\\(|hausse|baisse|augment\\w*|diminu\\w*|progress\\w*|recul\\w*|increase\\w*|decrease\\w*|rise|fall|up|down)[^.;\\n%\\d]{0,20}?)\\s*${ABOUT}(?<p>${NUM})\\s*%`,
  'giu'
);
const scaleOf = (s) => (/^\s*milliard|^\s*billion/i.test(s || '') ? 1e9 : /^\s*million/i.test(s || '') ? 1e6 : 1);

function inSentences(md, lang) {
  const out = [];
  const year = (v) => Number.isInteger(v.n) && v.n >= 1900 && v.n <= 2100;
  for (const line of String(md).split('\n')) {
    if (/^\s*\|/.test(line)) continue;
    const t = bare(line);
    for (const [re, work] of [
      [OUT_OF, (x, y) => (x / y) * 100],
      [FROM_TO, (x, y) => ((y - x) / x) * 100],
    ])
      for (const m of t.matchAll(re)) {
        const g = m.groups;
        const [x, y, p] = [g.x, g.y, g.p].map((v) => numberOf(v, lang));
        if (!x || !y || !p || !x.n || !y.n || (year(x) && year(y))) continue;
        let [xs, ys] = [scaleOf(g.xs), scaleOf(g.ys)];
        // “From 3 to 4 million”: the word is said once for both.
        if (xs === 1 && ys > 1) xs = ys;
        else if (ys === 1 && xs > 1) ys = xs;
        const real = work(x.n * xs, y.n * ys);
        const loose = (v, s) => (v.d || s > 1 ? half(v.d) / Math.abs(v.n) : 0);
        const near = g.about ? 1.5 : half(p.d);
        const blur = (Math.abs(real) + (re === FROM_TO ? 100 : 0)) * (loose(x, xs) + loose(y, ys));
        out.push({
          kind: 'share',
          ok: Math.abs(Math.abs(real) - Math.abs(p.n)) <= near + blur + 1e-9,
          text: m[0].slice(0, 200),
          said: `${said(p.n)} %`,
          real: `${real.toFixed(Math.max(1, p.d))} %`,
        });
      }
  }
  return out;
}

/** Totals and percentages, worked out again from the figures beside them. @returns {{kind:string, ok:boolean, text:string, said:string, real:string}[]} */
export const sumsOf = (md, lang = 'fr') => {
  const seen = new Set();
  return [...inTables(md, lang), ...inSentences(md, lang)].filter((x) => !seen.has(`${x.text}|${x.said}`) && seen.add(`${x.text}|${x.said}`));
};

// --- References ----------------------------------------------------------------------------------------------

/** Where the name of a code ends: a mark, or a word that is in the name of none. */
const END =
  '(?=\\s*[,.;:()\\[\\]\\n]|\\s[sn][’\']|\\s(?:ne|a|ont|dit|donne|oblige|dans|en|par|avec|sans|selon|depuis|et|ou|qui|que|pour|sur|dispose|prévoit|impose|interdit|fixe|définit|est|sont|permet|exige|and|or|which|that|provides|requires|is|are)(?!\\p{L})|$)';
const EU = /RGPD|GDPR|\((?:UE|EU|CE|EC)\)|\d+\/(?:CE|UE|EC|EU)(?!\p{L})/iu;
const ARTICLE = new RegExp(
  `(?:articles?|art\\.)\\s+(?<number>(?:[LRD]\\.?\\s?\\*?\\s?)?\\d+(?:[-‑]\\d+)*)(?:\\s?(?:bis|ter|quater))?\\s+(?:du|de la|de l['’]|of the|of)\\s*(?<of>code\\s+[\\p{L}'’ -]{3,70}?${END}|RGPD(?!\\p{L})|GDPR(?!\\p{L})|(?:règlement|directive|regulation)\\s*(?:\\((?:UE|EU|CE|EC)\\)\\s*)?(?:n°\\s*)?\\d+/\\d+)`,
  'giu'
);
const TEXT = /(?:loi|décret|ordonnance|arrêté)\s+n°\s?(?<number>\d{2,4}[-‑]\d+)/giu;
const TEXT_EU = /(?:règlement|directive|regulation)\s*(?:\((?:UE|EU|CE|EC)\)\s*)?(?:n°\s*)?(?<number>\d+\/\d+)(?:\/(?:CE|UE|EC|EU))?/giu;

const tight = (n) =>
  n
    .replace(/[\s.*]/g, '')
    .replace(/‑/g, '-')
    .toUpperCase();

/** The articles and texts of law a work names. `of`: the code or the regulation an article belongs to. */
export function lawsIn(md) {
  const t = bare(String(md).replace(/\n/g, ' \n ')).replace(/ ?\n ?/g, '\n');
  const out = [];
  const add = (text, number, of) => {
    const x = { kind: 'law', text: bare(text), number: tight(number), of: bare(of || ''), eu: EU.test(text) || number.includes('/') };
    if (!out.some((o) => o.number === x.number && flat(o.of) === flat(x.of))) out.push(x);
  };
  for (const m of t.matchAll(ARTICLE)) add(m[0], m.groups.number, m.groups.of);
  for (const re of [TEXT, TEXT_EU]) for (const m of t.matchAll(re)) if (!out.some((o) => o.of.includes(m.groups.number))) add(m[0], m.groups.number, '');
  return out;
}

const NAME = "\\p{Lu}[\\p{L}'’-]+";
/** The studies a work names: a DOI, a number of PubMed or of a trial, or authors with a year. */
export function studiesIn(md) {
  const t = bare(md);
  const out = [];
  const add = (x) => !out.some((o) => o.kind === x.kind && flat(o.text) === flat(x.text)) && out.push(x);
  for (const m of t.matchAll(/\b10\.\d{4,9}\/[^\s"<>?#]+/gi)) if (doiOf(m[0])) add({ kind: 'doi', text: doiOf(m[0]) });
  for (const m of t.matchAll(/\bPMID\s*:?\s*(\d{5,9})\b/gi)) add({ kind: 'pmid', text: m[1] });
  for (const m of t.matchAll(/\bNCT\d{8}\b/g)) add({ kind: 'trial', text: m[0] });
  for (const m of t.matchAll(new RegExp(`(${NAME}) (?:et al\\.?|et coll\\.?|and colleagues),?\\s*\\(?((?:19|20)\\d\\d)`, 'gu')))
    add({ kind: 'authors', text: `${m[1]} et al., ${m[2]}`, name: m[1], year: m[2] });
  return out;
}

/** The places of a text where this article, or this text of law, is named. */
export function placesOf(ref, text) {
  const t = String(text || '');
  const [, letter, digits] = /^([LRD]?)(.+)$/.exec(ref.number);
  const body = digits.replace(/[-/]/g, (c) => (c === '-' ? '[-‑]' : '/'));
  const re = letter
    ? new RegExp(`(?<!\\p{L})${letter}\\.?\\s?\\*?\\s?${body}(?![\\d]|[-‑]\\d)`, 'giu')
    : ref.of
      ? new RegExp(`(?:article|art\\.)\\s+${body}(?![\\d]|[-‑]\\d)`, 'giu')
      : new RegExp(`(?<![\\d/-])${body}(?![\\d/]|[-‑]\\d)`, 'giu');
  return [...t.matchAll(re)].map((m) => m.index);
}
/** Does this page speak of this very text: its number, and the code or the regulation it belongs to? */
export function speaksOfLaw(ref, { title = '', url = '', content = '', snippet = '' }) {
  const all = `${title}\n${content || snippet}`;
  if (!placesOf(ref, all).length) return false;
  if (!ref.of) return true;
  if (/RGPD|GDPR/i.test(ref.of)) return /RGPD|GDPR|2016\/679/i.test(`${all} ${url}`);
  const number = /\d+\/\d+/.exec(ref.of)?.[0];
  if (number) return all.includes(number);
  // “Code civil dit”: a word too many was taken with the name. It is tried again without its last ones.
  const there = flat(all);
  const name = flat(ref.of).split(' ');
  for (let n = name.length; n >= 2; n--)
    if (!/^(?:de|du|des|la|le|les|l'?|d'?|et)$/.test(name[n - 1]) && there.includes(name.slice(0, n).join(' '))) return true;
  return false;
}

const REPEALED =
  /abrog[ée]e?s?(?:\s+(?:par|depuis|le|au|à compter)|\))|(?:version|article|texte|loi|décret)\s+abrog|plus en vigueur|no longer in force|repealed by|was repealed/i;
const IN_FORCE =
  /version en vigueur (?:depuis|au)|en vigueur depuis|toujours en vigueur|currently in force|(?:statut juridique|legal status)[^.]{0,60}(?:en vigueur|in force)/i;
/**
 * In force or repealed, only when the page says it beside the text itself. '' when it does not, or says both.
 * @returns {'force'|'repealed'|''}
 */
export function statusIn(ref, { title = '', content = '' }) {
  const own = placesOf(ref, title).length > 0;
  const near = placesOf(ref, content).map((i) => content.slice(Math.max(0, i - 60), i + 300));
  const parts = own ? [title, content.slice(0, 1500), ...near.slice(0, 12)] : near.slice(0, 12);
  const gone = parts.some((p) => REPEALED.test(p));
  const there = parts.some((p) => IN_FORCE.test(p.replace(REPEALED, ' ')));
  return gone === there ? '' : gone ? 'repealed' : 'force';
}

// --- What a trade always asks of a line ---------------------------------------------------------------------------------
// Each check points at one line and says what is missing in it: nothing is flagged that cannot be shown. A check that raised
// false alarms on real reports was taken out (tests/bench/RESULTS.md).

const naked = (l) => l.replace(/\[\[?S?\d+\]?\](?:\([^)]*\))?/g, '').replace(/\*\((?:non vérifié|not verified)\)\*/g, '');
const ASKED = {
  /** “Must”, “forbidden”, and no text named: a rule of law comes from somewhere. */
  'rule-without-text': {
    of: (l) => /(?<!\p{L})(?:interdite?s?|obligatoires?|illégale?s?|puni\p{L}*|est tenue? de|sont tenue?s de|a l[’']obligation|forbidden|mandatory|illegal|required by law|must by law)(?!\p{L})/iu.test(l) && !/(?<!\p{L})(?:articles?|art\.|lois?|décrets?|code|règlements?|directives?|ordonnances?|arrêtés?|RGPD|GDPR|convention|act|law|regulation|section)(?!\p{L})/iu.test(l),
    why: () => tr('cette règle ne dit pas quel texte la pose : nomme-le, ou dis que tu ne l’as pas trouvé', 'this rule does not say which text sets it: name it, or say that you did not find it'),
  },
  /** “The law of …” by its name only: which version? */
  'text-without-date': {
    of: (l) => /(?<!\p{L})(?:la |cette |the )?(?:loi|directive|ordonnance)\s+(?:dite\s+)?[«“]?\s?\p{Lu}\p{Ll}{2,}/u.test(l) && !/\d{4}|n°\s?\d|\d+\/\d+/u.test(l),
    why: () => tr('ce texte n’a ni date ni numéro : ajoute-les, ou dis qu’ils manquent', 'this text has neither a date nor a number: add them, or say that they are missing'),
  },
  /** A result in figures of a study, and nobody counted. */
  'study-without-size': {
    of: (l) => /(?<!\p{L}|effets? de )(?:étude|essai|enquête|cohorte|study|trial|survey|cohort)s?(?!\p{L})/iu.test(l) && /\d\s*%/.test(l) && !/\d[\d\s\u00a0\u202f.,]*\s*(?:\p{L}+\s+){0,2}(?:personnes|patients?|participants?|adultes|enfants|femmes|hommes|sujets|volontaires|cas|people|adults|children|women|men|subjects|cases)(?!\p{L})|\bn\s*=\s*\d/iu.test(l),
    why: () => tr('l’étude est citée sans son nombre de participants : ajoute-le, ou dis qu’il n’est pas donné', 'the study is cited without its number of participants: add it, or say that it is not given'),
  },
  /** An observation shows a link, not a cause. */
  'cause-from-observation': {
    of: (l) => /(?<!\p{L})(?:observationnel(?:le)?s?|de cohorte|corrélations?|transversale?s?|observational|cohort|cross-sectional|correlations?)(?!\p{L})/iu.test(l) && /(?<!\p{L})(?:provoque(?:nt)?|cause(?:nt)?|entraîne(?:nt)?|prouve(?:nt)? que|causes|leads? to|proves?)(?!\p{L})/iu.test(l) && !/(?<!\p{L})(?:ne prouve|pas (?:de |une )?cause|sans prouver|not prove|no cause|pourrait|may|might)/iu.test(l),
    why: () => tr('une étude d’observation montre un lien, pas une cause : dis « est associé à »', 'an observational study shows a link, not a cause: say “is associated with”'),
  },
  /** Words that let anyone read a need as they like (NASA, writing good requirements). */
  'vague-need': {
    of: (l) => /(?<!\p{L})(?:etc\.?|et\/ou|au besoin|si nécessaire|le cas échéant|and\/or|as needed|if necessary|as appropriate|user-friendly)(?!\p{L})/iu.test(l) && /(?<!\p{L})(?:doit|doivent|devra|permet|must|shall|should)(?!\p{L})/iu.test(l),
    why: () => tr('ce besoin peut se lire de plusieurs façons : retire « etc. », « et/ou » ou « au besoin », et dis exactement quoi', 'this need can be read in several ways: take out “etc.”, “and/or” or “as needed”, and say exactly what'),
  },
  /** Adjectives that nobody can check. */
  'need-without-check': {
    of: (l) => /(?<!\p{L})(?:doit|doivent|devra|must|shall)\s+(?:\p{L}+\s+){0,3}(?:rapide|simple|facile|intuiti[fv]e?|fluide|moderne|performante?|ergonomique|fast|easy|simple|intuitive|modern|efficient)s?(?!\p{L})/iu.test(l) && !/\d|(?<!\p{L})(?:vérifi|critère|mesur|test|check|criterion|measur)/iu.test(l),
    why: () => tr('ce besoin ne dit pas comment on verra qu’il est rempli : ajoute un nombre ou un essai', 'this need does not say how one will see that it is met: add a number or a test'),
  },
};
export const TESTS = Object.keys(ASKED);
/** A sentence that says what is missing already does what the check would ask. */
const ADMITS = /(?<!\p{L})(?:manque(?:nt)?|ne (?:précise|mentionne|donne|dit|permet)(?:nt)? pas|n[’']est pas (?:précisé|connu|donné)|pas trouvé|inconnue?|is missing|does not (?:say|give|specify)|not (?:known|given|found))(?!\p{L})/iu;

/** The lines of a work that miss what its trade always asks for. @returns {{kind:string, text:string, why:string}[]} */
export function testsOf(md, kinds = []) {
  const out = [];
  let code = false;
  for (const line of String(md || '').split('\n')) {
    if (/^\s*```/.test(line)) code = !code;
    // Titles, tables and code are not sentences.
    if (code || !line.trim() || /^\s*(?:#|\||>)/.test(line)) continue;
    // One sentence at a time: what its neighbour says does not answer for it.
    for (const text of line.trim().split(/(?<=[.!?…](?:\s*\[[^\]]*\](?:\([^)]*\))?)*)\s+(?=[\p{Lu}«“])/u)) {
      const l = naked(text).trim();
      const kind = !ADMITS.test(l) && kinds.find((k) => ASKED[k]?.of(l));
      if (kind) out.push({ kind, text, why: ASKED[kind].why() });
    }
  }
  return out;
}


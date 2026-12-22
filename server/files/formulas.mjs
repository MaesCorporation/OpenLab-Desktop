// The usual formulas of a spreadsheet, worked out by code: a total is never the guess of a model.

const list = (v) => (Array.isArray(v) ? v : [v]);
const fault = (code) => new Error(code);
const isFault = (x) => typeof x === 'string' && /^#(REF|VALUE|DIV|ERROR|NAME|NUM|N\/A|CALC)/.test(x);
const one = (v) => (Array.isArray(v) ? v[0] : v);
/** One value: a cell that holds a fault gives it on. */
const value = (v) => {
  const x = one(v);
  if (isFault(x)) throw fault(x);
  return x ?? '';
};
const number = (v) => {
  const x = value(v);
  if (x === '') return 0;
  if (typeof x === 'string' && x.trim() && Number.isFinite(Number(x))) return Number(x);
  if (typeof x !== 'number' && typeof x !== 'boolean') throw fault('#VALUE!');
  return Number(x);
};
const words = (v) => {
  const x = value(v);
  return x === true ? 'TRUE' : x === false ? 'FALSE' : String(x);
};
const yes = (v) => {
  const x = value(v);
  return typeof x === 'string' ? x.toUpperCase() === 'TRUE' : Boolean(x);
};
const flat = (args) => args.flatMap((a) => list(a()));
/** Of a range only the numbers count; a sum with a hole in it is no sum. */
const nums = (args) =>
  flat(args).filter((x) => {
    if (isFault(x)) throw fault(x);
    return typeof x === 'number';
  });
const total = (v) => v.reduce((a, b) => a + b, 0);
const mean = (v) => {
  if (!v.length) throw fault('#DIV/0!');
  return total(v) / v.length;
};
const spread = (v, less) => {
  if (v.length <= less) throw fault('#DIV/0!');
  const m = mean(v);
  return Math.sqrt(total(v.map((x) => (x - m) ** 2)) / (v.length - less));
};
const rounded =
  (how) =>
  ([x, n]) => {
    const k = 10 ** (n ? Math.trunc(number(n())) : 0);
    const v = Number((number(x()) * k).toPrecision(15));
    return (Math.sign(v) * how(Math.abs(v))) / k;
  };
const low = (x) => (typeof x === 'string' ? x.toLowerCase() : x);
/** What a SUMIF asks: ">100", "<>x", "tom*", 12. */
function test(rule) {
  const [, op = '', rest = ''] = /^(<=|>=|<>|=|<|>)?([\s\S]*)$/.exec(String(rule));
  const n = rest.trim() === '' ? NaN : Number(rest.replace(',', '.'));
  if (op && op !== '=' && op !== '<>') return (x) => typeof x === 'number' && { '<': x < n, '>': x > n, '<=': x <= n, '>=': x >= n }[op];
  const re =
    /[*?]/.test(rest) &&
    new RegExp(
      `^${rest
        .replace(/[.+^${}()|[\]\\]/g, '\\$&')
        .replace(/\*/g, '[\\s\\S]*')
        .replace(/\?/g, '[\\s\\S]')}$`,
      'i'
    );
  const same = (x) => (Number.isFinite(n) ? x === n || x === rest : re ? re.test(String(x)) : low(String(x ?? '')) === low(rest));
  return op === '<>' ? (x) => !same(x) : same;
}
/** The lines that answer every condition (range, rule, range, rule…). */
function chosen(pairs, from) {
  const rules = [];
  for (let i = 0; i + 1 < pairs.length; i += 2) rules.push([list(pairs[i]()), test(value(pairs[i + 1]()))]);
  return from.filter((_, i) => rules.every(([range, ok]) => ok(range[i] ?? '')));
}
const DAY = 86400_000;
const toDate = (n) => new Date(Math.round((n - 25569) * DAY));
const fromDate = (y, m, d) => Date.UTC(y, m, d) / DAY + 25569;
const find = (range, x, near) => {
  const v = list(range);
  if (!near) return v.findIndex((c) => low(c) === low(x));
  let at = -1;
  v.forEach((c, i) => typeof c === typeof x && low(c) <= low(x) && (at = i));
  return at;
};
const row = (range, n) => range.slice(n * range.cols, (n + 1) * range.cols);
/** An empty cell that is found counts for 0. */
const found = (x) => (x === '' || x === undefined ? 0 : value(x));
const na = () => {
  throw fault('#N/A');
};

/** Each argument comes as a function: a branch that is not taken is not worked out. */
const FUNCTIONS = {
  SUM: (a) => total(nums(a)),
  AVERAGE: (a) => mean(nums(a)),
  MIN: (a) => nums(a).reduce((x, y) => Math.min(x, y), Infinity),
  MAX: (a) => nums(a).reduce((x, y) => Math.max(x, y), -Infinity),
  MEDIAN: (a) => {
    const v = nums(a).sort((x, y) => x - y);
    return v.length ? (v[(v.length - 1) >> 1] + v[v.length >> 1]) / 2 : mean(v);
  },
  STDEV: (a) => spread(nums(a), 1),
  STDEVP: (a) => spread(nums(a), 0),
  PRODUCT: (a) => nums(a).reduce((x, y) => x * y, 1),
  COUNT: (a) => flat(a).filter((x) => typeof x === 'number').length,
  COUNTA: (a) => flat(a).filter((x) => x !== '' && x !== undefined).length,
  COUNTBLANK: (a) => flat(a).filter((x) => x === '' || x === undefined).length,
  LARGE: ([r, k]) => nums([r]).sort((x, y) => y - x)[number(k()) - 1] ?? na(),
  SMALL: ([r, k]) => nums([r]).sort((x, y) => x - y)[number(k()) - 1] ?? na(),
  RANK: ([x, r, up]) => {
    const n = number(x());
    return nums([r]).filter((v) => (up && number(up()) ? v < n : v > n)).length + 1;
  },
  SUMIF: ([range, rule, sum]) => total(chosen([range, rule], list((sum || range)())).filter((x) => typeof x === 'number')),
  SUMIFS: ([sum, ...pairs]) => total(chosen(pairs, list(sum())).filter((x) => typeof x === 'number')),
  COUNTIF: (a) => chosen(a, list(a[0]())).length,
  COUNTIFS: (a) => chosen(a, list(a[0]())).length,
  AVERAGEIF: ([range, rule, sum]) => mean(chosen([range, rule], list((sum || range)())).filter((x) => typeof x === 'number')),
  SUMPRODUCT: (a) => {
    const v = a.map((x) => list(x()));
    return total(v[0].map((_, i) => v.reduce((p, r) => p * (typeof r[i] === 'number' ? r[i] : 0), 1)));
  },
  SUBTOTAL: ([kind, ...a]) => (FUNCTIONS[{ 1: 'AVERAGE', 2: 'COUNT', 3: 'COUNTA', 4: 'MAX', 5: 'MIN', 6: 'PRODUCT', 9: 'SUM' }[number(kind()) % 100]] || na)(a),
  ABS: ([x]) => Math.abs(number(x())),
  SQRT: ([x]) => Math.sqrt(number(x())),
  POWER: ([x, y]) => number(x()) ** number(y()),
  EXP: ([x]) => Math.exp(number(x())),
  LN: ([x]) => Math.log(number(x())),
  LOG10: ([x]) => Math.log10(number(x())),
  INT: ([x]) => Math.floor(number(x())),
  MOD: ([x, y]) => {
    const d = number(y());
    if (!d) throw fault('#DIV/0!');
    const n = number(x());
    return n - d * Math.floor(n / d);
  },
  PI: () => Math.PI,
  ROUND: rounded((x) => Math.round(x)),
  ROUNDUP: rounded(Math.ceil),
  ROUNDDOWN: rounded(Math.floor),
  IF: ([c, a, b]) => (yes(c()) ? (a ? value(a()) : true) : b ? value(b()) : false),
  IFERROR: ([x, other]) => {
    try {
      return value(x());
    } catch (err) {
      if (err.message.startsWith('#CALC') || !err.message.startsWith('#')) throw err;
      return value(other());
    }
  },
  AND: (a) => a.every((x) => list(x()).every((v) => v === '' || yes(v))),
  OR: (a) => a.some((x) => list(x()).some((v) => v !== '' && yes(v))),
  NOT: ([x]) => !yes(x()),
  TRUE: () => true,
  FALSE: () => false,
  ISBLANK: ([x]) => one(x()) === '' || one(x()) === undefined,
  ISNUMBER: ([x]) => typeof one(x()) === 'number',
  CONCATENATE: (a) => a.map((x) => words(x())).join(''),
  CONCAT: (a) => flat(a).map(words).join(''),
  TEXTJOIN: ([sep, skip, ...a]) =>
    flat(a)
      .map(words)
      .filter((x) => x || !yes(skip()))
      .join(words(sep())),
  LEFT: ([s, n]) => words(s()).slice(0, n ? number(n()) : 1),
  RIGHT: ([s, n]) => {
    const k = n ? number(n()) : 1;
    return k ? words(s()).slice(-k) : '';
  },
  MID: ([s, from, n]) => words(s()).substr(number(from()) - 1, number(n())),
  LEN: ([s]) => words(s()).length,
  UPPER: ([s]) => words(s()).toUpperCase(),
  LOWER: ([s]) => words(s()).toLowerCase(),
  TRIM: ([s]) => words(s()).trim().replace(/ +/g, ' '),
  SUBSTITUTE: ([s, a, b]) => words(s()).replaceAll(words(a()), words(b())),
  VALUE: ([s]) => number(s()),
  DATE: ([y, m, d]) => fromDate(number(y()), number(m()) - 1, number(d())),
  YEAR: ([x]) => toDate(number(x())).getUTCFullYear(),
  MONTH: ([x]) => toDate(number(x())).getUTCMonth() + 1,
  DAY: ([x]) => toDate(number(x())).getUTCDate(),
  WEEKDAY: ([x, how]) => {
    const d = toDate(number(x())).getUTCDay();
    return how && number(how()) === 2 ? ((d + 6) % 7) + 1 : d + 1;
  },
  EDATE: ([x, n]) => {
    const d = toDate(number(x()));
    const last = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + number(n()) + 1, 0)).getUTCDate();
    return fromDate(d.getUTCFullYear(), d.getUTCMonth() + number(n()), Math.min(d.getUTCDate(), last));
  },
  PMT: ([rate, n, pv, fv]) => {
    const r = number(rate());
    const k = number(n());
    const f = fv ? number(fv()) : 0;
    return r ? (-r * (number(pv()) * (1 + r) ** k + f)) / ((1 + r) ** k - 1) : -(number(pv()) + f) / k;
  },
  MATCH: ([x, range, how]) => {
    const at = find(range(), value(x()), !how || number(how()) !== 0);
    return at < 0 ? na() : at + 1;
  },
  INDEX: ([range, r, c]) => {
    const v = list(range());
    const cols = v.cols || 1;
    const line = v.length === cols && !c;
    const y = line ? 0 : number(r()) - 1;
    const x = line ? number(r()) - 1 : c ? number(c()) - 1 : 0;
    if (y < 0 || x < 0 || x >= cols || y * cols + x >= v.length) throw fault('#REF!');
    return found(v[y * cols + x]);
  },
  VLOOKUP: ([x, range, col, near]) => {
    const v = range();
    const lines = Math.ceil(v.length / v.cols);
    const at = find(
      Array.from({ length: lines }, (_, i) => v[i * v.cols]),
      value(x()),
      near ? yes(near()) : true
    );
    const c = number(col()) - 1;
    if (c < 0 || c >= v.cols) throw fault('#REF!');
    return at < 0 ? na() : found(v[at * v.cols + c]);
  },
  HLOOKUP: ([x, range, line, near]) => {
    const v = range();
    const at = find(row(v, 0), value(x()), near ? yes(near()) : true);
    return at < 0 ? na() : found(v[(number(line()) - 1) * v.cols + at]);
  },
  XLOOKUP: ([x, from, to, other]) => {
    const at = find(from(), value(x()), false);
    return at >= 0 ? found(list(to())[at]) : other ? value(other()) : na();
  },
};
/** Known to spreadsheets under a name of today or of before. */
const ALSO = { 'STDEV.S': 'STDEV', 'STDEV.P': 'STDEVP', 'RANK.EQ': 'RANK' };
/** The day it is opened: worked out by the spreadsheet itself, never frozen in a file. */
FUNCTIONS.TODAY = () => Math.floor(Date.now() / DAY) + 25569;

const FRENCH = {
  SOMME: 'SUM', MOYENNE: 'AVERAGE', MEDIANE: 'MEDIAN', ECARTYPE: 'STDEV', 'ECARTYPE.STANDARD': 'STDEV.S', PRODUIT: 'PRODUCT', NB: 'COUNT', NBVAL: 'COUNTA', 'NB.VIDE': 'COUNTBLANK',
  'GRANDE.VALEUR': 'LARGE', 'PETITE.VALEUR': 'SMALL', RANG: 'RANK', 'SOMME.SI': 'SUMIF', 'SOMME.SI.ENS': 'SUMIFS', 'NB.SI': 'COUNTIF', 'NB.SI.ENS': 'COUNTIFS', 'MOYENNE.SI': 'AVERAGEIF',
  SOMMEPROD: 'SUMPRODUCT', 'SOUS.TOTAL': 'SUBTOTAL', RACINE: 'SQRT', PUISSANCE: 'POWER', ENT: 'INT', ARRONDI: 'ROUND', 'ARRONDI.SUP': 'ROUNDUP', 'ARRONDI.INF': 'ROUNDDOWN',
  SI: 'IF', SIERREUR: 'IFERROR', ET: 'AND', OU: 'OR', NON: 'NOT', VRAI: 'TRUE', FAUX: 'FALSE', ESTVIDE: 'ISBLANK', ESTNUM: 'ISNUMBER', CONCATENER: 'CONCATENATE', 'JOINDRE.TEXTE': 'TEXTJOIN',
  GAUCHE: 'LEFT', DROITE: 'RIGHT', STXT: 'MID', NBCAR: 'LEN', MAJUSCULE: 'UPPER', MINUSCULE: 'LOWER', SUPPRESPACE: 'TRIM', SUBSTITUE: 'SUBSTITUTE', CNUM: 'VALUE',
  ANNEE: 'YEAR', MOIS: 'MONTH', JOUR: 'DAY', JOURSEM: 'WEEKDAY', 'MOIS.DECALER': 'EDATE', AUJOURDHUI: 'TODAY', VPM: 'PMT', EQUIV: 'MATCH', RECHERCHEV: 'VLOOKUP', RECHERCHEH: 'HLOOKUP', RECHERCHEX: 'XLOOKUP',
}; // prettier-ignore
const IN_FRENCH = Object.fromEntries(Object.entries(FRENCH).map(([fr, en]) => [en, fr]));

export const columnName = (n) => (n < 26 ? '' : columnName(Math.floor(n / 26) - 1)) + String.fromCharCode(65 + (n % 26));
export const columnIndex = (letters) => [...letters.toUpperCase()].reduce((n, c) => n * 26 + c.charCodeAt(0) - 64, 0) - 1;

const SHEET = String.raw`(?:'(?:[^'[\]]|'')+'|[\p{L}_][\p{L}\p{N}_.]*)!`;
const CELL = String.raw`\$?[A-Za-z]{1,3}\$?[1-9]\d{0,6}`;
const WHOLE = String.raw`\$?[A-Za-z]{1,3}:\$?[A-Za-z]{1,3}|\$?[1-9]\d{0,6}:\$?[1-9]\d{0,6}`;
const REF = String.raw`(?:${SHEET})?(?:${CELL}(?::${CELL})?|${WHOLE})(?![\p{L}\p{N}_(.!])`;
const NAME = String.raw`[\p{L}_][\p{L}\p{N}_.]*(?=\s*\()`;
const TOKEN = new RegExp(
  String.raw`("(?:[^"]|"")*")|(#(?:REF!|N/A|VALUE!|DIV/0!|NAME\?|NUM!))|(${REF})|(${NAME})|((?:\d+(?:\.\d+)?|\.\d+)(?:[eE][+-]?\d+)?)|(<=|>=|<>|[-+*/^()<>=,:%&])|(TRUE|FALSE)\b|(\s+)`,
  'uy'
);
/** @returns {{kind:'text'|'fault'|'ref'|'name'|'number'|'sign'|'truth', s:string}[]|null} null: something else is in it */
function tokens(formula) {
  const out = [];
  TOKEN.lastIndex = 0;
  while (TOKEN.lastIndex < formula.length) {
    const m = TOKEN.exec(formula);
    if (!m) return null;
    const at = m.slice(1).findIndex((x) => x !== undefined);
    if (at < 7) out.push({ kind: ['text', 'fault', 'ref', 'name', 'number', 'sign', 'truth'][at], s: m[0] });
  }
  return out;
}
/** Where it leads: `{ sheet, c, r, c2, r2 }`, 0-based, Infinity for a whole column or line. */
export function refOf(s) {
  const at = s.lastIndexOf('!');
  const sheet = at < 0 ? '' : s.slice(0, at).replace(/^'|'$/g, '').replaceAll("''", "'");
  const [a, b = a] = s
    .slice(at + 1)
    .replaceAll('$', '')
    .split(':');
  const read = (x) => /^([A-Za-z]*)(\d*)$/.exec(x).slice(1);
  const [c, r] = read(a);
  const [c2, r2] = read(b);
  const x = [c ? columnIndex(c) : 0, c2 ? columnIndex(c2) : Infinity].sort((p, q) => p - q);
  const y = [r ? r - 1 : 0, r2 ? r2 - 1 : Infinity].sort((p, q) => p - q);
  return { sheet, c: x[0], c2: x[1], r: y[0], r2: y[1] };
}
/** The cells a formula reads. */
export const refsIn = (formula) => (tokens(formula) || []).filter((t) => t.kind === 'ref').map((t) => refOf(t.s));

/** Commas between numbers and signs of another language, outside of the words in quotes. */
const outside = (f, change) =>
  f
    .split(/("(?:[^"]|"")*"|'(?:[^']|'')*'!)/)
    .map((s, i) => (i % 2 ? s : change(s)))
    .join('');
function decimals(f) {
  if (f.includes(';')) return outside(f, (s) => s.replace(/(\d),(\d)/g, '$1.$2').replace(/;/g, ','));
  // Without an argument around it, a comma can only be a decimal one.
  let deep = 0;
  return outside(f, (s) =>
    [...s]
      .map((c, i) => ((deep += c === '(' ? 1 : c === ')' ? -1 : 0), c === ',' && deep <= 0 && /\d/.test(s[i - 1]) && /\d/.test(s[i + 1]) ? '.' : c))
      .join('')
  );
}
const plain = (name) =>
  name
    .toUpperCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/^_XLFN\./, '');

/**
 * The formula as a spreadsheet stores it (English names, commas), or '' when it holds anything else than numbers,
 * cells and the functions above: a link, a command or a call outside is never written as a formula.
 */
export function cleanFormula(text) {
  const given = String(text).trim().replace(/^=/, '');
  if (!given || given.length > 2000) return '';
  const f = outside(decimals(given), (s) =>
    s.replace(/([\p{L}_][\p{L}\p{N}_.]*)\s*\(/gu, (_, name) => {
      const n = FRENCH[plain(name)] || plain(name);
      return `${n}(`;
    })
  );
  const t = tokens(f);
  if (!t || !t.length || t.some((x) => x.kind === 'fault' || (x.kind === 'name' && !FUNCTIONS[ALSO[x.s] || x.s]))) return '';
  let deep = 0;
  for (const x of t) if (x.kind === 'sign' && (deep += x.s === '(' ? 1 : x.s === ')' ? -1 : 0) < 0) return '';
  return deep ? '' : f.trim();
}
/** As the user of a French spreadsheet reads it; the file keeps the English one. */
export function inFrench(formula) {
  const t = tokens(formula);
  if (!t) return formula;
  return t
    .map(({ kind, s }) =>
      kind === 'name'
        ? IN_FRENCH[s.replace(/^_xlfn\./, '')] || s
        : kind === 'number'
          ? s.replace('.', ',')
          : s === ','
            ? ';'
            : s === 'TRUE'
              ? 'VRAI'
              : s === 'FALSE'
                ? 'FAUX'
                : s
    )
    .join('');
}

/** Copied `dr` lines lower and `dc` columns further: what is not held by a $ moves with it. */
export const moved = (formula, dr, dc) =>
  (tokens(formula) || []).length === 0
    ? formula
    : rewrite(
        formula,
        (s, sheet) =>
          sheet +
          s.replace(/(\$?)([A-Za-z]{1,3})(\$?)(\d+)/g, (_, a, c, b, r) => {
            const x = a ? c : columnIndex(c) + dc;
            const y = b ? Number(r) : Number(r) + dr;
            return (typeof x === 'number' && x < 0) || y < 1 ? '#REF!' : `${a}${a ? c : columnName(x)}${b}${y}`;
          })
      );
function rewrite(formula, change) {
  const re = new RegExp(String.raw`("(?:[^"]|"")*")|(${REF})`, 'gu');
  return formula.replace(re, (all, quoted, ref, at) => {
    // "LOG10(" and the end of a longer name are not cells.
    if (quoted || /[\p{L}\p{N}_.$]/u.test(formula[at - 1] || '')) return all;
    const i = ref.lastIndexOf('!') + 1;
    return change(ref.slice(i), ref.slice(0, i));
  });
}
/** Lines or columns came (n > 0) or went (n < 0) at `at` in the sheet `target`: the formula of the sheet `own` follows. */
export function shifted(formula, { own, target, axis, at, n }) {
  return rewrite(formula, (s, prefix) => {
    const { sheet } = prefix ? refOf(`${prefix}A1`) : { sheet: own };
    if (sheet.toLowerCase() !== target.toLowerCase()) return prefix + s;
    const parts = s.split(':');
    const places = parts.map((p) => {
      const [, a, c, b, r] = /^(\$?)([A-Za-z]*)(\$?)(\d*)$/.exec(p);
      // "$1:$5": the $ is the one of the line.
      return { a: c ? a : '', c, b: c ? b : a, r, i: axis === 'row' ? (r ? r - 1 : null) : c ? columnIndex(c) : null };
    });
    if (places[0].i === null) return prefix + s;
    const cut = n < 0 ? at - n : at; // first one after those that go
    const gone = (i) => n < 0 && i >= at && i < cut;
    if (places.every((p) => gone(p.i))) return '#REF!';
    places.forEach((p, k) => {
      if (gone(p.i)) p.i = k === 0 ? at : at - 1;
      else if (p.i >= cut) p.i += n;
    });
    return prefix + places.map((p) => `${p.a}${axis === 'col' ? columnName(p.i) : p.c}${p.b}${axis === 'row' ? p.i + 1 : p.r}`).join(':');
  });
}
/** A sheet has another name: the formulas that read it follow. */
export const renamed = (formula, from, to) =>
  rewrite(formula, (s, prefix) => (prefix && refOf(`${prefix}A1`).sheet.toLowerCase() === from.toLowerCase() ? `${quoted(to)}!${s}` : prefix + s));
export const quoted = (name) => (/^[\p{L}_][\p{L}\p{N}_]*$/u.test(name) && !new RegExp(`^${CELL}$`).test(name) ? name : `'${name.replaceAll("'", "''")}'`);

/**
 * @param {string} formula as the file stores it
 * @param {(col:number, row:number, sheet:string) => string|number|boolean} cell 0-based
 * @param {(sheet:string) => [number, number]} [size] lines and columns in use, for a whole column (B:B)
 * @throws an Error named as a spreadsheet does: #DIV/0!, #REF!, #NAME? (a function that OpenLab does not know)
 */
export function evaluate(formula, cell, size = () => [1000, 60]) {
  const t = tokens(formula);
  if (!t) throw fault('#NAME?');
  let i = 0;
  const sign = (s) => t[i]?.kind === 'sign' && t[i].s === s && ++i;
  const level = (ops, next) => () => {
    let a = next();
    while (t[i]?.kind === 'sign' && ops[t[i].s]) {
      const op = ops[t[i++].s];
      const [x, y] = [a, next()];
      a = () => op(x(), y());
    }
    return a;
  };
  const range = ({ sheet, c, r, c2, r2 }) => {
    const [lines, width] = size(sheet);
    const x = Math.min(c2, Math.max(c, width - 1));
    const y = Math.min(r2, Math.max(r, lines - 1));
    if ((x - c + 1) * (y - r + 1) > 1e6) throw fault('#REF!');
    const v = [];
    for (let j = r; j <= y; j++) for (let k = c; k <= x; k++) v.push(cell(k, j, sheet));
    v.cols = x - c + 1;
    return v;
  };
  const atom = () => {
    const x = t[i++];
    if (!x) throw fault('#ERROR!');
    let v;
    if (x.kind === 'sign' && (x.s === '-' || x.s === '+')) {
      const inside = after(atom());
      return x.s === '-' ? () => -number(inside()) : inside;
    }
    if (x.kind === 'sign' && x.s === '(') {
      v = compare();
      if (!sign(')')) throw fault('#ERROR!');
    } else if (x.kind === 'text') v = () => x.s.slice(1, -1).replaceAll('""', '"');
    else if (x.kind === 'number') v = () => Number(x.s);
    else if (x.kind === 'truth') v = () => x.s === 'TRUE';
    else if (x.kind === 'fault')
      v = () => {
        throw fault(x.s);
      };
    else if (x.kind === 'ref') {
      const to = refOf(x.s);
      v = to.c === to.c2 && to.r === to.r2 ? () => cell(to.c, to.r, to.sheet) : () => range(to);
    } else if (x.kind === 'name') {
      const name = x.s.replace(/^_xlfn\./, '').toUpperCase();
      const f = FUNCTIONS[ALSO[name] || name];
      if (!f) throw fault('#NAME?');
      if (!sign('(')) throw fault('#ERROR!');
      const args = [];
      while (!sign(')')) {
        if (i >= t.length) throw fault('#ERROR!');
        if (t[i].kind === 'sign' && t[i].s === ',') args.push(() => 0);
        else args.push(compare());
        if (!sign(',') && !(t[i]?.kind === 'sign' && t[i].s === ')')) throw fault('#ERROR!');
      }
      v = () => {
        const out = f(args);
        if (typeof out === 'number' && !Number.isFinite(out)) {
          if (name === 'MIN' || name === 'MAX') return 0; // of nothing
          throw fault('#NUM!');
        }
        return out;
      };
    } else throw fault('#ERROR!');
    return after(v);
  };
  const after = (v) => {
    let out = v;
    while (sign('%')) {
      const before = out;
      out = () => number(before()) / 100;
    }
    return out;
  };
  const compared = (how) => (a, b) => {
    const [x, y] = [value(a), value(b)];
    if (typeof x === typeof y) return how(low(x) < low(y) ? -1 : low(x) > low(y) ? 1 : 0);
    // An empty cell is 0 beside a number, and "" beside words.
    if (x === '' || y === '')
      return how(Math.sign(number(x === '' ? 0 : typeof x === 'number' ? x : 1) - number(y === '' ? 0 : typeof y === 'number' ? y : 1)));
    return how(typeof x === 'number' ? -1 : 1);
  };
  const power = level({ '^': (a, b) => number(a) ** number(b) }, atom);
  const product = level(
    {
      '*': (a, b) => number(a) * number(b),
      '/': (a, b) => {
        if (number(b) === 0) throw fault('#DIV/0!');
        return number(a) / number(b);
      },
    },
    power
  );
  const sum = level({ '+': (a, b) => number(a) + number(b), '-': (a, b) => number(a) - number(b) }, product);
  const joined = level({ '&': (a, b) => words(a) + words(b) }, sum);
  const compare = level(
    {
      '=': compared((x) => x === 0),
      '<>': compared((x) => x !== 0),
      '<': compared((x) => x < 0),
      '>': compared((x) => x > 0),
      '<=': compared((x) => x <= 0),
      '>=': compared((x) => x >= 0),
    },
    joined
  );
  const run = compare();
  if (i < t.length) throw fault('#ERROR!');
  const v = value(run());
  if (typeof v === 'number' && !Number.isFinite(v)) throw fault('#NUM!');
  // An empty cell read by a formula is 0, unless the formula is about words.
  if (v === '' && !t.some((x) => x.kind === 'text' || /^(CONCAT|TEXTJOIN|LEFT|RIGHT|MID|UPPER|LOWER|TRIM|SUBSTITUTE)/.test(x.s))) return 0;
  return typeof v === 'number' ? Number(v.toPrecision(15)) : (v ?? '');
}

/**
 * Every formula with its result; a loop or a fault is said in the cell, as a spreadsheet does.
 * @param {{name:string, rows:any[][]}[]} sheets cells: words, numbers, `{ formula }`, or `{ v, look:'date'|'percent' }`
 */
export function calculateAll(sheets) {
  const done = new Map();
  const place = (name) => (name ? sheets.findIndex((s) => s.name.toLowerCase() === name.toLowerCase()) : -1);
  const cell = (at) => (c, r, name) => {
    const s = name ? place(name) : at;
    if (!sheets[s]) throw fault('#REF!');
    const v = sheets[s].rows[r]?.[c];
    if (v === undefined || v === null) return '';
    if (typeof v !== 'object') return v;
    if (v.formula === undefined) return v.v; // a number with its look
    const key = `${s}:${c}:${r}`;
    if (!done.has(key)) {
      done.set(key, '#REF!'); // a formula that needs itself
      try {
        done.set(
          key,
          evaluate(v.formula, cell(s), (n) => sizeOf(sheets[n ? place(n) : s]))
        );
      } catch (err) {
        done.set(key, err.message.startsWith('#') ? err.message : '#ERROR!');
      }
    }
    return done.get(key);
  };
  return sheets.map((s, at) => ({
    ...s,
    rows: s.rows.map((line, r) => line.map((v, c) => (v && typeof v === 'object' && v.formula !== undefined ? { ...v, value: cell(at)(c, r) } : v))),
  }));
}
const sizeOf = (s) => (s ? [s.rows.length, s.rows.reduce((n, r) => Math.max(n, r.length), 0)] : [0, 0]);
/** The same for one sheet alone. */
export const calculate = (rows) => calculateAll([{ name: '', rows }])[0].rows;

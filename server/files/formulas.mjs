// The usual formulas of a sheet, worked out by code: a total is never the guess of a model.
const FRENCH = { SOMME: 'SUM', MOYENNE: 'AVERAGE', NB: 'COUNT', NBVAL: 'COUNTA', ARRONDI: 'ROUND', SI: 'IF' };
const FUNCTIONS = {
  SUM: (v) => nums(v).reduce((a, b) => a + b, 0),
  AVERAGE: (v) => (nums(v).length ? FUNCTIONS.SUM(v) / nums(v).length : NaN),
  MIN: (v) => (nums(v).length ? nums(v).reduce((a, b) => Math.min(a, b)) : 0),
  MAX: (v) => (nums(v).length ? nums(v).reduce((a, b) => Math.max(a, b)) : 0),
  COUNT: (v) => v.flat().filter((x) => typeof x === 'number').length,
  COUNTA: (v) => v.flat().filter((x) => x !== '' && x !== undefined).length,
  ABS: ([x]) => Math.abs(one(x)),
  ROUND: ([x, n = 0]) => {
    const k = 10 ** one(n);
    return Math.round((one(x) + Number.EPSILON) * k) / k;
  },
  IF: ([c, a, b = false]) => (one(c) ? one(a) : one(b)),
};
const nums = (v) =>
  v.flat().filter((x) => {
    if (/^#(REF|VALUE|DIV|ERROR|NAME|NUM|N\/A)/.test(x)) throw new Error(x); // a sum with a hole in it is no sum
    return typeof x === 'number';
  });
const one = (v) => (Array.isArray(v) ? v[0] : v);

export const columnName = (n) => (n < 26 ? '' : columnName(Math.floor(n / 26) - 1)) + String.fromCharCode(65 + (n % 26));
export const columnIndex = (letters) => [...letters.toUpperCase()].reduce((n, c) => n * 26 + c.charCodeAt(0) - 64, 0) - 1;

/**
 * The formula as a spreadsheet stores it (English names, commas), or '' when it holds anything else than numbers,
 * cells and the functions above: a link, a command or a call outside is never written as a formula.
 */
export function cleanFormula(text) {
  let f = String(text).trim().replace(/^=/, '');
  if (!f || f.length > 500) return '';
  if (f.includes(';')) f = f.replace(/(\d),(\d)/g, '$1.$2').replace(/;/g, ',');
  let ok = true;
  f = f.replace(/([\p{L}_][\p{L}_.]*)\s*\(/gu, (_, name) => {
    const n = FRENCH[name.toUpperCase()] || name.toUpperCase();
    if (!FUNCTIONS[n]) ok = false;
    return `${n}(`;
  });
  const rest = f
    .replace(/"[^"]*"/g, '')
    .replace(/[A-Z]+\(/g, '(')
    .replace(/\$?[A-Za-z]{1,3}\$?\d{1,7}/g, '');
  return ok && /^[\d\s.,:+\-*/^()<>=%&]*$/.test(rest) ? f : '';
}

/** @param {(col:number, row:number) => string|number} cell 0-based */
export function evaluate(formula, cell) {
  const t = formula.match(/"[^"]*"|\$?[A-Za-z]{1,3}\$?\d+|[A-Z]+(?=\()|\d+(?:\.\d+)?|<=|>=|<>|[-+*/^()<>=,:%&]/g) || [];
  let i = 0;
  const at = (ref) => {
    const [, c, r] = /^\$?([A-Za-z]+)\$?(\d+)$/.exec(ref);
    return [columnIndex(c), Number(r) - 1];
  };
  const isRef = (x) => /^\$?[A-Za-z]{1,3}\$?\d+$/.test(x || '');
  const number = (v) => {
    const x = one(v);
    if (x === '' || x === undefined) return 0;
    if (/^#[A-Z]/.test(x)) throw new Error(x); // the fault of the cell it needs
    if (typeof x !== 'number' && typeof x !== 'boolean') throw new Error('#VALUE!');
    return Number(x);
  };
  const level = (ops, next) => () => {
    let a = next();
    while (ops[t[i]]) {
      const op = t[i++];
      const b = next();
      a = ops[op](a, b);
    }
    return a;
  };
  const atom = () => {
    const x = t[i++];
    if (x === undefined) throw new Error('#ERROR!');
    if (x === '-') return -number(atom());
    if (x === '+') return number(atom());
    let v;
    if (x === '(') {
      v = compare();
      if (t[i++] !== ')') throw new Error('#ERROR!');
    } else if (x[0] === '"') v = x.slice(1, -1);
    else if (isRef(x)) {
      const [c, r] = at(x);
      if (t[i] === ':' && isRef(t[i + 1])) {
        const [c2, r2] = at(t[i + 1]);
        i += 2;
        if ((Math.abs(c2 - c) + 1) * (Math.abs(r2 - r) + 1) > 1e6) throw new Error('#REF!');
        v = [];
        for (let y = Math.min(r, r2); y <= Math.max(r, r2); y++) for (let k = Math.min(c, c2); k <= Math.max(c, c2); k++) v.push(cell(k, y));
      } else v = cell(c, r);
    } else if (FUNCTIONS[x]) {
      i++; // (
      const args = [];
      while (t[i] !== ')') {
        if (i >= t.length) throw new Error('#ERROR!');
        args.push(compare());
        if (t[i] === ',') i++;
      }
      i++;
      v = FUNCTIONS[x](args);
    } else v = Number(x);
    while (t[i] === '%') {
      i++;
      v = number(v) / 100;
    }
    return v;
  };
  const power = level({ '^': (a, b) => number(a) ** number(b) }, atom);
  const product = level(
    {
      '*': (a, b) => number(a) * number(b),
      '/': (a, b) => {
        if (number(b) === 0) throw new Error('#DIV/0!');
        return number(a) / number(b);
      },
    },
    power
  );
  const sum = level({ '+': (a, b) => number(a) + number(b), '-': (a, b) => number(a) - number(b), '&': (a, b) => `${one(a)}${one(b)}` }, product);
  const compare = level(
    {
      '=': (a, b) => one(a) === one(b),
      '<>': (a, b) => one(a) !== one(b),
      '<': (a, b) => one(a) < one(b),
      '>': (a, b) => one(a) > one(b),
      '<=': (a, b) => one(a) <= one(b),
      '>=': (a, b) => one(a) >= one(b),
    },
    sum
  );
  const v = one(compare());
  if (i < t.length || (typeof v === 'number' && !Number.isFinite(v))) throw new Error('#ERROR!');
  return typeof v === 'number' ? Number(v.toPrecision(15)) : (v ?? '');
}

/** Every formula of a sheet with its result; a loop or a fault is said in the cell, as a spreadsheet does. */
export function calculate(rows) {
  const done = new Map();
  const cell = (c, r) => {
    const v = rows[r]?.[c];
    if (v === undefined) return '';
    if (typeof v !== 'object') return v;
    const key = `${c}:${r}`;
    if (!done.has(key)) {
      done.set(key, '#REF!'); // a formula that needs itself
      try {
        done.set(key, evaluate(v.formula, cell));
      } catch (err) {
        done.set(key, err.message.startsWith('#') ? err.message : '#ERROR!');
      }
    }
    return done.get(key);
  };
  return rows.map((row, r) => row.map((v, c) => (v && typeof v === 'object' ? { ...v, value: cell(c, r) } : v)));
}

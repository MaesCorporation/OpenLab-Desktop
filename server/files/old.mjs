/* eslint-disable no-control-regex -- these formats mark their text with control characters */
// The Office files of before 2007 (.xls, .doc, .ppt): what they say, read byte by byte. Their macros are never run.
import { tr } from '../i18n.mjs';
import { cleanFormula, columnName, quoted } from './formulas.mjs';
import { western } from './letters.mjs';

const fail = (message, status = 422) => Object.assign(new Error(message), { status });
const damaged = () => fail(tr('Ce fichier est abîmé.', 'This file is damaged.'));
const locked = () => fail(tr('Ce fichier est protégé par un mot de passe.', 'This file is protected by a password.'));
const wide = new TextDecoder('utf-16le');

/** The small disk inside these files: name → bytes. */
export function streamsOf(d) {
  if (d.length < 512 || d.readUInt32BE(0) !== 0xd0cf11e0) throw damaged();
  const size = 1 << d.readUInt16LE(30);
  const small = 1 << d.readUInt16LE(32);
  if (size > 4096 || size < 512 || small !== 64) throw damaged();
  const sector = (n) => d.subarray((n + 1) * size, (n + 2) * size);
  const table = [];
  const parts = [];
  for (let i = 0; i < 109; i++) parts.push(d.readUInt32LE(76 + i * 4));
  for (let n = d.readUInt32LE(68), k = 0; n < 0xfffffffa && k < 4096; k++) {
    const s = sector(n);
    if (s.length < size) break;
    for (let i = 0; i < size / 4 - 1; i++) parts.push(s.readUInt32LE(i * 4));
    n = s.readUInt32LE(size - 4);
  }
  for (const n of parts) {
    if (n >= 0xfffffffa) continue;
    const s = sector(n);
    for (let i = 0; i + 4 <= s.length; i += 4) table.push(s.readUInt32LE(i));
  }
  const chain = (from, next, read) => {
    const out = [];
    for (let n = from, k = 0; n < 0xfffffffa && n < next.length; n = next[n]) {
      if (++k > next.length) throw damaged();
      out.push(read(n));
    }
    return Buffer.concat(out);
  };
  const dir = chain(d.readUInt32LE(48), table, sector);
  const minis = chain(d.readUInt32LE(60), table, sector);
  const next = Array.from({ length: minis.length >> 2 }, (_, i) => minis.readUInt32LE(i * 4));
  const out = new Map();
  let store = Buffer.alloc(0);
  for (let at = 0; at + 128 <= dir.length; at += 128) {
    const type = dir[at + 66];
    const length = dir.readUInt16LE(at + 64);
    if (!type || length < 2 || length > 64) continue;
    const name = wide.decode(dir.subarray(at, at + length - 2));
    const from = dir.readUInt32LE(at + 116);
    const bytes = dir.readUInt32LE(at + 120);
    if (type === 5) store = chain(from, table, sector);
    else if (type === 2 && !out.has(name))
      out.set(name, (bytes < 4096 ? chain(from, next, (n) => store.subarray(n * 64, n * 64 + 64)) : chain(from, table, sector)).subarray(0, bytes));
  }
  return out;
}

// --- Excel -------------------------------------------------------------------------------------------------------------

const ERRORS = { 0: '#NULL!', 7: '#DIV/0!', 15: '#VALUE!', 23: '#REF!', 29: '#NAME?', 36: '#NUM!', 42: '#N/A' };
const DATES = new Set([14, 15, 16, 17, 18, 19, 20, 21, 22, 45, 46, 47]);

/** The functions by their number in the file: name, and how many arguments when it is always the same. */
const CALLS = {
  0: ['COUNT'], 1: ['IF'], 4: ['SUM'], 5: ['AVERAGE'], 6: ['MIN'], 7: ['MAX'], 12: ['STDEV'], 19: ['PI', 0], 20: ['SQRT', 1], 21: ['EXP', 1], 22: ['LN', 1], 23: ['LOG10', 1], 24: ['ABS', 1],
  25: ['INT', 1], 27: ['ROUND', 2], 29: ['INDEX'], 31: ['MID', 3], 32: ['LEN', 1], 33: ['VALUE', 1], 34: ['TRUE', 0], 35: ['FALSE', 0], 36: ['AND'], 37: ['OR'], 38: ['NOT', 1], 39: ['MOD', 2],
  59: ['PMT'], 64: ['MATCH'], 65: ['DATE', 3], 67: ['DAY', 1], 68: ['MONTH', 1], 69: ['YEAR', 1], 70: ['WEEKDAY'], 101: ['HLOOKUP'], 102: ['VLOOKUP'], 112: ['LOWER', 1], 113: ['UPPER', 1],
  115: ['LEFT'], 116: ['RIGHT'], 118: ['TRIM', 1], 120: ['SUBSTITUTE'], 128: ['ISNUMBER', 1], 129: ['ISBLANK', 1], 169: ['COUNTA'], 183: ['PRODUCT'], 193: ['STDEVP'], 212: ['ROUNDUP', 2],
  213: ['ROUNDDOWN', 2], 216: ['RANK'], 221: ['TODAY', 0], 227: ['MEDIAN'], 228: ['SUMPRODUCT'], 325: ['LARGE', 2], 326: ['SMALL', 2], 336: ['CONCATENATE'], 337: ['POWER', 2],
  344: ['SUBTOTAL'], 345: ['SUMIF'], 346: ['COUNTIF', 2], 347: ['COUNTBLANK', 1],
}; // prettier-ignore
const SIGNS = { 3: '+', 4: '-', 5: '*', 6: '/', 7: '^', 8: '&', 9: '<', 10: '<=', 11: '=', 12: '>=', 13: '>', 14: '<>' };
/**
 * A formula from its codes, or '' when it holds something else than cells, numbers and the functions above.
 * @param {(n:number) => string} sheet the name of the sheet of a link, with its "!"
 * @param {[number, number]} [own] the cell of a shared formula, whose places are told from it
 */
function formulaFrom(b, sheet, own) {
  const out = [];
  const cell = (r, c, near) => {
    const [rel, line] = [c & 0x4000, c & 0x8000];
    let [x, y] = [c & 0xff, r];
    if (near) {
      if (rel) x = (own[1] + x) & 0xff;
      if (line) y = (own[0] + y) & 0xffff;
    }
    return `${rel ? '' : '$'}${columnName(x)}${line ? '' : '$'}${y + 1}`;
  };
  const area = (at, near) => `${cell(b.readUInt16LE(at), b.readUInt16LE(at + 4), near)}:${cell(b.readUInt16LE(at + 2), b.readUInt16LE(at + 6), near)}`;
  for (let i = 0; i < b.length;) {
    const code = b[i++];
    const t = code >= 0x20 ? (code & 0x1f) | 0x20 : code;
    if (SIGNS[t]) {
      const [x, y] = out.splice(-2);
      out.push(x + SIGNS[t] + y);
    } else if (t === 0x12 || t === 0x13) out.push((t === 0x13 ? '-' : '+') + out.pop());
    else if (t === 0x14) out.push(`${out.pop()}%`);
    else if (t === 0x15) out.push(`(${out.pop()})`);
    else if (t === 0x16) out.push('');
    else if (t === 0x17) {
      const n = b[i];
      const each = b[i + 1] & 1 ? 2 : 1;
      const s = b.subarray(i + 2, i + 2 + n * each);
      out.push(`"${(each === 2 ? wide.decode(s) : latin1(s)).replaceAll('"', '""')}"`);
      i += 2 + n * each;
    } else if (t === 0x19) {
      if (b[i] & 4) i += 2 * (b.readUInt16LE(i + 1) + 1);
      if (b[i] & 0x10) out.push(`SUM(${out.pop()})`);
      i += 3;
    } else if (t === 0x1d) out.push(b[i++] ? 'TRUE' : 'FALSE');
    else if (t === 0x1e) {
      out.push(String(b.readUInt16LE(i)));
      i += 2;
    } else if (t === 0x1f) {
      out.push(String(b.readDoubleLE(i)));
      i += 8;
    } else if (t === 0x21 || t === 0x22) {
      const [name, fixed] = CALLS[b.readUInt16LE(t === 0x21 ? i : i + 1) & 0x7fff] || [];
      const n = t === 0x21 ? fixed : b[i] & 0x7f;
      if (!name || n === undefined) return '';
      out.push(`${name}(${n ? out.splice(-n).join(',') : ''})`);
      i += t === 0x21 ? 2 : 3;
    } else if (t === 0x24 || (t === 0x2c && own)) {
      out.push(cell(b.readUInt16LE(i), b.readUInt16LE(i + 2), t === 0x2c));
      i += 4;
    } else if (t === 0x25 || (t === 0x2d && own)) {
      out.push(area(i, t === 0x2d));
      i += 8;
    } else if (t === 0x3a || t === 0x3b) {
      const name = sheet(b.readUInt16LE(i));
      if (!name) return '';
      out.push(name + (t === 0x3a ? cell(b.readUInt16LE(i + 2), b.readUInt16LE(i + 4)) : area(i + 2)));
      i += t === 0x3a ? 6 : 10;
    } else return '';
  }
  return out.length === 1 ? cleanFormula(out[0].replace(/(\d)e\+?/gi, '$1E')) : '';
}

/** @returns {{name:string, rows:any[][]}[]} numbers, words, or `{ v, look, formula }` */
export function readXls(data) {
  const streams = streamsOf(data);
  const d = streams.get('Workbook') || streams.get('Book');
  if (!d) throw damaged();
  const records = [];
  for (let at = 0; at + 4 <= d.length;) {
    const length = d.readUInt16LE(at + 2);
    records.push({ at, type: d.readUInt16LE(at), body: d.subarray(at + 4, at + 4 + length) });
    at += 4 + length;
  }
  const modern = records[0]?.body.length >= 2 && records[0].body.readUInt16LE(0) === 0x600;
  if (records.some((r) => r.type === 0x2f)) throw locked();
  const word = (b, at, wideCount) => {
    const n = wideCount ? b.readUInt16LE(at) : b[at];
    at += wideCount ? 2 : 1;
    if (!modern) return western(b.subarray(at, at + n));
    const flags = b[at++];
    return flags & 1 ? wide.decode(b.subarray(at, at + n * 2)) : latin1(b.subarray(at, at + n));
  };
  const texts = [];
  const formats = {};
  const looks = [];
  const sheets = [];
  const books = [];
  let outside = [];
  let early = false;
  records.forEach((r, i) => {
    const b = r.body;
    if (r.type === 0x85) sheets.push({ from: b.readUInt32LE(0), kind: b[5], name: word(b, 6, false), rows: [] });
    else if (r.type === 0x22) early = b.readUInt16LE(0) === 1;
    else if (r.type === 0x41e && modern) formats[b.readUInt16LE(0)] = word(b, 2, true);
    else if (r.type === 0x1ae) books.push(b.length === 4 && b.readUInt16LE(2) === 0x401);
    else if (r.type === 0x17 && modern)
      outside = Array.from({ length: Math.min(b.readUInt16LE(0), (b.length - 2) / 6) }, (_, k) => [
        b.readUInt16LE(2 + k * 6),
        b.readUInt16LE(4 + k * 6),
        b.readUInt16LE(6 + k * 6),
      ]);
    else if (r.type === 0xe0) looks.push(b.readUInt16LE(2));
    else if (r.type === 0xfc) {
      const parts = [b.subarray(8)];
      for (let k = i + 1; records[k]?.type === 0x3c; k++) parts.push(records[k].body);
      sharedTexts(parts, b.readUInt32LE(4), texts);
    }
  });
  const lookOf = (x) => {
    const id = looks[x];
    const code = (formats[id] || '').replace(/"[^"]*"|\[[^\]]*\]|\\./g, '');
    return DATES.has(id) || /[ymdh]/i.test(code) ? 'date' : [9, 10].includes(id) || code.includes('%') ? 'percent' : '';
  };
  const sheetOf = (n) => {
    const [book, first, last] = outside[n] || [];
    return books[book] && first === last && sheets[first] ? `${quoted(sheets[first].name)}!` : '';
  };
  const small = (n) => {
    let v = n >> 2;
    if (!(n & 2)) {
      const b = Buffer.alloc(8);
      b.writeUInt32LE((n & 0xfffffffc) >>> 0, 4);
      v = b.readDoubleLE(0);
    }
    return n & 1 ? v / 100 : v;
  };
  const byPlace = new Map(records.map((r, i) => [r.at, i]));
  for (const s of sheets.filter((x) => x.kind === 0).slice(0, 60)) {
    const put = (r, c, v) => {
      if (r > 65535 || c > 255) return;
      while (s.rows.length <= r) s.rows.push([]);
      while (s.rows[r].length < c) s.rows[r].push('');
      s.rows[r][c] = v;
    };
    let formula = '';
    const full = (r, c, v, look = '') => put(r, c, look || formula ? { v, ...(look ? { look } : {}), ...(formula ? { formula } : {}) } : v);
    const number = (r, c, x, v) => {
      const look = lookOf(x);
      full(r, c, look === 'date' && early ? v + 1462 : v, look);
    };
    const shared = new Map();
    let wait = null;
    let deep = 0;
    for (let i = byPlace.get(s.from) ?? records.length; i < records.length; i++) {
      const { type, body: b } = records[i];
      if (type === 0x809) deep++;
      else if (type === 0x0a && --deep <= 0) break;
      if (deep !== 1 || b.length < 6) continue;
      const [r, c, x] = [b.readUInt16LE(0), b.readUInt16LE(2), b.readUInt16LE(4)];
      if (type === 0xfd) put(r, c, texts[b.readUInt32LE(6)] ?? '');
      else if (type === 0x204) put(r, c, word(b, 6, true));
      else if (type === 0x203) number(r, c, x, b.readDoubleLE(6));
      else if (type === 0x27e) number(r, c, x, small(b.readInt32LE(6)));
      else if (type === 0xbd) for (let k = 0; 4 + k * 6 + 6 <= b.length - 2; k++) number(r, c + k, b.readUInt16LE(4 + k * 6), small(b.readInt32LE(6 + k * 6)));
      else if (type === 0x205) put(r, c, b[7] ? ERRORS[b[6]] || '#N/A' : b[6] === 1);
      else if (type === 0x06) {
        const codes = modern && b.length >= 22 ? b.subarray(22, 22 + b.readUInt16LE(20)) : Buffer.alloc(0);
        if (codes[0] === 1 && codes.length >= 5) {
          // The same formula for several cells: written once, just after the first of them.
          const key = `${codes.readUInt16LE(1)},${codes.readUInt16LE(3)}`;
          const next = records[i + 1];
          if (next?.type === 0x4bc) shared.set(key, next.body.subarray(10, 10 + next.body.readUInt16LE(8)));
          formula = shared.has(key) ? formulaFrom(shared.get(key), sheetOf, [r, c]) : '';
        } else formula = formulaFrom(codes, sheetOf);
        if (b.readUInt16LE(12) !== 0xffff) number(r, c, x, b.readDoubleLE(6));
        else if (b[6] === 1) full(r, c, b[8] === 1);
        else if (b[6] === 2) full(r, c, ERRORS[b[8]] || '#N/A');
        else if (b[6] === 0) wait = [r, c, formula];
        else full(r, c, '');
        formula = '';
      } else if (type === 0x207 && wait) {
        formula = wait[2];
        full(wait[0], wait[1], word(b, 0, true));
        formula = '';
        wait = null;
      }
    }
  }
  return sheets.filter((s) => s.kind === 0).map(({ name, rows }) => ({ name, rows }));
}
/** One byte for each letter: the first 256 of Unicode, not the ones of Windows. */
const latin1 = (b) => b.toString('latin1');

/** The list of texts goes on from a record to the next, in the middle of a word sometimes. */
function sharedTexts(parts, count, out) {
  let p = 0;
  let at = 0;
  const next = () => {
    p++;
    at = 0;
  };
  const read = (n) => {
    const b = [];
    while (n > 0) {
      if (p >= parts.length) throw damaged();
      const take = parts[p].subarray(at, at + n);
      b.push(take);
      at += take.length;
      n -= take.length;
      if (n > 0) next();
    }
    return Buffer.concat(b);
  };
  for (let i = 0; i < count && p < parts.length; i++) {
    if (at >= parts[p].length) next();
    if (p >= parts.length) break;
    let letters = read(2).readUInt16LE(0);
    let flags = read(1)[0];
    const runs = flags & 8 ? read(2).readUInt16LE(0) : 0;
    const more = flags & 4 ? read(4).readUInt32LE(0) : 0;
    let s = '';
    while (letters > 0) {
      if (at >= parts[p]?.length) {
        next();
        if (p >= parts.length) throw damaged();
        flags = parts[p][at++];
      }
      const each = flags & 1 ? 2 : 1;
      const n = Math.min(letters, Math.floor((parts[p].length - at) / each));
      if (n <= 0) throw damaged();
      const b = parts[p].subarray(at, at + n * each);
      s += each === 2 ? wide.decode(b) : latin1(b);
      at += n * each;
      letters -= n;
    }
    read(runs * 4 + more);
    out.push(s);
  }
}

// --- Word --------------------------------------------------------------------------------------------------------------

/** The words of the page, one paragraph on each line; the cells of a table are held apart by a tab. */
export function readDoc(data) {
  const streams = streamsOf(data);
  const d = streams.get('WordDocument');
  if (!d || d.length < 0x1aa || d.readUInt16LE(0) !== 0xa5ec) throw damaged();
  const flags = d.readUInt16LE(0x0a);
  if (flags & 0x100) throw locked();
  const t = streams.get(flags & 0x200 ? '1Table' : '0Table');
  if (!t) throw damaged();
  const letters = d.readUInt32LE(0x4c);
  let at = d.readUInt32LE(0x1a2);
  const end = at + d.readUInt32LE(0x1a6);
  if (end > t.length) throw damaged();
  while (at < end && t[at] === 1) at += 3 + t.readUInt16LE(at + 1);
  if (t[at] !== 2) throw damaged();
  const size = t.readUInt32LE(at + 1);
  const table = t.subarray(at + 5, at + 5 + size);
  const n = Math.floor((size - 4) / 12);
  let s = '';
  for (let i = 0; i < n && s.length < letters; i++) {
    const count = table.readUInt32LE((i + 1) * 4) - table.readUInt32LE(i * 4);
    const fc = table.readUInt32LE((n + 1) * 4 + i * 8 + 2);
    const from = fc & 0x3fffffff;
    s += fc & 0x40000000 ? western(d.subarray(from / 2, from / 2 + count)) : wide.decode(d.subarray(from, from + count * 2));
  }
  return (
    s
      .slice(0, letters)
      .replace(/\u0013[^\u0013\u0014\u0015]*\u0014([^\u0013\u0015]*)\u0015/g, '$1') // a field: what it shows
      .replace(/\u0013[^\u0015]*\u0015/g, '')
      .replace(/\u0007\u0007/g, '\n')
      .replace(/\u0007/g, '\t')
      .replace(/[\r\u000b\u000c]/g, '\n')
      // eslint-disable-next-line no-control-regex
      .replace(/[\u0000-\u0008\u000e-\u001f]/g, '')
      .replace(/\t\n/g, '\n')
      .trim()
  );
}

// --- PowerPoint ----------------------------------------------------------------------------------------------------------

/** @returns {string[][]} the texts of each slide */
export function readPpt(data) {
  const d = streamsOf(data).get('PowerPoint Document');
  if (!d) throw damaged();
  const outline = [];
  const own = [];
  const walk = (from, to, where, deep) => {
    for (let at = from; at + 8 <= to;) {
      const [head, type, size] = [d.readUInt16LE(at), d.readUInt16LE(at + 2), d.readUInt32LE(at + 4)];
      const [a, z] = [at + 8, Math.min(to, at + 8 + size)];
      const words = type === 4000 ? wide.decode(d.subarray(a, a + ((z - a) & ~1))) : type === 4008 ? latin1(d.subarray(a, z)) : null;
      if (words !== null) where?.push(...words.split(/[\r\u000b]/).filter((x) => x.trim()));
      else if (type === 1011 && where === outline.at(-1) && outline.open) {
        outline.push([]);
        where = outline.at(-1);
      } else if ((head & 0xf) === 0xf && deep < 20) {
        if (type === 1006) {
          own.push([]);
          walk(a, z, own.at(-1), deep + 1);
        } else if (type === 4080) {
          if (head >> 4 === 0) {
            outline.open = true;
            outline.push([]);
            walk(a, z, outline.at(-1), deep + 1);
            outline.open = false;
          }
        } else if (![1016, 1008, 4000].includes(type)) walk(a, z, where, deep + 1); // the master and the notes are not slides
      }
      at = a + size;
    }
  };
  walk(0, d.length, null, 0);
  const listed = outline.slice(1);
  return Array.from({ length: Math.max(listed.length, own.length) }, (_, i) => [...(listed[i] || []), ...(own[i] || [])]);
}

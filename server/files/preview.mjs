// What a file looks like, read here without ever running it: no macro, no script, no link followed.
import fs from 'node:fs';
import path from 'node:path';
import { promisify } from 'node:util';
import zlib from 'node:zlib';
import JSZip from 'jszip';
import { tr } from '../i18n.mjs';
import { readDeck } from './deck.mjs';
import { calculate, cleanFormula } from './formulas.mjs';

const MAX_ROWS = 1000;
const MAX_COLS = 60;
const MAX_TEXT = 300_000;
/** Unpacked: past it, an archive is made to fill the memory. */
const MAX_PART = 60 * 1024 * 1024;

const TEXT =
  /^(txt|md|markdown|json|jsonl|ya?ml|xml|html?|css|js|mjs|cjs|jsx|tsx?|py|rb|go|rs|java|c|h|cpp|cs|php|sh|ps1|bat|cmd|sql|toml|ini|cfg|conf|log|env|r|lua|swift|kt|srt|vtt|tex|ics|vcf)$/;
const IMAGE = /^(png|jpe?g|webp|gif|bmp|avif|ico|svg)$/;
const SOUND = /^(mp3|wav|ogg|m4a|flac|opus)$/;
const FILM = /^(mp4|webm|mov|m4v)$/;

export const extOf = (name) => path.extname(String(name)).slice(1).toLowerCase();

/** Bytes as text: UTF-8, else the usual Western encoding; '' when it is not text. */
export function decode(buffer) {
  if (buffer.subarray(0, 8000).includes(0) && !(buffer[0] === 0xff && buffer[1] === 0xfe)) return '';
  if (buffer[0] === 0xff && buffer[1] === 0xfe) return new TextDecoder('utf-16le').decode(buffer);
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(buffer);
  } catch {
    return new TextDecoder('windows-1252').decode(buffer);
  }
}

/** The rows of a CSV or TSV, whatever its separator. */
/** "3,330,75" under two headings: the amount 330,75 was cut by its own comma. Put back only when every line agrees. */
function decimalCommas(rows) {
  const width = rows[0]?.length || 0;
  if (width < 2 || !rows.slice(1).some((r) => r.length > width)) return rows;
  const out = [rows[0]];
  for (const row of rows.slice(1)) {
    const r = [...row];
    for (let i = r.length - 1; i > 0 && r.length > width; i--)
      if (/^\s*\d{2}\s*[€$£]?\s*$/.test(r[i]) && /^\s*[-+]?\d+$/.test(r[i - 1])) r.splice(--i, 2, `${r[i].trim()}.${r[i + 1].trim()}`);
    if (r.length > width) return rows;
    out.push(r);
  }
  return out;
}

export function readCsv(text, max = MAX_ROWS) {
  const first = text
    .slice(0, 5000)
    .split(/\r?\n/)
    .slice(0, 5)
    .join('\n')
    .replace(/"[^"]*"/g, '');
  const sep = [';', '\t', ',', '|'].map((s) => [s, first.split(s).length]).sort((a, b) => b[1] - a[1])[0][0];
  const rows = [];
  let row = [];
  let cell = '';
  let quoted = false;
  let i = text.charCodeAt(0) === 0xfeff ? 1 : 0;
  const end = () => {
    row.push(cell);
    cell = '';
  };
  for (; i < text.length && rows.length < max; i++) {
    const c = text[i];
    if (quoted) {
      if (c !== '"') cell += c;
      else if (text[i + 1] === '"') cell += text[++i];
      else quoted = false;
    } else if (c === '"' && !cell) quoted = true;
    else if (c === sep) end();
    else if (c === '\n') {
      end();
      rows.push(row);
      row = [];
    } else if (c !== '\r') cell += c;
  }
  if (rows.length < max && (cell || row.length)) {
    end();
    rows.push(row);
  }
  return { rows: sep === ',' ? decimalCommas(rows) : rows, cut: i < text.length };
}

const unescape = (s) =>
  s.replace(/&(?:#x([0-9a-f]+)|#(\d+)|(lt|gt|amp|quot|apos));/gi, (_, hex, dec, name) =>
    name
      ? { lt: '<', gt: '>', amp: '&', quot: '"', apos: "'" }[name.toLowerCase()]
      : String.fromCodePoint(Math.min(0x10ffff, parseInt(hex || dec, hex ? 16 : 10)))
  );
const attr = (tag, name) => unescape(new RegExp(`\\s${name}="([^"]*)"`).exec(tag)?.[1] || '');
const partOf = async (zip, name) => {
  const f = zip.file(name);
  if (!f) return '';
  if ((f._data?.uncompressedSize || 0) > MAX_PART)
    throw Object.assign(new Error(tr('Ce fichier est trop grand pour un aperçu.', 'This file is too large for a preview.')), { status: 413 });
  return f.async('string');
};
const column = (ref) => [...ref.replace(/\d+/g, '')].reduce((n, c) => n * 26 + c.charCodeAt(0) - 64, 0) - 1;
const DATES = new Set([14, 15, 16, 17, 18, 19, 20, 21, 22, 45, 46, 47]);

/** Days since 1900 as Excel counts them, written plainly. */
function dateOf(n) {
  const d = new Date(Math.round((n - 25569) * 86400) * 1000);
  if (Number.isNaN(d.getTime())) return String(n);
  const s = d.toISOString();
  return n < 1 ? s.slice(11, 16) : Number.isInteger(n) ? s.slice(0, 10) : s.slice(0, 16).replace('T', ' ');
}

/** The sheets of an Excel file: values as saved, and the formula when the file holds no result yet. */
export async function readXlsx(buffer, max = MAX_ROWS) {
  const zip = await JSZip.loadAsync(buffer);
  const book = await partOf(zip, 'xl/workbook.xml');
  if (!book) throw new Error(tr('Ce fichier Excel est illisible.', 'This Excel file cannot be read.'));
  const links = Object.fromEntries(
    [...(await partOf(zip, 'xl/_rels/workbook.xml.rels')).matchAll(/<Relationship\s[^>]*>/g)].map(([t]) => [
      attr(t, 'Id'),
      attr(t, 'Target').replace(/^\/?(xl\/)?/, ''),
    ])
  );
  const texts = [...(await partOf(zip, 'xl/sharedStrings.xml')).matchAll(/<si>([\s\S]*?)<\/si>|<si\/>/g)].map(([, s = '']) =>
    unescape([...s.replace(/<rPh[\s\S]*?<\/rPh>/g, '').matchAll(/<t(?:\s[^>]*)?>([\s\S]*?)<\/t>/g)].map((m) => m[1]).join(''))
  );
  const styles = await partOf(zip, 'xl/styles.xml');
  const formats = Object.fromEntries([...styles.matchAll(/<numFmt\s[^>]*>/g)].map(([t]) => [attr(t, 'numFmtId'), attr(t, 'formatCode')]));
  const looks = [...(/<cellXfs[\s\S]*?<\/cellXfs>/.exec(styles)?.[0] || '').matchAll(/<xf\s[^>]*>/g)].map(([t]) => {
    const id = Number(attr(t, 'numFmtId'));
    const code = (formats[id] || '').replace(/"[^"]*"|\[[^\]]*\]|\\./g, '');
    return DATES.has(id) || /[ymdh]/i.test(code) ? 'date' : [9, 10].includes(id) || code.includes('%') ? 'percent' : '';
  });
  const shown = (n, look) => (look === 'date' ? dateOf(n) : look === 'percent' ? `${Number((n * 100).toFixed(2))} %` : n);
  const sheets = [];
  for (const [tag] of [...book.matchAll(/<sheet\s[^>]*>/g)].slice(0, 30)) {
    const xml = await partOf(zip, `xl/${links[attr(tag, 'r:id')] || ''}`);
    const rows = [];
    let cut = false;
    let formulas = 0;
    // A file written by a program: its formulas have no result until a spreadsheet opens it. Worked out here.
    const unsolved = [];
    const exact = [];
    for (const [, head, body = ''] of xml.matchAll(/<row(\s[^>]*?)?(?:\/>|>([\s\S]*?)<\/row>)/g)) {
      const at = Number(attr(head || '', 'r')) - 1;
      const n = at >= 0 ? at : rows.length;
      if (n >= max) {
        cut = true;
        break;
      }
      while (rows.length <= n) rows.push([]);
      for (const [, a, inside = ''] of body.matchAll(/<c(\s[^>]*?)?(?:\/>|>([\s\S]*?)<\/c>)/g)) {
        const c = column(attr(a || '', 'r'));
        if (c < 0 || c >= MAX_COLS) {
          cut ||= c >= MAX_COLS;
          continue;
        }
        const type = attr(a, 't');
        const f = /<f(?:\s[^>]*)?>([\s\S]*?)<\/f>/.exec(inside)?.[1];
        const v = /<v(?:\s[^>]*)?>([\s\S]*?)<\/v>/.exec(inside)?.[1] || undefined; // "<v></v>": no result yet, not zero
        if (f) formulas++;
        let value = '';
        if (type === 's') value = texts[Number(v)] ?? '';
        else if (type === 'inlineStr') value = unescape([...inside.matchAll(/<t(?:\s[^>]*)?>([\s\S]*?)<\/t>/g)].map((m) => m[1]).join(''));
        else if (v === undefined) value = f ? `=${unescape(f)}` : '';
        else if (type === 'str' || type === 'e') value = unescape(v);
        else if (type === 'b') value = v === '1' ? tr('VRAI', 'TRUE') : tr('FAUX', 'FALSE');
        else {
          const look = looks[Number(attr(a, 's'))];
          value = shown(Number(v), look);
          if (look) exact.push([n, c, Number(v)]);
        }
        const row = rows[n];
        while (row.length < c) row.push('');
        row[c] = value;
        // Some programs write 0 everywhere, for Excel to work it out when it opens the file.
        if (f && (v === undefined || (v === '0' && !type))) unsolved.push([n, c, cleanFormula(unescape(f)) || '1/0', looks[Number(attr(a, 's'))]]);
      }
    }
    if (unsolved.length && !cut) {
      const known = rows.map((r) => [...r]);
      for (const [r, c, n] of exact) known[r][c] = n;
      for (const [r, c, formula] of unsolved) known[r][c] = { formula };
      const solved = calculate(known);
      // One it cannot work out stays written as it is, and so do those that need it.
      for (const [r, c, , look] of unsolved) {
        const { value } = solved[r][c];
        if (typeof value === 'number') rows[r][c] = shown(Number(value.toPrecision(12)), look);
        else if (!String(value).startsWith('#')) rows[r][c] = value;
      }
    }
    sheets.push({ name: attr(tag, 'name'), rows, cut, formulas });
  }
  return { sheets, macros: Boolean(zip.file('xl/vbaProject.bin')) };
}

const gunzip = promisify(zlib.gunzip);
/** What a .tar, .tar.gz or .gz file holds: names and sizes, nothing is unpacked on the disk. */
async function readTar(data, name) {
  let bytes = data;
  if (data[0] === 0x1f && data[1] === 0x8b)
    bytes = await gunzip(data, { maxOutputLength: MAX_PART }).catch((err) => {
      if (err.code !== 'ERR_BUFFER_TOO_LARGE') throw err;
      throw Object.assign(new Error(tr('Cette archive est trop grande pour un aperçu.', 'This archive is too large for a preview.')), { status: 413 });
    });
  if (!/\.(tar|tgz|tar\.gz)$/i.test(name)) return { files: [{ name: name.replace(/\.gz$/i, ''), size: bytes.length }], cut: false };
  const files = [];
  const word = (from, length) =>
    bytes
      .subarray(from, from + length)
      .toString('utf8')
      .replace(/\0[\s\S]*$/, '');
  let long = '';
  for (let at = 0; at + 512 <= bytes.length && bytes[at];) {
    const size = parseInt(word(at + 124, 12).trim(), 8) || 0;
    const type = word(at + 156, 1) || '0';
    if (type === 'L') long = word(at + 512, size);
    else {
      const prefix = word(at + 257, 5) === 'ustar' ? word(at + 345, 155) : '';
      if (type === '0') files.push({ name: long || (prefix ? `${prefix}/` : '') + word(at, 100), size });
      if (type !== 'x' && type !== 'g') long = '';
    }
    at += 512 + Math.ceil(size / 512) * 512;
  }
  return { files: files.slice(0, 500), cut: files.length > 500 };
}

/** The words of each slide, in their order. */
export async function readSlides(buffer) {
  const zip = await JSZip.loadAsync(buffer);
  const names = Object.keys(zip.files)
    .filter((n) => /^ppt\/slides\/slide\d+\.xml$/.test(n))
    .sort((a, b) => Number(/\d+/.exec(a)) - Number(/\d+/.exec(b)))
    .slice(0, 200);
  const slides = [];
  for (const n of names)
    slides.push(
      [...(await partOf(zip, n)).matchAll(/<a:p>([\s\S]*?)<\/a:p>|<a:p\s[^>]*>([\s\S]*?)<\/a:p>/g)]
        .map(([, a, b]) => unescape([...(a || b || '').matchAll(/<a:t>([\s\S]*?)<\/a:t>/g)].map((m) => m[1]).join('')))
        .filter((t) => t.trim())
    );
  return slides;
}

/**
 * @returns {Promise<{kind:'table'|'text'|'html'|'slides'|'list'|'image'|'pdf'|'sound'|'film'|'unknown', [k:string]:any}>}
 *   image, pdf, sound, film: shown by the window from the bytes themselves.
 */
export async function preview(file, name) {
  const ext = extOf(name);
  if (IMAGE.test(ext)) return { kind: 'image' };
  if (ext === 'pdf') return { kind: 'pdf' };
  if (SOUND.test(ext)) return { kind: 'sound' };
  if (FILM.test(ext)) return { kind: 'film' };
  // Measured and read through the same opened file: nothing can take its place in between.
  const opened = await fs.promises.open(file, 'r');
  let data;
  try {
    if ((await opened.stat()).size > 60 * 1024 * 1024)
      return { kind: 'unknown', why: tr('Ce fichier est trop grand pour un aperçu.', 'This file is too large for a preview.') };
    data = await opened.readFile();
  } finally {
    await opened.close();
  }
  try {
    if (/^xls[xm]$/.test(ext)) return { kind: 'table', ...(await readXlsx(data)) };
    if (ext === 'docx') {
      const { default: mammoth } = await import('mammoth');
      const { value } = await mammoth.convertToHtml({ buffer: data });
      return { kind: 'html', html: value.slice(0, 5_000_000) };
    }
    if (ext === 'pptx') return { kind: 'slides', slides: await readSlides(data), deck: await readDeck({ zip: await JSZip.loadAsync(data), partOf, unescape }) };
    if (/^(tar|tgz|gz)$/.test(ext)) return { kind: 'list', ...(await readTar(data, path.basename(String(name)))) };
    if (ext === 'zip') {
      const zip = await JSZip.loadAsync(data);
      const all = Object.values(zip.files).filter((f) => !f.dir);
      return { kind: 'list', files: all.slice(0, 500).map((f) => ({ name: f.name, size: f._data?.uncompressedSize || 0 })), cut: all.length > 500 };
    }
  } catch (err) {
    return {
      kind: 'unknown',
      why: err.status ? err.message : tr('Ce fichier est abîmé ou protégé : aucun aperçu.', 'This file is damaged or protected: no preview.'),
    };
  }
  const text = decode(data);
  if (text && /^(csv|tsv)$/.test(ext)) {
    const { rows, cut } = readCsv(text);
    return {
      kind: 'table',
      sheets: [{ name: '', rows: rows.map((r) => r.slice(0, MAX_COLS)), cut: cut || rows.some((r) => r.length > MAX_COLS), formulas: 0 }],
      macros: false,
    };
  }
  // eslint-disable-next-line no-control-regex
  if (text && (TEXT.test(ext) || !/[\u0001-\u0008\u000e-\u001f]/.test(text.slice(0, 4000))))
    return { kind: 'text', text: text.slice(0, MAX_TEXT), cut: text.length > MAX_TEXT };
  return { kind: 'unknown' };
}

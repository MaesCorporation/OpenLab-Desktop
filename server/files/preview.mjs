// What a file looks like, read here without ever running it: no macro, no script, no link followed.
import fs from 'node:fs';
import path from 'node:path';
import { promisify } from 'node:util';
import zlib from 'node:zlib';
import JSZip from 'jszip';
import { tr } from '../i18n.mjs';
import { Book, dateOf } from './book.mjs';
import { readDeck } from './deck.mjs';
import { inFrench } from './formulas.mjs';
import { western } from './letters.mjs';
import { readDoc, readPpt, readXls } from './old.mjs';
import { readOdp, readOds, readOdt, readRtf } from './open.mjs';
import { slideNames } from './words.mjs';
import { MAX_PART, partOf, unescape } from './xml.mjs';

const MAX_ROWS = 1000;
/** Lines of a table given to the window, which shows them by hundreds. */
const SHOWN = 20_000;
const MAX_COLS = 60;
const MAX_TEXT = 300_000;
const TEXT =
  /^(txt|md|markdown|json|jsonl|ya?ml|xml|html?|css|js|mjs|cjs|jsx|tsx?|py|rb|go|rs|java|c|h|cpp|cs|php|sh|ps1|bat|cmd|sql|toml|ini|cfg|conf|log|env|r|lua|swift|kt|srt|vtt|tex|ics|vcf)$/;
const IMAGE = /^(png|jpe?g|webp|gif|bmp|avif|ico|svg)$/;
const SOUND = /^(mp3|wav|ogg|m4a|flac|opus)$/;
const FILM = /^(mp4|webm|mov|m4v)$/;

/** What is not made of words. */
export const SILENT =
  /^(png|jpe?g|webp|gif|bmp|avif|ico|heic|heif|mp3|wav|ogg|m4a|flac|opus|mp4|webm|mov|m4v|mkv|avi|exe|dll|msi|bin|dat|db|sqlite|pyc|woff2?|ttf|otf)$/;

export const extOf = (name) => path.extname(String(name)).slice(1).toLowerCase();

/** Bytes as text: UTF-8, else the usual Western encoding; '' when it is not text. */
export function decode(buffer) {
  if (buffer.subarray(0, 8000).includes(0) && !(buffer[0] === 0xff && buffer[1] === 0xfe)) return '';
  if (buffer[0] === 0xff && buffer[1] === 0xfe) return new TextDecoder('utf-16le').decode(buffer);
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(buffer);
  } catch {
    return western(buffer);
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
  return { rows: sep === ',' ? decimalCommas(rows) : rows, cut: i < text.length, sep };
}

const column = (ref) => [...ref.replace(/\d+/g, '')].reduce((n, c) => n * 26 + c.charCodeAt(0) - 64, 0) - 1;
const attr = (tag, name) => unescape(new RegExp(`\\s${name}="([^"]*)"`).exec(tag)?.[1] || '');
const DATES = new Set([14, 15, 16, 17, 18, 19, 20, 21, 22, 45, 46, 47]);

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
  let solved = null;
  for (const [tag] of [...book.matchAll(/<sheet\s[^>]*>/g)].slice(0, 30)) {
    const xml = await partOf(zip, `xl/${links[attr(tag, 'r:id')] || ''}`);
    const rows = [];
    let cut = false;
    let formulas = 0;
    // A file written by a program: its formulas have no result until a spreadsheet opens it. Worked out here.
    const unsolved = [];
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
        // "<v></v>": no result yet, not zero; words may be empty.
        const v = /<v(?:\s[^>]*)?>([\s\S]*?)<\/v>/.exec(inside)?.[1] || (type === 'str' && inside.includes('<v') ? '' : undefined);
        if (f) formulas++;
        let value = '';
        if (type === 's') value = texts[Number(v)] ?? '';
        else if (type === 'inlineStr') value = unescape([...inside.matchAll(/<t(?:\s[^>]*)?>([\s\S]*?)<\/t>/g)].map((m) => m[1]).join(''));
        else if (v === undefined) value = f ? `=${unescape(f)}` : '';
        else if (type === 'str' || type === 'e') value = unescape(v);
        else if (type === 'b') value = v === '1' ? tr('VRAI', 'TRUE') : tr('FAUX', 'FALSE');
        else {
          value = shown(Number(v), looks[Number(attr(a, 's'))]);
        }
        const row = rows[n];
        while (row.length < c) row.push('');
        row[c] = value;
        // Some programs write 0 everywhere, for Excel to work it out when it opens the file.
        if (/<f[\s>/]/.test(inside) && (v === undefined || (v === '0' && !type))) unsolved.push([n, c, looks[Number(attr(a, 's'))]]);
      }
    }
    if (unsolved.length && !cut) {
      solved ||= await Book.open(buffer).then(
        (b) => b.settle(),
        () => null
      );
      const at = solved?.sheets.findIndex((x) => x.name === attr(tag, 'name')) ?? -1;
      // One it cannot work out stays written as it is, and so do those that need it.
      const found = new Map(at < 0 ? [] : solved.results(at).map(([r, c, v]) => [`${r},${c}`, v]));
      for (const [r, c, look] of unsolved) {
        const value = found.get(`${r},${c}`);
        if (typeof value === 'number') rows[r][c] = shown(Number(value.toPrecision(12)), look);
        else if (typeof value === 'boolean') rows[r][c] = value ? tr('VRAI', 'TRUE') : tr('FAUX', 'FALSE');
        else if (value !== null && value !== undefined && !String(value).startsWith('#')) rows[r][c] = value;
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
  const names = (await slideNames(zip)).slice(0, 200);
  const slides = [];
  for (const n of names)
    slides.push(
      [...(await partOf(zip, n)).matchAll(/<a:p>([\s\S]*?)<\/a:p>|<a:p\s[^>]*>([\s\S]*?)<\/a:p>/g)]
        .map(([, a, b]) => unescape([...(a || b || '').matchAll(/<a:t>([\s\S]*?)<\/a:t>/g)].map((m) => m[1]).join('')))
        .filter((t) => t.trim())
    );
  return slides;
}

const plainly = (cell) => {
  const { v, look } = cell && typeof cell === 'object' ? cell : { v: cell };
  if (typeof v === 'boolean') return v ? tr('VRAI', 'TRUE') : tr('FAUX', 'FALSE');
  return typeof v !== 'number' ? (v ?? '') : look === 'date' ? dateOf(v) : look === 'percent' ? `${Number((v * 100).toFixed(2))} %` : v;
};
/** Sheets read from another kind of file, as the window shows them. */
const shownSheets = (sheets) =>
  sheets.map((s) => ({
    name: s.name,
    rows: s.rows.slice(0, SHOWN).map((r) => r.slice(0, MAX_COLS).map(plainly)),
    cut: s.rows.length > SHOWN || s.rows.some((r) => r.length > MAX_COLS),
    formulas: s.rows.flat().filter((v) => v?.formula).length,
    f: Object.fromEntries(s.rows.flatMap((row, r) => row.flatMap((v, c) => (v?.formula ? [[`${r},${c}`, `=${tr(inFrench(v.formula), v.formula)}`]] : [])))),
  }));

/** What each format can become when it is changed here; the old ones are saved in the format of today. */
const CHANGED = {
  xlsx: 'xlsx',
  xlsm: 'xlsm',
  csv: 'csv',
  tsv: 'tsv',
  xls: 'xlsx',
  ods: 'xlsx',
  docx: 'docx',
  doc: 'docx',
  odt: 'docx',
  rtf: 'docx',
  pptx: 'pptx',
  ppt: 'pptx',
  odp: 'pptx',
};
export const becomes = (name) => CHANGED[extOf(name)] || '';

/** One file of an archive, never written on the disk. */
export async function entryOf(data, name) {
  const file = await JSZip.loadAsync(data).then((z) => z.file(name));
  if (!file || file.dir) throw Object.assign(new Error(tr('Ce fichier n’est pas dans l’archive.', 'This file is not in the archive.')), { status: 404 });
  if ((file._data?.uncompressedSize || 0) > MAX_PART)
    throw Object.assign(new Error(tr('Ce fichier est trop grand pour un aperçu.', 'This file is too large for a preview.')), { status: 413 });
  return file.async('nodebuffer');
}

/**
 * @returns {Promise<{kind:'table'|'text'|'html'|'words'|'slides'|'list'|'image'|'pdf'|'sound'|'film'|'unknown', edit?:string, [k:string]:any}>}
 *   image, pdf, sound, film: shown by the window from the bytes themselves. `edit`: what it is saved as when it is changed.
 */
export async function preview(file, name, { entry = '' } = {}) {
  const ext = extOf(entry || name);
  if (!entry) {
    const kind = shownByWindow(ext);
    if (kind) return kind;
  }
  // Measured and read through the same opened file: nothing can take its place in between.
  const opened = await fs.promises.open(file, 'r');
  let data;
  try {
    if ((await opened.stat()).size > MAX_PART)
      return { kind: 'unknown', why: tr('Ce fichier est trop grand pour un aperçu.', 'This file is too large for a preview.') };
    data = await opened.readFile();
  } finally {
    await opened.close();
  }
  if (!entry) return look(data, name);
  return shownByWindow(ext) || { ...(await look(await entryOf(data, entry), entry)), edit: '' };
}
function shownByWindow(ext) {
  if (IMAGE.test(ext)) return { kind: 'image' };
  if (ext === 'pdf') return { kind: 'pdf' };
  if (SOUND.test(ext)) return { kind: 'sound' };
  if (FILM.test(ext)) return { kind: 'film' };
  return null;
}

/* eslint-disable no-control-regex -- the first bytes of files are not letters */
/** What the first bytes say, whatever the name says. */
const MARKS = [
  [/^MZ/, () => tr('un programme Windows', 'a Windows program')],
  [/^\x7fELF/, () => tr('un programme Linux', 'a Linux program')],
  [/^(\xcf\xfa\xed\xfe|\xca\xfe\xba\xbe)/, () => tr('un programme Mac ou Java', 'a Mac or Java program')],
  [/^SQLite format 3/, () => tr('une base de données SQLite', 'a SQLite database')],
  [/^7z\xbc\xaf/, () => tr('une archive 7z', 'a 7z archive')],
  [/^Rar!/, () => tr('une archive RAR', 'a RAR archive')],
  [/^PK\x03\x04/, () => tr('une archive ZIP', 'a ZIP archive')],
  [/^\x1f\x8b/, () => tr('des données compressées (gzip)', 'compressed data (gzip)')],
  [/^%PDF-/, () => tr('un PDF', 'a PDF')],
  [/^(\x89PNG|\xff\xd8\xff|GIF8|RIFF....WEBP)/s, () => tr('une image', 'a picture')],
  [/^(OggS|ID3|fLaC|RIFF....WAVE)/s, () => tr('un son', 'a sound')],
  [/^(....ftyp|\x1aE\xdf\xa3)/s, () => tr('une vidéo', 'a video')],
  [/^\xd0\xcf\x11\xe0/, () => tr('un ancien document Office', 'an old Office document')],
];
/* eslint-enable no-control-regex */
/** A file nobody knows how to open: what it seems to be, and the words it holds. Nothing of it is run. */
function inside(data) {
  const start = data.subarray(0, 1024 * 1024).toString('latin1');
  const seems = MARKS.find(([re]) => re.test(start))?.[1]() || '';
  const passages = [...start.matchAll(/[\x20-\x7e\xa0-\xff]{6,}/g)]
    .map(([s]) => s.trim())
    .filter((s) => /[a-z]{3}/i.test(s) && (s.match(/[a-z0-9 ]/gi) || []).length > s.length * 0.7)
    .join('\n')
    .slice(0, 3000);
  return { ...(seems ? { seems } : {}), ...(passages ? { passages } : {}) };
}

/** The same from the bytes. */
export async function look(data, name) {
  const ext = extOf(name);
  const edit = becomes(name);
  if (shownByWindow(ext)) return shownByWindow(ext);
  try {
    if (/^xls[xm]$/.test(ext)) {
      const read = await readXlsx(data, SHOWN);
      // The formulas and the charts, when the workbook is not too large to be changed here.
      const book = await Book.open(data).catch(() => null);
      if (!book) return { kind: 'table', ...read };
      for (const s of read.sheets) {
        const at = book.sheets.findIndex((x) => x.name === s.name);
        if (at < 0) continue;
        s.f = book.formulas(at);
        s.formulas = Object.keys(s.f).length;
        s.shown = book.written(at, s.rows);
        const charts = await book.charts(at).catch(() => []);
        if (charts.length) s.charts = charts;
      }
      return { kind: 'table', ...read, edit };
    }
    if (ext === 'xls') return { kind: 'table', sheets: shownSheets(readXls(data)), macros: false, edit };
    if (ext === 'ods') return { kind: 'table', sheets: shownSheets(await readOds(data)), macros: false, edit };
    if (ext === 'docx') {
      const { default: mammoth } = await import('mammoth');
      const { value } = await mammoth.convertToHtml(
        { buffer: data },
        { styleMap: ["p[style-name='Title'] => h1:fresh", "p[style-name='Subtitle'] => p:fresh > em"] }
      );
      return { kind: 'html', html: value.slice(0, 5_000_000), edit };
    }
    if (ext === 'doc') return { kind: 'words', text: readDoc(data).replace(/\n/g, '\n\n').slice(0, MAX_TEXT), edit };
    if (ext === 'odt') return { kind: 'words', text: (await readOdt(data)).slice(0, MAX_TEXT), edit };
    if (ext === 'rtf') return { kind: 'words', text: readRtf(data).slice(0, MAX_TEXT), edit };
    if (ext === 'pptx')
      return { kind: 'slides', slides: await readSlides(data), deck: await readDeck({ zip: await JSZip.loadAsync(data), partOf, unescape }), edit };
    if (ext === 'ppt') return { kind: 'slides', slides: readPpt(data), edit };
    if (ext === 'odp') return { kind: 'slides', slides: await readOdp(data), edit };
    if (/^(tar|tgz|gz)$/.test(ext)) return { kind: 'list', ...(await readTar(data, path.basename(String(name)))) };
    if (ext === 'zip') {
      const zip = await JSZip.loadAsync(data);
      const all = Object.values(zip.files).filter((f) => !f.dir);
      return { kind: 'list', open: true, files: all.slice(0, 500).map((f) => ({ name: f.name, size: f._data?.uncompressedSize || 0 })), cut: all.length > 500 };
    }
  } catch (err) {
    return {
      kind: 'unknown',
      why: err.status ? err.message : tr('Ce fichier est abîmé ou protégé : aucun aperçu.', 'This file is damaged or protected: no preview.'),
    };
  }
  const text = decode(data);
  if (text && /^(csv|tsv)$/.test(ext)) {
    const { rows, cut } = readCsv(text, SHOWN);
    return {
      kind: 'table',
      sheets: [{ name: '', rows: rows.map((r) => r.slice(0, MAX_COLS)), cut: cut || rows.some((r) => r.length > MAX_COLS), formulas: 0 }],
      macros: false,
      edit,
    };
  }
  // eslint-disable-next-line no-control-regex
  if ((text || !data.length) && (TEXT.test(ext) || !/[\u0001-\u0008\u000e-\u001f]/.test(text.slice(0, 4000))))
    return { kind: 'text', text: text.slice(0, MAX_TEXT), cut: text.length > MAX_TEXT, ...(text.length > MAX_TEXT ? {} : { edit: ext || 'txt' }) };
  return { kind: 'unknown', ...inside(data) };
}

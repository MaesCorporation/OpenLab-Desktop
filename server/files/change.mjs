// A file changed by its user in OpenLab, or turned into another format. The file given is never touched: a new one comes
// out, which becomes a new version. The old formats (.xls, .doc, .odt…) are saved in the ones of today.
import path from 'node:path';
import { tr } from '../i18n.mjs';
import { Book } from './book.mjs';
import { readDoc, readPpt, readXls } from './old.mjs';
import { marked, readOdp, readOds, readOdt, readRtf, table } from './open.mjs';
import { becomes, decode, entryOf, extOf, look, readCsv } from './preview.mjs';
import { followBars, writePptx } from './slides.mjs';
import { Deck, Doc } from './words.mjs';
import { blocksOf, cellOf, makeFile, writeDocx, writeXlsx } from './write.mjs';

const fail = (message, status = 400) => Object.assign(new Error(message), { status });
const MAX_OPS = 5000;
const base = (name) => path.posix.basename(name).replace(/\.[^.]*$/, '');
const renamed = (name, ext) => `${name.replace(/\.[^./]*$/, '')}.${ext}`;

const textFrom = (deck) =>
  deck.map((lines) => [`## ${lines[0] || ''}`.trim(), ...lines.slice(1).map((l) => `- ${l.replace(/\n/g, ' ')}`)].join('\n')).join('\n\n');

/** The same in the format of today, when it is an old one. */
export async function upgraded(data, name) {
  const ext = extOf(name);
  const to = becomes(name);
  if (!to || to === ext) return { data, name };
  if (to === 'xlsx') return { data: await writeXlsx(ext === 'xls' ? readXls(data) : await readOds(data)), name: renamed(name, 'xlsx') };
  if (to === 'docx') return { data: await writeDocx(blocksOf(await toMarkdown(data, name))), name: renamed(name, 'docx') };
  return { data: (await writePptx(blocksOf(textFrom(ext === 'ppt' ? readPpt(data) : await readOdp(data))))).data, name: renamed(name, 'pptx') };
}

/** What the window needs to change a Word file or a presentation. */
export async function modelOf(data, name) {
  const ext = extOf(name);
  if (ext === 'docx') return (await Doc.open(data)).model();
  if (ext === 'pptx') return (await Deck.open(data)).model();
  return null;
}

/**
 * @param {Buffer} data
 * @param {object[]} ops one change after the other: see book.mjs, words.mjs, and `{ op: 'text', text }`
 * @returns {Promise<{data:Buffer, name:string}>}
 */
export async function change(data, name, ops) {
  if (!Array.isArray(ops) || ops.length > MAX_OPS || ops.some((o) => !o || typeof o !== 'object'))
    throw fail(tr('Modifications invalides.', 'Invalid changes.'));
  const now = await upgraded(data, name);
  const ext = extOf(now.name);
  if (!ops.length) return now;
  if (/^xls[xm]$/.test(ext)) return { ...now, data: await (await (await Book.open(now.data)).apply(ops)).save() };
  if (ext === 'docx') return { ...now, data: await (await Doc.open(now.data)).apply(ops).save() };
  if (ext === 'pptx') return { ...now, data: await followBars(await (await (await Deck.open(now.data)).apply(ops)).save()) };
  if (ext === 'csv' || ext === 'tsv') return { ...now, data: changeCsv(now.data, ops) };
  const last = ops.at(-1);
  if (last.op !== 'text' || typeof last.text !== 'string')
    throw fail(tr('Ce type de fichier ne se modifie pas ici.', 'This type of file cannot be changed here.'), 415);
  if (last.text.length > 5_000_000) throw fail(tr('Ce texte est trop long.', 'This text is too long.'), 413);
  const old = decode(data);
  if (!old && data.length) throw fail(tr('Ce type de fichier ne se modifie pas ici.', 'This type of file cannot be changed here.'), 415);
  const text = last.text.replace(/\r\n?/g, '\n');
  const lines = /\r\n/.test(old) ? text.replace(/\n/g, '\r\n') : text;
  return { ...now, data: Buffer.from((old.charCodeAt(0) === 0xfeff ? '\ufeff' : '') + lines.replace(/^\ufeff/, '')) };
}

function changeCsv(data, ops) {
  const old = decode(data);
  const { rows, sep } = readCsv(old, 1_000_000);
  const width = () => rows.reduce((n, r) => Math.max(n, r.length), 0);
  const at = (v, max) => {
    if (!Number.isInteger(v) || v < 0 || v > max) throw fail(tr('Cellule inconnue.', 'Unknown cell.'));
    return v;
  };
  for (const { op, r, c, v, at: n } of ops) {
    if (op === 'cell') {
      while (rows.length <= at(r, 1_000_000)) rows.push([]);
      while (rows[r].length <= at(c, 16_383)) rows[r].push('');
      rows[r][c] = String(v ?? '');
    } else if (op === 'addRow') rows.splice(at(n, rows.length), 0, Array(width()).fill(''));
    else if (op === 'dropRow') rows.splice(at(n, rows.length - 1), 1);
    else if (op === 'addCol') for (const row of rows) while (row.length < n) row.push('');
    else if (op !== 'dropCol')
      throw fail(tr('Un CSV n’a ni feuille ni graphique : exportez-le en Excel.', 'A CSV has no sheet and no chart: export it to Excel.'));
    if (op === 'addCol') for (const row of rows) row.splice(at(n, 16_383), 0, '');
    if (op === 'dropCol') for (const row of rows) row.splice(at(n, 16_383), 1);
  }
  return csv(rows, sep, /\r\n/.test(old) || !old.includes('\n') ? '\r\n' : '\n', old.charCodeAt(0) === 0xfeff || /[^\u0000-\u007f]/.test(rows.flat().join(''))); // eslint-disable-line no-control-regex
}
function csv(rows, sep = ';', end = '\r\n', mark = true) {
  const quote = (v) => (/["\n\r]/.test(v) || v.includes(sep) ? `"${v.replaceAll('"', '""')}"` : v);
  return Buffer.from(`${mark ? '\ufeff' : ''}${rows.map((r) => r.map((v) => quote(String(v ?? ''))).join(sep)).join(end)}${end}`);
}

/** The words of a file, as a text that a model, the search and the other formats can read; '' when it has none. */
export async function toMarkdown(data, name) {
  const ext = extOf(name);
  if (ext === 'docx') return fromDoc((await (await Doc.open(data)).model()).blocks);
  if (ext === 'odt') return readOdt(data);
  if (ext === 'rtf') return readRtf(data);
  if (ext === 'doc') return readDoc(data).replace(/\n/g, '\n\n');
  if (ext === 'pptx')
    return (await Deck.open(data))
      .model()
      .slides.map((s) => {
        const title = s.boxes.find((b) => b.title);
        const rest = s.boxes.filter((b) => b !== title).flatMap((b) => b.text.split('\n').filter((l) => l.trim()));
        return [
          `## ${(title?.text || '').replace(/\n/g, ' ')}`.trim(),
          ...rest.map((l) => `- ${l}`),
          ...(s.notes?.trim() ? ['', `${tr('Notes', 'Notes')} : ${s.notes.replace(/\n/g, ' ')}`] : []),
        ].join('\n');
      })
      .join('\n\n');
  if (ext === 'ppt') return textFrom(readPpt(data));
  if (ext === 'odp') return textFrom(await readOdp(data));
  if (/^(xls[xm]?|ods|csv|tsv)$/.test(ext)) {
    const { kind, sheets, why } = await look(data, name);
    if (kind !== 'table') throw fail(why || tr('Ce fichier est abîmé.', 'This file is damaged.'), 422);
    return sheets
      .filter((s) => s.rows.length)
      .map((s) => (s.name && sheets.length > 1 ? `## ${s.name}\n\n` : '') + table(s.rows))
      .join('\n\n');
  }
  return decode(data);
}
function fromDoc(blocks) {
  const words = (b) =>
    b.runs
      .map((r) => marked(r.t, r.b, r.i))
      .join('')
      .replace(/\*\*\*\*/g, '');
  const out = [];
  blocks.forEach((b, i) => {
    if (b.kind === 'table') return out.push(table(b.rows.map((r) => r.map((c) => c.map((x) => (x.runs ? words(x) : '')).join(' ')))), '');
    const t = words(b).trim();
    if (!t) return;
    if (b.kind === 'title') out.push(`${'#'.repeat(b.level)} ${t.replace(/\*\*|\n/g, ' ').trim()}`, '');
    else if (b.kind === 'item') out.push(`${'  '.repeat(b.depth || 0)}- ${t.replace(/\n/g, ' ')}`, ...(blocks[i + 1]?.kind === 'item' ? [] : ['']));
    else out.push(t.replace(/\n/g, '  \n'), '');
  });
  return out.join('\n').trim();
}

/** What a file can be saved as, beside its own format. */
export function targets(name) {
  const ext = extOf(name);
  if (/^(xls[xm]?|ods|csv|tsv)$/.test(ext)) return ['xlsx', 'csv', 'pdf', 'md'].filter((t) => t !== ext);
  if (/^(docx|doc|odt|rtf)$/.test(ext)) return ['pdf', 'docx', 'md', 'txt'].filter((t) => t !== ext);
  if (/^(pptx|ppt|odp)$/.test(ext)) return ['pdf', 'pptx', 'md'].filter((t) => t !== ext);
  if (/^(md|markdown|txt)$/.test(ext)) return ['pdf', 'docx', 'pptx', 'txt'].filter((t) => t !== ext);
  if (ext === 'pdf') return ['txt'];
  return [];
}

/**
 * The same content in another format.
 * @param {(data:Buffer, name:string) => Promise<string>} readText the words of a PDF
 */
export async function convert(data, name, to, { sheet = 0, readText } = {}) {
  if (!targets(name).includes(to)) throw fail(tr('Conversion impossible pour ce type de fichier.', 'This type of file cannot be converted so.'), 415);
  const ext = extOf(name);
  const file = `${base(name)}.${to}`;
  if (ext === 'pdf') return { data: Buffer.from(await readText(data, name)), name: file };
  const isTable = /^(xls[xm]?|ods|csv|tsv)$/.test(ext);
  if (to === becomes(name)) return { data: (await upgraded(data, name)).data, name: file };
  if (isTable && to === 'xlsx')
    return { data: await writeXlsx([{ name: base(name), rows: readCsv(decode(data), 1_000_000).rows.map((r) => r.map(cellOf)) }]), name: file };
  if (isTable && to === 'csv') {
    const { sheets, kind, why } = ext === 'xlsx' || ext === 'xlsm' ? { kind: 'table', sheets: await valuesOf(data) } : await look(data, name);
    if (kind !== 'table') throw fail(why, 422);
    const s = sheets[sheet] || sheets[0];
    return { data: csv(s?.rows || []), name: sheets.length > 1 ? `${base(name)}-${s.name.replace(/[\\/:*?"<>|]/g, ' ')}.csv` : file };
  }
  const text = await toMarkdown(data, name);
  if (to === 'md') return { data: Buffer.from(text), name: file };
  if (to === 'txt') return { data: Buffer.from(blocksOf(text).map(plain).join('\n')), name: file };
  if (to === 'pptx') return { data: (await writePptx(blocksOf(text))).data, name: file };
  return { data: (await makeFile(file, text)).data, name: file };
}
const valuesOf = async (data) => {
  const { sheets } = await look(data, 'x.xlsx');
  return sheets;
};
const bare = (t) => t.replace(/\*\*(.+?)\*\*/g, '$1').replace(/(?<![\w*])\*([^*\s][^*]*?)\*(?![\w*])/g, '$1');
const plain = (b) =>
  b.kind === 'table'
    ? `${b.rows.map((r) => r.map(bare).join('\t')).join('\n')}\n`
    : b.kind === 'code'
      ? b.lines.join('\n')
      : b.kind === 'item'
        ? `${'  '.repeat(b.depth)}${b.mark} ${bare(b.text)}`
        : `${bare(b.text)}\n`;

export { entryOf };

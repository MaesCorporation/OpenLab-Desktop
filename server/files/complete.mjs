// The files a model did not manage to make, made by OpenLab from what it did work out: the table one of its programs
// saved, else the one in its words. No program, no library, no figure of its own: only the same content in another form.
import { extOf, readCsv, readXlsx } from './preview.mjs';
import { makeFile, thinText } from './write.mjs';

const cell = (c) =>
  String(c ?? '')
    .replace(/\s*\n\s*/g, ' ')
    .replace(/\|/g, '/');
const line = (cells) => `| ${cells.map(cell).join(' | ')} |`;
const asMarkdown = ([head, ...rows]) => [line(head), line(head.map(() => '---')), ...rows.map((r) => line(head.map((_, i) => r[i])))].join('\n');
const quoted = (c) => (/[;"\n]/.test(String(c ?? '')) ? `"${String(c).replaceAll('"', '""')}"` : String(c ?? ''));
const asCsv = (rows) => rows.map((r) => r.map(quoted).join(';')).join('\n');
const isTable = (rows) => rows?.length > 1 && rows[0].length > 1 && rows.slice(1).some((r) => r.slice(1).some((c) => String(c ?? '').trim()));

/** A table written in an answer: in Markdown, or as a CSV block. */
export function tableIn(text) {
  const lines = String(text).split('\n');
  const from = lines.findIndex((l, i) => /^\s*\|.*\|\s*$/.test(l) && /^\s*\|[\s:|-]+\|\s*$/.test(lines[i + 1] || ''));
  if (from >= 0) {
    const rows = [];
    for (let i = from; /^\s*\|.*\|\s*$/.test(lines[i] || ''); i++)
      if (i !== from + 1)
        rows.push(
          lines[i]
            .trim()
            .slice(1, -1)
            .split('|')
            .map((c) => c.replace(/\*\*/g, '').trim())
        );
    if (isTable(rows)) return rows;
  }
  const block = /```(?:csv|tsv)[^\n]*\n([\s\S]*?)```/i.exec(String(text))?.[1];
  const rows = block && readCsv(block).rows;
  return isTable(rows) ? rows : null;
}

/**
 * @param {{owed:{name:string, ext:string}[], files:{name:string, data:Buffer}[], text:string}} p `files`: made during this answer, the latest last
 * @returns {Promise<{name:string, data:Buffer, from:string}[]>} what could be made; `from`: the file it comes from, or ''
 */
export async function completeFiles({ owed, files, text }) {
  let rows = null;
  let from = '';
  for (const f of [...files].reverse()) {
    try {
      const ext = extOf(f.name);
      const read =
        ext === 'csv' || ext === 'tsv'
          ? readCsv(f.data.toString('utf8').replace(/^\ufeff/, '')).rows
          : ext === 'xlsx'
            ? (await readXlsx(f.data)).sheets[0]?.rows
            : null;
      if (!isTable(read)) continue;
      [rows, from] = [read, f.name];
      break;
    } catch {
      // damaged: another one may be right
    }
  }
  rows ||= tableIn(text);
  const words = from
    ? ''
    : String(text)
        .replace(/```[\s\S]*?```/g, '')
        .trim();
  const out = [];
  for (const f of owed) {
    const table = f.ext === 'csv' || f.ext === 'xlsx';
    if (table ? !rows : !rows && (thinText(words) || words.length < 200)) continue;
    const stem = (f.name || from || 'document')
      .split(/[\\/]/)
      .pop()
      .replace(/\.\w+$/, '');
    const name = f.name || `${stem}.${f.ext}`;
    const title = `# ${stem.replace(/[_-]+/g, ' ').replace(/^./, (c) => c.toUpperCase())}`;
    const content = table ? asCsv(rows) : from ? `${title}\n\n${asMarkdown(rows)}` : words;
    try {
      out.push({ name, data: (await makeFile(name, content)).data, from });
    } catch (err) {
      console.warn('[Fichiers]', name, err.message);
    }
  }
  return out;
}

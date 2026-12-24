// Makes real files from plain text, without running any program: a small model writes a table or a text, and OpenLab
// builds the Excel, Word or PDF file. The same text always gives the same file.
import zlib from 'node:zlib';
import JSZip from 'jszip';
import { tr } from '../i18n.mjs';
import { calculateAll, cleanFormula, columnName } from './formulas.mjs';
import { extOf, readCsv } from './preview.mjs';

const MAX_TEXT = 2_000_000;
const PLAIN = /^(txt|md|markdown|json|jsonl|ya?ml|xml|html?|css|js|mjs|cjs|jsx|tsx?|py|sql|sh|ps1|toml|ini|srt|vtt|ics|svg|tex)$/;
const fail = (message) => Object.assign(new Error(message), { status: 400 });
const xml = (s) =>
  String(s)
    // eslint-disable-next-line no-control-regex
    .replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, '')
    .replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);

// --- Reading what the model wrote --------------------------------------------------------------------------------

const isRow = (l) => /^\s*\|.*\|\s*$/.test(l);
const isRule = (l) => /^\s*\|?\s*:?-{2,}:?\s*(\|\s*:?-{2,}:?\s*)*\|?\s*$/.test(l) && l.includes('|');
const cellsOf = (l) =>
  l
    .trim()
    .replace(/^\||\|$/g, '')
    .split(/(?<!\\)\|/)
    .map((c) => c.trim().replaceAll('\\|', '|'));

/** Titles, paragraphs, lists and tables of a Markdown text. */
export function blocksOf(text) {
  const lines = String(text).replace(/\r\n?/g, '\n').split('\n');
  const out = [];
  for (let i = 0; i < lines.length; i++) {
    const l = lines[i];
    if (!l.trim() || /^\s*([-*_])(\s*\1){2,}\s*$/.test(l)) continue;
    const h = /^\s{0,3}(#{1,6})\s+(.+?)\s*#*\s*$/.exec(l);
    if (h) {
      out.push({ kind: 'title', level: Math.min(3, h[1].length), text: h[2] });
      continue;
    }
    if (/^\s*```/.test(l)) {
      const code = [];
      while (++i < lines.length && !/^\s*```/.test(lines[i])) code.push(lines[i]);
      out.push({ kind: 'code', lines: code });
      continue;
    }
    if (isRow(l)) {
      const rows = [];
      for (; i < lines.length && isRow(lines[i]); i++) if (!isRule(lines[i])) rows.push(cellsOf(lines[i]));
      i--;
      out.push({ kind: 'table', rows });
      continue;
    }
    const item = /^(\s*)([-*+•]|\d+[.)])\s+(.+)$/.exec(l);
    if (item) {
      out.push({ kind: 'item', mark: /\d/.test(item[2]) ? item[2].replace(')', '.') : '•', depth: Math.min(3, Math.floor(item[1].length / 2)), text: item[3] });
      continue;
    }
    const last = out.at(-1);
    const words = l.trim().replace(/^>\s?/, '');
    if (last?.kind === 'text' && lines[i - 1]?.trim()) last.text += ` ${words}`;
    else out.push({ kind: 'text', text: words });
  }
  return out;
}

/** Bold, italic and code of a line; a link keeps its address in clear. */
export function runsOf(text) {
  const out = [];
  const plain = String(text).replace(/!?\[([^\]]*)\]\(([^)\s]+)[^)]*\)/g, (_, label, to) => (label && label !== to ? `${label} (${to})` : to));
  let from = 0;
  for (const m of plain.matchAll(/\*\*(.+?)\*\*|__(.+?)__|(?<![\w*])\*([^*\s][^*]*?)\*(?![\w*])|`([^`]+)`/g)) {
    if (m.index > from) out.push({ text: plain.slice(from, m.index) });
    out.push(m[1] || m[2] ? { text: m[1] || m[2], bold: true } : m[3] ? { text: m[3], italic: true } : { text: m[4], code: true });
    from = m.index + m[0].length;
  }
  if (from < plain.length) out.push({ text: plain.slice(from) });
  return out;
}

/** A cell: a number when it is written as one, a formula when it is a safe one, else words. */
export function cellOf(raw) {
  if (typeof raw === 'number' || typeof raw === 'boolean') return raw;
  const s = String(raw ?? '')
    .trim()
    .replace(/^\*\*(.*)\*\*$/, '$1');
  if (s.startsWith('=')) {
    const formula = cleanFormula(s);
    return formula ? { formula } : s;
  }
  const n = s.replace(/(?<=\d)[\s\u00a0\u202f](?=\d{3}(?!\d))/g, '');
  if (/^-?(0|[1-9]\d{0,14})([.,]\d+)?$/.test(n)) return Number(n.replace(',', '.'));
  if (/^-?(0|[1-9]\d{0,2}(,\d{3})+)\.\d+$/.test(n)) return Number(n.replaceAll(',', ''));
  return s;
}

/** The sheets of a text: Markdown tables, or CSV; a title alone on its line names the sheet after it. */
export function sheetsOf(content) {
  const text = String(content);
  const blocks = text.split('\n').some(isRow) ? blocksOf(text) : null;
  if (blocks) {
    const out = [];
    let name = '';
    for (const b of blocks) {
      if (b.kind === 'title') name = b.text;
      if (b.kind === 'table') out.push({ name, rows: b.rows });
      if (b.kind === 'table') name = '';
    }
    return out;
  }
  const parts = [{ name: '', lines: [] }];
  for (const l of text.split('\n')) {
    const h = /^#{1,3}\s+(.+?)\s*$/.exec(l);
    if (h) parts.push({ name: h[1], lines: [] });
    else parts.at(-1).lines.push(l);
  }
  return parts
    .map((p) => ({
      name: p.name,
      rows: readCsv(
        p.lines
          .join('\n')
          .replace(/^```.*$/gm, '')
          .trim(),
        100_000
      ).rows,
    }))
    .filter((p) => p.rows.length);
}

// --- Excel ---------------------------------------------------------------------------------------------------------

const NS = 'http://schemas.openxmlformats.org';
const HEAD = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n';
/** Always the same date inside: the same words give the same bytes. */
const DATE = new Date('2000-01-01T00:00:00Z');
const pack = async (parts) => {
  const zip = new JSZip();
  for (const [name, body] of Object.entries(parts)) zip.file(name, HEAD + body, { date: DATE, createFolders: false });
  return zip.generateAsync({ type: 'nodebuffer', compression: 'DEFLATE' });
};

/** @param {{name:string, rows:any[][]}[]} sheets cells: words, numbers, or `{ formula }` */
export async function writeXlsx(sheets) {
  const used = new Set();
  const named = sheets.map((s, i) => {
    let name =
      (s.name || tr(`Feuille ${i + 1}`, `Sheet ${i + 1}`))
        .replace(/[[\]:*?/\\']/g, ' ')
        .trim()
        .slice(0, 31) || `${i + 1}`;
    for (let n = 2; used.has(name.toLowerCase()); n++) name = `${name.slice(0, 27)} ${n}`;
    used.add(name.toLowerCase());
    return { name, rows: s.rows };
  });
  const solved = calculateAll(named);
  const cellXml = (v, c, r) => {
    const style = { date: 2, percent: 3 }[v?.look] || (r === 0 ? 1 : 0);
    const at = `r="${columnName(c)}${r + 1}"${style ? ` s="${style}"` : ''}`;
    if (v === '' || v === undefined || v === null) return '';
    if (typeof v === 'number') return `<c ${at}><v>${v}</v></c>`;
    if (typeof v === 'boolean') return `<c ${at} t="b"><v>${Number(v)}</v></c>`;
    if (typeof v === 'object' && !v.formula) return `<c ${at}><v>${v.v}</v></c>`;
    if (typeof v === 'object') {
      const kind = typeof v.value === 'number' ? '' : typeof v.value === 'boolean' ? ' t="b"' : String(v.value).startsWith('#') ? ' t="e"' : ' t="str"';
      return `<c ${at}${kind}><f>${xml(v.formula)}</f><v>${xml(typeof v.value === 'boolean' ? Number(v.value) : v.value)}</v></c>`;
    }
    return `<c ${at} t="inlineStr"><is><t xml:space="preserve">${xml(v)}</t></is></c>`;
  };
  const widths = (rows) =>
    Array.from({ length: Math.max(1, ...rows.map((r) => r.length)) }, (_, c) => {
      const w = Math.min(60, Math.max(9, ...rows.slice(0, 500).map((r) => (r[c]?.look === 'date' ? 12 : String(r[c]?.value ?? r[c]?.v ?? r[c] ?? '').length + 2))));
      return `<col min="${c + 1}" max="${c + 1}" width="${w}" customWidth="1"/>`;
    }).join('');
  return pack({
    '[Content_Types].xml': `<Types xmlns="${NS}/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>${named.map((_, i) => `<Override PartName="/xl/worksheets/sheet${i + 1}.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>`).join('')}</Types>`,
    '_rels/.rels': `<Relationships xmlns="${NS}/package/2006/relationships"><Relationship Id="rId1" Type="${NS}/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/></Relationships>`,
    'xl/workbook.xml': `<workbook xmlns="${NS}/spreadsheetml/2006/main" xmlns:r="${NS}/officeDocument/2006/relationships"><sheets>${named.map((s, i) => `<sheet name="${xml(s.name)}" sheetId="${i + 1}" r:id="rId${i + 1}"/>`).join('')}</sheets><calcPr calcId="191029" fullCalcOnLoad="1"/></workbook>`,
    'xl/_rels/workbook.xml.rels': `<Relationships xmlns="${NS}/package/2006/relationships">${named.map((_, i) => `<Relationship Id="rId${i + 1}" Type="${NS}/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet${i + 1}.xml"/>`).join('')}<Relationship Id="rId${named.length + 1}" Type="${NS}/officeDocument/2006/relationships/styles" Target="styles.xml"/></Relationships>`,
    'xl/styles.xml': `<styleSheet xmlns="${NS}/spreadsheetml/2006/main"><fonts count="2"><font><sz val="11"/><name val="Calibri"/></font><font><b/><sz val="11"/><name val="Calibri"/></font></fonts><fills count="2"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill></fills><borders count="1"><border/></borders><cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs><cellXfs count="4"><xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/><xf numFmtId="0" fontId="1" fillId="0" borderId="0" xfId="0" applyFont="1"/><xf numFmtId="14" fontId="0" fillId="0" borderId="0" xfId="0" applyNumberFormat="1"/><xf numFmtId="10" fontId="0" fillId="0" borderId="0" xfId="0" applyNumberFormat="1"/></cellXfs></styleSheet>`,
    ...Object.fromEntries(
      solved.map((s, i) => [
        `xl/worksheets/sheet${i + 1}.xml`,
        `<worksheet xmlns="${NS}/spreadsheetml/2006/main"><cols>${widths(s.rows)}</cols><sheetData>${s.rows.map((row, r) => `<row r="${r + 1}">${row.map((v, c) => cellXml(v, c, r)).join('')}</row>`).join('')}</sheetData></worksheet>`,
      ])
    ),
  });
}

// --- Word ----------------------------------------------------------------------------------------------------------

const wordRuns = (text, bold = false) =>
  runsOf(text)
    .map(
      (r) =>
        `<w:r><w:rPr>${r.bold || bold ? '<w:b/>' : ''}${r.italic ? '<w:i/>' : ''}${r.code ? '<w:rFonts w:ascii="Consolas" w:hAnsi="Consolas"/>' : ''}</w:rPr><w:t xml:space="preserve">${xml(r.text)}</w:t></w:r>`
    )
    .join('');

export async function writeDocx(blocks) {
  const para = (inside, props = '') => `<w:p>${props ? `<w:pPr>${props}</w:pPr>` : ''}${inside}</w:p>`;
  const side = (n) => `<w:${n} w:val="single" w:sz="4" w:space="0" w:color="auto"/>`;
  const body = blocks
    .map((b) => {
      if (b.kind === 'title') return para(wordRuns(b.text), `<w:pStyle w:val="Heading${b.level}"/>`);
      if (b.kind === 'item') {
        const left = 360 * (b.depth + 1);
        return para(
          `<w:r><w:t xml:space="preserve">${xml(b.mark)}</w:t></w:r><w:r><w:tab/></w:r>${wordRuns(b.text)}`,
          `<w:tabs><w:tab w:val="left" w:pos="${left}"/></w:tabs><w:spacing w:after="60"/><w:ind w:left="${left}" w:hanging="360"/>`
        );
      }
      if (b.kind === 'code')
        return b.lines
          .map((l) =>
            para(
              `<w:r><w:rPr><w:rFonts w:ascii="Consolas" w:hAnsi="Consolas"/><w:sz w:val="19"/></w:rPr><w:t xml:space="preserve">${xml(l)}</w:t></w:r>`,
              '<w:spacing w:after="0"/>'
            )
          )
          .join('');
      if (b.kind === 'table') {
        const n = Math.max(1, ...b.rows.map((r) => r.length));
        return `<w:tbl><w:tblPr><w:tblW w:w="5000" w:type="pct"/><w:tblBorders>${['top', 'left', 'bottom', 'right', 'insideH', 'insideV'].map(side).join('')}</w:tblBorders><w:tblCellMar><w:left w:w="100" w:type="dxa"/><w:right w:w="100" w:type="dxa"/></w:tblCellMar></w:tblPr><w:tblGrid>${'<w:gridCol/>'.repeat(n)}</w:tblGrid>${b.rows
          .map(
            (r, i) =>
              `<w:tr>${Array.from({ length: n }, (_, c) => `<w:tc>${para(wordRuns(r[c] || '', i === 0), '<w:spacing w:before="40" w:after="40"/>')}</w:tc>`).join('')}</w:tr>`
          )
          .join('')}</w:tbl>${para('')}`;
      }
      return para(wordRuns(b.text));
    })
    .join('');
  const heading = (n, size) =>
    `<w:style w:type="paragraph" w:styleId="Heading${n}"><w:name w:val="heading ${n}"/><w:basedOn w:val="Normal"/><w:next w:val="Normal"/><w:qFormat/><w:pPr><w:keepNext/><w:spacing w:before="${n === 1 ? 240 : 200}" w:after="100"/><w:outlineLvl w:val="${n - 1}"/></w:pPr><w:rPr><w:b/><w:sz w:val="${size}"/></w:rPr></w:style>`;
  const W = `xmlns:w="${NS}/wordprocessingml/2006/main"`;
  return pack({
    '[Content_Types].xml': `<Types xmlns="${NS}/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/><Override PartName="/word/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.styles+xml"/></Types>`,
    '_rels/.rels': `<Relationships xmlns="${NS}/package/2006/relationships"><Relationship Id="rId1" Type="${NS}/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/></Relationships>`,
    'word/_rels/document.xml.rels': `<Relationships xmlns="${NS}/package/2006/relationships"><Relationship Id="rId1" Type="${NS}/officeDocument/2006/relationships/styles" Target="styles.xml"/></Relationships>`,
    'word/styles.xml': `<w:styles ${W}><w:docDefaults><w:rPrDefault><w:rPr><w:rFonts w:ascii="Calibri" w:hAnsi="Calibri" w:cs="Calibri"/><w:sz w:val="22"/></w:rPr></w:rPrDefault><w:pPrDefault><w:pPr><w:spacing w:after="140" w:line="276" w:lineRule="auto"/></w:pPr></w:pPrDefault></w:docDefaults><w:style w:type="paragraph" w:default="1" w:styleId="Normal"><w:name w:val="Normal"/><w:qFormat/></w:style>${heading(1, 34)}${heading(2, 27)}${heading(3, 23)}</w:styles>`,
    'word/document.xml': `<w:document ${W}><w:body>${body}<w:sectPr><w:pgSz w:w="11906" w:h="16838"/><w:pgMar w:top="1300" w:right="1300" w:bottom="1300" w:left="1300" w:header="700" w:footer="700" w:gutter="0"/></w:sectPr></w:body></w:document>`,
  });
}

// --- PDF -----------------------------------------------------------------------------------------------------------

const REGULAR =
  '278 278 355 556 556 889 667 191 333 333 389 584 278 333 278 278 556 556 556 556 556 556 556 556 556 556 278 278 584 584 584 556 1015 667 667 722 722 667 611 778 722 278 500 667 556 833 722 778 667 778 722 667 611 722 667 944 667 667 611 278 278 278 469 556 333 556 556 500 556 556 278 556 556 222 222 500 222 833 556 556 556 556 333 500 278 556 500 722 500 500 500 334 260 334 584';
const BOLD =
  '278 333 474 556 556 889 722 238 333 333 389 584 278 333 278 278 556 556 556 556 556 556 556 556 556 556 333 333 584 584 584 611 975 722 722 722 722 667 611 778 722 278 556 722 611 833 722 778 667 778 722 667 611 722 667 944 667 667 611 333 278 333 584 556 333 556 611 556 611 556 333 611 611 278 278 556 278 889 611 611 611 611 389 556 333 611 556 778 556 556 500 389 280 389 584';
const W = [REGULAR, BOLD].map((l) => l.split(' ').map(Number));
/** Signs of the Western set that are not a letter with an accent: their code, and their width. */
const SIGNS = {
  '€': [128, 556], '‚': [130, 222], '„': [132, 333], '…': [133, 1000], '‰': [137, 1000], 'Œ': [140, 1000], '‘': [145, 222], '’': [146, 222], '“': [147, 333], '”': [148, 333],
  '•': [149, 350], '–': [150, 556], '—': [151, 1000], '™': [153, 1000], 'œ': [156, 944], '«': [171, 556], '»': [187, 556], '°': [176, 400], '±': [177, 584], '²': [178, 333],
  '³': [179, 333], '·': [183, 278], '×': [215, 584], '÷': [247, 584], '§': [167, 556], '©': [169, 737], '®': [174, 737], 'æ': [230, 889], 'Æ': [198, 1000], 'ß': [223, 611],
  '¿': [191, 611], '¡': [161, 333], '£': [163, 556], 'µ': [181, 556], 'ø': [248, 611], 'Ø': [216, 778],
}; // prettier-ignore
/** Written another way when the set lacks them. */
const ALIKE = {
  '\u00a0': ' ',
  '\u202f': ' ',
  '\u2009': ' ',
  '\t': '    ',
  '−': '-',
  '‑': '-',
  '→': '->',
  '←': '<-',
  '≤': '<=',
  '≥': '>=',
  '≈': '~',
  '✓': 'x',
  '✔': 'x',
  '●': '•',
  '█': '|', // the bars of a chart
  '\u200b': '',
  '\ufe0f': '',
};

/** Bytes and width of a text, or null for a sign the PDF fonts do not have. */
function signs(text) {
  const out = [];
  for (const raw of String(text).normalize('NFC'))
    for (const c of ALIKE[raw] ?? raw) {
      const code = c.codePointAt(0);
      if (code >= 32 && code < 127) out.push([code, code]);
      else if (SIGNS[c]) out.push([SIGNS[c][0], SIGNS[c][1]]);
      else if (code >= 0xc0 && code <= 0xff) out.push([code, c.normalize('NFD').codePointAt(0)]);
      else if (/\p{Extended_Pictographic}/u.test(c))
        continue; // a small picture: left out
      else
        throw fail(
          tr(
            `Le signe « ${c} » n’existe pas dans les polices de base du PDF. Fais plutôt un fichier Word (.docx).`,
            `The sign “${c}” is not in the basic PDF fonts. Make a Word file (.docx) instead.`
          )
        );
    }
  return out;
}
const width = (list, bold) => list.reduce((n, [, w]) => n + (w > 126 ? w : (W[bold ? 1 : 0][w - 32] ?? w)), 0) / 1000;

/** @param {number} most the most pages the user wants: the text is made a little smaller, never too small to be read */
export function writePdf(blocks, title = '', most = 0) {
  if (most)
    for (const scale of [1, 0.93, 0.86, 0.79]) {
      const made = pdfAt(blocks, title, scale);
      if (made.pages <= most) return made;
    }
  return pdfAt(blocks, title);
}

function pdfAt(blocks, title, scale = 1) {
  // A smaller text is a larger sheet, drawn smaller.
  const [PW, PH, M] = [595 / scale, 842 / scale, (scale < 1 ? 45 : 56) / scale];
  const pages = [];
  let y = 0;
  const fresh = () => {
    pages.push([]);
    y = PH - M;
  };
  fresh();
  const need = (h) => y - h < M && fresh();
  const put = (x, size, font, codes) =>
    pages.at(-1).push(`BT /${font} ${size} Tf ${x.toFixed(2)} ${y.toFixed(2)} Td <${codes.map(([c]) => c.toString(16).padStart(2, '0')).join('')}> Tj ET`);

  /** Words with their font, cut in lines no wider than `max`. */
  const wrap = (runs, size, max, allBold) => {
    const words = runs.flatMap((r) =>
      (r.text.match(/\s+|\S+/g) || []).map((t) => ({
        codes: signs(t),
        bold: r.bold || allBold,
        font: r.code ? 'F4' : r.bold || allBold ? 'F2' : r.italic ? 'F3' : 'F1',
      }))
    );
    const wide = (w) => (w.font === 'F4' ? 0.6 * w.codes.length : width(w.codes, w.bold)) * size;
    const lines = [[]];
    let at = 0;
    for (const w of words) {
      const blank = w.codes.every(([c]) => c === 32);
      const parts = [];
      // An address longer than the line is cut.
      if (wide(w) > max)
        for (let i = 0, n = Math.max(1, Math.floor((w.codes.length * max) / wide(w)) - 1); i < w.codes.length; i += n)
          parts.push({ ...w, codes: w.codes.slice(i, i + n) });
      else parts.push(w);
      for (const p of parts) {
        if (at + wide(p) > max && at > 0) {
          if (blank) continue;
          lines.push([]);
          at = 0;
        }
        if (blank && at === 0) continue;
        lines.at(-1).push({ ...p, x: at });
        at += wide(p);
      }
    }
    return lines;
  };
  const write = (runs, { size = 10.5, x = M, max = PW - 2 * M, bold = false, after = 7 } = {}) => {
    for (const line of wrap(runs, size, max, bold)) {
      need(size * 1.4);
      y -= size * 1.05;
      for (const w of line) put(x + w.x, size, w.font, w.codes);
      y -= size * 0.35;
    }
    y -= after;
  };

  for (const b of blocks) {
    if (b.kind === 'title') {
      const size = [18, 14, 12][b.level - 1];
      y -= pages.at(-1).length ? size * 0.5 : 0;
      need(size * 4); // a title is never alone at the foot of a page
      write(runsOf(b.text), { size, bold: true, after: 6 });
    } else if (b.kind === 'item') {
      const x = M + 14 * (b.depth + 1);
      need(15);
      const from = y;
      y -= 10.5 * 1.05;
      put(x - 12 - (b.mark.length > 2 ? 5 : 0), 10.5, 'F1', signs(b.mark));
      y = from;
      write(runsOf(b.text), { x: x + 2, max: PW - M - x - 2, after: 3 });
    } else if (b.kind === 'code') {
      for (const l of b.lines) write([{ text: l || ' ', code: true }], { size: 9, after: 0 });
      y -= 7;
    } else if (b.kind === 'table') {
      const n = Math.max(1, ...b.rows.map((r) => r.length));
      const size = n > 6 ? 8 : 9.5;
      const wish = Array.from({ length: n }, (_, c) =>
        Math.min(
          260,
          Math.max(
            24,
            ...b.rows.slice(0, 200).map(
              (r, i) =>
                width(
                  signs(
                    runsOf(r[c] || '')
                      .map((x) => x.text)
                      .join('')
                  ),
                  i === 0
                ) *
                  size +
                13
            )
          )
        )
      );
      const all = wish.reduce((a, v) => a + v, 0);
      const cols = wish.map((v) => (all > PW - 2 * M ? (v * (PW - 2 * M)) / all : v));
      b.rows.forEach((r, i) => {
        const cells = cols.map((w, c) => wrap(runsOf(r[c] || ''), size, w - 10, i === 0));
        const h = Math.max(...cells.map((c) => c.length)) * size * 1.35 + 7;
        need(Math.min(h, PH - 2 * M));
        const top = y;
        let x = M;
        cells.forEach((lines, c) => {
          y = top - 4;
          const number = i > 0 && typeof cellOf(r[c]) === 'number' && lines.length === 1;
          for (const line of lines) {
            y -= size * 1.05;
            const lastWord = line.at(-1);
            const push = number && lastWord ? cols[c] - 10 - lastWord.x - width(lastWord.codes, lastWord.bold) * size : 0;
            for (const w of line) put(x + 5 + push + w.x, size, w.font, w.codes);
            y -= size * 0.3;
          }
          pages.at(-1).push(`0.6 G 0.5 w ${x.toFixed(2)} ${(top - h).toFixed(2)} ${cols[c].toFixed(2)} ${h.toFixed(2)} re S`);
          x += cols[c];
        });
        y = top - h;
      });
      y -= 12;
    } else write(runsOf(b.text));
  }

  // --- The file itself
  const objects = [];
  const add = (body) => objects.push(body);
  const fonts = ['Helvetica', 'Helvetica-Bold', 'Helvetica-Oblique', 'Courier'];
  add('<< /Type /Catalog /Pages 2 0 R >>');
  add(`<< /Type /Pages /Count ${pages.length} /Kids [${pages.map((_, i) => `${7 + i * 2} 0 R`).join(' ')}] >>`);
  for (const f of fonts) add(`<< /Type /Font /Subtype /Type1 /BaseFont /${f} /Encoding /WinAnsiEncoding >>`);
  for (const [i, p] of pages.entries()) {
    const foot = pages.length > 1 ? `\nBT /F1 8 Tf ${PW - M - 20} ${M / 2} Td (${i + 1} / ${pages.length}) Tj ET` : '';
    const data = zlib.deflateSync(Buffer.from(`${scale === 1 ? '' : `${scale} 0 0 ${scale} 0 0 cm\n`}${p.join('\n')}${foot}`, 'latin1'));
    add(
      `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Resources << /Font << /F1 3 0 R /F2 4 0 R /F3 5 0 R /F4 6 0 R >> >> /Contents ${8 + i * 2} 0 R >>`
    );
    add(Buffer.concat([Buffer.from(`<< /Length ${data.length} /Filter /FlateDecode >>\nstream\n`), data, Buffer.from('\nendstream')]));
  }
  add(`<< /Title <feff${Buffer.from(title, 'utf16le').swap16().toString('hex')}> /Producer (OpenLab) >>`);
  const chunks = [Buffer.from('%PDF-1.4\n%\u00e2\u00e3\u00cf\u00d3\n', 'latin1')];
  let size = chunks[0].length;
  const offsets = objects.map((o, i) => {
    const at = size;
    const b = Buffer.concat([Buffer.from(`${i + 1} 0 obj\n`), Buffer.isBuffer(o) ? o : Buffer.from(o, 'latin1'), Buffer.from('\nendobj\n')]);
    chunks.push(b);
    size += b.length;
    return at;
  });
  chunks.push(
    Buffer.from(
      `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n${offsets.map((o) => `${String(o).padStart(10, '0')} 00000 n \n`).join('')}trailer\n<< /Size ${objects.length + 1} /Root 1 0 R /Info ${objects.length} 0 R >>\nstartxref\n${size}\n%%EOF\n`
    )
  );
  return { data: Buffer.concat(chunks), pages: pages.length };
}

// --- A file that only pretends ---

const HOLLOW =
  /\b(?:place ?holders?|lorem ipsum[\w ,.]*|dummy (?:text|content|data)|(?:insert|put|add|your|the) (?:real |actual )?(?:content|text|data)[\w ]* here|(?:content|data) (?:goes|to go) here|contenu (?:factice|fictif|à venir|a venir|ici)|(?:texte|donn[ée]es?) factices?|à remplacer par[^\n]{0,60})/gi;
/** Words put there in place of the content: "S17 content placeholder" is no file. A long text that speaks of one is. */
export const hollow = (text) => {
  const t = String(text).slice(0, 4000);
  const rest = t.replace(HOLLOW, ' ');
  return rest !== t && rest.replace(/[^\p{L}\p{N}]+/gu, '').length < 40;
};
/** Next to nothing in it: a table with its headings only, a document of a few letters. Said beside the file. */
const thinTable = (rows) => !rows.slice(1).some((r) => r.slice(1).some((c) => String(c && typeof c === 'object' ? 1 : (c ?? '')).trim()));
export const thinText = (text) => String(text).replace(/[^\p{L}\p{N}]+/gu, '').length < 30;

// --- One call ------------------------------------------------------------------------------------------------------

/**
 * @param {string} name its ending says what it becomes: .xlsx, .docx, .pptx, .pdf, .csv, or a text as it is
 * @param {string} content Markdown, or CSV for a table
 * @param {{pages?:number, slides?:number}} [asked] the most pages, or the number of slides, that the user wants
 * @returns {Promise<{data:Buffer, about:object}>} `about`: what the file really holds, read by code
 */
export async function makeFile(name, content, { pages: most = 0, slides: count = 0, theme = '' } = {}) {
  const ext = extOf(name);
  const text = typeof content === 'string' ? content : JSON.stringify(content ?? '', null, 2);
  if (!text.trim())
    throw fail(tr('Ce fichier serait vide : écris son contenu dans « content ».', 'This file would be empty: write what it holds in “content”.'));
  if (hollow(text))
    throw fail(
      tr(
        'Fichier non créé : ce n’est qu’un texte provisoire. Écris le vrai contenu dans « content », ou ne crée pas ce fichier.',
        'File not made: this is only a placeholder. Write the real content in “content”, or do not make this file.'
      )
    );
  if (text.length > MAX_TEXT) throw fail(tr('Ce texte est trop long pour un seul fichier.', 'This text is too long for one file.'));
  if (ext === 'xlsx' || ext === 'csv' || ext === 'tsv') {
    const sheets = sheetsOf(text).map((s) => ({ name: s.name, rows: s.rows.map((r) => r.map(cellOf)) }));
    if (!sheets.length) throw fail(tr('Aucun tableau dans « content » : écris des lignes de CSV.', 'No table in “content”: write lines of CSV.'));
    // A formula that would not work is given back to the model, with how to write it.
    // One sheet can read another one: they are worked out together.
    const solved = calculateAll(sheets);
    const wrong = solved.flatMap((s) =>
      s.rows.flatMap((row, r) =>
        row.flatMap((v, c) =>
          typeof v === 'string' && /^=[\p{L}(]/u.test(v)
            ? [[r, c, v]]
            : v && typeof v === 'object' && String(v.value).startsWith('#')
              ? [[r, c, `=${v.formula} → ${v.value}`]]
              : []
        )
      )
    );
    if (wrong.length) {
      const list = wrong
        .slice(0, 5)
        .map(([r, c, f]) => `${columnName(c)}${r + 1} : ${f}`)
        .join(' ; ');
      throw fail(
        tr(
          `Fichier non créé, formule incorrecte. ${list}. Une formule nomme des cellules (colonne et ligne, la ligne 1 étant les titres) : =SUM(B2:B5). Fonctions possibles : SUM, AVERAGE, MIN, MAX, COUNT, ROUND, ABS, IF.`,
          `File not made, wrong formula. ${list}. A formula names cells (column and row, row 1 being the headings): =SUM(B2:B5). Possible functions: SUM, AVERAGE, MIN, MAX, COUNT, ROUND, ABS, IF.`
        )
      );
    }
    if (ext === 'xlsx') {
      const results = solved.flatMap((s) =>
        s.rows.flatMap((row, r) => row.flatMap((v, c) => (v && typeof v === 'object' ? [`${columnName(c)}${r + 1} = ${v.value}`] : [])))
      );
      return {
        data: await writeXlsx(sheets),
        thin: sheets.every((s) => thinTable(s.rows)),
        about: { sheets: sheets.map((s) => ({ name: s.name, rows: s.rows.length })), ...(results.length ? { formulas: results.slice(0, 40) } : {}) },
      };
    }
    const sep = ext === 'tsv' ? '\t' : ';';
    const quote = (v) => (/["\n\r]/.test(v) || v.includes(sep) ? `"${v.replaceAll('"', '""')}"` : v);
    const rows = sheetsOf(text)[0].rows;
    // A program or Excel opens it with its accents.
    return {
      data: Buffer.from(`\ufeff${rows.map((r) => r.map((v) => quote(String(v))).join(sep)).join('\r\n')}\r\n`),
      thin: thinTable(rows),
      about: { rows: rows.length },
    };
  }
  if (ext === 'docx') return { data: await writeDocx(blocksOf(text)), thin: thinText(text), about: { blocks: blocksOf(text).length } };
  if (ext === 'pptx') {
    const { slideText, writePptx } = await import('./slides.mjs');
    const { data, slides } = await writePptx(blocksOf(slideText(text)), count, theme);
    return { data, thin: thinText(text), about: { slides } };
  }
  if (ext === 'pdf') {
    const blocks = blocksOf(text);
    const { data, pages } = writePdf(blocks, blocks.find((b) => b.kind === 'title')?.text || '', most);
    return { data, thin: thinText(text), about: { pages } };
  }
  if (PLAIN.test(ext)) return { data: Buffer.from(text), about: { characters: text.length } };
  throw fail(
    tr(
      `OpenLab ne sait pas fabriquer un fichier .${ext || '?'}. Possible : .xlsx, .docx, .pptx, .pdf, .csv, .md, .txt, .html, .json et le code. Pour le reste, écris un programme avec sandbox_run.`,
      `OpenLab cannot make a .${ext || '?'} file. Possible: .xlsx, .docx, .pptx, .pdf, .csv, .md, .txt, .html, .json and code. For anything else, write a program with sandbox_run.`
    )
  );
}

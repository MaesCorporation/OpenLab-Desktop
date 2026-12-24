// Makes a PowerPoint file from a text: each title starts a slide, its lists, texts and tables follow. No program is run.
import JSZip from 'jszip';
import { tr } from '../i18n.mjs';
import { runsOf } from './write.mjs';
import { escape, unescape } from './xml.mjs';

const NS = 'http://schemas.openxmlformats.org';
const HEAD = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n';
const PT = 12700; // English metric units in a point
const DATE = new Date('2000-01-01T00:00:00Z');
const XMLNS = `xmlns:a="${NS}/drawingml/2006/main" xmlns:r="${NS}/officeDocument/2006/relationships" xmlns:p="${NS}/presentationml/2006/main"`;
const [W, H] = [12192000, 6858000];
const LINES = 14;
/** Up to 8 lines at the size of the model of slides; more, a little smaller, so that a slide asked stays one slide. */
const sizeFor = (lines) => (lines <= 8 ? null : lines <= 11 ? { sz: 2000, gap: 600 } : lines <= LINES ? { sz: 1600, gap: 400 } : { sz: 1200, gap: 200 });

/** A line without its marks of title or bold. */
const bare = (l) =>
  l
    .replace(/^[\s#*_]+/, '')
    .replaceAll('**', '')
    .replace(/\s+/g, ' ')
    .trim();
const LISTED = /^\s*[-*+]\s/;
const NUMBER = /^(?:diapositive|diapo|slide) ?(?:n[°o] ?)?\d{1,3}(?: ?(?:\/|sur|of) ?\d{1,3})?(?: ?[:.–—-] ?(.*))?$/i;
const NUMBERED = { exec: (l) => (LISTED.test(l) ? null : NUMBER.exec(bare(l))), test: (l) => !LISTED.test(l) && NUMBER.test(bare(l)) };
const NAMED = /^(titre|title|sous-titre|subtitle) ?: ?(.+)$/i;
const HEADING = /^\s{0,3}#{1,6}\s(.*)$/;
const RULE = /^\s*([-*_])(\s*\1){2,}\s*$/;

/**
 * Models often number their slides (“Slide 2/4”) or part them with ---, with several titles in one. It is then one
 * slide for each, called by its real title: not a slide for each title.
 */
export function slideText(text) {
  const lines = String(text).replace(/\r\n?/g, '\n').split('\n');
  let fenced = false;
  const outside = lines.map((l) => (/^\s*```/.test(l) ? ((fenced = !fenced), false) : !fenced));
  const at = (re) => lines.flatMap((l, i) => (outside[i] && re.test(l) ? [i] : []));
  const cut = (marks) => [...(marks[0] ? [-1] : []), ...marks].map((m, k, all) => ({ mark: m, from: m + 1, to: all[k + 1] ?? lines.length }));
  const filled = ({ from, to }) => lines.slice(from, to).some((l) => l.trim() && !RULE.test(l));
  let parts = cut(at(NUMBERED));
  if (parts.filter((p) => p.mark >= 0).length < 2) {
    parts = cut(at(RULE)).filter(filled);
    if (parts.length < 3 || !parts.every((p) => HEADING.test(lines.slice(p.from, p.to).find((l) => l.trim())))) return text;
  }
  return parts
    .filter((p) => p.mark >= 0 || filled(p))
    .map(({ mark, from, to }) => {
      const number = mark < 0 ? null : NUMBERED.exec(lines[mark]);
      let title = number?.[1] || '';
      const body = [];
      for (let i = from; i < to; i++) {
        const l = lines[i];
        if (!outside[i]) body.push(l);
        else if (!RULE.test(l)) {
          const [, kind, words] = NAMED.exec(bare(l)) || [];
          const head = words || HEADING.exec(l)?.[1].trim();
          if (kind && /^s/i.test(kind)) body.push('', words, '');
          else if (head && (!title || (kind && !number?.[1]))) title = head;
          else if (!head) body.push(l);
          else if (head.toLowerCase() !== title.toLowerCase()) body.push('', `### ${head}`, '');
        }
      }
      return `# ${title || (number ? bare(lines[mark]) : tr('Suite', 'Continued'))}\n\n${body.join('\n')}`;
    })
    .join('\n\n');
}

/** @returns {{title:string, lines:{text:string, item?:boolean, depth?:number}[], table?:string[][]}[]} */
export function slidesOf(blocks, most = LINES) {
  const out = [];
  const open = (title) => out.push({ title, lines: [] });
  const room = (n) => {
    if (!out.length) open('');
    const s = out.at(-1);
    if (s.table || s.lines.length + n > most) open(s.title ? `${s.title.replace(/ \((suite|continued)\)$/, '')} ${tr('(suite)', '(continued)')}` : '');
    return out.at(-1);
  };
  for (const b of blocks) {
    if (b.kind === 'title' && b.level <= 2) open(b.text);
    else if (b.kind === 'table') {
      for (let i = 1; i < Math.max(2, b.rows.length); i += 10) {
        if (!out.length || out.at(-1).lines.length || out.at(-1).table) room(most + 1);
        out.at(-1).table = [b.rows[0], ...b.rows.slice(i, i + 10)];
      }
    } else {
      const lines =
        b.kind === 'code'
          ? b.lines.map((text) => ({ text }))
          : [{ text: b.text, ...(b.kind === 'item' ? { item: true, depth: b.depth } : {}), ...(b.kind === 'title' ? { bold: true } : {}) }];
      for (const l of lines) {
        const n = Math.max(1, Math.ceil(l.text.length / 90));
        const s = room(Math.min(n, most));
        s.lines.push(l, ...Array.from({ length: Math.min(n, most) - 1 }, () => null));
      }
    }
  }
  return out.slice(0, 200).map((s) => ({ ...s, size: sizeFor(s.lines.length), lines: s.lines.filter(Boolean) }));
}

const run = (text, look = '', sz = 0) =>
  runsOf(text)
    .map(
      (r) =>
        `<a:r><a:rPr lang="${tr('fr-FR', 'en-US')}"${r.bold || look.includes('b') ? ' b="1"' : ''}${r.italic ? ' i="1"' : ''}${sz ? ` sz="${sz}"` : ''}/><a:t>${escape(r.text)}</a:t></a:r>`
    )
    .join('');
const place = (x, y, w, h) => `<a:xfrm><a:off x="${x}" y="${y}"/><a:ext cx="${w}" cy="${h}"/></a:xfrm>`;
const holder = (id, name, ph, body, at = '') =>
  `<p:sp><p:nvSpPr><p:cNvPr id="${id}" name="${name}"/><p:cNvSpPr><a:spLocks noGrp="1"/></p:cNvSpPr><p:nvPr><p:ph ${ph}/></p:nvPr></p:nvSpPr><p:spPr>${at}</p:spPr><p:txBody><a:bodyPr/><a:lstStyle/>${body || '<a:p/>'}</p:txBody></p:sp>`;
const tree = (inside) =>
  `<p:cSld><p:spTree><p:nvGrpSpPr><p:cNvPr id="1" name=""/><p:cNvGrpSpPr/><p:nvPr/></p:nvGrpSpPr><p:grpSpPr/>${inside}</p:spTree></p:cSld>`;

const TOP = 1825625;
const LEFT = 838200;
const WIDE = 10515600;
/** A short table whose cells hold on one line is written bigger. */
const rowOf = (rows, wide) => {
  const room = wide / Math.max(...rows.map((r) => r.length)) / PT / 11;
  return rows.length <= 7 && rows.every((r) => r.every((c) => String(c ?? '').length <= room)) ? { h: 560000, sz: 2000 } : { h: 370840, sz: 1600 };
};
function tableXml(rows, wide = WIDE) {
  const n = Math.max(...rows.map((r) => r.length));
  const w = Math.floor(wide / n);
  const { h, sz } = rowOf(rows, wide);
  const side = (k) => `<a:${k} w="9525"><a:solidFill><a:srgbClr val="BFBFBF"/></a:solidFill></a:${k}>`;
  const cell = (t, first) =>
    `<a:tc><a:txBody><a:bodyPr/><a:lstStyle/><a:p>${run(String(t ?? ''), first ? 'b' : '').replaceAll('<a:rPr ', `<a:rPr sz="${sz}" `)}</a:p></a:txBody><a:tcPr anchor="ctr">${['lnL', 'lnR', 'lnT', 'lnB'].map(side).join('')}${first ? '<a:solidFill><a:schemeClr val="bg2"/></a:solidFill>' : '<a:noFill/>'}</a:tcPr></a:tc>`;
  return `<p:graphicFrame><p:nvGraphicFramePr><p:cNvPr id="4" name="${tr('Tableau', 'Table')}"/><p:cNvGraphicFramePr><a:graphicFrameLocks noGrp="1"/></p:cNvGraphicFramePr><p:nvPr/></p:nvGraphicFramePr><p:xfrm><a:off x="${LEFT}" y="${TOP}"/><a:ext cx="${w * n}" cy="${rows.length * h}"/></p:xfrm><a:graphic><a:graphicData uri="${NS}/drawingml/2006/table"><a:tbl><a:tblPr firstRow="1"/><a:tblGrid>${`<a:gridCol w="${w}"/>`.repeat(n)}</a:tblGrid>${rows
    .map((r, i) => `<a:tr h="${h}">${Array.from({ length: n }, (_, c) => cell(r[c], i === 0)).join('')}</a:tr>`)
    .join('')}</a:tbl></a:graphicData></a:graphic></p:graphicFrame>`;
}

// --- Which layout: read in the content by the code. No word is added nor lost, and no model is asked. ---

/** A cell that is one figure and its unit, else null: « 1 200 € », « 12,5 % ». A year alone is a date. */
const FIGURE = /^[^\d\p{L}-]{0,2}(-?\d[\d\s\u00a0\u202f.,]*)\s*([%€$£]|\p{L}{0,12}|(?:k|M|Md)\s?€)?$/u;
function figureOf(cell) {
  const m = FIGURE.exec(String(cell ?? '').replaceAll('**', '').trim().slice(0, 40));
  if (!m) return null;
  let digits = m[1].replace(/[\s\u00a0\u202f]/g, '');
  // The last mark parts the decimals, unless three figures follow it: « 1,200 » is one thousand two hundred.
  digits = digits.replace(/[.,](?=\d{3}(?:\D|$))/g, '').replace(',', '.');
  const value = Number(digits);
  return Number.isFinite(value) ? { value, unit: (m[2] || '').trim() } : null;
}
/** The one column of figures of a short table, to be drawn beside it; null when bars would say nothing sure. */
function barsOf(rows) {
  const [head, ...body] = rows;
  if (body.length < 2 || body.length > 10) return null;
  const n = Math.max(...rows.map((r) => r.length));
  const room = Math.floor(WIDE / 2 / n / PT / 9);
  // On one line each, a row of the table and its bar stay face to face.
  if (n > 3 || rows.some((r) => r.some((c) => String(c ?? '').length > room))) return null;
  const columns = Array.from({ length: n }, (_, c) => body.map((r) => figureOf(r[c])));
  const counted = columns.flatMap((l, c) => (l.every(Boolean) ? [c] : []));
  if (counted.length !== 1 || counted[0] === 0) return null;
  const list = columns[counted[0]];
  const years = list.every((f) => !f.unit && Number.isInteger(f.value) && f.value >= 1900 && f.value <= 2100);
  if (years || new Set(list.map((f) => f.unit)).size > 1 || list.some((f) => f.value < 0)) return null;
  // A line of total would crush the others, and is not one of them.
  if (body.some((r) => /^\W*(?:total|sous-total|subtotal|ensemble|somme|sum)\b/i.test(String(r[0] ?? '')))) return null;
  const top = Math.max(...list.map((f) => f.value));
  return top > 0 && head ? list.map((f) => f.value / top) : null;
}
const block = (id, name, at, color, geometry = 'rect') =>
  `<p:sp><p:nvSpPr><p:cNvPr id="${id}" name="${name}"/><p:cNvSpPr/><p:nvPr/></p:nvSpPr><p:spPr>${at}<a:prstGeom prst="${geometry}"><a:avLst/></a:prstGeom><a:solidFill><a:schemeClr val="${color}"/></a:solidFill><a:ln><a:noFill/></a:ln></p:spPr></p:sp>`;
const barsXml = (rows) => {
  const { h } = rowOf(rows, WIDE / 2);
  const from = LEFT + WIDE / 2 + 300000;
  const wide = WIDE / 2 - 300000;
  return barsOf(rows)
    .map((share, i) => (share > 0 ? block(10 + i, `${tr('Barre', 'Bar')} ${i + 1}`, place(from, TOP + (i + 1) * h + Math.round(h * 0.2), Math.max(20000, Math.round(wide * share)), Math.round(h * 0.6)), 'accent1') : ''))
    .join('');
};

const BAR = /<p:sp><p:nvSpPr><p:cNvPr id="\d+" name="(?:Barre|Bar) \d+"[^>]*\/>(?:(?!<\/p:sp>)[\s\S])*<\/p:sp>/g;
/** The bars drawn by OpenLab follow the figures of their table: changed there, they are drawn again, or taken out when they no longer say anything. */
export async function followBars(data) {
  const zip = await JSZip.loadAsync(data);
  let changed = false;
  for (const file of zip.file(/^ppt\/slides\/slide\d+\.xml$/)) {
    const xml = await file.async('string');
    const drawn = xml.match(BAR);
    if (!drawn) continue;
    const text = (x) => [...x.matchAll(/<a:t>([^<]*)<\/a:t>/g)].map((m) => unescape(m[1])).join('');
    const rows = [...xml.matchAll(/<a:tr[ >][\s\S]*?<\/a:tr>/g)].map(([r]) => [...r.matchAll(/<a:tc[ >][\s\S]*?<\/a:tc>/g)].map(([c]) => text(c)));
    const now = rows.length && barsOf(rows) ? barsXml(rows) : '';
    const wide = (x) => [...x.matchAll(/<a:ext cx="(\d+)"/g)].map((m) => m[1]).join();
    if (wide(drawn.join('')) === wide(now)) continue;
    zip.file(file.name, xml.replace(BAR, '').replace('</p:spTree>', () => `${now}</p:spTree>`));
    changed = true;
  }
  return changed ? zip.generateAsync({ type: 'nodebuffer', compression: 'DEFLATE' }) : data;
}

const COLUMN = 55;
/** The two halves of a long list of short lines, cut before a line of the first level. null: one column. */
function columnsOf({ lines }) {
  if (lines.length < 8 || lines.some((l) => !l.item || l.text.length > COLUMN)) return null;
  const half = Math.ceil(lines.length / 2);
  const at = lines.map((l, i) => i).filter((i) => i > 1 && i < lines.length - 1 && !lines[i].depth).sort((a, b) => Math.abs(a - half) - Math.abs(b - half) || a - b)[0];
  return at ? [lines.slice(0, at), lines.slice(at)] : null;
}
/** One figure in bold, on a slide that says little else: it is written big. The line itself, or -1. */
function bigOf({ lines }) {
  if (!lines.length || lines.length > 3) return -1;
  const at = lines.flatMap((l, i) => {
    const bold = runsOf(l.text).filter((r) => r.bold);
    return bold.length === 1 && bold[0].text.length <= 12 && figureOf(bold[0].text) ? [i] : [];
  });
  return at.length === 1 && lines[at[0]].text.length <= 90 ? at[0] : -1;
}
/** @returns {'cover'|'list'|'columns'|'figure'|'table'|'bars'} */
export function layoutOf(s, first = false) {
  if (s.table) return barsOf(s.table) ? 'bars' : 'table';
  if (first && s.lines.length < 3) return 'cover';
  return bigOf(s) >= 0 ? 'figure' : columnsOf(s) ? 'columns' : 'list';
}

const paragraph = (l, size) =>
  `<a:p><a:pPr${l.depth ? ` lvl="${l.depth}"` : ''}${l.item ? '' : ' marL="0" indent="0"'}>${size ? `<a:spcBef><a:spcPts val="${size.gap}"/></a:spcBef>` : ''}${l.item ? '' : '<a:buNone/>'}</a:pPr>${run(l.text, l.bold ? 'b' : '', size?.sz)}</a:p>`;
const bigLine = (l) =>
  `<a:p><a:pPr marL="0" indent="0"><a:buNone/></a:pPr>${runsOf(l.text)
    .map((r) => `<a:r><a:rPr lang="${tr('fr-FR', 'en-US')}"${r.bold ? ' sz="7200" b="1"><a:solidFill><a:schemeClr val="accent1"/></a:solidFill></a:rPr>' : ' sz="2800"/>'}<a:t>${escape(r.text)}</a:t></a:r>`)
    .join('')}</a:p>`;

function slideXml(s, first) {
  const title = `<a:p>${run(s.title)}</a:p>`;
  const kind = layoutOf(s, first);
  if (kind === 'cover')
    return tree(
      holder(2, 'Title', 'type="ctrTitle"', title) + holder(3, 'Subtitle', 'type="subTitle" idx="1"', s.lines.map((l) => `<a:p>${run(l.text)}</a:p>`).join(''))
    );
  const head = holder(2, 'Title', 'type="title"', title);
  if (kind === 'table') return tree(head + tableXml(s.table));
  if (kind === 'bars') return tree(head + tableXml(s.table, WIDE / 2) + barsXml(s.table));
  if (kind === 'columns') {
    const parts = columnsOf(s);
    const size = sizeFor(Math.max(...parts.map((l) => l.length)));
    return tree(head + parts.map((lines, i) => holder(3 + i, `Content ${i + 1}`, `idx="${i + 1}"`, lines.map((l) => paragraph(l, size)).join(''))).join(''));
  }
  const at = kind === 'figure' ? bigOf(s) : -1;
  const body = s.lines.map((l, i) => (i === at ? bigLine(l) : paragraph(l, s.size))).join('');
  const content = holder(3, 'Content', 'idx="1"', body);
  return tree(head + (at < 0 ? content : content.replace('<a:bodyPr/>', '<a:bodyPr anchor="ctr"/>')));
}

const RELS = `<Relationships xmlns="${NS}/package/2006/relationships">`;
const rel = (id, type, target) => `<Relationship Id="${id}" Type="${NS}/officeDocument/2006/relationships/${type}" Target="${target}"/>`;
/** Three sets of colours: the first is the usual one. `night`: the ground of the cover, always dark enough for white words. */
export const THEMES = {
  violet: { name: ['Violet', 'Violet'], night: '2E2257', soft: 'EDE9FE', ink: '1F1F29', link: '5B3FD6', accents: ['6D4AE8', '2BA8A0', 'E8893A', 'D2527F', '4A90D9', '8FB339'] },
  ocean: { name: ['Océan', 'Ocean'], night: '0B3350', soft: 'E3F1F8', ink: '14212B', link: '0B6FA4', accents: ['0E7CB0', '1FA187', 'F0A202', '5B6CC4', 'D1495B', '7A9E3A'] },
  terre: { name: ['Terre', 'Earth'], night: '4A2413', soft: 'F9ECE3', ink: '2A1D16', link: 'A2461F', accents: ['BF5427', '5E7F3B', 'D9A02B', '8C4A5E', '3F7C85', '9A6B43'] },
};
/** The theme that some words name, in French or in English. The usual one otherwise. */
export const themeOf = (words) => {
  const flat = (x) => String(x ?? '').normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();
  return Object.keys(THEMES).find((k) => [k, ...THEMES[k].name].some((n) => flat(words).includes(flat(n)))) || 'violet';
};
const themeXml = ({ night, soft, ink, link, accents }) => `<a:theme xmlns:a="${NS}/drawingml/2006/main" name="OpenLab"><a:themeElements><a:clrScheme name="OpenLab"><a:dk1><a:srgbClr val="${ink}"/></a:dk1><a:lt1><a:srgbClr val="FFFFFF"/></a:lt1><a:dk2><a:srgbClr val="${night}"/></a:dk2><a:lt2><a:srgbClr val="${soft}"/></a:lt2>${accents.map((c, i) => `<a:accent${i + 1}><a:srgbClr val="${c}"/></a:accent${i + 1}>`).join('')}<a:hlink><a:srgbClr val="${link}"/></a:hlink><a:folHlink><a:srgbClr val="7A6A9F"/></a:folHlink></a:clrScheme><a:fontScheme name="OpenLab"><a:majorFont><a:latin typeface="Calibri"/><a:ea typeface=""/><a:cs typeface=""/></a:majorFont><a:minorFont><a:latin typeface="Calibri"/><a:ea typeface=""/><a:cs typeface=""/></a:minorFont></a:fontScheme><a:fmtScheme name="Office"><a:fillStyleLst>${'<a:solidFill><a:schemeClr val="phClr"/></a:solidFill>'.repeat(3)}</a:fillStyleLst><a:lnStyleLst>${'<a:ln w="9525"><a:solidFill><a:schemeClr val="phClr"/></a:solidFill></a:ln>'.repeat(3)}</a:lnStyleLst><a:effectStyleLst>${'<a:effectStyle><a:effectLst/></a:effectStyle>'.repeat(3)}</a:effectStyleLst><a:bgFillStyleLst>${'<a:solidFill><a:schemeClr val="phClr"/></a:solidFill>'.repeat(3)}</a:bgFillStyleLst></a:fmtScheme></a:themeElements></a:theme>`;
const TITLE_AT = place(838200, 365125, 10515600, 1325563);
const BODY_AT = place(838200, 1825625, 10515600, 4351338);
const level = (n, size) =>
  `<a:lvl${n}pPr marL="${228600 + (n - 1) * 457200}" indent="-228600" algn="l"><a:spcBef><a:spcPts val="${n === 1 ? 1000 : 500}"/></a:spcBef><a:buFont typeface="Arial"/><a:buChar char="•"/><a:defRPr sz="${size}"><a:solidFill><a:schemeClr val="tx1"/></a:solidFill><a:latin typeface="+mn-lt"/></a:defRPr></a:lvl${n}pPr>`;
const STRIP = block(9, 'Strip', place(0, 0, 182880, H), 'accent1');
const MASTER = `<p:sldMaster ${XMLNS}>${tree(STRIP + holder(2, 'Title', 'type="title"', '', TITLE_AT) + holder(3, 'Text', 'type="body" idx="1"', '', BODY_AT)).replace('<p:cSld>', '<p:cSld><p:bg><p:bgPr><a:solidFill><a:schemeClr val="bg1"/></a:solidFill><a:effectLst/></p:bgPr></p:bg>')}<p:clrMap bg1="lt1" tx1="dk1" bg2="lt2" tx2="dk2" accent1="accent1" accent2="accent2" accent3="accent3" accent4="accent4" accent5="accent5" accent6="accent6" hlink="hlink" folHlink="folHlink"/><p:sldLayoutIdLst><p:sldLayoutId id="2147483649" r:id="rId1"/><p:sldLayoutId id="2147483650" r:id="rId2"/><p:sldLayoutId id="2147483651" r:id="rId4"/></p:sldLayoutIdLst><p:txStyles><p:titleStyle><a:lvl1pPr algn="l"><a:defRPr sz="3600" b="1"><a:solidFill><a:schemeClr val="tx2"/></a:solidFill><a:latin typeface="+mj-lt"/></a:defRPr></a:lvl1pPr></p:titleStyle><p:bodyStyle>${[2400, 2000, 1800, 1600, 1600].map((s, i) => level(i + 1, s)).join('')}</p:bodyStyle><p:otherStyle/></p:txStyles></p:sldMaster>`;
const layout = (type, name, inside) =>
  `<p:sldLayout ${XMLNS} type="${type}" preserve="1">${tree(inside).replace('<p:cSld>', `<p:cSld name="${name}">`)}<p:clrMapOvr><a:masterClrMapping/></p:clrMapOvr></p:sldLayout>`;
const WHITE = '<a:solidFill><a:schemeClr val="bg1"/></a:solidFill>';
const COVER = layout(
  'title',
  'Title',
  holder(2, 'Title', 'type="ctrTitle"', '', place(1524000, 1900000, 9144000, 1700000))
    .replace('<a:bodyPr/>', '<a:bodyPr anchor="b"/>')
    .replace('<a:lstStyle/>', `<a:lstStyle><a:lvl1pPr algn="ctr"><a:defRPr sz="4800" b="1">${WHITE}</a:defRPr></a:lvl1pPr></a:lstStyle>`) +
    holder(3, 'Subtitle', 'type="subTitle" idx="1"', '', place(1524000, 3700000, 9144000, 1400000)).replace(
      '<a:lstStyle/>',
      `<a:lstStyle><a:lvl1pPr marL="0" indent="0" algn="ctr"><a:buNone/><a:defRPr sz="2400">${WHITE}</a:defRPr></a:lvl1pPr></a:lstStyle>`
    )
)
  .replace(/(<p:cSld[^>]*>)/, '$1<p:bg><p:bgPr><a:solidFill><a:schemeClr val="tx2"/></a:solidFill><a:effectLst/></p:bgPr></p:bg>');
const HALF = 5105400;
const COLUMNS = layout(
  'twoObj',
  'Two Content',
  holder(2, 'Title', 'type="title"', '') +
    holder(3, 'Content 1', 'idx="1"', '', place(LEFT, TOP, HALF, 4351338)) +
    holder(4, 'Content 2', 'idx="2"', '', place(LEFT + WIDE - HALF, TOP, HALF, 4351338))
);
const CONTENT = layout('obj', 'Title and Content', holder(2, 'Title', 'type="title"', '') + holder(3, 'Content', 'idx="1"', ''));

/** @param {object[]} blocks see blocksOf in write.mjs @returns {Promise<{data:Buffer, slides:number}>} */
/** As many slides as the user asked for, when its content can hold in them: a smaller text, and no slide for a title alone. */
function fitted(blocks, count) {
  for (const most of [LINES, 20]) {
    const slides = slidesOf(blocks, most);
    if (slides.length === count) return slides;
    const [cover, next, ...others] = slides;
    if (slides.length === count + 1 && next && !cover.table && !cover.lines.length && !next.table && next.lines.length < most) {
      const lines = [{ text: next.title, bold: true }, ...next.lines];
      return [{ title: cover.title, lines, size: sizeFor(Math.max(lines.length, next.size ? 9 : 0)) }, ...others];
    }
  }
  return slidesOf(blocks);
}

/** @param {number} [count] the number of slides the user wants @param {string} [theme] one of THEMES */
export async function writePptx(blocks, count = 0, theme = '') {
  const slides = count ? fitted(blocks, count) : slidesOf(blocks);
  if (!slides.length) slides.push({ title: '', lines: [] });
  const type = (name, kind) => `<Override PartName="/${name}" ContentType="application/vnd.openxmlformats-officedocument.${kind}+xml"/>`;
  const model = (s, i) => ({ cover: 1, columns: 3 })[layoutOf(s, i === 0)] || 2;
  const parts = {
    '[Content_Types].xml': `<Types xmlns="${NS}/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/>${type('ppt/presentation.xml', 'presentationml.presentation.main')}${type('ppt/slideMasters/slideMaster1.xml', 'presentationml.slideMaster')}${type('ppt/slideLayouts/slideLayout1.xml', 'presentationml.slideLayout')}${type('ppt/slideLayouts/slideLayout2.xml', 'presentationml.slideLayout')}${type('ppt/slideLayouts/slideLayout3.xml', 'presentationml.slideLayout')}${type('ppt/theme/theme1.xml', 'theme')}${slides.map((_, i) => type(`ppt/slides/slide${i + 1}.xml`, 'presentationml.slide')).join('')}</Types>`,
    '_rels/.rels': `${RELS}${rel('rId1', 'officeDocument', 'ppt/presentation.xml')}</Relationships>`,
    'ppt/presentation.xml': `<p:presentation ${XMLNS}><p:sldMasterIdLst><p:sldMasterId id="2147483648" r:id="rId1"/></p:sldMasterIdLst><p:sldIdLst>${slides.map((_, i) => `<p:sldId id="${256 + i}" r:id="rId${i + 2}"/>`).join('')}</p:sldIdLst><p:sldSz cx="${W}" cy="${H}"/><p:notesSz cx="${H}" cy="${W}"/></p:presentation>`,
    'ppt/_rels/presentation.xml.rels': `${RELS}${rel('rId1', 'slideMaster', 'slideMasters/slideMaster1.xml')}${slides.map((_, i) => rel(`rId${i + 2}`, 'slide', `slides/slide${i + 1}.xml`)).join('')}</Relationships>`,
    'ppt/theme/theme1.xml': themeXml(THEMES[theme] || THEMES.violet),
    'ppt/slideMasters/slideMaster1.xml': MASTER,
    'ppt/slideMasters/_rels/slideMaster1.xml.rels': `${RELS}${rel('rId1', 'slideLayout', '../slideLayouts/slideLayout1.xml')}${rel('rId2', 'slideLayout', '../slideLayouts/slideLayout2.xml')}${rel('rId3', 'theme', '../theme/theme1.xml')}${rel('rId4', 'slideLayout', '../slideLayouts/slideLayout3.xml')}</Relationships>`,
    'ppt/slideLayouts/slideLayout1.xml': COVER,
    'ppt/slideLayouts/slideLayout2.xml': CONTENT,
    'ppt/slideLayouts/slideLayout3.xml': COLUMNS,
    ...Object.fromEntries(
      [1, 2, 3].map((n) => [
        `ppt/slideLayouts/_rels/slideLayout${n}.xml.rels`,
        `${RELS}${rel('rId1', 'slideMaster', '../slideMasters/slideMaster1.xml')}</Relationships>`,
      ])
    ),
    ...Object.fromEntries(
      slides.map((s, i) => [`ppt/slides/slide${i + 1}.xml`, `<p:sld ${XMLNS}>${slideXml(s, i === 0)}<p:clrMapOvr><a:masterClrMapping/></p:clrMapOvr></p:sld>`])
    ),
    ...Object.fromEntries(
      slides.map((s, i) => [
        `ppt/slides/_rels/slide${i + 1}.xml.rels`,
        `${RELS}${rel('rId1', 'slideLayout', `../slideLayouts/slideLayout${model(s, i)}.xml`)}</Relationships>`,
      ])
    ),
  };
  const zip = new JSZip();
  for (const [name, body] of Object.entries(parts)) zip.file(name, HEAD + body, { date: DATE, createFolders: false });
  return { data: await zip.generateAsync({ type: 'nodebuffer', compression: 'DEFLATE' }), slides: slides.length };
}

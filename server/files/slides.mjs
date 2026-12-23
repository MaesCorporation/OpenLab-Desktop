// Makes a PowerPoint file from a text: each title starts a slide, its lists, texts and tables follow. No program is run.
import JSZip from 'jszip';
import { tr } from '../i18n.mjs';
import { runsOf } from './write.mjs';
import { escape } from './xml.mjs';

const NS = 'http://schemas.openxmlformats.org';
const HEAD = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n';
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

function tableXml(rows) {
  const n = Math.max(...rows.map((r) => r.length));
  const w = Math.floor((W - 1676400) / n);
  const side = (k) => `<a:${k} w="9525"><a:solidFill><a:srgbClr val="BFBFBF"/></a:solidFill></a:${k}>`;
  const cell = (t, first) =>
    `<a:tc><a:txBody><a:bodyPr/><a:lstStyle/><a:p>${run(String(t ?? ''), first ? 'b' : '').replaceAll('<a:rPr ', '<a:rPr sz="1600" ')}</a:p></a:txBody><a:tcPr>${['lnL', 'lnR', 'lnT', 'lnB'].map(side).join('')}${first ? '<a:solidFill><a:srgbClr val="EDE9FE"/></a:solidFill>' : '<a:noFill/>'}</a:tcPr></a:tc>`;
  return `<p:graphicFrame><p:nvGraphicFramePr><p:cNvPr id="4" name="${tr('Tableau', 'Table')}"/><p:cNvGraphicFramePr><a:graphicFrameLocks noGrp="1"/></p:cNvGraphicFramePr><p:nvPr/></p:nvGraphicFramePr><p:xfrm><a:off x="838200" y="1825625"/><a:ext cx="${w * n}" cy="${rows.length * 370840}"/></p:xfrm><a:graphic><a:graphicData uri="${NS}/drawingml/2006/table"><a:tbl><a:tblPr firstRow="1"/><a:tblGrid>${`<a:gridCol w="${w}"/>`.repeat(n)}</a:tblGrid>${rows
    .map((r, i) => `<a:tr h="370840">${Array.from({ length: n }, (_, c) => cell(r[c], i === 0)).join('')}</a:tr>`)
    .join('')}</a:tbl></a:graphicData></a:graphic></p:graphicFrame>`;
}

function slideXml(s, first) {
  const title = `<a:p>${run(s.title)}</a:p>`;
  if (first && !s.table && s.lines.length < 3)
    return tree(
      holder(2, 'Title', 'type="ctrTitle"', title) + holder(3, 'Subtitle', 'type="subTitle" idx="1"', s.lines.map((l) => `<a:p>${run(l.text)}</a:p>`).join(''))
    );
  const body = s.lines
    .map(
      (l) =>
        `<a:p><a:pPr${l.depth ? ` lvl="${l.depth}"` : ''}${l.item ? '' : ' marL="0" indent="0"'}>${s.size ? `<a:spcBef><a:spcPts val="${s.size.gap}"/></a:spcBef>` : ''}${l.item ? '' : '<a:buNone/>'}</a:pPr>${run(l.text, l.bold ? 'b' : '', s.size?.sz)}</a:p>`
    )
    .join('');
  return tree(holder(2, 'Title', 'type="title"', title) + (s.table ? tableXml(s.table) : holder(3, 'Content', 'idx="1"', body)));
}

const RELS = `<Relationships xmlns="${NS}/package/2006/relationships">`;
const rel = (id, type, target) => `<Relationship Id="${id}" Type="${NS}/officeDocument/2006/relationships/${type}" Target="${target}"/>`;
const THEME = `<a:theme xmlns:a="${NS}/drawingml/2006/main" name="OpenLab"><a:themeElements><a:clrScheme name="OpenLab"><a:dk1><a:srgbClr val="1F1F29"/></a:dk1><a:lt1><a:srgbClr val="FFFFFF"/></a:lt1><a:dk2><a:srgbClr val="3B3B4F"/></a:dk2><a:lt2><a:srgbClr val="F4F2FB"/></a:lt2>${['7C5CFC', '2BA8A0', 'E8893A', 'D2527F', '4A90D9', '8FB339'].map((c, i) => `<a:accent${i + 1}><a:srgbClr val="${c}"/></a:accent${i + 1}>`).join('')}<a:hlink><a:srgbClr val="5B3FD6"/></a:hlink><a:folHlink><a:srgbClr val="7A6A9F"/></a:folHlink></a:clrScheme><a:fontScheme name="OpenLab"><a:majorFont><a:latin typeface="Calibri"/><a:ea typeface=""/><a:cs typeface=""/></a:majorFont><a:minorFont><a:latin typeface="Calibri"/><a:ea typeface=""/><a:cs typeface=""/></a:minorFont></a:fontScheme><a:fmtScheme name="Office"><a:fillStyleLst>${'<a:solidFill><a:schemeClr val="phClr"/></a:solidFill>'.repeat(3)}</a:fillStyleLst><a:lnStyleLst>${'<a:ln w="9525"><a:solidFill><a:schemeClr val="phClr"/></a:solidFill></a:ln>'.repeat(3)}</a:lnStyleLst><a:effectStyleLst>${'<a:effectStyle><a:effectLst/></a:effectStyle>'.repeat(3)}</a:effectStyleLst><a:bgFillStyleLst>${'<a:solidFill><a:schemeClr val="phClr"/></a:solidFill>'.repeat(3)}</a:bgFillStyleLst></a:fmtScheme></a:themeElements></a:theme>`;
const TITLE_AT = place(838200, 365125, 10515600, 1325563);
const BODY_AT = place(838200, 1825625, 10515600, 4351338);
const level = (n, size) =>
  `<a:lvl${n}pPr marL="${228600 + (n - 1) * 457200}" indent="-228600" algn="l"><a:spcBef><a:spcPts val="${n === 1 ? 1000 : 500}"/></a:spcBef><a:buFont typeface="Arial"/><a:buChar char="•"/><a:defRPr sz="${size}"><a:solidFill><a:schemeClr val="tx1"/></a:solidFill><a:latin typeface="+mn-lt"/></a:defRPr></a:lvl${n}pPr>`;
const MASTER = `<p:sldMaster ${XMLNS}>${tree(holder(2, 'Title', 'type="title"', '', TITLE_AT) + holder(3, 'Text', 'type="body" idx="1"', '', BODY_AT)).replace('<p:cSld>', '<p:cSld><p:bg><p:bgPr><a:solidFill><a:schemeClr val="bg1"/></a:solidFill><a:effectLst/></p:bgPr></p:bg>')}<p:clrMap bg1="lt1" tx1="dk1" bg2="lt2" tx2="dk2" accent1="accent1" accent2="accent2" accent3="accent3" accent4="accent4" accent5="accent5" accent6="accent6" hlink="hlink" folHlink="folHlink"/><p:sldLayoutIdLst><p:sldLayoutId id="2147483649" r:id="rId1"/><p:sldLayoutId id="2147483650" r:id="rId2"/></p:sldLayoutIdLst><p:txStyles><p:titleStyle><a:lvl1pPr algn="l"><a:defRPr sz="3600" b="1"><a:solidFill><a:schemeClr val="tx1"/></a:solidFill><a:latin typeface="+mj-lt"/></a:defRPr></a:lvl1pPr></p:titleStyle><p:bodyStyle>${[2400, 2000, 1800, 1600, 1600].map((s, i) => level(i + 1, s)).join('')}</p:bodyStyle><p:otherStyle/></p:txStyles></p:sldMaster>`;
const layout = (type, name, inside) =>
  `<p:sldLayout ${XMLNS} type="${type}" preserve="1">${tree(inside).replace('<p:cSld>', `<p:cSld name="${name}">`)}<p:clrMapOvr><a:masterClrMapping/></p:clrMapOvr></p:sldLayout>`;
const COVER = layout(
  'title',
  'Title',
  holder(2, 'Title', 'type="ctrTitle"', '', place(1524000, 1900000, 9144000, 1700000))
    .replace('<a:bodyPr/>', '<a:bodyPr anchor="b"/>')
    .replace('<a:lstStyle/>', '<a:lstStyle><a:lvl1pPr algn="ctr"><a:defRPr sz="4800" b="1"/></a:lvl1pPr></a:lstStyle>') +
    holder(3, 'Subtitle', 'type="subTitle" idx="1"', '', place(1524000, 3700000, 9144000, 1400000)).replace(
      '<a:lstStyle/>',
      '<a:lstStyle><a:lvl1pPr marL="0" indent="0" algn="ctr"><a:buNone/><a:defRPr sz="2400"/></a:lvl1pPr></a:lstStyle>'
    )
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

/** @param {number} [count] the number of slides the user wants */
export async function writePptx(blocks, count = 0) {
  const slides = count ? fitted(blocks, count) : slidesOf(blocks);
  if (!slides.length) slides.push({ title: '', lines: [] });
  const type = (name, kind) => `<Override PartName="/${name}" ContentType="application/vnd.openxmlformats-officedocument.${kind}+xml"/>`;
  const cover = (s, i) => i === 0 && !s.table && s.lines.length < 3;
  const parts = {
    '[Content_Types].xml': `<Types xmlns="${NS}/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/>${type('ppt/presentation.xml', 'presentationml.presentation.main')}${type('ppt/slideMasters/slideMaster1.xml', 'presentationml.slideMaster')}${type('ppt/slideLayouts/slideLayout1.xml', 'presentationml.slideLayout')}${type('ppt/slideLayouts/slideLayout2.xml', 'presentationml.slideLayout')}${type('ppt/theme/theme1.xml', 'theme')}${slides.map((_, i) => type(`ppt/slides/slide${i + 1}.xml`, 'presentationml.slide')).join('')}</Types>`,
    '_rels/.rels': `${RELS}${rel('rId1', 'officeDocument', 'ppt/presentation.xml')}</Relationships>`,
    'ppt/presentation.xml': `<p:presentation ${XMLNS}><p:sldMasterIdLst><p:sldMasterId id="2147483648" r:id="rId1"/></p:sldMasterIdLst><p:sldIdLst>${slides.map((_, i) => `<p:sldId id="${256 + i}" r:id="rId${i + 2}"/>`).join('')}</p:sldIdLst><p:sldSz cx="${W}" cy="${H}"/><p:notesSz cx="${H}" cy="${W}"/></p:presentation>`,
    'ppt/_rels/presentation.xml.rels': `${RELS}${rel('rId1', 'slideMaster', 'slideMasters/slideMaster1.xml')}${slides.map((_, i) => rel(`rId${i + 2}`, 'slide', `slides/slide${i + 1}.xml`)).join('')}</Relationships>`,
    'ppt/theme/theme1.xml': THEME,
    'ppt/slideMasters/slideMaster1.xml': MASTER,
    'ppt/slideMasters/_rels/slideMaster1.xml.rels': `${RELS}${rel('rId1', 'slideLayout', '../slideLayouts/slideLayout1.xml')}${rel('rId2', 'slideLayout', '../slideLayouts/slideLayout2.xml')}${rel('rId3', 'theme', '../theme/theme1.xml')}</Relationships>`,
    'ppt/slideLayouts/slideLayout1.xml': COVER,
    'ppt/slideLayouts/slideLayout2.xml': CONTENT,
    ...Object.fromEntries(
      [1, 2].map((n) => [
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
        `${RELS}${rel('rId1', 'slideLayout', `../slideLayouts/slideLayout${cover(s, i) ? 1 : 2}.xml`)}</Relationships>`,
      ])
    ),
  };
  const zip = new JSZip();
  for (const [name, body] of Object.entries(parts)) zip.file(name, HEAD + body, { date: DATE, createFolders: false });
  return { data: await zip.generateAsync({ type: 'nodebuffer', compression: 'DEFLATE' }), slides: slides.length };
}

// The slides of a PowerPoint file, as they are laid out: texts, tables and pictures where the file puts them, on its
// own background. What is not drawn (charts, animations) is said. Nothing in the file is run, no link is followed.
import { tr } from '../i18n.mjs';
import { slideNames } from './words.mjs';

const PT = 12700; // English metric units in a point
const MAX_SLIDES = 200;
const MAX_PICTURE = 4 * 1024 * 1024;
const MAX_PICTURES = 30 * 1024 * 1024;
const MIME = { png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', gif: 'image/gif', webp: 'image/webp' };
const SAME = { ctrTitle: 'title', subTitle: 'body', obj: 'body', '': 'body' };

/** @param {{zip:object, partOf:(zip:object, name:string) => Promise<string>, unescape:(s:string) => string}} p */
export async function readDeck({ zip, partOf, unescape }) {
  const attr = (tag, name) => unescape(new RegExp(`\\s${name}="([^"]*)"`).exec(tag || '')?.[1] || '');
  const folder = (name) => name.split('/').slice(0, -1);
  /** Where the links of a part lead: id or kind → name in the file. */
  const linksOf = async (name) => {
    const dir = folder(name);
    const out = {};
    for (const [t] of (await partOf(zip, `${dir.join('/')}/_rels/${name.split('/').at(-1)}.rels`)).matchAll(/<Relationship\s[^>]*>/g)) {
      if (attr(t, 'TargetMode') === 'External') continue;
      const to = attr(t, 'Target');
      const path = to.startsWith('/') ? [] : [...dir];
      for (const p of to.replace(/^\//, '').split('/')) if (p === '..') path.pop();
        else path.push(p);
      out[attr(t, 'Id')] = path.join('/');
      out[attr(t, 'Type').split('/').at(-1)] ||= path.join('/');
    }
    return out;
  };

  const size = /<p:sldSz\s[^>]*>/.exec(await partOf(zip, 'ppt/presentation.xml'))?.[0];
  const width = Number(attr(size, 'cx')) || 9144000;
  const height = Number(attr(size, 'cy')) || 6858000;

  const themes = new Map();
  const themeOf = async (name) => {
    if (!themes.has(name)) {
      const xml = name ? await partOf(zip, name) : '';
      const c = { dk1: '000000', lt1: 'FFFFFF' };
      for (const [, key, body] of xml.matchAll(/<a:(dk1|lt1|dk2|lt2|accent\d|hlink)>([\s\S]*?)<\/a:\1>/g)) c[key] = /(?:lastClr|srgbClr val)="([0-9A-Fa-f]{6})"/.exec(body)?.[1] || c[key];
      themes.set(name, { ...c, tx1: c.dk1, bg1: c.lt1, tx2: c.dk2, bg2: c.lt2 });
    }
    return themes.get(name);
  };
  /** The first plain colour written there, or ''. */
  const colour = (xml, theme) => {
    const m = /<a:(srgbClr|schemeClr)\s+val="(\w+)"/.exec(xml || '');
    const hex = m && (m[1] === 'srgbClr' ? m[2] : theme[m[2]]);
    return /^[0-9A-Fa-f]{6}$/.test(hex || '') ? `#${hex}` : '';
  };
  const fillOf = (props, theme) =>
    /<a:noFill\s*\/>/.test(props.replace(/<a:ln[\s\S]*?<\/a:ln>/g, '')) ? '' : colour(/<a:(?:solidFill|gradFill)[\s\S]*?<\/a:(?:solidFill|gradFill)>/.exec(props.replace(/<a:ln[\s\S]*?<\/a:ln>/g, ''))?.[0], theme);
  const placeOf = (xml) => {
    const m = /<(?:a|p):xfrm[^>]*>\s*<a:off\s([^>]*)\/>\s*<a:ext\s([^>]*)\/>/.exec(xml);
    return m && { x: Number(attr(` ${m[1]}`, 'x')), y: Number(attr(` ${m[1]}`, 'y')), w: Number(attr(` ${m[2]}`, 'cx')), h: Number(attr(` ${m[2]}`, 'cy')) };
  };
  const shapesIn = (xml) => [...xml.matchAll(/<p:(sp|pic|graphicFrame)(?:\s[^>]*)?>[\s\S]*?<\/p:\1>/g)].map(([s, kind]) => ({ s, kind }));
  const holderOf = (s) => {
    const ph = /<p:ph(?:\s[^>]*)?\/?>/.exec(s)?.[0];
    return ph && { type: attr(ph, 'type'), idx: attr(ph, 'idx') };
  };

  const models = new Map();
  /** A layout or a master: the places it gives, its background, its sizes of text. */
  const modelOf = async (name) => {
    if (!name) return { holders: [], links: {}, xml: '' };
    if (!models.has(name)) {
      const xml = await partOf(zip, name);
      models.set(name, { xml, links: await linksOf(name), holders: shapesIn(xml).flatMap(({ s }) => (holderOf(s) ? [{ ...holderOf(s), s }] : [])) });
    }
    return models.get(name);
  };
  const styleOf = (xml, level) => new RegExp(`<a:lvl${level}pPr([^>]*)>([\\s\\S]*?)<\\/a:lvl${level}pPr>`).exec(xml || '');

  let pictures = 0;
  const names = (await slideNames(zip)).slice(0, MAX_SLIDES);
  const slides = [];
  for (const name of names) {
    const xml = await partOf(zip, name);
    const links = await linksOf(name);
    const layout = await modelOf(links.slideLayout);
    const master = await modelOf(layout.links.slideMaster);
    const theme = await themeOf(master.links.theme || '');
    const ground = [xml, layout.xml, master.xml].map((x) => colour(/<p:bg>[\s\S]*?<\/p:bg>/.exec(x)?.[0], theme)).find(Boolean) || `#${theme.lt1}`;
    const ink = `#${theme.dk1}`;

    const textOf = (s, holder, own) => {
      const kind = holder ? SAME[holder.type] || holder.type : '';
      const base = kind === 'title' ? 'titleStyle' : kind ? 'bodyStyle' : 'otherStyle';
      const general = new RegExp(`<p:${base}>[\\s\\S]*?<\\/p:${base}>`).exec(master.xml)?.[0] || '';
      const scale = Number(attr(/<a:normAutofit[^>]*>/.exec(s)?.[0], 'fontScale') || 100000) / 100000;
      return [...s.matchAll(/<a:p>([\s\S]*?)<\/a:p>|<a:p\s[^>]*>([\s\S]*?)<\/a:p>/g)].map(([, a, b]) => {
        const p = a || b || '';
        const [, props = '', inside = ''] = /<a:pPr([^>]*?)(?:\/>|>([\s\S]*?)<\/a:pPr>)/.exec(p) || [];
        const level = Math.min(9, Number(attr(props, 'lvl') || 0) + 1);
        const styles = [own.s, ...own.from, general].map((x) => styleOf(/<a:lstStyle>[\s\S]*?<\/a:lstStyle>/.exec(x)?.[0] || (x === general ? general : ''), level));
        const pick = (read) => styles.map((st) => st && read(st)).find(Boolean) || '';
        const words = [...p.matchAll(/<a:(r|br|fld)(?:\s[^>]*)?(?:\/>|>([\s\S]*?)<\/a:\1>)/g)].map(([, tag, body = '']) => {
          if (tag === 'br') return { t: '\n' };
          const [, r = '', look = ''] = /<a:rPr([^>]*?)(?:\/>|>([\s\S]*?)<\/a:rPr>)/.exec(body) || [];
          const pt = Number(attr(r, 'sz') || pick(([, , x]) => attr(/<a:defRPr[^>]*>/.exec(x)?.[0], 'sz')) || 1800) / 100;
          const c = colour(look.replace(/<a:(?:ln|highlight)[\s\S]*?<\/a:(?:ln|highlight)>/g, ''), theme) || colour(own.s.match(/<p:style>[\s\S]*?<a:fontRef[\s\S]*?<\/a:fontRef>/)?.[0].match(/<a:fontRef[\s\S]*/)?.[0], theme) || pick(([, , x]) => colour(x, theme)) || ink;
          const bold = attr(r, 'b') ? attr(r, 'b') === '1' : pick(([, , x]) => attr(/<a:defRPr[^>]*>/.exec(x)?.[0], 'b')) === '1';
          return { t: unescape(/<a:t>([\s\S]*?)<\/a:t>/.exec(body)?.[1] || ''), pt: Math.round(pt * scale * 10) / 10, c, ...(bold ? { b: true } : {}), ...(attr(r, 'i') === '1' ? { i: true } : {}) };
        });
        const marked = kind === 'body' && words.some((w) => w.t.trim()) && !/<a:buNone/.test(inside) && (/<a:bu(?:Char|AutoNum)/.test(inside) || /<a:bu(?:Char|None|AutoNum)/.exec(styles.map((st) => st?.[2] || '').join(''))?.[0]?.includes('None') === false);
        return { align: { ctr: 'center', r: 'right', just: 'justify' }[attr(props, 'algn') || pick(([, x]) => attr(x, 'algn'))] || 'left', ...(level > 1 ? { level: level - 1 } : {}), ...(marked ? { bullet: true } : {}), words };
      });
    };

    const shapes = [];
    // The plain coloured shapes that its model puts behind each slide.
    if (![xml, layout.xml].some((x) => /<p:(?:sld|sldLayout)\s[^>]*showMasterSp="0"/.test(x)))
      for (const { s, kind } of shapesIn(master.xml)) {
        const at = kind === 'sp' && !holderOf(s) && placeOf(s);
        const fill = at && fillOf(/<p:spPr[\s\S]*?<\/p:spPr>/.exec(s)?.[0] || '', theme);
        if (fill) shapes.push({ x: (at.x / width) * 100, y: (at.y / height) * 100, w: (at.w / width) * 100, h: (at.h / height) * 100, lines: [], fill });
      }
    for (const { s, kind } of shapesIn(xml)) {
      const holder = holderOf(s);
      // The date, the footer and the number of the page are not its content.
      if (holder && ['dt', 'ftr', 'sldNum'].includes(holder.type)) continue;
      const from = holder
        ? [
            layout.holders.find((h) => (holder.idx ? h.idx === holder.idx : h.type === holder.type)),
            master.holders.find((h) => (SAME[h.type] || h.type) === (SAME[holder.type] || holder.type)),
          ].flatMap((h) => (h ? [h.s] : []))
        : [];
      const at = [s, ...from].map(placeOf).find(Boolean);
      if (!at) continue;
      const place = { x: (at.x / width) * 100, y: (at.y / height) * 100, w: (at.w / width) * 100, h: (at.h / height) * 100 };
      if (kind === 'pic') {
        const file = zip.file(links[/r:embed="([^"]+)"/.exec(s)?.[1]] || '');
        const mime = MIME[(file?.name.split('.').at(-1) || '').toLowerCase()];
        const bytes = file?._data?.uncompressedSize || 0;
        if (!file || !mime || bytes > MAX_PICTURE || pictures + bytes > MAX_PICTURES) shapes.push({ ...place, note: tr('Image, visible dans le fichier', 'Picture, shown in the file') });
        else {
          pictures += bytes;
          shapes.push({ ...place, picture: `data:${mime};base64,${await file.async('base64')}`, alt: attr(/<p:cNvPr[^>]*>/.exec(s)?.[0], 'descr') });
        }
      } else if (kind === 'graphicFrame') {
        const rows = [...s.matchAll(/<a:tr(?:\s[^>]*)?>([\s\S]*?)<\/a:tr>/g)].map(([, r]) => [...r.matchAll(/<a:tc(?:\s[^>]*)?>([\s\S]*?)<\/a:tc>/g)].map(([, c]) => textOf(c, null, { s: c, from: [] })));
        shapes.push(rows.length ? { ...place, rows } : { ...place, note: tr('Graphique, visible dans le fichier', 'Chart, shown in the file') });
      } else {
        const props = /<p:spPr[\s\S]*?<\/p:spPr>/.exec(s)?.[0] || '';
        const lines = textOf(s, holder, { s, from });
        const fill = fillOf(props, theme) || (/<p:style>/.test(s) && !/<a:noFill/.test(props) ? colour(/<a:fillRef[\s\S]*?<\/a:fillRef>/.exec(s)?.[0], theme) : '');
        if (!fill && !lines.some((l) => l.words.some((w) => w.t.trim()))) continue;
        const anchor = [s, ...from].map((x) => attr(/<a:bodyPr[^>]*>/.exec(x)?.[0], 'anchor')).find(Boolean);
        const round = /prst="(ellipse|roundRect)"/.exec(props)?.[1];
        shapes.push({ ...place, lines, ...(fill ? { fill } : {}), ...(round ? { round } : {}), ...(anchor === 'ctr' || anchor === 'b' ? { anchor } : {}) });
      }
    }
    slides.push({ ground, ink, shapes });
  }
  return { width: width / PT, height: height / PT, slides };
}

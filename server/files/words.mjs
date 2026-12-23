// The words of a Word or PowerPoint file, changed in place: what is not touched keeps its look, its pictures and its
// links. A change of words keeps the bold and the italic around it.
import JSZip from 'jszip';
import { tr } from '../i18n.mjs';
import { addLink, all, attr, child, childrenOf, declare, dropLink, linksOf, make, parse, partOf, setAttr, textNode, wordsIn, write } from './xml.mjs';

const fail = (message, status = 400) => Object.assign(new Error(message), { status });
const MAX_PICTURE = 4 * 1024 * 1024;
const MIME = { png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', gif: 'image/gif', webp: 'image/webp', bmp: 'image/bmp' };
const copy = (n) => (n.raw !== undefined ? { raw: n.raw } : { name: n.name, attrs: n.attrs, kids: n.kids.map(copy) });
const on = (props, name) => {
  const n = child(props, name);
  return Boolean(n) && !/^(0|false|none)$/.test(attr(n, 'w:val'));
};

// --- Words inside a paragraph, in both kinds of files ----------------------------------------------------------------

/** The runs of a paragraph in their order, those of a link too; what was struck out by a reviewer is not read. */
function runsIn(node, p, out = []) {
  for (const k of node.kids || []) {
    if (k.name === `${p}:r`) out.push({ run: k, parent: node });
    else if (k.name === 'a:br' && p === 'a') out.push({ run: k, parent: node, br: true });
    else if (k.kids && !['w:del', 'w:moveFrom', `${p}:pPr`, 'a:endParaRPr', 'w:txbxContent'].includes(k.name)) runsIn(k, p, out);
  }
  return out;
}
/** Every piece of text with the run that holds it. */
function piecesOf(node, p) {
  const out = [];
  for (const { run, parent, br } of runsIn(node, p)) {
    if (br) out.push({ run, parent, node: run, s: '\n', br: true });
    else
      for (const k of run.kids) {
        if (k.name === `${p}:t`) out.push({ run, parent, node: k, s: wordsIn(k) });
        else if (k.name === 'w:tab') out.push({ run, parent, node: k, s: '\t' });
        else if (k.name === 'w:br' && attr(k, 'w:type') !== 'page') out.push({ run, parent, node: k, s: '\n' });
      }
  }
  return out;
}
export const wordsOf = (node, p) =>
  piecesOf(node, p)
    .map((x) => x.s)
    .join('');

/** New lines and tabs inside a text become what the file writes for them. */
function settle(piece, p) {
  const s = piece.s;
  const holder = piece.run;
  if (p === 'w') {
    const nodes = s
      .split(/(\n|\t)/)
      .flatMap((x) => (x === '\n' ? [make('w:br')] : x === '\t' ? [make('w:tab')] : x ? [make('w:t', 'xml:space="preserve"', [textNode(x)])] : []));
    holder.kids.splice(holder.kids.indexOf(piece.node), 1, ...nodes);
    return;
  }
  const lines = s.split('\n');
  piece.node.kids = [textNode(lines[0])];
  let after = holder;
  for (const l of lines.slice(1)) {
    const next = copy(holder);
    child(next, 'a:t').kids = [textNode(l)];
    const at = piece.parent.kids.indexOf(after);
    piece.parent.kids.splice(at + 1, 0, make('a:br'), next);
    after = next;
  }
}

/** Only what differs is written again: the bold word next to it stays bold. */
export function setWords(node, p, text) {
  const pieces = piecesOf(node, p);
  const old = pieces.map((x) => x.s).join('');
  const now = p === 'a' ? String(text).replace(/\t/g, ' ') : String(text);
  if (old === now) return;
  if (!pieces.length) {
    if (!now) return;
    const run = make(`${p}:r`, '', [make(`${p}:t`, p === 'w' ? 'xml:space="preserve"' : '', [])]);
    // In a slide, the look of an empty line is kept at its end.
    const end = child(node, 'a:endParaRPr');
    if (end) run.kids.unshift({ ...copy(end), name: 'a:rPr' });
    const at = end ? node.kids.indexOf(end) : node.kids.length;
    node.kids.splice(at, 0, run);
    settle({ run, parent: node, node: child(run, `${p}:t`), s: now }, p);
    return;
  }
  let a = 0;
  while (a < old.length && a < now.length && old[a] === now[a]) a++;
  let z = 0;
  while (z < old.length - a && z < now.length - a && old[old.length - 1 - z] === now[now.length - 1 - z]) z++;
  const added = now.slice(a, now.length - z);
  const to = old.length - z;
  let at = 0;
  let put = false;
  const touched = [];
  pieces.forEach((x, i) => {
    const from = at;
    const end = at + x.s.length;
    at = end;
    const holds = x.node.name === `${p}:t`;
    const cut = Math.max(from, a) < Math.min(end, to);
    // What is added goes where the first word goes away, else at the end of the piece just before.
    const here = !put && holds && (cut || (end >= a && from <= a));
    if (!cut && !here) return;
    const left = x.s.slice(0, Math.max(0, Math.min(x.s.length, a - from)));
    const right = x.s.slice(Math.max(0, Math.min(x.s.length, to - from)));
    if (!holds) {
      const list = x.br ? x.parent : x.run;
      list.kids = list.kids.filter((k) => k !== x.node);
      return;
    }
    touched.push({ ...x, s: left + (here ? added : '') + right, i });
    put ||= here;
  });
  if (!put && added) {
    // Between two signs that are not words: a run of its own, that looks like its neighbour.
    const by = pieces.at(
      Math.max(
        0,
        pieces.findIndex((_, i) => pieces.slice(0, i + 1).reduce((n, x) => n + x.s.length, 0) >= a)
      )
    );
    const run = make(`${p}:r`, '', [...(child(by.run, `${p}:rPr`) ? [copy(child(by.run, `${p}:rPr`))] : []), make(`${p}:t`, '', [])]);
    by.parent.kids.splice(by.parent.kids.indexOf(by.run) + (a === 0 ? 0 : 1), 0, run);
    touched.push({ run, parent: by.parent, node: child(run, `${p}:t`), s: added });
  }
  for (const x of touched) {
    settle(x, p);
    if (!x.s && p === 'a') x.parent.kids = x.parent.kids.filter((k) => k !== x.run);
  }
}

// --- Word --------------------------------------------------------------------------------------------------------------

const MAIN = 'word/document.xml';
export class Doc {
  static async open(data) {
    const d = new Doc();
    d.zip = await JSZip.loadAsync(data);
    d.tree = parse(await partOf(d.zip, MAIN));
    d.body = all(d.tree, 'w:body')[0];
    if (!d.body) throw fail(tr('Ce document Word est illisible.', 'This Word document cannot be read.'), 422);
    d.links = await linksOf(d.zip, MAIN);
    d.styles = parse(await partOf(d.zip, 'word/styles.xml'));
    d.levels = new Map();
    for (const s of all(d.styles, 'w:style')) {
      const name = attr(child(s, 'w:name'), 'w:val').toLowerCase();
      const by = attr(all(s, 'w:outlineLvl')[0], 'w:val');
      const level = name === 'title' ? 1 : /^heading (\d)/.exec(name)?.[1] || (by && Number(by) < 9 ? Number(by) + 1 : 0);
      if (level) d.levels.set(attr(s, 'w:styleId'), Math.min(6, Number(level)));
      if (/^list (bullet|number|paragraph)/.test(name)) d.levels.set(attr(s, 'w:styleId'), 'item');
    }
    d._list();
    return d;
  }

  /** The paragraphs in the order they are read; those of a table know their row. */
  _list() {
    this.list = [];
    const walk = (node, row = null, table = null) => {
      for (const k of node.kids || []) {
        if (k.name === 'w:p') this.list.push({ p: k, parent: node, row, table });
        else if (k.name === 'w:tbl') walk(k, null, k);
        else if (k.name === 'w:tr') walk(k, k, table);
        else if (['w:tc', 'w:sdt', 'w:sdtContent', 'w:ins', 'w:customXml'].includes(k.name)) walk(k, row, table);
      }
    };
    walk(this.body);
  }
  _at(i) {
    const x = this.list[i];
    if (!x) throw fail(tr('Paragraphe introuvable.', 'Paragraph not found.'), 404);
    return x;
  }
  _kind(p) {
    const props = child(p, 'w:pPr');
    const style = this.levels.get(attr(child(props, 'w:pStyle'), 'w:val'));
    if (typeof style === 'number') return { kind: 'title', level: style };
    if (style === 'item' || (child(props, 'w:numPr') && attr(child(child(props, 'w:numPr'), 'w:numId'), 'w:val') !== '0')) {
      const depth = Number(attr(child(child(props, 'w:numPr'), 'w:ilvl'), 'w:val') || 0);
      return { kind: 'item', ...(depth ? { depth } : {}) };
    }
    return { kind: 'text' };
  }
  async _picture(run) {
    const id = attr(all(run, 'a:blip')[0], 'r:embed');
    const path = id && this.links[id]?.path;
    const mime = MIME[(path || '').split('.').at(-1).toLowerCase()];
    const file = mime && this.zip.file(path);
    if (!id) return null;
    if (!file || (file._data?.uncompressedSize || 0) > MAX_PICTURE) return { note: tr('Image, visible dans le fichier', 'Picture, shown in the file') };
    return { picture: `data:${mime};base64,${await file.async('base64')}`, alt: attr(all(run, 'wp:docPr')[0], 'descr') };
  }

  /** What the page shows, with the number of each paragraph, for the window to change it. */
  async model() {
    this._list();
    const numbers = new Map(this.list.map(({ p }, i) => [p, i]));
    const para = async (p) => {
      const runs = [];
      const pictures = [];
      for (const { run } of runsIn(p, 'w')) {
        const props = child(run, 'w:rPr');
        const s = piecesOf({ kids: [run] }, 'w')
          .map((x) => x.s)
          .join('');
        if (s)
          runs.push({ t: s, ...(on(props, 'w:b') ? { b: true } : {}), ...(on(props, 'w:i') ? { i: true } : {}), ...(on(props, 'w:u') ? { u: true } : {}) });
        if (all(run, 'a:blip').length) pictures.push(await this._picture(run));
      }
      const align = { center: 'center', right: 'right', end: 'right', both: 'justify' }[attr(child(child(p, 'w:pPr'), 'w:jc'), 'w:val')];
      return { n: numbers.get(p), ...this._kind(p), runs, ...(align ? { align } : {}), ...(pictures.length ? { pictures: pictures.filter(Boolean) } : {}) };
    };
    const blocks = async (node) => {
      const out = [];
      for (const k of node.kids || []) {
        if (k.name === 'w:p') out.push(await para(k));
        else if (k.name === 'w:tbl') {
          const rows = [];
          for (const tr of childrenOf(k, 'w:tr')) rows.push(await Promise.all(childrenOf(tr, 'w:tc').map((tc) => blocks(tc))));
          out.push({ kind: 'table', rows });
        } else if (['w:sdt', 'w:sdtContent', 'w:ins', 'w:customXml'].includes(k.name)) out.push(...(await blocks(k)));
      }
      return out;
    };
    return { kind: 'document', blocks: await blocks(this.body) };
  }

  apply(ops) {
    for (const op of ops) {
      const f = DOC[op.op];
      if (!f) throw fail(tr('Modification inconnue.', 'Unknown change.'));
      f(this, op);
      this._list();
    }
    return this;
  }
  async save() {
    this.zip.file(MAIN, write(this.tree));
    if (this.styled) this.zip.file('word/styles.xml', write(this.styles));
    return this.zip.generateAsync({ type: 'nodebuffer', compression: 'DEFLATE' });
  }

  _style(p, kind) {
    let props = child(p, 'w:pPr');
    if (!props) p.kids.unshift((props = make('w:pPr')));
    props.kids = props.kids.filter((k) => !['w:pStyle', 'w:numPr', 'w:outlineLvl'].includes(k.name));
    if (kind === 'text') return;
    if (kind === 'item') {
      // The same marks as the other lists of this document.
      const other = this.list.map(({ p: x }) => child(child(x, 'w:pPr'), 'w:numPr') && child(x, 'w:pPr')).find(Boolean);
      const own = [...this.levels].find(([id, l]) => l === 'item' && /bullet/i.test(id))?.[0];
      if (other) props.kids.unshift(...['w:pStyle', 'w:numPr'].flatMap((n) => (child(other, n) ? [copy(child(other, n))] : [])));
      else if (own) props.kids.unshift(make('w:pStyle', `w:val="${own}"`));
      else setWords(p, 'w', `• ${wordsOf(p, 'w').replace(/^• /, '')}`);
      return;
    }
    const level = Number(/^h([1-3])$/.exec(kind)?.[1]);
    if (!level) throw fail(tr('Style inconnu.', 'Unknown style.'));
    let id = [...this.levels].find(([, l]) => l === level)?.[0];
    if (!id) {
      id = `Heading${level}`;
      const root = child(this.styles, 'w:styles');
      if (root) {
        root.kids.push(
          ...parse(
            `<w:style w:type="paragraph" w:styleId="${id}"><w:name w:val="heading ${level}"/><w:basedOn w:val="Normal"/><w:next w:val="Normal"/><w:qFormat/><w:pPr><w:keepNext/><w:spacing w:before="240" w:after="120"/><w:outlineLvl w:val="${level - 1}"/></w:pPr><w:rPr><w:b/><w:sz w:val="${[36, 30, 26][level - 1]}"/></w:rPr></w:style>`
          ).kids
        );
        this.styled = true;
        this.levels.set(id, level);
      }
    }
    props.kids.unshift(make('w:pStyle', `w:val="${id}"`));
  }
}
const MARKS = { b: 'w:b', i: 'w:i', u: 'w:u' };
/** The order Word wants inside the look of a run. */
const LOOKS = [
  'w:rStyle',
  'w:rFonts',
  'w:b',
  'w:bCs',
  'w:i',
  'w:iCs',
  'w:caps',
  'w:smallCaps',
  'w:strike',
  'w:dstrike',
  'w:outline',
  'w:shadow',
  'w:emboss',
  'w:imprint',
  'w:noProof',
  'w:snapToGrid',
  'w:vanish',
  'w:webHidden',
  'w:color',
  'w:spacing',
  'w:w',
  'w:kern',
  'w:position',
  'w:sz',
  'w:szCs',
  'w:highlight',
  'w:u',
];
const DOC = {
  words: (d, { n, text }) => setWords(d._at(n).p, 'w', text),
  style: (d, { n, style }) => d._style(d._at(n).p, style),
  /** Bold, italic or underlined, from one letter to another. */
  mark(d, { n, from, to, mark, on: want }) {
    const tag = MARKS[mark];
    if (!tag) throw fail(tr('Style inconnu.', 'Unknown style.'));
    let at = 0;
    for (const { run, parent } of runsIn(d._at(n).p, 'w')) {
      const pieces = piecesOf({ kids: [run] }, 'w');
      const size = pieces.reduce((s, x) => s + x.s.length, 0);
      const [a, z] = [Math.max(0, from - at), Math.min(size, to - at)];
      at += size;
      if (a >= z) continue;
      const parts = [
        [0, a],
        [a, z],
        [z, size],
      ].filter(([x, y]) => y > x);
      const cut = parts.map(([x, y]) => {
        if (x === 0 && y === size) return run;
        const r = copy(run);
        // What is not text (a picture) stays with the first part only.
        if (x > 0) r.kids = r.kids.filter((k) => ['w:rPr', 'w:t', 'w:tab', 'w:br'].includes(k.name));
        let i = 0;
        for (const piece of piecesOf({ kids: [r] }, 'w')) {
          const [p0, p1] = [i, i + piece.s.length];
          i = p1;
          const s = piece.s.slice(Math.max(0, x - p0), Math.max(0, y - p0));
          if (piece.node.name !== 'w:t') {
            if (!s) r.kids = r.kids.filter((k) => k !== piece.node);
          } else {
            setAttr(piece.node, 'xml:space', 'preserve');
            piece.node.kids = [textNode(s)];
          }
        }
        return r;
      });
      parent.kids.splice(parent.kids.indexOf(run), 1, ...cut);
      const r = cut[parts.findIndex(([x]) => x === a)];
      let props = child(r, 'w:rPr');
      if (!props) r.kids.unshift((props = make('w:rPr')));
      props.kids = props.kids.filter((k) => k.name !== tag);
      const node = make(tag, mark === 'u' ? `w:val="${want ? 'single' : 'none'}"` : want ? '' : 'w:val="0"');
      const rank = LOOKS.indexOf(tag);
      const place = props.kids.findIndex((k) => k.name && (LOOKS.indexOf(k.name) > rank || LOOKS.indexOf(k.name) < 0));
      props.kids.splice(place < 0 ? props.kids.length : place, 0, node);
    }
  },
  /** A new paragraph after another; -1: at the very start. */
  add(d, { after, text = '', style }) {
    const by = after >= 0 ? d._at(after) : d.list[0];
    const p = make('w:p');
    if (by && after >= 0 && d._kind(by.p).kind !== 'title' && child(by.p, 'w:pPr')) {
      p.kids.push(copy(child(by.p, 'w:pPr')));
      // The end of a section belongs to the paragraph that holds it.
      p.kids[0].kids = p.kids[0].kids.filter((k) => k.name !== 'w:sectPr');
    }
    const parent = by?.parent || d.body;
    const at = by ? parent.kids.indexOf(by.p) + (after >= 0 ? 1 : 0) : 0;
    parent.kids.splice(at, 0, p);
    if (style) d._style(p, style);
    setWords(p, 'w', text);
  },
  drop(d, { n }) {
    const { p, parent } = d._at(n);
    // A cell keeps a paragraph, and so does the page.
    if (childrenOf(parent, 'w:p').length < 2 || child(child(p, 'w:pPr'), 'w:sectPr')) return setWords(p, 'w', '');
    parent.kids = parent.kids.filter((k) => k !== p);
  },
  addLine(d, { n }) {
    const { row, table } = d._at(n);
    if (!row) throw fail(tr('Ce texte n’est pas dans un tableau.', 'This text is not in a table.'));
    const next = copy(row);
    for (const tc of all(next, 'w:tc')) {
      const [first, ...rest] = childrenOf(tc, 'w:p');
      tc.kids = tc.kids.filter((k) => !rest.includes(k) && k.name !== 'w:tbl');
      if (first) setWords(first, 'w', '');
    }
    // A heading line says so of itself.
    const props = child(next, 'w:trPr');
    if (props) props.kids = props.kids.filter((k) => k.name !== 'w:tblHeader');
    table.kids.splice(table.kids.indexOf(row) + 1, 0, next);
  },
  dropLine(d, { n }) {
    const { row, table } = d._at(n);
    if (!row) throw fail(tr('Ce texte n’est pas dans un tableau.', 'This text is not in a table.'));
    if (childrenOf(table, 'w:tr').length < 2) throw fail(tr('Un tableau garde au moins une ligne.', 'A table keeps at least one line.'));
    table.kids = table.kids.filter((k) => k !== row);
  },
};

// --- PowerPoint --------------------------------------------------------------------------------------------------------

const SHOW = 'ppt/presentation.xml';
/** The slides in the order they are shown, which is not the one of their names. */
export async function slideNames(zip) {
  const links = await linksOf(zip, SHOW);
  const names = all(parse(await partOf(zip, SHOW)), 'p:sldId')
    .map((n) => links[attr(n, 'r:id')]?.path)
    .filter((n) => n && zip.file(n));
  if (names.length) return names;
  return Object.keys(zip.files)
    .filter((n) => /^ppt\/slides\/slide\d+\.xml$/.test(n))
    .sort((a, b) => Number(/\d+/.exec(a)) - Number(/\d+/.exec(b)));
}

export class Deck {
  static async open(data) {
    const d = new Deck();
    d.zip = await JSZip.loadAsync(data);
    d.show = parse(await partOf(d.zip, SHOW));
    if (!child(d.show, 'p:presentation')) throw fail(tr('Cette présentation est illisible.', 'This presentation cannot be read.'), 422);
    d.slides = [];
    for (const path of (await slideNames(d.zip)).slice(0, 200)) d.slides.push(await d._open(path));
    return d;
  }
  async _open(path) {
    const links = await linksOf(this.zip, path);
    const notes = Object.values(links).find((l) => l.type === 'notesSlide')?.path;
    return { path, links, tree: parse(await partOf(this.zip, path)), notes, notesTree: notes ? parse(await partOf(this.zip, notes)) : null };
  }
  /** The places of a slide that hold words: a shape, or a cell of a table. */
  _boxes(s) {
    const out = [];
    const walk = (node) => {
      for (const k of node.kids || []) {
        if (k.name === 'p:sp') {
          const type = attr(all(k, 'p:ph')[0], 'type');
          if (!['dt', 'ftr', 'sldNum'].includes(type) && child(k, 'p:txBody')) out.push({ body: child(k, 'p:txBody'), title: /^(ctrT|t)itle$/.test(type) });
        } else if (k.name === 'a:tc') {
          if (child(k, 'a:txBody')) out.push({ body: child(k, 'a:txBody'), cell: true });
        } else if (k.kids) walk(k);
      }
    };
    walk(s.tree);
    return out;
  }
  _notes(s) {
    const body = s.notesTree && all(s.notesTree, 'p:sp').find((x) => attr(all(x, 'p:ph')[0], 'type') === 'body');
    return body && child(body, 'p:txBody');
  }
  model() {
    const words = (body) =>
      childrenOf(body, 'a:p')
        .map((p) => wordsOf(p, 'a'))
        .join('\n');
    return {
      kind: 'deck',
      slides: this.slides.map((s) => ({
        boxes: this._boxes(s).map((b, n) => ({ n, text: words(b.body), ...(b.title ? { title: true } : {}), ...(b.cell ? { cell: true } : {}) })),
        ...(this._notes(s) ? { notes: words(this._notes(s)) } : {}),
      })),
    };
  }
  _at(i) {
    const s = this.slides[i];
    if (!s) throw fail(tr('Diapositive introuvable.', 'Slide not found.'), 404);
    return s;
  }
  async apply(ops) {
    for (const op of ops) {
      const f = DECK[op.op];
      if (!f) throw fail(tr('Modification inconnue.', 'Unknown change.'));
      await f(this, op);
    }
    return this;
  }
  _order() {
    return all(this.show, 'p:sldIdLst')[0];
  }
  async save() {
    for (const s of this.slides) {
      this.zip.file(s.path, write(s.tree));
      if (s.notesTree) this.zip.file(s.notes, write(s.notesTree));
    }
    this.zip.file(SHOW, write(this.show));
    return this.zip.generateAsync({ type: 'nodebuffer', compression: 'DEFLATE' });
  }
}
/** Each line of the text is a paragraph; one that is added looks like the one before it. */
function setLines(body, text) {
  const lines = String(text).split('\n');
  const list = childrenOf(body, 'a:p');
  lines.forEach((l, i) => {
    let p = list[i];
    if (!p) {
      p = list.length ? copy(list.at(-1)) : make('a:p');
      const at = list.length ? body.kids.indexOf(list.at(-1)) + 1 : body.kids.length;
      body.kids.splice(at, 0, p);
      list.push(p);
    }
    setWords(p, 'a', l);
  });
  const extra = list.slice(lines.length);
  body.kids = body.kids.filter((k) => !extra.includes(k));
}
const NS = 'http://schemas.openxmlformats.org';
const PAGE = `xmlns:a="${NS}/drawingml/2006/main" xmlns:r="${NS}/officeDocument/2006/relationships" xmlns:p="${NS}/presentationml/2006/main"`;
const GROUP = '<p:nvGrpSpPr><p:cNvPr id="1" name=""/><p:cNvGrpSpPr/><p:nvPr/></p:nvGrpSpPr><p:grpSpPr/>';
const notesPage = (root, places, end) => {
  const at = (x, y, w, h) =>
    places ? `<a:xfrm><a:off x="${x}" y="${y}"/><a:ext cx="${w}" cy="${h}"/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom>` : '';
  return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<p:${root} ${PAGE}><p:cSld>${places ? '<p:bg><p:bgPr><a:solidFill><a:schemeClr val="bg1"/></a:solidFill><a:effectLst/></p:bgPr></p:bg>' : ''}<p:spTree>${GROUP}<p:sp><p:nvSpPr><p:cNvPr id="2" name="Slide"/><p:cNvSpPr><a:spLocks noGrp="1" noRot="1" noChangeAspect="1"/></p:cNvSpPr><p:nvPr><p:ph type="sldImg"${places ? ' idx="2"' : ''}/></p:nvPr></p:nvSpPr><p:spPr>${at(685800, 1143000, 5486400, 3086100)}</p:spPr></p:sp><p:sp><p:nvSpPr><p:cNvPr id="3" name="Notes"/><p:cNvSpPr><a:spLocks noGrp="1"/></p:cNvSpPr><p:nvPr><p:ph type="body" ${places ? 'sz="quarter" idx="3"' : 'idx="1"'}/></p:nvPr></p:nvSpPr><p:spPr>${at(685800, 4400550, 5486400, 3600450)}</p:spPr><p:txBody><a:bodyPr/><a:lstStyle/><a:p/></p:txBody></p:sp></p:spTree></p:cSld>${end}</p:${root}>`;
};
const free = (zip, name) => {
  let k = 1;
  while (zip.file(name(k))) k++;
  return name(k);
};
/** A slide without notes gets a page for them, and the deck the model of these pages when it has none. */
async function addNotes(d, s) {
  const type = (kind) => `application/vnd.openxmlformats-officedocument.${kind}+xml`;
  let master = Object.values(await linksOf(d.zip, SHOW)).find((l) => l.type === 'notesMaster')?.path;
  if (!master) {
    const themes = Object.keys(d.zip.files).filter((n) => /^ppt\/theme\/theme\d+\.xml$/.test(n));
    if (!themes.length)
      throw fail(tr('Cette présentation n’a pas de thème : ses notes ne peuvent pas être ajoutées.', 'This presentation has no theme: notes cannot be added.'));
    master = free(d.zip, (k) => `ppt/notesMasters/notesMaster${k}.xml`);
    const theme = free(d.zip, (k) => `ppt/theme/theme${k}.xml`);
    d.zip.file(theme, await partOf(d.zip, themes.sort()[0]));
    d.zip.file(
      master,
      notesPage(
        'notesMaster',
        true,
        '<p:clrMap bg1="lt1" tx1="dk1" bg2="lt2" tx2="dk2" accent1="accent1" accent2="accent2" accent3="accent3" accent4="accent4" accent5="accent5" accent6="accent6" hlink="hlink" folHlink="folHlink"/><p:notesStyle><a:lvl1pPr algn="l"><a:defRPr sz="1200"><a:solidFill><a:schemeClr val="tx1"/></a:solidFill><a:latin typeface="+mn-lt"/></a:defRPr></a:lvl1pPr></p:notesStyle>'
      )
    );
    await declare(d.zip, theme, type('theme'));
    await declare(d.zip, master, type('presentationml.notesMaster'));
    await addLink(d.zip, master, 'theme', `../theme/${theme.split('/').at(-1)}`);
    const id = await addLink(d.zip, SHOW, 'notesMaster', `notesMasters/${master.split('/').at(-1)}`);
    const root = child(d.show, 'p:presentation');
    if (!attr(root, 'xmlns:r')) setAttr(root, 'xmlns:r', `${NS}/officeDocument/2006/relationships`);
    root.kids.splice(
      root.kids.findIndex((k) => k.name === 'p:sldMasterIdLst') + 1,
      0,
      make('p:notesMasterIdLst', '', [make('p:notesMasterId', `r:id="${id}"`)])
    );
  }
  const page = free(d.zip, (k) => `ppt/notesSlides/notesSlide${k}.xml`);
  d.zip.file(page, notesPage('notes', false, '<p:clrMapOvr><a:masterClrMapping/></p:clrMapOvr>'));
  await declare(d.zip, page, type('presentationml.notesSlide'));
  await addLink(d.zip, page, 'notesMaster', `../notesMasters/${master.split('/').at(-1)}`);
  await addLink(d.zip, page, 'slide', `../slides/${s.path.split('/').at(-1)}`);
  await addLink(d.zip, s.path, 'notesSlide', `../notesSlides/${page.split('/').at(-1)}`);
  Object.assign(s, { notes: page, notesTree: parse(await partOf(d.zip, page)) });
}

const DECK = {
  box(d, { slide, n, text }) {
    const b = d._boxes(d._at(slide))[n];
    if (!b) throw fail(tr('Texte introuvable.', 'Text not found.'), 404);
    setLines(b.body, text);
  },
  async notes(d, { slide, text }) {
    const s = d._at(slide);
    if (!d._notes(s)) await addNotes(d, s);
    setLines(d._notes(s), text);
  },
  /** A title and a text, on the layout of the deck made for that. */
  async addSlide(d, { after, title = '', text = '' }) {
    if (d.slides.length >= 200) throw fail(tr('Trop de diapositives.', 'Too many slides.'));
    const by = d._at(Math.max(0, after));
    const layouts = Object.keys(d.zip.files).filter((n) => /^ppt\/slideLayouts\/slideLayout\d+\.xml$/.test(n));
    let layout = Object.values(by.links).find((l) => l.type === 'slideLayout')?.path;
    for (const n of layouts) if (attr(all(parse(await partOf(d.zip, n)), 'p:sldLayout')[0], 'type') === 'obj') layout = n;
    if (!layout) throw fail(tr('Cette présentation n’a pas de modèle de diapositive.', 'This presentation has no slide layout.'));
    let k = 1;
    while (d.zip.file(`ppt/slides/slide${k}.xml`)) k++;
    const path = `ppt/slides/slide${k}.xml`;
    const holders = all(parse(await partOf(d.zip, layout)), 'p:ph');
    const main = holders.find((h) => ['', 'obj', 'body', 'subTitle'].includes(attr(h, 'type')));
    const shape = (id, name, ph, lines) =>
      `<p:sp><p:nvSpPr><p:cNvPr id="${id}" name="${name}"/><p:cNvSpPr><a:spLocks noGrp="1"/></p:cNvSpPr><p:nvPr><p:ph${ph}/></p:nvPr></p:nvSpPr><p:spPr/><p:txBody><a:bodyPr/><a:lstStyle/>${lines.map((l) => `<a:p>${l ? `<a:r><a:rPr lang="${tr('fr-FR', 'en-US')}"/><a:t>${write(textNode(l))}</a:t></a:r>` : ''}</a:p>`).join('')}</p:txBody></p:sp>`;
    const same = main ? ['type', 'idx'].map((n) => (attr(main, n) ? ` ${n}="${attr(main, n)}"` : '')).join('') : ' idx="1"';
    d.zip.file(
      path,
      `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<p:sld xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships" xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main"><p:cSld><p:spTree><p:nvGrpSpPr><p:cNvPr id="1" name=""/><p:cNvGrpSpPr/><p:nvPr/></p:nvGrpSpPr><p:grpSpPr/>${shape(2, 'Title', ' type="title"', [String(title)])}${shape(3, 'Content', same, String(text).split('\n'))}</p:spTree></p:cSld><p:clrMapOvr><a:masterClrMapping/></p:clrMapOvr></p:sld>`
    );
    await declare(d.zip, path, 'application/vnd.openxmlformats-officedocument.presentationml.slide+xml');
    await addLink(d.zip, path, 'slideLayout', `../slideLayouts/${layout.split('/').at(-1)}`);
    const id = await addLink(d.zip, SHOW, 'slide', `slides/slide${k}.xml`);
    const order = d._order();
    const root = child(d.show, 'p:presentation');
    if (!attr(root, 'xmlns:r')) setAttr(root, 'xmlns:r', 'http://schemas.openxmlformats.org/officeDocument/2006/relationships');
    const next = Math.max(255, ...childrenOf(order, 'p:sldId').map((n) => Number(attr(n, 'id')))) + 1;
    const node = make('p:sldId', `id="${next}" r:id="${id}"`);
    const items = childrenOf(order, 'p:sldId');
    order.kids.splice(after < 0 ? 0 : order.kids.indexOf(items[Math.min(after, items.length - 1)]) + 1, 0, node);
    d.slides.splice(Math.min(after, d.slides.length - 1) + 1, 0, await d._open(path));
  },
  async dropSlide(d, { slide }) {
    const s = d._at(slide);
    if (d.slides.length === 1) throw fail(tr('Une présentation garde au moins une diapositive.', 'A presentation keeps at least one slide.'));
    const node = childrenOf(d._order(), 'p:sldId')[slide];
    d._order().kids = d._order().kids.filter((k) => k !== node);
    // A section of the deck may name it too.
    for (const list of all(d.show, 'p14:sldIdLst')) list.kids = list.kids.filter((k) => attr(k, 'id') !== attr(node, 'id'));
    await dropLink(d.zip, SHOW, attr(node, 'r:id'));
    await declare(d.zip, s.path, null);
    d.zip.remove(`ppt/slides/_rels/${s.path.split('/').at(-1)}.rels`);
    if (s.notes) {
      await declare(d.zip, s.notes, null);
      d.zip.remove(`ppt/notesSlides/_rels/${s.notes.split('/').at(-1)}.rels`);
    }
    d.slides.splice(slide, 1);
  },
  moveSlide(d, { slide, to }) {
    d._at(slide);
    d._at(to);
    const order = d._order();
    const items = childrenOf(order, 'p:sldId');
    const [node] = items.splice(slide, 1);
    items.splice(to, 0, node);
    order.kids = items;
    d.slides.splice(to, 0, ...d.slides.splice(slide, 1));
  },
};

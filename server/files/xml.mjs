// The XML inside Word, Excel, PowerPoint and OpenDocument files: read as a tree, changed in place, written back as it
// was. What OpenLab does not know in a file stays there untouched. No entity, no link and no script is ever followed.
import { tr } from '../i18n.mjs';

/** Unpacked: past it, an archive is made to fill the memory. */
export const MAX_PART = 60 * 1024 * 1024;
const tooLarge = () => Object.assign(new Error(tr('Ce fichier est trop grand pour un aperçu.', 'This file is too large for a preview.')), { status: 413 });

export const unescape = (s) =>
  String(s).replace(/&(?:#x([0-9a-f]+)|#(\d+)|(lt|gt|amp|quot|apos));/gi, (_, hex, dec, name) =>
    name
      ? { lt: '<', gt: '>', amp: '&', quot: '"', apos: "'" }[name.toLowerCase()]
      : String.fromCodePoint(Math.min(0x10ffff, parseInt(hex || dec, hex ? 16 : 10)))
  );
export const escape = (s) =>
  String(s)
    // eslint-disable-next-line no-control-regex
    .replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, '')
    .replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);

/** Some programs write a part without the prefix that Office gives it: it is added, and the part says the same. */
export function prefixed(tree, prefix, space) {
  const root = tree.kids.find((k) => k.name);
  if (!root || root.name.includes(':') || attr(root, 'xmlns') !== space) return tree;
  const walk = (n) => {
    if (!n.name || attr(n, 'xmlns')) return;
    if (!n.name.includes(':')) n.name = `${prefix}:${n.name}`;
    n.kids.forEach(walk);
  };
  root.attrs = root.attrs.replace(/\sxmlns=/, ` xmlns:${prefix}=`);
  walk(root);
  return tree;
}

/** A part of the archive as text; '' when it is not there. */
export async function partOf(zip, name) {
  const f = zip.file(name);
  if (!f) return '';
  if ((f._data?.uncompressedSize || 0) > MAX_PART) throw tooLarge();
  return f.async('string');
}

/**
 * @typedef {{name:string, attrs:string, kids:Node[]}|{raw:string}} Node `raw`: text (still escaped), comment or heading
 */
export const make = (name, attrs = '', kids = []) => ({ name, attrs: attrs && ` ${attrs.trim()}`, kids });
export const textNode = (s) => ({ raw: escape(s) });

export function parse(xml) {
  const root = { name: '', attrs: '', kids: [] };
  const stack = [root];
  const tag = /<(\/?)([^\s/>]+)((?:"[^"]*"|'[^']*'|[^"'>])*)>/y;
  let at = 0;
  while (at < xml.length) {
    const top = stack.at(-1);
    const lt = xml.indexOf('<', at);
    if (lt !== at) {
      const to = lt < 0 ? xml.length : lt;
      top.kids.push({ raw: xml.slice(at, to) });
      at = to;
      continue;
    }
    const plain = [
      ['<!--', '-->'],
      ['<![CDATA[', ']]>'],
      ['<?', '?>'],
      ['<!', '>'],
    ].find(([start]) => xml.startsWith(start, at));
    if (plain) {
      const end = xml.indexOf(plain[1], at + plain[0].length);
      const to = end < 0 ? xml.length : end + plain[1].length;
      top.kids.push({ raw: xml.slice(at, to) });
      at = to;
      continue;
    }
    tag.lastIndex = at;
    const m = tag.exec(xml);
    if (!m) throw Object.assign(new Error(tr('Ce fichier est abîmé.', 'This file is damaged.')), { status: 422 });
    at = tag.lastIndex;
    if (m[1]) {
      if (stack.length > 1 && top.name === m[2]) stack.pop();
      continue;
    }
    const closed = m[3].endsWith('/');
    const node = { name: m[2], attrs: closed ? m[3].slice(0, -1).trimEnd() : m[3], kids: [] };
    top.kids.push(node);
    if (!closed) stack.push(node);
    if (stack.length > 400) throw tooLarge();
  }
  return root;
}

export function write(node) {
  if (node.raw !== undefined) return node.raw;
  const inside = node.kids.map(write).join('');
  if (!node.name) return inside;
  return inside || node.kids.length ? `<${node.name}${node.attrs}>${inside}</${node.name}>` : `<${node.name}${node.attrs}/>`;
}

export function attr(node, name) {
  const m = new RegExp(`\\s${name}\\s*=\\s*(?:"([^"]*)"|'([^']*)')`).exec(typeof node === 'string' ? node : node?.attrs || '');
  return m ? unescape(m[1] ?? m[2]) : '';
}
/** `null` takes the attribute away. */
export function setAttr(node, name, value) {
  const re = new RegExp(`\\s${name}\\s*=\\s*(?:"[^"]*"|'[^']*')`);
  const next = value === null ? '' : ` ${name}="${escape(value)}"`;
  node.attrs = re.test(node.attrs) ? node.attrs.replace(re, () => next) : node.attrs + next;
}

export const child = (node, name) => node?.kids.find((k) => k.name === name);
export const childrenOf = (node, name) => (node?.kids || []).filter((k) => k.name === name);
/** Every node of that name, in the order of the document. */
export function all(node, name, out = []) {
  for (const k of node?.kids || []) {
    if (k.name === name) out.push(k);
    if (k.kids) all(k, name, out);
  }
  return out;
}
/** The words inside, whatever their tags. */
export const wordsIn = (node) => (node.raw !== undefined ? (node.raw.startsWith('<') ? '' : unescape(node.raw)) : node.kids.map(wordsIn).join(''));

/** What a part of the archive leads to: id → { type, target, path }. */
export async function linksOf(zip, name) {
  const dir = name.split('/').slice(0, -1);
  const out = {};
  for (const n of all(parse(await partOf(zip, relsOf(name))), 'Relationship')) {
    const target = attr(n, 'Target');
    const outside = attr(n, 'TargetMode') === 'External';
    const path = target.startsWith('/') ? [] : [...dir];
    for (const p of outside ? [] : target.replace(/^\//, '').split('/')) {
      if (p === '..') path.pop();
      else if (p !== '.') path.push(p);
    }
    out[attr(n, 'Id')] = { type: attr(n, 'Type').split('/').at(-1), target, path: outside ? '' : path.join('/') };
  }
  return out;
}
export const relsOf = (name) => {
  const parts = name.split('/');
  return [...parts.slice(0, -1), '_rels', `${parts.at(-1)}.rels`].join('/');
};
const REL = 'http://schemas.openxmlformats.org';
/** Adds a link from a part to another; gives its id. */
export async function addLink(zip, name, type, target) {
  const file = relsOf(name);
  const before =
    (await partOf(zip, file)) ||
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<Relationships xmlns="${REL}/package/2006/relationships"></Relationships>`;
  const tree = parse(before);
  const list = child(tree, 'Relationships');
  const used = new Set(list.kids.map((k) => attr(k, 'Id')));
  let n = list.kids.length + 1;
  while (used.has(`rId${n}`)) n++;
  list.kids.push(make('Relationship', `Id="rId${n}" Type="${REL}/officeDocument/2006/relationships/${type}" Target="${escape(target)}"`));
  zip.file(file, write(tree));
  return `rId${n}`;
}
export async function dropLink(zip, name, id) {
  const tree = parse(await partOf(zip, relsOf(name)));
  const list = child(tree, 'Relationships');
  if (!list) return;
  list.kids = list.kids.filter((k) => attr(k, 'Id') !== id);
  zip.file(relsOf(name), write(tree));
}
/** Says what kind a new part is, or forgets one that was taken away (`type` null). */
export async function declare(zip, name, type) {
  const tree = parse(await partOf(zip, '[Content_Types].xml'));
  const list = child(tree, 'Types');
  list.kids = list.kids.filter((k) => attr(k, 'PartName') !== `/${name}`);
  if (type) list.kids.push(make('Override', `PartName="/${name}" ContentType="${type}"`));
  else zip.remove(name);
  zip.file('[Content_Types].xml', write(tree));
}

// OpenDocument files (.ods, .odt, .odp) and .rtf, read into what OpenLab writes: sheets, or a text in Markdown.
import JSZip from 'jszip';
import { tr } from '../i18n.mjs';
import { cleanFormula, quoted } from './formulas.mjs';
import { western } from './letters.mjs';
import { all, attr, childrenOf, parse, partOf, wordsIn } from './xml.mjs';

const fail = (message, status = 422) => Object.assign(new Error(message), { status });
const content = async (data) => {
  const zip = await JSZip.loadAsync(data);
  if (/<manifest:encryption-data/.test(await partOf(zip, 'META-INF/manifest.xml')))
    throw fail(tr('Ce fichier est protégé par un mot de passe.', 'This file is protected by a password.'));
  const xml = await partOf(zip, 'content.xml');
  if (!xml) throw fail(tr('Ce fichier est abîmé.', 'This file is damaged.'));
  return parse(xml);
};
/** Words with their spaces, tabs and new lines. */
const textOf = (n) => {
  if (n.raw !== undefined) return wordsIn(n);
  if (n.name === 'text:s') return ' '.repeat(Math.min(200, Number(attr(n, 'text:c') || 1)));
  if (n.name === 'text:tab') return '\t';
  if (n.name === 'text:line-break') return '\n';
  if (['office:annotation', 'text:note', 'text:tracked-changes', 'draw:frame'].includes(n.name)) return '';
  return n.kids.map(textOf).join('');
};
/** "of:=SUM([.B2:.B5];[$Sheet.A1])" as Excel writes it. */
const formulaOf = (s) => {
  const f = s
    .replace(/^\w+:/, '')
    .replace(/\[([^\]]*)\]/g, (_, ref) => {
      let sheet = '';
      const cells = ref.split(':').map((r) => {
        const at = r.lastIndexOf('.');
        if (at > 0) sheet ||= r.slice(0, at).replace(/^\$/, '').replace(/^'|'$/g, '');
        return r.slice(at + 1);
      });
      return `${sheet ? `${quoted(sheet)}!` : ''}${cells.join(':')}`;
    })
    .replace(/;/g, ',');
  return cleanFormula(f);
};

/** @returns {Promise<{name:string, rows:any[][]}[]>} numbers, words, or `{ v, look, formula }` */
export async function readOds(data, max = 20_000) {
  const tree = await content(data);
  return all(tree, 'table:table')
    .slice(0, 60)
    .map((t) => {
      const rows = [];
      for (const r of all(t, 'table:table-row')) {
        const row = [];
        for (const c of r.kids.filter((k) => ['table:table-cell', 'table:covered-table-cell'].includes(k.name))) {
          const times = Math.min(Number(attr(c, 'table:number-columns-repeated') || 1), 256);
          const type = attr(c, 'office:value-type');
          const words = childrenOf(c, 'text:p').map(textOf).join('\n');
          let v = words;
          let look = type === 'percentage' ? 'percent' : '';
          if (['float', 'currency', 'percentage'].includes(type)) v = Number(attr(c, 'office:value'));
          else if (type === 'boolean') v = attr(c, 'office:boolean-value') === 'true';
          else if (type === 'date') {
            const day = Date.parse(`${attr(c, 'office:date-value').slice(0, 10)}T00:00:00Z`);
            if (!Number.isNaN(day)) [v, look] = [day / 86400_000 + 25569, 'date'];
          }
          const formula = attr(c, 'table:formula') && formulaOf(attr(c, 'table:formula'));
          for (let i = 0; i < times; i++) row.push(formula || look ? { v, ...(look ? { look } : {}), ...(formula ? { formula } : {}) } : v);
        }
        while (row.length && row.at(-1) === '') row.pop();
        const times = Number(attr(r, 'table:number-rows-repeated') || 1);
        // The empty lines that go down to the end of the sheet.
        for (let i = 0; i < (row.length ? Math.min(times, max) : Math.min(times, 100)) && rows.length < max; i++) rows.push([...row]);
      }
      while (rows.length && !rows.at(-1).length) rows.pop();
      return { name: attr(t, 'table:name'), rows };
    });
}

const line = (s) => s.replace(/\s*\n\s*/g, ' ').trim();
const cellText = (s) => line(s).replaceAll('|', '\\|');
export const table = (rows) => {
  const width = Math.max(1, ...rows.map((r) => r.length));
  const one = (r) => `| ${Array.from({ length: width }, (_, i) => cellText(String(r[i] ?? ''))).join(' | ')} |`;
  return rows.length ? [one(rows[0]), `|${' --- |'.repeat(width)}`, ...rows.slice(1).map(one)].join('\n') : '';
};
/** Bold and italic around words, never around the spaces next to them. */
export const marked = (s, b, i) => {
  if (!s.trim() || (!b && !i)) return s;
  const [, before, words, after] = /^(\s*)([\s\S]*?)(\s*)$/.exec(s);
  const m = b && i ? '***' : b ? '**' : '*';
  return `${before}${m}${words}${m}${after}`;
};

export async function readOdt(data) {
  const tree = await content(data);
  const looks = new Map(
    all(tree, 'style:style').map((s) => {
      const p = all(s, 'style:text-properties')[0];
      return [attr(s, 'style:name'), { b: attr(p, 'fo:font-weight') === 'bold', i: attr(p, 'fo:font-style') === 'italic' }];
    })
  );
  const rich = (n) => {
    if (n.name === 'text:span') {
      const look = looks.get(attr(n, 'text:style-name'));
      return marked(n.kids.map(rich).join(''), look?.b, look?.i);
    }
    if (n.name === 'text:a') return `[${n.kids.map(rich).join('')}](${attr(n, 'xlink:href')})`;
    if (n.raw !== undefined || !n.kids.length || ['office:annotation', 'text:note', 'draw:frame'].includes(n.name)) return textOf(n);
    return n.kids.map(rich).join('');
  };
  const out = [];
  const walk = (node, depth = -1, number = 0) => {
    for (const k of node.kids || []) {
      if (k.name === 'text:h') out.push(`${'#'.repeat(Math.min(6, Number(attr(k, 'text:outline-level') || 1)))} ${line(rich(k))}`);
      else if (k.name === 'text:p') {
        const s = rich(k).trim();
        if (s) out.push(depth >= 0 ? `${'  '.repeat(depth)}- ${line(s)}` : s.replace(/\n/g, '  \n'));
      } else if (k.name === 'text:list') {
        for (const item of k.kids) walk(item, depth + 1, number);
        if (depth < 0) out.push('');
      } else if (k.name === 'table:table')
        out.push(
          table(
            all(k, 'table:table-row').map((r) => r.kids.filter((c) => c.name === 'table:table-cell').map((c) => childrenOf(c, 'text:p').map(textOf).join(' ')))
          )
        );
      else if (['text:section', 'text:index-body', 'office:text', 'office:body', 'office:document-content', 'text:table-of-content'].includes(k.name))
        walk(k, depth);
    }
  };
  walk(tree);
  // The lines of one list stay together.
  return out
    .map((s, i) => (/^\s*- /.test(s) && /^\s*- /.test(out[i + 1] || '') ? `${s}\n` : `${s}\n\n`))
    .join('')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

export async function readOdp(data) {
  return all(await content(data), 'draw:page')
    .slice(0, 200)
    .map((p) =>
      p.kids
        .filter((k) => k.name !== 'presentation:notes')
        .flatMap((k) => [...all(k, 'text:p'), ...all(k, 'text:h')])
        .map((n) => line(textOf(n)))
        .filter(Boolean)
    );
}

// --- RTF -----------------------------------------------------------------------------------------------------------------

const HIDDEN =
  /^(fonttbl|colortbl|stylesheet|info|pict|object|header|footer|headerl|headerr|headerf|footerl|footerr|footerf|listtable|listoverridetable|rsidtbl|generator|themedata|colorschememapping|latentstyles|datastore|xmlnstbl|fldinst|nonshppict|mmathPr|footnote|annotation|bkmkstart|bkmkend)$/;
/** The words of an .rtf file with its bold, its italic and its tables, in Markdown. */
export function readRtf(data) {
  const s = data.toString('latin1');
  if (!s.startsWith('{\\rtf')) throw fail(tr('Ce fichier est abîmé.', 'This file is damaged.'));
  const page = /\\ansicpg(\d+)/.exec(s)?.[1] || '1252';
  let decode = western;
  if (page !== '1252')
    try {
      const decoder = new TextDecoder(`windows-${page}`);
      decode = (b) => decoder.decode(Buffer.from(b));
    } catch {
      // another alphabet: read as the usual one
    }
  const out = [];
  let rows = [];
  let cells = [];
  let para = '';
  let look = { b: false, i: false, hide: false, skip: 1, table: false, size: 24 };
  const stack = [];
  let bytes = [];
  let wait = 0;
  let max = 0;
  const flush = () => {
    if (!bytes.length) return;
    const t = decode(bytes);
    bytes = [];
    if (!look.hide) para += `${mark()}${t}`;
  };
  const mark = () => {
    const key = `${look.b ? 'b' : ''}${look.i ? 'i' : ''}`;
    if (key === marks.now) return '';
    marks.now = key;
    return `\u0001${key}\u0002`;
  };
  const marks = { now: '' };
  /** From the signs left in the paragraph to Markdown. */
  const words = () => {
    flush();
    const parts = para.split(/\u0001(b?i?)\u0002/); // eslint-disable-line no-control-regex
    let text = parts[0];
    for (let i = 1; i < parts.length; i += 2) text += marked(parts[i + 1], parts[i].includes('b'), parts[i].includes('i'));
    para = marks.now ? `\u0001${marks.now}\u0002` : '';
    return text;
  };
  const endTable = () => {
    if (rows.length) out.push(table(rows));
    rows = [];
  };
  const push = (t) => {
    flush();
    if (!look.hide) para += mark() + t;
  };
  for (let i = 0; i < s.length; i++) {
    const c = s[i];
    if (c === '{') {
      flush();
      if (stack.length > 500) throw fail(tr('Ce fichier est abîmé.', 'This file is damaged.'));
      stack.push({ ...look });
    } else if (c === '}') {
      flush();
      look = stack.pop() || look;
    } else if (c === '\\') {
      const m = /\\(?:([a-zA-Z]+)(-?\d+)? ?|'([0-9a-fA-F]{2})|([\s\S]))/y;
      m.lastIndex = i;
      const [whole, name, n, hex, sign] = m.exec(s) || ['\\'];
      i += whole.length - 1;
      const v = n === undefined ? 1 : Number(n);
      if (hex) {
        if (wait > 0) wait--;
        else bytes.push(parseInt(hex, 16));
        continue;
      }
      if (sign) {
        if (sign === '*') look.hide = true;
        else if (sign === '~') push('\u00a0');
        else if ('\\{}'.includes(sign)) bytes.push(sign.charCodeAt(0));
        continue;
      }
      if (!name) continue;
      if (HIDDEN.test(name)) {
        flush();
        look.hide = true;
      } else if (name === 'bin') i += Math.max(0, v);
      else if (name === 'u') {
        push(String.fromCharCode(v < 0 ? v + 65536 : v));
        wait = look.skip;
      } else if (name === 'uc') look.skip = v;
      else if (name === 'b' || name === 'i') {
        flush();
        look[name] = v !== 0;
      } else if (name === 'plain') {
        flush();
        Object.assign(look, { b: false, i: false, size: 24 });
      } else if (name === 'fs') {
        flush();
        look.size = v;
        max = Math.max(max, v);
      } else if (name === 'pard') look.table = false;
      else if (name === 'intbl') look.table = true;
      else if (name === 'tab') push('\t');
      else if (name === 'line') push('\n');
      else if (name === 'emdash') push('—');
      else if (name === 'endash') push('–');
      else if (name === 'bullet') push('•');
      else if (/^[lr]quote$/.test(name)) push('’');
      else if (name === 'ldblquote') push('“');
      else if (name === 'rdblquote') push('”');
      else if (name === 'cell') cells.push(words());
      else if (name === 'row') {
        if (cells.length) rows.push(cells);
        cells = [];
      } else if (name === 'par' || name === 'sect' || name === 'page') {
        if (look.table) {
          push(' ');
          continue;
        }
        const t = words().trim();
        endTable();
        if (!t) continue;
        const item = /^[•·\u00b7\uf0b7-]\s+([\s\S]+)$/.exec(t);
        out.push(item ? `- ${line(item[1])}` : t.replace(/\n/g, '  \n'));
      }
    } else if (c !== '\r' && c !== '\n') {
      if (wait > 0) wait--;
      else bytes.push(c.charCodeAt(0));
    }
  }
  const last = words().trim();
  endTable();
  if (last) out.push(last);
  return out
    .map((t, i) => (t.startsWith('- ') && out[i + 1]?.startsWith('- ') ? `${t}\n` : `${t}\n\n`))
    .join('')
    .trim();
}

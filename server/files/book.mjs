// An Excel file opened to be changed: cells, lines, columns, sheets and charts. Only what changes is written again; the
// styles, the pictures and the macros (never run) stay as they are in the file. Results are worked out here.
import JSZip from 'jszip';
import { tr } from '../i18n.mjs';
import { cleanFormula, columnIndex, columnName, evaluate, inFrench, moved, quoted, refOf, refsIn, renamed, shifted } from './formulas.mjs';
import { codeOf, writtenAs } from './numbers.mjs';
import { addLink, all, attr, child, childrenOf, declare, dropLink, linksOf, make, parse, partOf, prefixed, setAttr, textNode, wordsIn, write } from './xml.mjs';

const fail = (message, status = 400) => Object.assign(new Error(message), { status });
const MAX_CELLS = 600_000;
const DATES = new Set([14, 15, 16, 17, 18, 19, 20, 21, 22, 45, 46, 47]);
const place = (ref) => {
  const [, c, r] = /^([A-Z]+)(\d+)$/.exec(ref) || [];
  return c ? [Number(r) - 1, columnIndex(c)] : null;
};
const near = (a, b) => a === b || (typeof a === 'number' && typeof b === 'number' && Math.abs(a - b) <= 1e-9 * Math.max(1, Math.abs(a), Math.abs(b)));
const NEW = Symbol('no result yet');

export class Book {
  static async open(data) {
    const b = new Book();
    b.zip = await JSZip.loadAsync(data);
    b.book = parse(await partOf(b.zip, 'xl/workbook.xml'));
    if (!child(b.book, 'workbook')) throw fail(tr('Ce fichier Excel est illisible.', 'This Excel file cannot be read.'), 422);
    const links = await linksOf(b.zip, 'xl/workbook.xml');
    b.texts = childrenOf(child(parse(await partOf(b.zip, 'xl/sharedStrings.xml')), 'sst'), 'si').map(readText);
    [b.looks, b.codes] = await looksOf(b.zip);
    b.sheets = [];
    for (const n of all(b.book, 'sheet')) {
      const path = links[attr(n, 'r:id')]?.path || '';
      const xml = await partOf(b.zip, path);
      if (!/<(?:\w+:)?sheetData/.test(xml)) continue; // a sheet that is one chart
      const tree = parse(xml);
      const s = { name: attr(n, 'name'), node: n, path, tree, body: all(tree, 'sheetData')[0], rows: new Map() };
      if (!s.body) continue;
      b.sheets.push(s);
      b._index(s);
    }
    b.links = links;
    return b;
  }

  /** Lines and cells by their place; shared formulas are written out, each in its own cell. */
  _index(s) {
    const shared = new Map();
    let last = -1;
    let count = 0;
    for (const row of childrenOf(s.body, 'row')) {
      const r = attr(row, 'r') ? Number(attr(row, 'r')) - 1 : last + 1;
      last = r;
      setAttr(row, 'r', r + 1);
      setAttr(row, 'spans', null);
      const cells = new Map();
      let c = -1;
      for (const n of childrenOf(row, 'c')) {
        c = place(attr(n, 'r'))?.[1] ?? c + 1;
        cells.set(c, n);
        if (++count > MAX_CELLS) throw fail(tr('Ce classeur est trop grand pour être modifié ici.', 'This workbook is too large to be changed here.'), 413);
        const f = child(n, 'f');
        if (f && attr(f, 't') === 'shared') {
          const id = attr(f, 'si');
          const own = wordsIn(f);
          if (own) shared.set(id, { f: own, r, c });
          const from = shared.get(id);
          f.attrs = '';
          f.kids = from ? [textNode(moved(from.f, r - from.r, c - from.c))] : [];
        }
      }
      s.rows.set(r, { node: row, cells });
    }
  }

  sheet(at) {
    const s = this.sheets[at];
    if (!s) throw fail(tr('Feuille introuvable.', 'Sheet not found.'), 404);
    return s;
  }
  _named(name) {
    return this.sheets.find((s) => s.name.toLowerCase() === name.toLowerCase());
  }
  _size(s) {
    let lines = 0;
    let width = 0;
    for (const [r, { cells }] of s.rows) {
      if (!cells.size) continue;
      lines = Math.max(lines, r + 1);
      for (const c of cells.keys()) width = Math.max(width, c + 1);
    }
    return [lines, width];
  }

  /** What the file holds in a cell: a number, words, true or false; NEW when a formula has no result yet. */
  _saved(n) {
    const type = attr(n, 't');
    if (type === 'inlineStr') return readText(child(n, 'is') || n);
    const v = child(n, 'v');
    const s = v ? wordsIn(v) : '';
    if (s === '') return child(n, 'f') ? NEW : '';
    if (type === 's') return this.texts[Number(s)] ?? '';
    if (type === 'str' || type === 'e') return s;
    if (type === 'b') return s === '1';
    return Number(s);
  }

  /** Every result worked out again. `saved(node)`: what stands for a formula that OpenLab cannot work out. */
  _solve(saved) {
    const done = new Map();
    const sizes = new Map(this.sheets.map((s) => [s, this._size(s)]));
    const read = (s) => (c, r, name) => {
      const at = name ? this._named(name) : s;
      if (!at) throw new Error('#REF!');
      const n = at.rows.get(r)?.cells.get(c);
      if (!n) return '';
      const f = child(n, 'f');
      if (!f) return this._saved(n);
      if (!done.has(n)) {
        done.set(n, '#REF!'); // a formula that needs itself
        let out;
        try {
          if (attr(f, 't') === 'array') throw new Error('#NAME?');
          out = evaluate(wordsIn(f), read(at), (x) => sizes.get(x ? this._named(x) : at) || [0, 0]);
        } catch (err) {
          out = err.message.startsWith('#') ? err.message : '#ERROR!';
        }
        done.set(n, out);
        if (out === '#NAME?' || out === '#CALC!') done.set(n, saved(n, at, read(at)));
      }
      return done.get(n);
    };
    for (const s of this.sheets) for (const [r, { cells }] of s.rows) for (const [c, n] of cells) if (child(n, 'f')) read(s)(c, r);
    return done;
  }

  /** Before a change: which formulas give here what the spreadsheet had saved. The others are left to it. */
  _trust() {
    if (this.before) return;
    this.before = new Map();
    for (const s of this.sheets) for (const { cells } of s.rows.values()) for (const n of cells.values()) this.before.set(n, this._saved(n));
    const here = this._solve((n) => this.before.get(n));
    // Programs that write files leave 0, or nothing, everywhere.
    const formulas = [...here.keys()].map((n) => this.before.get(n));
    const never = formulas.every((v) => v === NEW || v === 0);
    this.apart = new Set([...here].filter(([n, v]) => this.before.get(n) !== NEW && !never && !near(v, this.before.get(n))).map(([n]) => n));
    if (never) for (const n of here.keys()) this.before.set(n, NEW);
  }

  /** The results after the changes, written in the file. */
  settle() {
    this._trust();
    const stale = new Set();
    const keep = (n, s, read) => {
      const had = this.before.has(n) ? this.before.get(n) : NEW;
      const touched =
        had === NEW ||
        refsIn(wordsIn(child(n, 'f'))).some((ref) => {
          const at = ref.sheet ? this._named(ref.sheet) : s;
          if (!at) return true;
          for (const [r, { cells }] of at.rows)
            if (r >= ref.r && r <= ref.r2)
              for (const [c, x] of cells)
                if (c >= ref.c && c <= ref.c2) {
                  const now = read(c, r, ref.sheet);
                  if (now === '#CALC!' || !near(now, this.before.has(x) ? this.before.get(x) : undefined)) return true;
                }
          return false;
        });
      if (!touched) return had;
      stale.add(n);
      return '#CALC!';
    };
    const solved = this._solve(keep);
    for (const s of this.sheets)
      for (const { cells } of s.rows.values())
        for (const n of cells.values()) {
          if (!solved.has(n)) continue;
          let v = solved.get(n);
          if (this.apart.has(n)) v = keep(n, s, (c, r, name) => this._now(solved, name ? this._named(name) : s, r, c));
          if (v === '#CALC!') stale.add(n);
          if (v === this.before.get(n)) continue; // as it was
          setValue(n, stale.has(n) ? null : v);
        }
    this.solved = solved;
    this.stale = stale;
    return this;
  }
  _now(solved, s, r, c) {
    const n = s?.rows.get(r)?.cells.get(c);
    return !n ? '' : solved.has(n) ? solved.get(n) : this._saved(n);
  }

  /** Values as numbers and words, for a chart or another file: `{ formula }` where there is one. */
  values(at) {
    const s = this.sheet(at);
    const [lines, width] = this._size(s);
    return Array.from({ length: lines }, (_, r) =>
      Array.from({ length: width }, (_, c) => {
        const n = s.rows.get(r)?.cells.get(c);
        const v = n ? this._saved(n) : '';
        return v === NEW ? '' : v;
      })
    );
  }
  /** "line,column" → the formula, in the language of the app. */
  formulas(at) {
    const out = {};
    for (const [r, { cells }] of this.sheet(at).rows)
      for (const [c, n] of cells) {
        const f = child(n, 'f') && wordsIn(child(n, 'f'));
        if (f) out[`${r},${c}`] = `=${tr(inFrench(f), f)}`;
      }
    return out;
  }
  /** "row,column" → how each number of the sheet is written, for the cells that say it. */
  written(at, rows) {
    const out = {};
    for (const [r, { cells }] of this.sheet(at).rows)
      for (const [c, n] of cells) {
        const v = rows[r]?.[c];
        const text = typeof v === 'number' ? writtenAs(v, this.codes[Number(attr(n, 's'))]) : '';
        if (text) out[`${r},${c}`] = text;
      }
    return out;
  }
  results(at) {
    const out = [];
    for (const [r, { cells }] of this.sheet(at).rows)
      for (const [c, n] of cells) if (child(n, 'f')) out.push([r, c, this._saved(n) === NEW ? null : this._saved(n), this.looks[Number(attr(n, 's'))] || '']);
    return out;
  }

  // --- Changes -----------------------------------------------------------------------------------------------------

  /** One change after the other, each on the workbook that the one before left. */
  async apply(ops) {
    this._trust();
    for (const op of ops) {
      const f = CHANGES[op.op];
      if (!f) throw fail(tr('Modification inconnue.', 'Unknown change.'));
      await f(this, op);
    }
    return this.settle();
  }

  _row(s, r) {
    let row = s.rows.get(r);
    if (!row) {
      row = { node: make('row', `r="${r + 1}"`), cells: new Map() };
      s.rows.set(r, row);
      const at = s.body.kids.findIndex((k) => k.name === 'row' && Number(attr(k, 'r')) > r + 1);
      s.body.kids.splice(at < 0 ? s.body.kids.length : at, 0, row.node);
    }
    return row;
  }
  _cell(s, r, c) {
    const row = this._row(s, r);
    let n = row.cells.get(c);
    if (!n) {
      n = make('c', `r="${columnName(c)}${r + 1}"`);
      // It looks like the one above it, unless that one is a heading.
      const look = r > 1 && attr(s.rows.get(r - 1)?.cells.get(c), 's');
      if (look) setAttr(n, 's', look);
      row.cells.set(c, n);
      const at = row.node.kids.findIndex((k) => k.name === 'c' && place(attr(k, 'r'))[1] > c);
      row.node.kids.splice(at < 0 ? row.node.kids.length : at, 0, n);
    }
    return n;
  }

  /** Lines or columns that come (n > 0) or go (n < 0): the cells, the formulas, the charts and the merged cells follow. */
  async _shift(s, axis, at, n) {
    const cut = n < 0 ? at - n : at;
    if (axis === 'row') {
      const rows = [...s.rows].sort((a, b) => a[0] - b[0]);
      s.rows = new Map();
      for (const [r, row] of rows) {
        if (n < 0 && r >= at && r < cut) {
          s.body.kids = s.body.kids.filter((k) => k !== row.node);
          continue;
        }
        const to = r >= cut ? r + n : r;
        s.rows.set(to, row);
        setAttr(row.node, 'r', to + 1);
        for (const [c, cell] of row.cells) setAttr(cell, 'r', `${columnName(c)}${to + 1}`);
      }
    } else
      for (const [r, row] of s.rows) {
        const cells = [...row.cells].sort((a, b) => a[0] - b[0]);
        row.cells = new Map();
        for (const [c, cell] of cells) {
          if (n < 0 && c >= at && c < cut) {
            row.node.kids = row.node.kids.filter((k) => k !== cell);
            continue;
          }
          const to = c >= cut ? c + n : c;
          row.cells.set(to, cell);
          setAttr(cell, 'r', `${columnName(to)}${r + 1}`);
        }
      }
    const move = (own) => (f) => shifted(f, { own, target: s.name, axis, at, n });
    await this._formulas((f, own) => move(own)(f));
    for (const node of all(s.tree, 'cols').flatMap((x) => (axis === 'col' ? childrenOf(x, 'col').map((k) => [k, x]) : []))) {
      const [k, list] = node;
      const span = move(s.name)(`${columnName(Number(attr(k, 'min')) - 1)}:${columnName(Math.min(16383, Number(attr(k, 'max')) - 1))}`);
      if (span === '#REF!') list.kids = list.kids.filter((x) => x !== k);
      else {
        const { c, c2 } = refOf(span);
        setAttr(k, 'min', c + 1);
        setAttr(k, 'max', Math.min(16384, c2 + 1));
      }
    }
    for (const list of all(s.tree, 'cols')) if (!list.kids.length) removeNode(s.tree, list);
    for (const [name, key] of [
      ['mergeCell', 'ref'],
      ['autoFilter', 'ref'],
      ['conditionalFormatting', 'sqref'],
      ['dataValidation', 'sqref'],
      ['hyperlink', 'ref'],
    ])
      for (const node of all(s.tree, name)) {
        const refs = attr(node, key)
          .split(/\s+/)
          .map(move(s.name))
          .filter((x) => x && x !== '#REF!');
        if (refs.length && !(name === 'mergeCell' && !refs[0].includes(':'))) setAttr(node, key, refs.join(' '));
        else removeNode(s.tree, node);
      }
    for (const list of all(s.tree, 'mergeCells')) {
      if (!childrenOf(list, 'mergeCell').length) removeNode(s.tree, list);
      else setAttr(list, 'count', childrenOf(list, 'mergeCell').length);
    }
    for (const node of all(s.tree, 'dimension')) removeNode(s.tree, node);
  }

  /** Every formula of the workbook, wherever it is kept: `change(formula, sheet)`. */
  async _formulas(change) {
    const at = (node, own) => {
      const f = wordsIn(node);
      const to = f && change(f, own);
      if (to !== f) node.kids = [textNode(to)];
    };
    for (const s of this.sheets) {
      for (const { cells } of s.rows.values()) for (const n of cells.values()) if (child(n, 'f')) at(child(n, 'f'), s.name);
      for (const name of ['formula', 'formula1', 'formula2']) for (const n of all(s.tree, name)) at(n, s.name);
    }
    for (const n of all(this.book, 'definedName')) at(n, '');
    for (const chart of await this._charts()) for (const n of all(chart.tree, 'c:f')) at(n, chart.sheet.name);
  }

  async _charts() {
    if (this.charted) return this.charted;
    this.charted = [];
    for (const s of this.sheets)
      for (const d of Object.values(await linksOf(this.zip, s.path)).filter((l) => l.type === 'drawing'))
        for (const c of Object.values(await linksOf(this.zip, d.path)).filter((l) => l.type === 'chart'))
          this.charted.push({ sheet: s, path: c.path, tree: prefixed(parse(await partOf(this.zip, c.path)), 'c', C) });
    return this.charted;
  }
  _range(ref, own) {
    const { sheet, c, r, c2, r2 } = refOf(ref.split(',')[0].replace(/^\(|\)$/g, ''));
    const s = sheet ? this._named(sheet) : own;
    if (!s) return [];
    const [lines, width] = this._size(s);
    const out = [];
    for (let y = r; y <= Math.min(r2, lines - 1); y++)
      for (let x = c; x <= Math.min(c2, width - 1); x++) {
        const n = s.rows.get(y)?.cells.get(x);
        let v = n ? (this.solved?.has(n) ? this.solved.get(n) : this._saved(n)) : '';
        // Written by a program that gives the formulas without their results.
        if (v === NEW) v = (this.live ||= this._solve((m) => this._saved(m))).get(n);
        out.push(v === NEW ? '' : typeof v === 'number' && this.looks[Number(attr(n, 's'))] === 'date' ? dateOf(v) : v);
      }
    return out;
  }
  /** The charts of a sheet, with the values that its cells hold now. */
  async charts(at) {
    const out = [];
    for (const { sheet, tree } of (await this._charts()).filter((c) => c.sheet === this.sheets[at])) {
      const kind = ['bar', 'line', 'pie', 'doughnut', 'area', 'scatter', 'radar'].find(
        (k) => all(tree, `c:${k}Chart`).length || all(tree, `c:${k}3DChart`).length
      );
      if (!kind) continue;
      const read = (n) => {
        const f = n && all(n, 'c:f')[0];
        const live = f ? this._range(wordsIn(f), sheet) : [];
        return live.length ? live : all(n, 'c:v').map((v) => (Number.isFinite(Number(wordsIn(v))) ? Number(wordsIn(v)) : wordsIn(v)));
      };
      const series = all(tree, 'c:ser')
        .slice(0, 12)
        .map((x) => ({
          name: String(read(child(x, 'c:tx'))[0] ?? ''),
          labels: read(child(x, 'c:cat') || child(x, 'c:xVal'))
            .slice(0, 500)
            .map(String),
          values: read(child(x, 'c:val') || child(x, 'c:yVal'))
            .slice(0, 500)
            .map((v) => (typeof v === 'number' ? v : null)),
        }));
      const title = child(child(child(tree, 'c:chartSpace'), 'c:chart'), 'c:title');
      out.push({
        kind: kind === 'doughnut' ? 'pie' : kind === 'area' || kind === 'scatter' || kind === 'radar' ? 'line' : kind,
        title: title ? all(title, 'a:t').map(wordsIn).join('') : '',
        series,
      });
    }
    return out;
  }

  /** @returns {Promise<Buffer>} the file: what did not change is as it was */
  async save() {
    for (const s of this.sheets) this.zip.file(s.path, write(s.tree));
    for (const { path, tree, sheet } of this.charted || []) {
      // The values a chart shows before the spreadsheet reads the cells again.
      for (const n of [...all(tree, 'c:numRef'), ...all(tree, 'c:strRef')]) {
        const f = child(n, 'c:f');
        const cache = n.kids.find((k) => /^c:(num|str)Cache$/.test(k.name || ''));
        const now = f && this._range(wordsIn(f), sheet);
        if (!cache || !now?.length) continue;
        cache.kids = [
          ...cache.kids.filter((k) => k.name === 'c:formatCode'),
          make('c:ptCount', `val="${now.length}"`),
          ...now.flatMap((v, i) => (v === '' ? [] : [make('c:pt', `idx="${i}"`, [make('c:v', '', [textNode(v)])])])),
        ];
      }
      this.zip.file(path, write(tree));
    }
    const root = child(this.book, 'workbook');
    let calc = child(root, 'calcPr');
    if (!calc) {
      calc = make('calcPr', 'calcId="191029"');
      const after = Math.max(...['sheets', 'functionGroups', 'externalReferences', 'definedNames'].map((n) => root.kids.findIndex((k) => k.name === n)));
      root.kids.splice(after + 1, 0, calc);
    }
    setAttr(calc, 'fullCalcOnLoad', '1');
    this.zip.file('xl/workbook.xml', write(this.book));
    // The order Excel had for its formulas: it makes it again by itself.
    for (const [id, l] of Object.entries(await linksOf(this.zip, 'xl/workbook.xml')))
      if (l.type === 'calcChain') {
        await dropLink(this.zip, 'xl/workbook.xml', id);
        await declare(this.zip, l.path, null);
      }
    return this.zip.generateAsync({ type: 'nodebuffer', compression: 'DEFLATE' });
  }
}

function removeNode(tree, node) {
  for (const k of tree.kids || []) {
    if (k === node) return void (tree.kids = tree.kids.filter((x) => x !== node));
    if (k.kids) removeNode(k, node);
  }
}
/** The words of a cell; the ones that say how a name is read in Japanese are left out. */
const readText = (n) =>
  all({ kids: n.kids.filter((k) => k.name !== 'rPh') }, 't')
    .map(wordsIn)
    .join('');

function setValue(n, v) {
  const f = child(n, 'f');
  n.kids = f ? [f] : [];
  setAttr(n, 't', null);
  if (v === null || (v === '' && !f)) return;
  if (typeof v === 'number') n.kids.push(make('v', '', [{ raw: String(v) }]));
  else if (typeof v === 'boolean') {
    setAttr(n, 't', 'b');
    n.kids.push(make('v', '', [{ raw: v ? '1' : '0' }]));
  } else if (f) {
    setAttr(n, 't', /^#[A-Z]/.test(v) ? 'e' : 'str');
    n.kids.push(make('v', '', [textNode(v)]));
  } else {
    setAttr(n, 't', 'inlineStr');
    n.kids.push(make('is', '', [make('t', 'xml:space="preserve"', [textNode(v)])]));
  }
}

/** For each style of the workbook: 'date', 'percent' or ''; and the format of its numbers. */
async function looksOf(zip) {
  const tree = parse(await partOf(zip, 'xl/styles.xml'));
  const formats = Object.fromEntries(all(tree, 'numFmt').map((n) => [attr(n, 'numFmtId'), attr(n, 'formatCode')]));
  const ids = childrenOf(all(tree, 'cellXfs')[0], 'xf').map((n) => Number(attr(n, 'numFmtId')));
  return [
    ids.map((id) => {
      const code = (formats[id] || '').replace(/"[^"]*"|\[[^\]]*\]|\\./g, '');
      return DATES.has(id) || /[ymdh]/i.test(code) ? 'date' : [9, 10].includes(id) || code.includes('%') ? 'percent' : '';
    }),
    ids.map((id) => codeOf(id, formats)),
  ];
}
/** Days since 1900 as Excel counts them, written plainly. */
export function dateOf(n) {
  const d = new Date(Math.round((n - 25569) * 86400) * 1000);
  if (Number.isNaN(d.getTime())) return String(n);
  const s = d.toISOString();
  return n < 1 ? s.slice(11, 16) : Number.isInteger(n) ? s.slice(0, 10) : s.slice(0, 16).replace('T', ' ');
}
function dayOf(s) {
  const iso = /^(\d{4})-(\d{1,2})-(\d{1,2})$/.exec(s);
  const here = /^(\d{1,2})[/.](\d{1,2})[/.](\d{4})$/.exec(s);
  if (!iso && !here) return null;
  const [y, m, d] = iso ? iso.slice(1) : tr([here[3], here[2], here[1]], [here[3], here[1], here[2]]);
  const day = Date.UTC(Number(y), Number(m) - 1, Number(d));
  return Number(m) > 12 || Number(d) > 31 ? null : day / 86400_000 + 25569;
}

/** What somebody typed in a cell: a formula, a number, a date or a percentage where the cell shows one, else words. */
export function typed(raw, look = '') {
  const s = String(raw ?? '').trim();
  if (s.startsWith('=') && s.length > 1) {
    const formula = cleanFormula(s);
    if (!formula)
      throw fail(
        tr(
          `Formule refusée : ${s.slice(0, 80)}. Elle contient une fonction inconnue d’OpenLab, un lien ou une faute de frappe.`,
          `Formula refused: ${s.slice(0, 80)}. It holds a function that OpenLab does not know, a link or a typing mistake.`
        )
      );
    return { formula };
  }
  if (look === 'date' && dayOf(s) !== null) return dayOf(s);
  const n = s.replace(/(?<=\d)[\s\u00a0\u202f](?=\d{3}(?!\d))/g, '').replace(/\s*%$/, '');
  const number = /^-?(0|[1-9]\d{0,14})([.,]\d+)?$/.test(n)
    ? Number(n.replace(',', '.'))
    : /^-?[1-9]\d{0,2}(,\d{3})+(\.\d+)?$/.test(n)
      ? Number(n.replaceAll(',', ''))
      : null;
  if (number === null || (s.endsWith('%') && look !== 'percent')) return String(raw ?? '');
  return look === 'percent' ? number / 100 : number;
}

const cleanName = (b, name, but) => {
  const s = String(name || '')
    .replace(/[[\]:*?/\\']/g, ' ')
    .trim()
    .slice(0, 31);
  if (!s) throw fail(tr('Donnez un nom à la feuille.', 'Give the sheet a name.'));
  if (b.sheets.some((x) => x !== but && x.name.toLowerCase() === s.toLowerCase()))
    throw fail(tr('Une feuille porte déjà ce nom.', 'A sheet has this name already.'));
  return s;
};
/** A table drawn by Excel around some cells: it cannot follow every change, so it becomes plain cells again. */
async function plainTables(b, s) {
  const links = Object.entries(await linksOf(b.zip, s.path)).filter(([, l]) => l.type === 'table');
  if (!links.length) return;
  let used = false;
  await b._formulas((f) => ((used ||= /\[[^\]]*\]/.test(f)), f));
  if (used)
    throw fail(
      tr(
        'Cette feuille contient un tableau Excel dont des formules se servent par son nom : ses colonnes et ses titres se changent dans Excel.',
        'This sheet holds an Excel table that formulas use by its name: change its columns and headings in Excel.'
      )
    );
  for (const [id, l] of links) {
    await dropLink(b.zip, s.path, id);
    await declare(b.zip, l.path, null);
  }
  for (const n of all(s.tree, 'tableParts')) removeNode(s.tree, n);
}
const whole = (v, max) => {
  const n = Number(v);
  if (!Number.isInteger(n) || n < 0 || n > max) throw fail(tr('Cellule inconnue.', 'Unknown cell.'));
  return n;
};
const line = (v) => whole(v, 1_048_575);
const col = (v) => whole(v, 16_383);

const CHANGES = {
  async cell(b, { sheet, r, c, v }) {
    const s = b.sheet(sheet);
    const old = s.rows.get(line(r))?.cells.get(col(c));
    if (String(v ?? '') === '' && !old) return;
    if (await inHeading(b, s, r, c)) await plainTables(b, s);
    const n = b._cell(s, r, c);
    const t = typed(v, b.looks[Number(attr(n, 's'))]);
    n.kids = typeof t === 'object' ? [make('f', '', [textNode(t.formula)])] : [];
    b.before.delete(n);
    b.apart.delete(n);
    setValue(n, typeof t === 'object' ? null : t);
  },
  async addRow(b, { sheet, at }) {
    const s = b.sheet(sheet);
    await b._shift(s, 'row', line(at), 1);
    const above = s.rows.get(at - 1);
    if (at > 1 && above) for (const [c, n] of above.cells) if (attr(n, 's')) b._cell(s, at, c);
  },
  async dropRow(b, { sheet, at }) {
    if (await inHeading(b, b.sheet(sheet), at, null)) await plainTables(b, b.sheet(sheet));
    await b._shift(b.sheet(sheet), 'row', line(at), -1);
  },
  async addCol(b, { sheet, at }) {
    const s = b.sheet(sheet);
    await plainTables(b, s);
    await b._shift(s, 'col', col(at), 1);
    // It looks like the column on its left.
    for (const [r, row] of s.rows) {
      const look = at > 0 && attr(row.cells.get(at - 1), 's');
      if (look) setAttr(b._cell(s, r, at), 's', look);
    }
  },
  async dropCol(b, { sheet, at }) {
    await plainTables(b, b.sheet(sheet));
    await b._shift(b.sheet(sheet), 'col', col(at), -1);
  },
  async addSheet(b, { name }) {
    const title = cleanName(b, name);
    let k = b.sheets.length + 1;
    while (b.zip.file(`xl/worksheets/sheet${k}.xml`)) k++;
    const path = `xl/worksheets/sheet${k}.xml`;
    const xml =
      '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheetData></sheetData></worksheet>';
    b.zip.file(path, xml);
    await declare(b.zip, path, 'application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml');
    const id = await addLink(b.zip, 'xl/workbook.xml', 'worksheet', `worksheets/sheet${k}.xml`);
    const list = all(b.book, 'sheets')[0];
    const node = make('sheet', '');
    setAttr(node, 'name', title);
    setAttr(node, 'sheetId', Math.max(0, ...childrenOf(list, 'sheet').map((x) => Number(attr(x, 'sheetId')))) + 1);
    setAttr(node, 'r:id', id);
    const root = child(b.book, 'workbook');
    if (!attr(root, 'xmlns:r')) setAttr(root, 'xmlns:r', R);
    list.kids.push(node);
    const tree = parse(xml);
    b.sheets.push({ name: title, node, path, tree, body: all(tree, 'sheetData')[0], rows: new Map() });
  },
  async renameSheet(b, { sheet, name }) {
    const s = b.sheet(sheet);
    const to = cleanName(b, name, s);
    await b._formulas((f) => renamed(f, s.name, to));
    s.name = to;
    setAttr(s.node, 'name', to);
  },
  async dropSheet(b, { sheet }) {
    const s = b.sheet(sheet);
    if (b.sheets.length === 1) throw fail(tr('Un classeur garde au moins une feuille.', 'A workbook keeps at least one sheet.'));
    let used = '';
    await b._formulas((f, own) => {
      if (own !== s.name && refsIn(f).some((x) => x.sheet.toLowerCase() === s.name.toLowerCase())) used ||= own || f;
      return f;
    });
    if (used)
      throw fail(tr(`Des formules de « ${used} » lisent cette feuille : changez-les d’abord.`, `Formulas of “${used}” read this sheet: change them first.`));
    const at = all(b.book, 'sheet').indexOf(s.node);
    const list = all(b.book, 'sheets')[0];
    list.kids = list.kids.filter((k) => k !== s.node);
    // Names kept for one sheet are numbered by its place.
    for (const holder of all(b.book, 'definedNames'))
      holder.kids = holder.kids.filter((n) => {
        const own = attr(n, 'localSheetId');
        if (own === '') return true;
        if (Number(own) > at) setAttr(n, 'localSheetId', Number(own) - 1);
        return Number(own) !== at;
      });
    for (const holder of all(b.book, 'definedNames')) if (!childrenOf(holder, 'definedName').length) removeNode(b.book, holder);
    for (const v of all(b.book, 'workbookView')) for (const k of ['activeTab', 'firstSheet']) setAttr(v, k, null);
    await dropLink(b.zip, 'xl/workbook.xml', attr(s.node, 'r:id'));
    await declare(b.zip, s.path, null);
    await b._charts();
    b.charted = b.charted.filter((c) => c.sheet !== s);
    b.sheets.splice(sheet, 1);
  },
  chart: addChart,
};
async function inHeading(b, s, r, c) {
  for (const l of Object.values(await linksOf(b.zip, s.path)).filter((x) => x.type === 'table')) {
    const at = refOf(attr(child(parse(await partOf(b.zip, l.path)), 'table'), 'ref') || 'A1');
    if (c === null ? r >= at.r && r <= at.r2 && (r === at.r || at.r2 - at.r < 2) : r === at.r && c >= at.c && c <= at.c2) return true;
  }
  return false;
}

// --- Charts --------------------------------------------------------------------------------------------------------

const COLOURS = ['7C5CFC', '2BA8A0', 'E8893A', 'D2527F', '4A90D9', '8FB339'];
const C = 'http://schemas.openxmlformats.org/drawingml/2006/chart';
const A = 'http://schemas.openxmlformats.org/drawingml/2006/main';
const R = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';
const XDR = 'http://schemas.openxmlformats.org/drawingml/2006/spreadsheetDrawing';

/** A chart of whole columns: `labels` names the lines, `values` are the columns of amounts; line `head` holds their names. */
async function addChart(b, { sheet, kind, labels, values, title = '', from, to, head }) {
  const s = b.sheet(sheet);
  if (!['bar', 'line', 'pie'].includes(kind)) throw fail(tr('Graphique inconnu.', 'Unknown chart.'));
  const list = (Array.isArray(values) ? values : []).slice(0, 6).map(col);
  if (!list.length) throw fail(tr('Choisissez au moins une colonne de nombres.', 'Choose at least one column of numbers.'));
  const [a, z] = [line(from), line(to)];
  if (z < a) throw fail(tr('Aucune ligne à dessiner.', 'No line to draw.'));
  const ref = (c, r1, r2) => `${quoted(s.name)}!$${columnName(c)}$${r1 + 1}${r2 === undefined ? '' : `:$${columnName(c)}$${r2 + 1}`}`;
  const esc = (x) => write(textNode(x));
  const series = list
    .map((c, i) => {
      const colour = `<c:spPr><a:solidFill><a:srgbClr val="${COLOURS[i % 6]}"/></a:solidFill>${kind === 'line' ? `<a:ln w="28575"><a:solidFill><a:srgbClr val="${COLOURS[i % 6]}"/></a:solidFill></a:ln>` : ''}</c:spPr>`;
      const slices =
        kind === 'pie'
          ? Array.from(
              { length: Math.min(60, z - a + 1) },
              (_, k) =>
                `<c:dPt><c:idx val="${k}"/><c:bubble3D val="0"/><c:spPr><a:solidFill><a:srgbClr val="${COLOURS[k % 6]}"/></a:solidFill></c:spPr></c:dPt>`
            ).join('')
          : '';
      return `<c:ser><c:idx val="${i}"/><c:order val="${i}"/>${Number.isInteger(head) ? `<c:tx><c:strRef><c:f>${esc(ref(c, head))}</c:f><c:strCache></c:strCache></c:strRef></c:tx>` : ''}${kind === 'pie' ? slices : colour}${kind === 'line' ? '<c:marker><c:symbol val="none"/></c:marker>' : ''}${kind === 'bar' ? '<c:invertIfNegative val="0"/>' : ''}${labels === undefined || labels === null ? '' : `<c:cat><c:strRef><c:f>${esc(ref(col(labels), a, z))}</c:f><c:strCache></c:strCache></c:strRef></c:cat>`}<c:val><c:numRef><c:f>${esc(ref(c, a, z))}</c:f><c:numCache><c:formatCode>General</c:formatCode></c:numCache></c:numRef></c:val>${kind === 'line' ? '<c:smooth val="0"/>' : ''}</c:ser>`;
    })
    .slice(0, kind === 'pie' ? 1 : 6)
    .join('');
  const axes = '<c:axId val="111111111"/><c:axId val="222222222"/>';
  const plot =
    kind === 'pie'
      ? `<c:pieChart><c:varyColors val="1"/>${series}<c:firstSliceAng val="0"/></c:pieChart>`
      : `${kind === 'bar' ? `<c:barChart><c:barDir val="col"/><c:grouping val="clustered"/><c:varyColors val="0"/>${series}<c:gapWidth val="80"/>${axes}</c:barChart>` : `<c:lineChart><c:grouping val="standard"/><c:varyColors val="0"/>${series}<c:marker val="1"/>${axes}</c:lineChart>`}<c:catAx><c:axId val="111111111"/><c:scaling><c:orientation val="minMax"/></c:scaling><c:delete val="0"/><c:axPos val="b"/><c:numFmt formatCode="General" sourceLinked="0"/><c:majorTickMark val="none"/><c:minorTickMark val="none"/><c:tickLblPos val="nextTo"/><c:crossAx val="222222222"/><c:crosses val="autoZero"/></c:catAx><c:valAx><c:axId val="222222222"/><c:scaling><c:orientation val="minMax"/></c:scaling><c:delete val="0"/><c:axPos val="l"/><c:majorGridlines><c:spPr><a:ln w="6350"><a:solidFill><a:srgbClr val="D9D9D9"/></a:solidFill></a:ln></c:spPr></c:majorGridlines><c:numFmt formatCode="General" sourceLinked="0"/><c:majorTickMark val="none"/><c:minorTickMark val="none"/><c:tickLblPos val="nextTo"/><c:crossAx val="111111111"/><c:crosses val="autoZero"/></c:valAx>`;
  const heading = title
    ? `<c:title><c:tx><c:rich><a:bodyPr/><a:p><a:r><a:rPr lang="fr-FR" sz="1400" b="1"/><a:t>${esc(String(title).slice(0, 200))}</a:t></a:r></a:p></c:rich></c:tx><c:overlay val="0"/></c:title><c:autoTitleDeleted val="0"/>`
    : '<c:autoTitleDeleted val="1"/>';
  let k = 1;
  while (b.zip.file(`xl/charts/chart${k}.xml`)) k++;
  const path = `xl/charts/chart${k}.xml`;
  const xml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<c:chartSpace xmlns:c="${C}" xmlns:a="${A}" xmlns:r="${R}"><c:roundedCorners val="0"/><c:chart>${heading}<c:plotArea><c:layout/>${plot}</c:plotArea>${kind === 'pie' || list.length > 1 ? '<c:legend><c:legendPos val="b"/><c:overlay val="0"/></c:legend>' : ''}<c:plotVisOnly val="1"/><c:dispBlanksAs val="gap"/></c:chart></c:chartSpace>`;
  b.zip.file(path, xml);
  await declare(b.zip, path, 'application/vnd.openxmlformats-officedocument.drawingml.chart+xml');

  let drawing = Object.values(await linksOf(b.zip, s.path)).find((l) => l.type === 'drawing')?.path;
  if (!drawing) {
    let d = 1;
    while (b.zip.file(`xl/drawings/drawing${d}.xml`)) d++;
    drawing = `xl/drawings/drawing${d}.xml`;
    b.zip.file(drawing, `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<xdr:wsDr xmlns:xdr="${XDR}" xmlns:a="${A}"></xdr:wsDr>`);
    await declare(b.zip, drawing, 'application/vnd.openxmlformats-officedocument.drawing+xml');
    const id = await addLink(b.zip, s.path, 'drawing', `../drawings/drawing${d}.xml`);
    const root = s.tree.kids.find((n) => n.name === 'worksheet');
    if (!attr(root, 'xmlns:r')) setAttr(root, 'xmlns:r', R);
    // Excel wants the parts of a sheet in their order.
    const later = ['legacyDrawing', 'legacyDrawingHF', 'drawingHF', 'picture', 'oleObjects', 'controls', 'webPublishItems', 'tableParts', 'extLst'];
    const at = root.kids.findIndex((n) => later.includes(n.name));
    root.kids.splice(at < 0 ? root.kids.length : at, 0, make('drawing', `r:id="${id}"`));
  }
  const id = await addLink(b.zip, drawing, 'chart', `../charts/chart${k}.xml`);
  const tree = parse(await partOf(b.zip, drawing));
  const root = tree.kids.find((n) => n.name);
  const n = root.kids.filter((x) => x.name).length;
  const x = b._size(s)[1] + 1;
  const y = 1 + n * 17;
  const prefix = root.name.includes(':') ? `${root.name.split(':')[0]}:` : '';
  const anchor = `<xdr:twoCellAnchor xmlns:a="${A}"><xdr:from><xdr:col>${x}</xdr:col><xdr:colOff>0</xdr:colOff><xdr:row>${y}</xdr:row><xdr:rowOff>0</xdr:rowOff></xdr:from><xdr:to><xdr:col>${x + 8}</xdr:col><xdr:colOff>0</xdr:colOff><xdr:row>${y + 15}</xdr:row><xdr:rowOff>0</xdr:rowOff></xdr:to><xdr:graphicFrame macro=""><xdr:nvGraphicFramePr><xdr:cNvPr id="${n + 100}" name="${esc(tr('Graphique', 'Chart'))} ${n + 1}"/><xdr:cNvGraphicFramePr/></xdr:nvGraphicFramePr><xdr:xfrm><a:off x="0" y="0"/><a:ext cx="0" cy="0"/></xdr:xfrm><a:graphic xmlns:a="${A}"><a:graphicData uri="${C}"><c:chart xmlns:c="${C}" xmlns:r="${R}" r:id="${id}"/></a:graphicData></a:graphic></xdr:graphicFrame><xdr:clientData/></xdr:twoCellAnchor>`;
  root.kids.push(...parse(prefix === 'xdr:' ? anchor : anchor.replaceAll('xdr:', prefix)).kids);
  b.zip.file(drawing, write(tree));
  await b._charts();
  if (!b.charted.some((c) => c.path === path)) b.charted.push({ sheet: s, path, tree: parse(xml) });
}

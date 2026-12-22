// A table, read and changed: sheets, formulas, sort, filters, search, figures of a column, charts. The server does the
// calculations (server/files/book.mjs); here a change is an operation, sent to it, and what comes back is shown.
import React, { useEffect, useMemo, useRef, useState } from 'react';
import { ArrowDown, ArrowUp, BarChart3, Columns3, Filter, Plus, Rows3, Search, Sigma, Trash2, X } from 'lucide-react';
import type { FileChart, FileOp, FilePreviewData, FileSheet } from '../../types';
import { tx } from '../../i18n';
import { btn, field } from '../ui';
import { Chart, MAX_SERIES } from './Chart';

type Table = Extract<FilePreviewData, { kind: 'table' }>;
const LINE = 29;
const HEAD = 28;
const NUMBER_COL = 52;
const small = `${field} !w-auto !py-1 !text-xs`;
export const letter = (n: number): string => (n < 26 ? '' : letter(Math.floor(n / 26) - 1)) + String.fromCharCode(65 + (n % 26));
const plain = (v: unknown) =>
  String(v ?? '')
    .normalize('NFD')
    .replace(/\p{M}/gu, '')
    .toLowerCase();
/** A number however it is written: 1 430,50 €, 12 %, 1,430.50. NaN when it is none. */
export function numberOf(v: unknown): number {
  if (typeof v === 'number') return v;
  let s = String(v ?? '')
    .replace(/[\s\u00a0\u202f€$£]/g, '')
    .replace(/%$/, '');
  if (!/^[-+]?[\d.,]+$/.test(s)) return NaN;
  const [comma, dot] = [s.lastIndexOf(','), s.lastIndexOf('.')];
  if (comma >= 0 && dot >= 0) s = comma > dot ? s.replace(/\./g, '').replace(',', '.') : s.replace(/,/g, '');
  else if (comma >= 0) s = s.split(',').length > 2 ? s.replace(/,/g, '') : s.replace(',', '.');
  return Number(s);
}
export const show = (v: string | number | undefined) =>
  typeof v === 'number' ? v.toLocaleString(tx('fr-FR', 'en-US'), { maximumFractionDigits: 10, useGrouping: false }) : (v ?? '');
/** What the user finds in the cell when changing it. */
const written = (s: FileSheet, r: number, c: number) => s.f?.[`${r},${c}`] || show(s.rows[r]?.[c]);
/** The first line names the columns: words only, above something else. */
const hasHead = (rows: FileSheet['rows']) =>
  rows.length > 1 && rows[0].some((v) => v !== '') && rows[0].every((v) => typeof v !== 'number' && Number.isNaN(numberOf(v)));

const Stats: React.FC<{ sheet: FileSheet; col: number; lines: number[] }> = ({ sheet, col, lines }) => {
  const cells = lines.map((r) => sheet.rows[r]?.[col] ?? '').filter((v) => v !== '');
  const nums = cells.map(numberOf).filter((v) => !Number.isNaN(v));
  const say = (v: number) => v.toLocaleString(tx('fr-FR', 'en-US'), { maximumFractionDigits: 2 });
  const count = new Map<string, number>();
  for (const c of cells) count.set(String(c), (count.get(String(c)) || 0) + 1);
  const sorted = [...nums].sort((a, b) => a - b);
  const mid = sorted.length / 2;
  const rows: [string, string][] =
    nums.length && nums.length >= cells.length / 2
      ? [
          [tx('Valeurs', 'Values'), say(cells.length)],
          [tx('Somme', 'Sum'), say(nums.reduce((a, b) => a + b, 0))],
          [tx('Moyenne', 'Average'), say(nums.reduce((a, b) => a + b, 0) / nums.length)],
          [tx('Médiane', 'Median'), say(sorted.length % 2 ? sorted[Math.floor(mid)] : (sorted[mid - 1] + sorted[mid]) / 2)],
          ['Min', say(sorted[0])],
          ['Max', say(sorted.at(-1)!)],
        ]
      : [
          [tx('Valeurs', 'Values'), say(cells.length)],
          [tx('Différentes', 'Different'), say(count.size)],
          ...[...count].sort((a, b) => b[1] - a[1]).slice(0, 4).map(([k, n]): [string, string] => [k.slice(0, 30), `${n} ×`]), // prettier-ignore
        ];
  return (
    <dl className="flex flex-wrap gap-x-5 gap-y-1 m-0 text-xs" data-testid="column-stats">
      {rows.map(([k, v], i) => (
        <div key={i} className="flex gap-1.5">
          <dt className="text-[var(--text-secondary)]">{k}</dt>
          <dd className="m-0 font-medium tabular-nums">{v}</dd>
        </div>
      ))}
    </dl>
  );
};

/** Chooses the columns, sees the chart, and puts it in the file when the file can hold one. */
const ChartMaker: React.FC<{ sheet: FileSheet; lines: number[]; head: boolean; onInsert?: (op: FileOp) => void; at: number }> = ({
  sheet,
  lines,
  head,
  onInsert,
  at,
}) => {
  const width = Math.max(1, ...sheet.rows.slice(0, 200).map((r) => r.length));
  const name = (c: number) => (head && String(sheet.rows[0]?.[c] ?? '')) || tx(`Colonne ${letter(c)}`, `Column ${letter(c)}`);
  // A total at the end of a table is not one more bar.
  const body = lines.filter((r) => !(head && r === 0) && sheet.rows[r]?.some((v) => v !== '') && !/^(sous[- ]?)?total/i.test(String(sheet.rows[r]?.[0] ?? '')));
  const numeric = Array.from({ length: width }, (_, c) => c).filter(
    (c) => body.filter((r) => !Number.isNaN(numberOf(sheet.rows[r]?.[c]))).length > body.length / 2
  );
  const [kind, setKind] = useState<FileChart['kind']>('bar');
  const [labels, setLabels] = useState(() => Array.from({ length: width }, (_, c) => c).find((c) => !numeric.includes(c)) ?? 0);
  const [values, setValues] = useState<number[]>(() => (numeric.includes(at) ? [at] : numeric.slice(0, 1)));
  const chart: FileChart = {
    kind,
    title: values.map(name).join(', '),
    series: values.map((c) => ({
      name: name(c),
      labels: body.map((r) => String(show(sheet.rows[r]?.[labels]))),
      values: body.map((r) => (Number.isNaN(numberOf(sheet.rows[r]?.[c])) ? null : numberOf(sheet.rows[r]?.[c]))),
    })),
  };
  if (!numeric.length)
    return <p className="text-xs text-[var(--text-secondary)]">{tx('Aucune colonne de nombres à dessiner.', 'No column of numbers to draw.')}</p>;
  const whole = body.length > 0 && body.every((r, i) => i === 0 || r === body[i - 1] + 1);
  return (
    <div className="space-y-2">
      <div className="flex flex-wrap items-center gap-2 text-xs">
        <select
          value={kind}
          onChange={(e) => setKind(e.target.value as FileChart['kind'])}
          aria-label={tx('Type de graphique', 'Kind of chart')}
          className={small}
        >
          <option value="bar">{tx('Barres', 'Bars')}</option>
          <option value="line">{tx('Courbes', 'Lines')}</option>
          <option value="pie">{tx('Parts', 'Pie')}</option>
        </select>
        <select value={labels} onChange={(e) => setLabels(Number(e.target.value))} aria-label={tx('Étiquettes', 'Labels')} className={small}>
          {Array.from({ length: width }, (_, c) => (
            <option key={c} value={c}>
              {name(c)}
            </option>
          ))}
        </select>
        {numeric.slice(0, 12).map((c) => (
          <label key={c} className="flex items-center gap-1 min-h-6">
            <input
              type="checkbox"
              checked={values.includes(c)}
              onChange={(e) =>
                setValues(kind === 'pie' ? [c] : e.target.checked ? [...values, c].slice(-MAX_SERIES).sort((a, b) => a - b) : values.filter((x) => x !== c))
              }
              className="accent-[var(--accent)]"
            />
            {name(c)}
          </label>
        ))}
        {onInsert && (
          <button
            onClick={() => onInsert({ op: 'chart', kind, labels, values, from: body[0], to: body.at(-1), ...(head ? { head: 0 } : {}), title: chart.title })}
            disabled={!values.length || !whole}
            title={whole ? '' : tx('Retirez le tri et les filtres d’abord.', 'Remove the sort and the filters first.')}
            className={btn.secondary}
            data-testid="insert-chart"
          >
            <Plus className="w-3.5 h-3.5" aria-hidden="true" /> {tx('Mettre dans le fichier', 'Put in the file')}
          </button>
        )}
      </div>
      {values.length > 0 && <Chart chart={chart} />}
    </div>
  );
};

export const SheetView: React.FC<{ data: Table; className?: string; onOp?: (op: FileOp) => void; onSheet?: (n: number) => void }> = ({
  data,
  className = '',
  onOp,
  onSheet,
}) => {
  const [at, setAt] = useState(0);
  const [sel, setSel] = useState<{ r: number; c: number }>({ r: 0, c: 0 });
  const [draft, setDraft] = useState<string | null>(null);
  const [query, setQuery] = useState('');
  const [sort, setSort] = useState<{ c: number; down: boolean } | null>(null);
  const [filter, setFilter] = useState<{ c: number; keep: string } | null>(null);
  const [tool, setTool] = useState<'' | 'stats' | 'chart' | 'rename'>('');
  const [top, setTop] = useState(0);
  const [room, setRoom] = useState(600);
  const area = useRef<HTMLDivElement>(null);
  const s = data.sheets[Math.min(at, data.sheets.length - 1)];
  const single = data.edit === 'csv' || data.edit === 'tsv';
  useEffect(() => {
    const el = area.current;
    if (!el) return;
    const see = new ResizeObserver(() => setRoom(el.clientHeight || 600));
    see.observe(el);
    return () => see.disconnect();
  }, []);
  const choose = (n: number) => {
    setAt(n);
    onSheet?.(n);
    setSel({ r: 0, c: 0 });
    setSort(null);
    setFilter(null);
    setDraft(null);
    setTool('');
    area.current?.scrollTo({ top: 0, left: 0 });
  };

  const rows = useMemo(() => s?.rows || [], [s]);
  const head = useMemo(() => hasHead(rows), [rows]);
  const width = useMemo(
    () =>
      Math.max(
        1,
        rows.reduce((n, r) => Math.max(n, r.length), 0)
      ) + (onOp ? 1 : 0),
    [rows, onOp]
  );
  /** The lines in the order they are seen; the file itself does not move. */
  const lines = useMemo(() => {
    const q = plain(query.trim());
    let out = rows.map((_, i) => i);
    if (head) out.shift();
    if (filter) out = out.filter((r) => String(rows[r][filter.c] ?? '') === filter.keep);
    if (q) out = out.filter((r) => rows[r].some((v) => plain(show(v)).includes(q)));
    if (sort) {
      const { c, down } = sort;
      out = [...out].sort((a, b) => {
        const [x, y] = [rows[a][c] ?? '', rows[b][c] ?? ''];
        if (x === '' || y === '') return x === y ? 0 : x === '' ? 1 : -1;
        const [p, q] = [numberOf(x), numberOf(y)];
        const n = !Number.isNaN(p) && !Number.isNaN(q) ? p - q : String(x).localeCompare(String(y), tx('fr', 'en'), { numeric: true });
        return down ? -n : n;
      });
    }
    return head ? [0, ...out] : out;
  }, [rows, head, query, sort, filter]);
  const widths = useMemo(
    () =>
      Array.from({ length: width }, (_, c) => {
        const longest = rows.slice(0, 300).reduce((n, row, r) => Math.max(n, (s?.shown?.[`${r},${c}`] ?? String(show(row[c]))).length), 3);
        return Math.min(340, Math.max(72, longest * 7.6 + 20));
      }),
    [rows, width, s]
  );
  if (!s) return <p className={className}>{tx('Ce fichier est vide.', 'This file is empty.')}</p>;

  const total = onOp ? lines.length + 1 : lines.length;
  const from = Math.max(0, Math.floor(top / LINE) - 10);
  const seen = Array.from({ length: Math.max(0, Math.min(total, from + Math.ceil(room / LINE) + 20) - from) }, (_, i) => from + i);
  const rowAt = (k: number) => lines[k] ?? rows.length;
  const place = lines.indexOf(sel.r) < 0 ? lines.length : lines.indexOf(sel.r);
  const move = (dk: number, dc: number) => {
    const k = Math.min(total - 1, Math.max(0, place + dk));
    const c = Math.min(width - 1, Math.max(0, sel.c + dc));
    setSel({ r: rowAt(k), c });
    const el = area.current;
    if (!el) return;
    const y = HEAD + k * LINE;
    if (y - HEAD < el.scrollTop) el.scrollTop = y - HEAD;
    else if (y + LINE > el.scrollTop + el.clientHeight) el.scrollTop = y + LINE - el.clientHeight;
    const x = widths.slice(0, c).reduce((a, b) => a + b, NUMBER_COL);
    if (x - NUMBER_COL < el.scrollLeft) el.scrollLeft = x - NUMBER_COL;
    else if (x + widths[c] > el.scrollLeft + el.clientWidth) el.scrollLeft = x + widths[c] - el.clientWidth;
  };
  const op = (o: FileOp) => onOp?.(single ? o : { sheet: at, ...o });
  const save = (value: string, down = 0, right = 0) => {
    if (value !== written(s, sel.r, sel.c)) op({ op: 'cell', r: sel.r, c: sel.c, v: value });
    setDraft(null);
    area.current?.focus();
    if (down || right) move(down, right);
  };
  const keys = (e: React.KeyboardEvent) => {
    if (e.target !== area.current) return;
    const step = {
      ArrowDown: [1, 0],
      ArrowUp: [-1, 0],
      ArrowRight: [0, 1],
      ArrowLeft: [0, -1],
      PageDown: [20, 0],
      PageUp: [-20, 0],
      Tab: [0, e.shiftKey ? -1 : 1],
    }[e.key];
    if (step && !(e.key === 'Tab' && !onOp)) {
      e.preventDefault();
      e.stopPropagation();
      return move(step[0], step[1]);
    }
    if (!onOp) return;
    if (e.key === 'Enter' || e.key === 'F2') {
      e.preventDefault();
      setDraft(String(written(s, sel.r, sel.c)));
    } else if (e.key === 'Delete' || e.key === 'Backspace') {
      e.preventDefault();
      op({ op: 'cell', r: sel.r, c: sel.c, v: '' });
    } else if (e.key.length === 1 && !e.ctrlKey && !e.metaKey && !e.altKey) {
      e.preventDefault();
      setDraft(e.key);
    }
  };
  const byColumn = (c: number) => {
    setSel({ r: rowAt(0), c });
    setSort(sort?.c !== c ? { c, down: false } : sort.down ? null : { c, down: true });
  };
  const input = (extra: string) => (
    <input
      autoFocus
      value={draft!}
      onChange={(e) => setDraft(e.target.value)}
      onBlur={() => draft !== null && save(draft)}
      onKeyDown={(e) => {
        e.stopPropagation();
        if (e.key === 'Enter') save(draft!, 1);
        else if (e.key === 'Tab') {
          e.preventDefault();
          save(draft!, 0, e.shiftKey ? -1 : 1);
        } else if (e.key === 'Escape') {
          e.preventDefault();
          setDraft(null);
          area.current?.focus();
        }
      }}
      data-owns-escape
      aria-label={tx(`Contenu de ${letter(sel.c)}${sel.r + 1}`, `Content of ${letter(sel.c)}${sel.r + 1}`)}
      data-testid="cell-input"
      className={extra}
    />
  );
  const tab = (on: boolean) => `${on ? btn.secondary : btn.ghost} !min-h-7 !py-0.5 !text-xs`;

  return (
    <div className={`${className} flex flex-col gap-2`} data-testid="preview-table" data-sheet={at}>
      <div className="flex flex-wrap items-center gap-1.5">
        <span className="relative">
          <Search className="w-3.5 h-3.5 absolute left-2 top-1/2 -translate-y-1/2 text-[var(--text-muted)]" aria-hidden="true" />
          <input
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            onKeyDown={(e) => e.stopPropagation()}
            placeholder={tx('Chercher…', 'Search…')}
            aria-label={tx('Chercher dans le tableau', 'Search the table')}
            className={`${small} !pl-7 w-40`}
            data-testid="sheet-search"
          />
        </span>
        <button
          onClick={() => (filter ? setFilter(null) : setFilter({ c: sel.c, keep: String(rows[sel.r]?.[sel.c] ?? '') }))}
          aria-pressed={Boolean(filter)}
          className={tab(Boolean(filter))}
          title={tx('Ne garder que les lignes comme la cellule choisie', 'Keep only the rows like the chosen cell')}
        >
          {filter ? <X className="w-3.5 h-3.5" aria-hidden="true" /> : <Filter className="w-3.5 h-3.5" aria-hidden="true" />} {tx('Filtrer', 'Filter')}
        </button>
        {filter && (
          <select
            value={filter.keep}
            onChange={(e) => setFilter({ ...filter, keep: e.target.value })}
            aria-label={tx('Valeur gardée', 'Value kept')}
            className={`${small} max-w-52`}
          >
            {[...new Set([filter.keep, ...rows.slice(head ? 1 : 0).map((r) => String(r[filter.c] ?? ''))])].slice(0, 500).map((v) => (
              <option key={v} value={v}>
                {v || tx('(vide)', '(empty)')}
              </option>
            ))}
          </select>
        )}
        <button onClick={() => setTool(tool === 'stats' ? '' : 'stats')} aria-pressed={tool === 'stats'} className={tab(tool === 'stats')}>
          <Sigma className="w-3.5 h-3.5" aria-hidden="true" /> {tx('Calculs', 'Figures')}
        </button>
        <button
          onClick={() => setTool(tool === 'chart' ? '' : 'chart')}
          aria-pressed={tool === 'chart'}
          className={tab(tool === 'chart')}
          data-testid="chart-tool"
        >
          <BarChart3 className="w-3.5 h-3.5" aria-hidden="true" /> {tx('Graphique', 'Chart')}
        </button>
        {onOp && (
          <span className="flex flex-wrap items-center gap-0.5 pl-1.5 border-l border-[var(--border-subtle)]" data-testid="sheet-tools">
            <button
              onClick={() => op({ op: 'addRow', at: Math.min(rows.length, sel.r + 1) })}
              className={tab(false)}
              title={tx('Ajouter une ligne sous la cellule choisie', 'Add a row below the chosen cell')}
            >
              <Rows3 className="w-3.5 h-3.5" aria-hidden="true" /> + {tx('Ligne', 'Row')}
            </button>
            <button
              onClick={() => op({ op: 'dropRow', at: sel.r })}
              disabled={sel.r >= rows.length}
              className={tab(false)}
              title={tx('Supprimer la ligne choisie', 'Delete the chosen row')}
            >
              − {tx('Ligne', 'Row')}
            </button>
            <button
              onClick={() => op({ op: 'addCol', at: sel.c + 1 })}
              className={tab(false)}
              title={tx('Ajouter une colonne à droite', 'Add a column on the right')}
            >
              <Columns3 className="w-3.5 h-3.5" aria-hidden="true" /> + {tx('Colonne', 'Column')}
            </button>
            <button
              onClick={() => op({ op: 'dropCol', at: sel.c })}
              disabled={sel.c >= width - 1}
              className={tab(false)}
              title={tx('Supprimer la colonne choisie', 'Delete the chosen column')}
            >
              − {tx('Colonne', 'Column')}
            </button>
          </span>
        )}
      </div>
      <div className="flex items-center gap-2 text-[13px]">
        <span className="shrink-0 min-w-12 px-2 py-1 text-center text-xs rounded-md bg-[var(--bg-surface)] tabular-nums" data-testid="cell-name">
          {letter(sel.c)}
          {sel.r + 1}
        </span>
        <span className="min-w-0 flex-1 truncate font-mono-code text-xs" data-testid="cell-content" title={String(written(s, sel.r, sel.c))}>
          {written(s, sel.r, sel.c)}
        </span>
      </div>
      {tool === 'stats' && (
        <div className="flex flex-wrap items-center gap-3">
          <span className="text-xs font-medium">{(head && String(rows[0]?.[sel.c] ?? '')) || tx(`Colonne ${letter(sel.c)}`, `Column ${letter(sel.c)}`)}</span>
          <Stats sheet={s} col={sel.c} lines={lines.filter((r) => !(head && r === 0) && !/^(sous[- ]?)?total/i.test(String(rows[r]?.[0] ?? '')))} />
        </div>
      )}
      {tool === 'chart' && (
        <div className="max-h-[45%] overflow-auto pb-1">
          <ChartMaker key={at} sheet={s} lines={lines} head={head} at={sel.c} onInsert={onOp && !single ? (o) => op(o) : undefined} />
        </div>
      )}
      <div
        ref={area}
        tabIndex={0}
        role="grid"
        aria-rowcount={rows.length}
        aria-colcount={width}
        aria-label={s.name || tx('Tableau', 'Table')}
        onScroll={(e) => setTop(e.currentTarget.scrollTop)}
        onKeyDown={keys}
        className="min-h-24 flex-1 overflow-auto rounded-md border border-[var(--border-subtle)] text-[13px] focus-visible:outline-2 focus-visible:outline-[var(--focus)]"
      >
        <table className="border-collapse table-fixed" style={{ width: widths.reduce((a, b) => a + b, NUMBER_COL) }}>
          <colgroup>
            <col style={{ width: NUMBER_COL }} />
            {widths.map((w, i) => (
              <col key={i} style={{ width: w }} />
            ))}
          </colgroup>
          <thead>
            <tr style={{ height: HEAD }}>
              <th className="sticky top-0 left-0 z-20 bg-[var(--bg-surface)]" />
              {widths.map((_, c) => (
                <th
                  key={c}
                  scope="col"
                  aria-sort={sort?.c === c ? (sort.down ? 'descending' : 'ascending') : undefined}
                  className="sticky top-0 z-10 p-0 bg-[var(--bg-surface)]"
                >
                  <button
                    onClick={() => byColumn(c)}
                    title={tx('Trier l’affichage par cette colonne', 'Sort the view by this column')}
                    className={`w-full h-7 flex items-center justify-center gap-1 text-xs font-normal hover:bg-[var(--bg-surface-hover)] ${c === sel.c ? 'text-[var(--text-primary)]' : 'text-[var(--text-secondary)]'}`}
                  >
                    {letter(c)}
                    {sort?.c === c && (sort.down ? <ArrowDown className="w-3 h-3" aria-hidden="true" /> : <ArrowUp className="w-3 h-3" aria-hidden="true" />)}
                  </button>
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {from > 0 && <tr style={{ height: from * LINE }} aria-hidden="true" />}
            {seen.map((k) => {
              const r = rowAt(k);
              return (
                <tr key={k} style={{ height: LINE }} aria-rowindex={r + 1}>
                  <th scope="row" className="sticky left-0 z-10 px-2 text-xs font-normal text-right text-[var(--text-secondary)] bg-[var(--bg-surface)]">
                    {r + 1}
                  </th>
                  {widths.map((_, c) => {
                    const v = rows[r]?.[c];
                    const on = r === sel.r && c === sel.c;
                    return (
                      <td
                        key={c}
                        role="gridcell"
                        aria-selected={on}
                        onMouseDown={() => setSel({ r, c })}
                        onDoubleClick={() => onOp && setDraft(String(written(s, r, c)))}
                        title={String(v ?? '').length > 40 ? String(v) : undefined}
                        className={`relative px-2 border border-[var(--border-subtle)] whitespace-nowrap overflow-hidden text-ellipsis ${typeof v === 'number' ? 'text-right tabular-nums' : ''} ${head && r === 0 ? 'font-medium' : ''} ${on ? 'outline-2 -outline-offset-2 outline-[var(--focus)]' : ''}`}
                      >
                        {on && draft !== null
                          ? input('absolute inset-0 px-2 bg-[var(--bg-main)] text-[var(--text-primary)] outline-none')
                          : (s.shown?.[`${r},${c}`] ?? show(v))}
                      </td>
                    );
                  })}
                </tr>
              );
            })}
            {from + seen.length < total && <tr style={{ height: (total - from - seen.length) * LINE }} aria-hidden="true" />}
          </tbody>
        </table>
      </div>
      {Boolean(s.charts?.length) && tool !== 'chart' && (
        <div className="flex gap-6 max-h-[40%] overflow-auto" data-testid="sheet-charts">
          {s.charts!.map((c, i) => (
            <div key={i} className="min-w-72 flex-1 max-w-xl">
              <Chart chart={c} />
            </div>
          ))}
        </div>
      )}
      <div className="flex flex-wrap items-center gap-1 text-xs text-[var(--text-secondary)]">
        {(data.sheets.length > 1 || (onOp && !single)) &&
          data.sheets.map((x, i) =>
            i === at && tool === 'rename' ? (
              <input
                key={i}
                autoFocus
                defaultValue={x.name}
                data-owns-escape
                aria-label={tx('Nom de la feuille', 'Name of the sheet')}
                onKeyDown={(e) => {
                  e.stopPropagation();
                  if (e.key === 'Enter') e.currentTarget.blur();
                  if (e.key === 'Escape') setTool('');
                }}
                onBlur={(e) => {
                  const name = e.target.value.trim();
                  if (tool === 'rename' && name && name !== x.name) op({ op: 'renameSheet', name });
                  setTool('');
                }}
                className={small}
              />
            ) : (
              <button
                key={i}
                onClick={() => choose(i)}
                onDoubleClick={() => onOp && setTool('rename')}
                aria-pressed={i === at}
                className={tab(i === at)}
                title={onOp ? tx('Double-clic : renommer', 'Double-click: rename') : undefined}
              >
                {x.name}
              </button>
            )
          )}
        {onOp && !single && (
          <>
            <button
              onClick={() => onOp({ op: 'addSheet', name: tx(`Feuille ${data.sheets.length + 1}`, `Sheet ${data.sheets.length + 1}`) })}
              className={tab(false)}
              data-testid="add-sheet"
            >
              <Plus className="w-3.5 h-3.5" aria-hidden="true" /> {tx('Feuille', 'Sheet')}
            </button>
            {data.sheets.length > 1 && (
              <button
                onClick={() => {
                  onOp({ op: 'dropSheet', sheet: at });
                  choose(Math.max(0, at - 1));
                }}
                className={tab(false)}
                aria-label={tx(`Supprimer la feuille ${s.name}`, `Delete the sheet ${s.name}`)}
              >
                <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
              </button>
            )}
          </>
        )}
        <span className="px-1">
          {[
            tx(`${rows.length} lignes, ${width - (onOp ? 1 : 0)} colonnes`, `${rows.length} rows, ${width - (onOp ? 1 : 0)} columns`),
            (filter || query) && tx(`${lines.length - (head ? 1 : 0)} affichées`, `${lines.length - (head ? 1 : 0)} shown`),
            s.formulas > 0 && tx(`${s.formulas} formules`, `${s.formulas} formulas`),
            s.cut && tx('la suite est dans le fichier', 'the rest is in the file'),
            data.macros && tx('contient des macros, jamais exécutées ici', 'holds macros, never run here'),
          ]
            .filter(Boolean)
            .join(' · ')}
        </span>
      </div>
    </div>
  );
};

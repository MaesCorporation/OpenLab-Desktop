// A table of facts for a dashboard or a data set: worked out by a program, found in the user's own documents, or taken from the
// sources one line at a time, each figure looked for in the source that is said to hold it.
import { sheetsOf } from '../../files/write.mjs';
import { tr } from '../../i18n.mjs';
import { numbersIn } from '../../projects/studies.mjs';
import { statusName } from '../facts.mjs';
import { figuresIn } from '../text.mjs';
import { citesOf, say } from './json.mjs';

const alone = (v) => /^[^\p{L}\d]*[-−]?\d[\d\s\u00a0\u202f.,]*\s*(?:%|€|\$|£)?$/u.test(String(v).trim());
/** A cell as a number when it is one, else its words. */
export const valueOf = (v) => (typeof v === 'number' ? v : alone(v) && numbersIn(v).length === 1 ? numbersIn(v)[0] : String(v ?? '').trim());

/** The largest table of a document, when it really is one: the same number of cells everywhere, and figures in it. */
export function tableOfText(content) {
  let best = null;
  try {
    for (const { rows } of sheetsOf(content)) {
      const [head, ...body] = rows.map((r) => r.map((c) => String(c ?? '').trim()));
      if (!head || head.length < 2 || head.length > 30 || body.length < 3 || head.some((h) => !h || alone(h))) continue;
      const right = body.filter((r) => r.length === head.length);
      if (right.length < body.length * 0.9 || !right.some((r) => r.slice(1).some(alone))) continue;
      if (!best || right.length > best.rows.length) best = { columns: head, rows: right.map((r) => r.map(valueOf)) };
    }
  } catch {
    // not a table
  }
  return best && { ...best, rows: best.rows.slice(0, 2000) };
}

/** The facts as a table, one line each. */
export const factTable = (known) => ({
  columns: [tr('Fait', 'Fact'), tr('Valeur', 'Value'), tr('Unité', 'Unit'), 'Date', tr('État', 'State'), 'Source'],
  rows: known.map((f) => [f.label, f.value, f.unit, f.date, statusName(f.status), f.sources.map((n) => `S${n}`).join(' ')]),
  from: 'facts',
});

/**
 * @returns {Promise<{columns:string[], rows:(string|number)[][], from:'program'|'facts'|'document'|'sources', name?:string, sources?:number[][], checked?:boolean[]} | null>}
 */
export async function askTable(ctx, what) {
  const { figures } = ctx.study.report;
  if (figures && !figures.copied && figures.status !== 'differs') return { columns: figures.columns, rows: figures.rows, from: 'program' };
  const own = ctx
    .sources()
    .filter((x) => x.kind === 'document' && x.found_by === 'user')
    .map((x) => ({ x, t: tableOfText(x.content) }))
    .filter(({ t }) => t)
    .sort((a, b) => b.t.rows.length - a.t.rows.length)[0];
  if (own) return { ...own.t, from: 'document', name: own.x.title, n: own.x.n };
  // From the facts of a study, they are the table: no model copies them.
  const known = ctx.facts().filter((f) => f.value !== null);
  if (known.length) return factTable(known);
  const sources = ctx.sources();
  const last = sources.at(-1)?.n || 0;
  if (!last) return null;
  return ctx.json(
    tr(
      `${what}\nDonne les colonnes (2 à 7, l’unité dans le titre), puis une ligne par cas trouvé dans les sources, 3 à 25 lignes. La première colonne nomme le cas. Les chiffres seuls, sans unité, tels que la source les donne. Une valeur qu’aucune source ne donne reste "". Ne calcule rien, n’estime rien.\nRéponds seulement en JSON : {"columns":["…","…"],"rows":[{"cells":["…",12],"source":"S1"}]}`,
      `${what}\nGive the columns (2 to 7, the unit in the title), then one line for each case found in the sources, 3 to 25 lines. The first column names the case. Figures alone, without a unit, as the source gives them. A value that no source gives stays "". Work out nothing, estimate nothing.\nAnswer only in JSON: {"columns":["…","…"],"rows":[{"cells":["…",12],"source":"S1"}]}`
    ),
    (v) => {
      const columns = (Array.isArray(v?.columns) ? v.columns : [])
        .map((c) => say(c, 60))
        .filter(Boolean)
        .slice(0, 7);
      const rows = (Array.isArray(v?.rows) ? v.rows : [])
        .map((r) => ({ cells: Array.isArray(r) ? r : r?.cells, cites: citesOf(r?.source, last) }))
        .filter((r) => Array.isArray(r.cells) && r.cells.length >= columns.length && say(r.cells[0]))
        .slice(0, 25);
      if (columns.length < 2 || rows.length < 2) return null;
      return {
        columns,
        rows: rows.map((r) => r.cells.slice(0, columns.length).map((c) => valueOf(typeof c === 'number' ? c : say(c, 120)))),
        from: 'sources',
        sources: rows.map((r) => r.cites),
        // The code has the last word: every figure of the line is in one of its sources.
        checked: rows.map((r) => {
          const read = sources.filter((s) => r.cites.includes(s.n));
          return (
            read.length > 0 &&
            figuresIn(
              r.cells.slice(1).flatMap((c) => numbersIn(String(c))),
              read
            ) === true
          );
        }),
      };
    },
    { maxTokens: 4000 }
  );
}

/** With its source and its check beside each line, for a file. */
export function withProofs(t) {
  if (t.from !== 'sources') return { columns: t.columns, rows: t.rows };
  return {
    columns: [...t.columns, 'Source', tr('Contrôle', 'Check')],
    rows: t.rows.map((r, i) => [...r, t.sources[i].map((n) => `S${n}`).join(' '), t.checked[i] ? tr('retrouvé', 'found') : tr('non vérifié', 'not verified')]),
  };
}
const cell = (v) =>
  String(v ?? '')
    .replace(/\|/g, '/')
    .replace(/\s*\n\s*/g, ' ');
export const markdownTable = ({ columns, rows }) => [columns, columns.map(() => '---'), ...rows].map((r) => `| ${r.map(cell).join(' | ')} |`).join('\n');
export const originOf = (t) =>
  t.from === 'program'
    ? tr('Chiffres calculés par un programme, dans la boîte fermée.', 'Figures worked out by a program, in the closed box.')
    : t.from === 'facts'
      ? tr('Faits de l’étude, tels que son rapport les a vérifiés.', 'Facts of the study, as its report checked them.')
      : t.from === 'document'
        ? tr(`Données de votre document « ${t.name} » [S${t.n}].`, `Data of your document “${t.name}” [S${t.n}].`)
        : tr(
            `Données relevées dans les sources : ${t.checked.filter(Boolean).length} ligne(s) sur ${t.rows.length} retrouvée(s) par OpenLab, les autres sont marquées « non vérifié ».`,
            `Data taken from the sources: ${t.checked.filter(Boolean).length} line(s) out of ${t.rows.length} found by OpenLab, the others are marked “not verified”.`
          );

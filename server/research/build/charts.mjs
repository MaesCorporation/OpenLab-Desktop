// Charts worked out by the code from the tables of a report, as bars of plain characters: the same on the screen, in Word and in PDF.
import { numbersIn } from '../../projects/studies.mjs';
import { tr } from '../../i18n.mjs';

const WIDE = 24;
const cells = (l) =>
  l
    .trim()
    .slice(1, -1)
    .split('|')
    .map((c) => c.trim());
const isRow = (l) => /^\s*\|.*\|\s*$/.test(l);
const bare = (c) => c.replace(/\[\s*S?\d+[^\]]*\]/g, '').trim();

/** @param {[string, number][]} rows */
export function bars(rows, title) {
  const most = Math.max(...rows.map(([, n]) => n));
  if (rows.length < 3 || rows.length > 20 || !(most > 0) || rows.some(([, n]) => n < 0)) return '';
  const said = (n) => n.toLocaleString(tr('fr-FR', 'en-US'), { maximumFractionDigits: 2 }).replace(/\s/g, ' ');
  return `**${title}**\n\n| | | |\n| --- | --- | --- |\n${rows.map(([name, n]) => `| ${name.replace(/\|/g, '/')} | ${'█'.repeat(Math.max(n ? 1 : 0, Math.round((n / most) * WIDE)))} | ${said(n)} |`).join('\n')}`;
}

/** The first column of figures of a table; a line “Total” would crush the others. */
function chartOf(rows, title) {
  const [head, ...body] = rows;
  const lines = body.filter((r) => !/^\**\s*(?:total|somme|sum)/i.test(r[0] || ''));
  for (let c = 1; c < head.length; c++) {
    // One figure in each cell: “500 to 5 000” has no single bar.
    const values = lines.map((r) => {
      const cell = bare(String(r[c] ?? ''));
      const all = /^[^\p{L}]*\d[^\p{L}]*(?:€|\$|%|\p{L}{0,8})?$/u.test(cell) ? numbersIn(cell) : [];
      return all.length === 1 ? all[0] : NaN;
    });
    if (values.length >= 3 && values.every(Number.isFinite))
      return bars(
        lines.map((r, i) => [bare(String(r[0])), values[i]]),
        `${title}${tr(' :', ':')} ${bare(head[c]) || bare(head[0])}`
      );
  }
  return '';
}

/** @param {{title:string, body:string}[]} parts  @param {{columns:string[], rows:any[][]}} [figures] worked out by a program */
export function chartsIn(parts, figures) {
  const out = figures
    ? [
        chartOf(
          [figures.columns, ...figures.rows].map((r) => r.map(String)),
          tr('Chiffres calculés', 'Worked out figures')
        ),
      ]
    : [];
  for (const p of parts) {
    const lines = String(p.body || '').split('\n');
    for (let i = 0; i < lines.length; i++) {
      if (!isRow(lines[i])) continue;
      const rows = [];
      while (i < lines.length && isRow(lines[i])) rows.push(lines[i++]);
      // A table whose figures were not found in the sources is marked just under it: nothing is drawn from it.
      const after = lines.slice(i, i + 2).join(' ');
      if (!/non vérifié|not verified/.test(after)) out.push(chartOf(rows.filter((_r, k) => k !== 1).map(cells), p.title));
    }
  }
  return out.filter(Boolean).slice(0, 8).join('\n\n');
}

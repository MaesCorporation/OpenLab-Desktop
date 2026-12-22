// What changed between two versions of a table: the line and the column by their names, before, after, and by how much.
import React from 'react';
import type { TableChange, TableChanges } from '../../types';
import { tx } from '../../i18n';
import { numberOf, show } from './SheetView';

/** "+370", "-12,5"; nothing when it is not two numbers. */
const gap = (c: TableChange) => {
  const d = numberOf(c.after) - numberOf(c.before);
  if (Number.isNaN(d) || /%/.test(`${c.before}${c.after}`)) return '';
  const said = Math.abs(d).toLocaleString(tx('fr-FR', 'en-US'), { maximumFractionDigits: 4 });
  return `${d > 0 ? '+' : '−'}${said}`;
};
const count = (n: number, one: string, many: string) => (n ? `${n} ${n > 1 ? many : one}` : '');

const summary = (all: TableChange[]) => {
  const of = (k: string) => all.filter((c) => c.kind === k);
  const cells = of('cell');
  const computed = cells.filter((c) => c.computed).length;
  return [
    count(cells.length - computed, tx('case modifiée', 'cell changed'), tx('cases modifiées', 'cells changed')),
    count(computed, tx('résultat recalculé', 'result worked out again'), tx('résultats recalculés', 'results worked out again')),
    count(of('row+').length, tx('ligne ajoutée', 'line added'), tx('lignes ajoutées', 'lines added')),
    count(of('row-').length, tx('ligne retirée', 'line removed'), tx('lignes retirées', 'lines removed')),
    count(of('column+').length, tx('colonne ajoutée', 'column added'), tx('colonnes ajoutées', 'columns added')),
    count(of('column-').length, tx('colonne retirée', 'column removed'), tx('colonnes retirées', 'columns removed')),
    count(of('sheet+').length, tx('feuille ajoutée', 'sheet added'), tx('feuilles ajoutées', 'sheets added')),
    count(of('sheet-').length, tx('feuille retirée', 'sheet removed'), tx('feuilles retirées', 'sheets removed')),
  ]
    .filter(Boolean)
    .join(', ');
};

const whole = (c: TableChange) => {
  const added = c.kind.endsWith('+');
  const what = c.kind.startsWith('row')
    ? added
      ? tx(`Ligne ${c.where} ajoutée`, `Line ${c.where} added`)
      : tx(`Ligne ${c.where} retirée`, `Line ${c.where} removed`)
    : c.kind.startsWith('column')
      ? added
        ? tx(`Colonne ${c.where} ajoutée`, `Column ${c.where} added`)
        : tx(`Colonne ${c.where} retirée`, `Column ${c.where} removed`)
      : added
        ? tx('Feuille ajoutée', 'Sheet added')
        : tx('Feuille retirée', 'Sheet removed');
  const held = c.kind.startsWith('row') ? c.values?.map(show).join(' · ') || tx('vide', 'empty') : c.kind.startsWith('column') ? c.column : c.sheet;
  return { added, what, held };
};

export const Compared: React.FC<{ table: TableChanges }> = ({ table: { changes, more, cut } }) => {
  const sheets = [...new Set(changes.map((c) => c.sheet))];
  const said = (v: TableChange['before']) => (v === '' || v === undefined ? tx('vide', 'empty') : show(v));
  return (
    <div className="space-y-2 text-[13px]" data-testid="table-changes">
      <p className="font-medium text-[var(--text-primary)]">{summary(changes)}</p>
      {sheets.map((sheet) => (
        <table key={sheet} className="w-full border-collapse">
          {sheet && <caption className="pb-1 text-left text-xs text-[var(--text-secondary)]">{tx(`Feuille « ${sheet} »`, `Sheet “${sheet}”`)}</caption>}
          <thead>
            <tr className="text-left text-xs text-[var(--text-secondary)]">
              <th className="py-1 pr-2 font-medium">{tx('Où', 'Where')}</th>
              <th className="py-1 px-2 font-medium text-right">{tx('Avant', 'Before')}</th>
              <th className="py-1 pl-2 font-medium text-right">{tx('Après', 'After')}</th>
            </tr>
          </thead>
          <tbody>
            {changes
              .filter((c) => c.sheet === sheet)
              .map((c, k) => {
                if (c.kind !== 'cell') {
                  const { added, what, held } = whole(c);
                  return (
                    <tr key={k} className="border-t border-[var(--border-subtle)] align-top">
                      <td colSpan={3} className="py-1.5 break-words">
                        <span className={`block font-medium ${added ? 'text-[var(--success)]' : 'text-[var(--danger)]'}`}>{what}</span>
                        <span className="text-[var(--text-primary)]">{held}</span>
                      </td>
                    </tr>
                  );
                }
                return (
                  <tr key={k} className="border-t border-[var(--border-subtle)] align-top">
                    <th scope="row" className="py-1.5 pr-2 text-left font-normal break-words">
                      <span className="block font-medium text-[var(--text-primary)]">{c.row || c.column || c.where}</span>
                      <span className="block text-xs text-[var(--text-secondary)]">
                        {[c.row && c.column, (c.row || c.column) && c.where].filter(Boolean).join(' · ')}
                      </span>
                    </th>
                    <td className="py-1.5 px-2 text-right break-words text-[var(--danger)]">
                      <del>{said(c.before)}</del>
                    </td>
                    <td className="py-1.5 pl-2 text-right break-words">
                      <ins className="block font-medium no-underline text-[var(--success)]">{said(c.after)}</ins>
                      {(gap(c) || c.computed) && (
                        <span className="block text-xs text-[var(--text-secondary)]">
                          {[gap(c), c.computed && tx('recalculé', 'worked out')].filter(Boolean).join(' · ')}
                        </span>
                      )}
                    </td>
                  </tr>
                );
              })}
          </tbody>
        </table>
      ))}
      {more > 0 && <p className="text-xs text-[var(--text-secondary)]">{tx(`Et ${more} autres changements.`, `And ${more} more changes.`)}</p>}
      {cut && (
        <p className="text-xs text-[var(--text-secondary)]">
          {tx('Le tableau est très grand : seul son début est comparé.', 'The table is very large: only its beginning is compared.')}
        </p>
      )}
    </div>
  );
};

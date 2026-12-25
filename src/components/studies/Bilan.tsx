// One page, the same at the end of every piece of work: done, missing, not proved, cost. Written by the code.
import React from 'react';
import { Download } from 'lucide-react';
import type { ResearchStudy } from '../../types';
import { tx } from '../../i18n';
import { btn, panel } from '../ui';
import { duration, stepName } from './shared';

const short = (n: number) => (n >= 1000 ? `${Math.round(n / 1000)} k` : String(n || 0));

/** Who read and wrote how much, for which step: closed until someone looks for it. */
export const Spending: React.FC<{ rows: ResearchStudy['spending'] }> = ({ rows }) =>
  rows?.length ? (
    <details data-testid="study-cost">
      <summary className="min-h-6 leading-6 cursor-pointer w-fit text-[13px] text-[var(--text-primary)]">
        {tx('Coût', 'Cost')}{' '}
        <span className="text-xs text-[var(--text-secondary)]">
          {short(rows.reduce((n, x) => n + x.read + x.wrote, 0))} tokens, {rows.reduce((n, x) => n + x.calls, 0)} {tx('appels', 'calls')}
        </span>
      </summary>
      <div className="overflow-x-auto pt-2">
        <table className="w-full text-left text-xs text-[var(--text-primary)] tabular-nums">
          <thead className="text-[var(--text-secondary)]">
            <tr>
              {[
                tx('Qui', 'Who'),
                tx('Étape', 'Step'),
                tx('Modèle', 'Model'),
                tx('Appels', 'Calls'),
                tx('Lus', 'Read'),
                tx('dont cache', 'from cache'),
                tx('Écrits', 'Written'),
                tx('Réflexion', 'Thinking'),
                tx('Durée', 'Time'),
              ].map((h) => (
                <th key={h} scope="col" className="py-1 pr-3 font-medium">
                  {h}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {rows.map((x) => (
              <tr key={`${x.who}${x.step}${x.model}`} className="border-t border-[var(--border-subtle)]">
                <td className="py-1 pr-3">{x.who}</td>
                <td className="py-1 pr-3">{stepName(x.step)}</td>
                <td className="py-1 pr-3">{x.model}</td>
                <td className="py-1 pr-3">{x.calls}</td>
                <td className="py-1 pr-3">
                  {x.estimated ? '≈ ' : ''}
                  {short(x.read)}
                </td>
                <td className="py-1 pr-3">{short(x.cached)}</td>
                <td className="py-1 pr-3">{short(x.wrote)}</td>
                <td className="py-1 pr-3">{short(x.thought)}</td>
                <td className="py-1">{duration(x.ms)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </details>
  ) : null;

export const Bilan: React.FC<{ study: ResearchStudy }> = ({ study }) => {
  const b = study.bilan;
  if (!b) return null;
  const save = () => {
    const url = URL.createObjectURL(new Blob([b.text], { type: 'text/markdown' }));
    const a = Object.assign(document.createElement('a'), { href: url, download: `bilan-${study.id.slice(0, 8)}.md` });
    a.click();
    URL.revokeObjectURL(url);
  };
  const part = (title: string, list: string[], none: string) => (
    <section className="space-y-1">
      <h3 className="text-[13px] font-semibold text-[var(--text-primary)]">{title}</h3>
      {list.length ? (
        <ul className="list-disc pl-5 space-y-0.5 text-[13px] text-[var(--text-primary)] break-words">
          {list.map((x) => (
            <li key={x}>{x}</li>
          ))}
        </ul>
      ) : (
        <p className="text-[13px] text-[var(--text-secondary)]">{none}</p>
      )}
    </section>
  );
  return (
    <section className={`${panel} p-4 space-y-3`} data-testid="study-bilan" aria-label={tx('Bilan', 'Summary')}>
      <header className="flex items-center justify-between gap-2">
        <h2 className="text-sm font-semibold text-[var(--text-primary)]">{tx('Bilan', 'Summary')}</h2>
        <button type="button" onClick={save} className={btn.ghost} data-testid="bilan-save">
          <Download className="w-4 h-4" aria-hidden="true" /> {tx('Enregistrer', 'Save')}
        </button>
      </header>
      <div className="grid gap-4 md:grid-cols-2">
        {part(tx('Ce qui est fait', 'What is done'), b.done, tx('Rien.', 'Nothing.'))}
        {part(tx('Ce qui manque', 'What is missing'), b.missing, tx('Rien.', 'Nothing.'))}
        {part(tx('Ce qui n’est pas prouvé', 'What is not proved'), b.unproved, tx('Rien.', 'Nothing.'))}
        {part(tx('Ce que ça a coûté', 'What it cost'), b.cost, tx('Non mesuré.', 'Not measured.'))}
      </div>
      <Spending rows={study.spending} />
    </section>
  );
};

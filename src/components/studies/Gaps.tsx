// A real case that does not go as it must: said plainly, with two answers. Nothing is corrected without a click.
import React from 'react';
import { Check, Wrench } from 'lucide-react';
import { tx } from '../../i18n';
import { btn } from '../ui';

export interface Gap {
  said: string;
  refused: boolean;
  why?: string;
}

export const Gaps: React.FC<{ gaps: Gap[]; busy: boolean; onMend: (said: string) => void; onMeant: (said: string) => void }> = ({
  gaps,
  busy,
  onMend,
  onMeant,
}) =>
  gaps.length > 0 && (
    <section className="space-y-2" data-testid="app-gaps" aria-label={tx('À regarder', 'To look at')}>
      <h3 className="text-[13px] font-semibold text-[var(--text-primary)]">
        {gaps.length > 1 ? tx(`${gaps.length} choses à regarder`, `${gaps.length} things to look at`) : tx('Une chose à regarder', 'One thing to look at')}
      </h3>
      <ul className="space-y-2">
        {gaps.map((g) => (
          <li key={g.said} className="space-y-2 rounded-[var(--radius-control)] border border-[var(--border-subtle)] p-3 text-[13px]" data-gap={g.said}>
            <p className="text-[var(--text-primary)] break-words">
              {g.refused
                ? tx('L’application devrait refuser :', 'The application should refuse:')
                : tx('L’application devrait accepter :', 'The application should accept:')}{' '}
              <strong className="font-medium">{g.said}</strong>
            </p>
            {g.why && <p className="text-xs text-[var(--text-secondary)] break-words">{g.why}</p>}
            <div className="flex flex-wrap gap-2">
              <button type="button" disabled={busy} onClick={() => onMend(g.said)} className={btn.secondary} data-do="mend">
                <Wrench className="w-4 h-4" aria-hidden="true" /> {tx('Corriger', 'Correct')}
              </button>
              <button type="button" disabled={busy} onClick={() => onMeant(g.said)} className={btn.ghost} data-do="meant">
                <Check className="w-4 h-4" aria-hidden="true" /> {tx('C’est voulu', 'It is meant')}
              </button>
            </div>
          </li>
        ))}
      </ul>
    </section>
  );

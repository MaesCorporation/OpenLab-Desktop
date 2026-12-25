// Who does the work, in one line that is always there: automatic, or the models that were chosen. “Change” opens one choice for
// each part of the work.
import React, { useId, useState } from 'react';
import type { AIModel } from '../../types';
import { tx } from '../../i18n';
import { ModelPicker } from '../ModelPicker';
import { btn, panel } from '../ui';

export interface Part {
  id: string;
  name: string;
  does: string;
  value: string;
  onChange: (id: string) => void;
}

export const WhoWorks: React.FC<{ parts: Part[]; models: AIModel[]; auto: string }> = ({ parts, models, auto }) => {
  const [open, setOpen] = useState(false);
  const id = useId();
  const nameOf = (v: string) => models.find((m) => m.fullId === v)?.name || v.split(':').slice(1).join(':');
  const chosen = parts.filter((p) => p.value);
  return (
    <section className={open ? `${panel} p-4 space-y-3` : ''} data-testid="who-works">
      <p className="flex flex-wrap items-center gap-x-1.5 text-[13px] text-[var(--text-primary)]">
        <span className="text-[var(--text-secondary)]">{tx('Qui fait le travail :', 'Who does the work:')}</span>
        <span className="font-medium" data-testid="who-works-line">
          {chosen.length ? chosen.map((p) => `${p.name.toLowerCase()} ${nameOf(p.value)}`).join(', ') : tx('automatique', 'automatic')}
        </span>
        <span aria-hidden="true">·</span>
        <button
          type="button"
          aria-expanded={open}
          aria-controls={id}
          onClick={() => setOpen(!open)}
          className="min-h-6 underline underline-offset-2 hover:text-[var(--accent)]"
          data-testid="who-works-change"
        >
          {open ? tx('Fermer', 'Close') : tx('Changer', 'Change')}
        </button>
      </p>
      {open && (
        <div id={id} className="space-y-3">
          <p className="text-xs text-[var(--text-secondary)]">
            {auto
              ? tx(`Automatique : ${nameOf(auto)} fait tout.`, `Automatic: ${nameOf(auto)} does everything.`)
              : tx('Automatique : le même modèle fait tout.', 'Automatic: the same model does everything.')}
          </p>
          <ul className="divide-y divide-[var(--border-subtle)]">
            {parts.map((p) => (
              <li key={p.id} className="grid items-center gap-x-6 gap-y-2 py-3 first:pt-0 last:pb-0 sm:grid-cols-[14rem_1fr]">
                <span>
                  <span className="block text-[13px] font-medium text-[var(--text-primary)]">{p.name}</span>
                  <span className="block text-xs text-[var(--text-secondary)]">{p.does}</span>
                </span>
                <span className="flex items-center gap-2">
                  <span className="min-w-0 flex-1">
                    <ModelPicker
                      bare
                      testId={p.id}
                      label={p.name}
                      models={models}
                      value={p.value}
                      onChange={p.onChange}
                      empty={{ label: tx('Automatique', 'Automatic') }}
                    />
                  </span>
                  {p.value && (
                    <button
                      type="button"
                      onClick={() => p.onChange('')}
                      className={btn.ghost}
                      aria-label={tx(`${p.name} : revenir à automatique`, `${p.name}: back to automatic`)}
                    >
                      {tx('Automatique', 'Automatic')}
                    </button>
                  )}
                </span>
              </li>
            ))}
          </ul>
        </div>
      )}
    </section>
  );
};

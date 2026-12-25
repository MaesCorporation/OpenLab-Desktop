// A project, step by step: what is made, what comes next, and one button to go on.
import React from 'react';
import { ArrowRight, Check, CircleDashed, Loader2, TriangleAlert } from 'lucide-react';
import type { ResearchStudy } from '../../types';
import { tx } from '../../i18n';
import { btn, panel } from '../ui';

const STATE = () => ({
  waiting: tx('à venir', 'to come'),
  running: tx('en cours', 'in progress'),
  sheet: tx('fiche à valider', 'sheet to agree to'),
  done: tx('fait', 'done'),
  part: tx('fait en partie', 'partly done'),
  failed: tx('pas abouti', 'did not work'),
});

export const Path: React.FC<{ study: ResearchStudy; busy: boolean; onNext: (recipe: string) => void; onOpen: (id: string) => void }> = ({
  study,
  busy,
  onNext,
  onOpen,
}) => {
  const p = study.path;
  if (!p) return null;
  const next = p.steps.find((x) => x.recipe === p.next);
  return (
    <section className={`${panel} p-4 space-y-3`} data-testid="study-path" aria-label={tx('Le Projet', 'The Project')}>
      <p className="text-[13px] text-[var(--text-secondary)] break-words">{p.need}</p>
      <ol className="flex flex-wrap gap-2">
        {p.steps.map((x, i) => {
          const Icon = x.state === 'done' ? Check : x.state === 'running' ? Loader2 : x.state === 'waiting' ? CircleDashed : TriangleAlert;
          return (
            <li key={x.recipe} className="flex-1 basis-44">
              <button
                type="button"
                disabled={!x.id || x.id === study.id}
                aria-current={x.id === study.id ? 'step' : undefined}
                onClick={() => onOpen(x.id)}
                className={`w-full h-full text-left rounded-[var(--radius-control)] border p-3 ${x.id === study.id ? 'border-[var(--text-primary)]' : 'border-[var(--border-subtle)] enabled:hover:border-[var(--border-strong)]'}`}
                data-step={x.recipe}
                data-state={x.state}
              >
                <span className="flex items-center gap-2 text-[13px] font-semibold text-[var(--text-primary)]">
                  <Icon className={`w-4 h-4 shrink-0 ${x.state === 'running' ? 'animate-spin' : ''}`} aria-hidden="true" /> {i + 1}. {x.name}
                </span>
                <span className="block text-xs text-[var(--text-secondary)]">{STATE()[x.state]}</span>
                {x.due && (
                  <span className="block text-xs text-[var(--warning)]">{tx('À mettre à jour : un chiffre a changé', 'To be updated: a figure changed')}</span>
                )}
              </button>
            </li>
          );
        })}
      </ol>
      {next && (
        <div className="flex flex-wrap items-center justify-between gap-3">
          <p className="text-xs text-[var(--text-secondary)]">
            {tx(
              'Relisez ce qui est fait. La suite part des faits vérifiés, et ne commence qu’à votre clic.',
              'Read what is done. What follows starts from the checked facts, and only on your click.'
            )}
          </p>
          <button type="button" disabled={busy} onClick={() => onNext(next.recipe)} className={btn.primary} data-testid="path-next">
            {tx('Étape suivante', 'Next step')}
            {tx(' : ', ': ')}
            {next.name} <ArrowRight className="w-4 h-4" aria-hidden="true" />
          </button>
        </div>
      )}
      {!p.next && p.steps.every((x) => ['done', 'part'].includes(x.state)) && (
        <p className="text-[13px] text-[var(--text-primary)]">{tx('Toutes les étapes sont faites.', 'Every step is done.')}</p>
      )}
    </section>
  );
};

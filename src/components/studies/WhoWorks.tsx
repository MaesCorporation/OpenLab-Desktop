// Who does the work: one line on the launch screen, and a panel beside it with a card for each member. Everything already has a
// good value. Who could help more is suggested there, with the reason: nobody joins without a click.
import React, { useEffect, useRef } from 'react';
import { X } from 'lucide-react';
import type { AgentLack, AIModel, ResearchDraftMember, ResearchProposal } from '../../types';
import { tx } from '../../i18n';
import { ModelPicker } from '../ModelPicker';
import { btn } from '../ui';

export interface Worker {
  id: string;
  name: string;
  does: string;
  model: string;
  onModel: (id: string) => void;
  /** Only who was added by the person can leave. */
  onRemove?: () => void;
  /** Who writes and who codes: an agent of the user can take the place. */
  onAgent?: () => void;
  /** The agent that took it: what it does, and the way back. */
  place?: string;
  onBack?: () => void;
  /** What this agent will not have here, and what is worth knowing of its model. */
  lacks?: AgentLack['items'];
}

export const WhoLine: React.FC<{ workers: Worker[]; models: AIModel[]; open: boolean; onOpen: (open: boolean) => void }> = ({
  workers,
  models,
  open,
  onOpen,
}) => {
  const chosen = workers.filter((w) => w.model || w.place);
  const lacking = workers.filter((w) => w.lacks?.length);
  const nameOf = (v: string) => models.find((m) => m.fullId === v)?.name || v.split(':').slice(1).join(':');
  return (
    <p className="flex flex-wrap items-center gap-x-1.5 text-[13px] text-[var(--text-primary)]" data-testid="who-works">
      <span className="text-[var(--text-secondary)]">{tx('Qui fait le travail :', 'Who does the work:')}</span>
      <span className="font-medium" data-testid="who-works-line">
        {chosen.length
          ? chosen.map((w) => `${w.place ? `${w.place} ` : ''}${w.name} ${w.model ? nameOf(w.model) : ''}`.trim()).join(', ')
          : tx('automatique', 'automatic')}
      </span>
      <span aria-hidden="true">·</span>
      <button type="button" aria-expanded={open} onClick={() => onOpen(!open)} className="min-h-6 underline underline-offset-2" data-testid="who-works-open">
        {open ? tx('Fermer', 'Close') : tx('Voir', 'See')}
      </button>
      {lacking.length > 0 && (
        <span className="w-full text-xs text-[var(--warning)]" role="status" data-testid="who-lacks">
          {tx(
            `À regarder avant de lancer : ${lacking.map((w) => w.name).join(', ')}. Le détail est dans « Voir ».`,
            `To look at before starting: ${lacking.map((w) => w.name).join(', ')}. See the details under “See”.`
          )}
        </span>
      )}
    </p>
  );
};

export const WhoPanel: React.FC<{
  workers: Worker[];
  models: AIModel[];
  busy: boolean;
  said: string;
  proposals: ResearchProposal[];
  onAccept: (m: ResearchDraftMember, i: number) => void;
  /** Not wanted for this study. */
  onRefuse: (m: ResearchDraftMember) => void;
  onOther: () => void;
  onClose: () => void;
}> = ({ workers, models, busy, said, proposals, onAccept, onRefuse, onOther, onClose }) => {
  const close = useRef<HTMLButtonElement>(null);
  useEffect(() => close.current?.focus(), []);
  return (
    <aside
      className="fixed right-0 top-11 bottom-0 z-20 w-[26rem] max-w-full overflow-y-auto border-l border-[var(--border-subtle)] bg-[var(--bg-main)] p-6 space-y-5 shadow-[-12px_0_24px_-16px_rgb(0_0_0/0.18)]"
      aria-label={tx('Qui fait le travail', 'Who does the work')}
      data-testid="who-panel"
      onKeyDown={(e) => e.key === 'Escape' && !e.defaultPrevented && onClose()}
    >
      <header className="flex items-start justify-between gap-3">
        <div>
          <h2 className="text-base font-semibold text-[var(--text-primary)]">{tx('Qui fait le travail', 'Who does the work')}</h2>
          <p className="text-[13px] text-[var(--text-secondary)]">{tx('Tout est déjà réglé.', 'Everything is already set.')}</p>
          <p className="text-xs text-[var(--text-secondary)]">
            {tx(
              'Conseil : votre meilleur modèle pour le chef et pour qui rédige ou code. Un modèle plus léger suffit pour chercher.',
              'Advice: your best model for the lead and for who writes or codes. A lighter one is enough to search.'
            )}
          </p>
        </div>
        <button ref={close} type="button" onClick={onClose} aria-label={tx('Fermer', 'Close')} className={btn.icon}>
          <X className="w-4 h-4" aria-hidden="true" />
        </button>
      </header>
      <ul className="divide-y divide-[var(--border-subtle)] rounded-[var(--radius-panel,12px)] border border-[var(--border-subtle)]">
        {workers.map((w) => (
          <li key={w.id} className="flex items-center gap-3 px-4 py-3" data-worker={w.name}>
            <span className="min-w-0 flex-1">
              <span className="block text-[13px] font-semibold text-[var(--text-primary)]">
                {w.name}
                {w.place && <span className="font-normal text-[var(--text-secondary)]"> · {w.place}</span>}
              </span>
              <span className="block text-xs text-[var(--text-secondary)]">{w.does}</span>
              {w.lacks?.map((x) => (
                <span key={x.name} className="block pt-1 text-xs text-[var(--warning)] break-words" data-lack={x.name}>
                  {x.name}
                  {tx(' : ', ': ')}
                  {x.reason}. {x.fix}
                </span>
              ))}
              {w.onAgent && (
                <button
                  type="button"
                  onClick={w.onAgent}
                  aria-label={tx(`Choisir un autre agent à la place de ${w.name}`, `Choose another agent in the place of ${w.name}`)}
                  data-place={w.id}
                  className="min-h-6 mr-3 text-xs underline text-[var(--text-secondary)]"
                >
                  {tx('Choisir un autre agent', 'Choose another agent')}
                </button>
              )}
              {w.onBack && (
                <button type="button" onClick={w.onBack} className="min-h-6 text-xs underline text-[var(--text-secondary)]">
                  {tx('Retirer', 'Remove')}
                </button>
              )}
              {w.onRemove && (
                <button type="button" onClick={w.onRemove} className="min-h-6 text-xs underline text-[var(--text-secondary)]">
                  {tx('Retirer', 'Remove')}
                </button>
              )}
            </span>
            <ModelPicker
              small
              label={w.name}
              models={models}
              value={w.model}
              onChange={w.onModel}
              empty={{ label: tx('Automatique', 'Automatic') }}
              testId={`model-${w.id}`}
            />
          </li>
        ))}
      </ul>
      <button
        type="button"
        onClick={onOther}
        className="min-h-6 text-[13px] underline underline-offset-2 text-[var(--text-primary)]"
        data-testid="add-specialist-open"
      >
        {tx('Choisir moi-même', 'Choose myself')}
      </button>
      <section className="space-y-2" aria-label={tx('Proposé pour ce besoin', 'Suggested for this need')} data-testid="who-suggested">
        <h3 className="text-[13px] font-semibold text-[var(--text-primary)]">{tx('Proposé pour ce besoin', 'Suggested for this need')}</h3>
        {proposals.map((p, i) => (
          <div
            key={p.member.name}
            className="flex items-center gap-3 rounded-[var(--radius-panel,12px)] border border-dashed border-[var(--border-strong)] px-4 py-3"
            data-suggested={p.member.name}
          >
            <span className="min-w-0 flex-1">
              <span className="block text-[13px] font-semibold text-[var(--text-primary)]">
                {p.member.name}
                {p.angle && <span className="font-normal text-[var(--text-secondary)]"> · {tx('angle de recherche', 'angle to search from')}</span>}
              </span>
              <span className="block text-xs text-[var(--text-secondary)] break-words">{p.why}</span>
            </span>
            <button
              type="button"
              onClick={() => onAccept(p.member, i)}
              className={btn.secondary}
              aria-label={tx(`Ajouter ${p.member.name}`, `Add ${p.member.name}`)}
            >
              {tx('Ajouter', 'Add')}
            </button>
            <button
              type="button"
              onClick={() => onRefuse(p.member)}
              className={btn.ghost}
              aria-label={tx(`Non merci : ${p.member.name}`, `No thanks: ${p.member.name}`)}
            >
              {tx('Non merci', 'No thanks')}
            </button>
          </div>
        ))}
        {(busy || !proposals.length) && (
          <p className="text-[13px] text-[var(--text-secondary)]" role="status">
            {busy
              ? tx('Je regarde qui pourrait aider…', 'Looking for who could help…')
              : said || tx('Personne d’autre n’est nécessaire.', 'Nobody else is needed.')}
          </p>
        )}
      </section>
    </aside>
  );
};

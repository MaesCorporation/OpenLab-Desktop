// Adding someone to the team, in three ways: from a list, in one sentence, or one of the user's agents.
import React, { useState } from 'react';
import { Calculator, Eye, FileText, Globe, List, Loader2, MessageSquare, Sparkles, UserPlus, Users, X } from 'lucide-react';
import type { Agent, AIModel, FreedomLevel, ResearchDraftMember, ResearchLevel, ResearchRole, ResearchSpecialist } from '../../types';
import { api } from '../../services/api';
import { tx } from '../../i18n';
import { levelText } from '../agents/Freedom';
import { AgentAvatar } from '../agents/shared';
import { useDialog } from '../dialog';
import { btn, field } from '../ui';
import { costText, estimate, EXPERT_ICON } from './shared';
import { CardMore } from './SpecialistCard';

type Way = 'list' | 'sentence' | 'agents';
const MAX = 200;

export const AddSpecialist: React.FC<{
  experts: ResearchRole[];
  /** Those the user keeps, shown first. */
  mine?: ResearchSpecialist[];
  agents: Agent[];
  models: AIModel[];
  model: string;
  level: ResearchLevel;
  /** How far the study goes alone: the one of the specialist, unless another is chosen. */
  freedom: FreedomLevel;
  /** It helps an agent: it always follows it. */
  ofAgent?: boolean;
  taken: string[];
  /** For the place of who writes or who codes: the agents of the user first. */
  first?: Way;
  /** An agent of the user can also write or code here. */
  onProduce?: (m: ResearchDraftMember) => void;
  onAdd: (m: ResearchDraftMember) => void | Promise<void>;
  onClose: () => void;
}> = ({ experts, mine = [], agents, models, model, level, freedom, ofAgent, taken, first = 'list', onProduce, onAdd, onClose }) => {
  const ref = useDialog(true, onClose);
  const [way, setWay] = useState<Way>(first);
  const [wish, setWish] = useState('');
  const [card, setCard] = useState<ResearchDraftMember | null>(null);
  const [more, setMore] = useState(false);
  const [duty, setDuty] = useState<'search' | 'produce' | 'review' | 'advise'>('search');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const WAYS = [
    ['list', List, tx('Choisir dans la liste', 'Choose from the list')],
    ['sentence', MessageSquare, tx('Décrire en une phrase', 'Describe in one sentence')],
    ['agents', Users, tx('Depuis mes agents', 'From my agents')],
  ] as const;
  const ideas = [
    tx('Un expert pour un dossier de subvention', 'An expert for a grant application'),
    tx('Un agent qui connaît le recrutement en logistique', 'An agent who knows logistics recruitment'),
    tx('Un conseil pour sécuriser mon site web', 'Advice to secure my website'),
  ];

  const create = async () => {
    setBusy(true);
    setError('');
    try {
      setCard((await api.describeSpecialist(wish.trim(), model)).specialist);
    } catch (e: any) {
      setError(e.message || String(e));
    } finally {
      setBusy(false);
    }
  };
  /** One of my agents, and not already for a precise place: what is it asked to do? */
  const asksRole = Boolean(card?.agent_id && onProduce);
  const add = async () => {
    if (!card) return;
    setBusy(true);
    setError('');
    try {
      if (asksRole && duty === 'produce') onProduce!(card);
      else await onAdd(asksRole && (duty === 'review' || duty === 'advise') ? { ...card, duty } : card);
    } catch (e: any) {
      setError(e.message || String(e));
      setBusy(false);
    }
  };
  const e = card && estimate([{ role: card.role, model: card.model || '' }], level, models, model);
  const used = models.find((m) => m.fullId === (card?.model || model));
  const tile = 'text-left p-3 rounded-[var(--radius-panel)] border bg-[var(--bg-main)] hover:border-[var(--border-strong)] space-y-1.5 disabled:opacity-50';

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4" onClick={(ev) => ev.target === ev.currentTarget && onClose()}>
      <div
        ref={ref}
        role="dialog"
        aria-modal="true"
        aria-labelledby="add-spec"
        data-testid="add-specialist"
        className="w-full max-w-4xl max-h-[92vh] flex flex-col rounded-[var(--radius-dialog)] bg-[var(--bg-elevated)] border border-[var(--border-subtle)] shadow-lg"
      >
        <header className="flex items-start justify-between gap-3 p-5 pb-3">
          <div>
            <h2 id="add-spec" className="text-lg font-semibold text-[var(--text-primary)]">
              {tx('Ajouter un agent', 'Add an agent')}
            </h2>
            <p className="text-[13px] text-[var(--text-secondary)]">
              {tx(
                'Choisissez une base, décrivez votre besoin ou partez d’un de vos agents existants.',
                'Choose a base, describe your need or start from one of your agents.'
              )}
            </p>
          </div>
          <button type="button" onClick={onClose} aria-label={tx('Fermer', 'Close')} className={btn.icon}>
            <X className="w-4 h-4" aria-hidden="true" />
          </button>
        </header>
        <div className="flex-1 overflow-y-auto px-5 space-y-4">
          <div role="tablist" aria-label={tx('Façon d’ajouter', 'Way to add')} className="flex gap-1 p-1 rounded-lg bg-[var(--bg-surface)]">
            {WAYS.map(([id, Icon, label]) => (
              <button
                key={id}
                type="button"
                role="tab"
                aria-selected={way === id}
                data-way={id}
                onClick={() => (setWay(id), setCard(null), setError(''))}
                className={`flex-1 flex items-center justify-center gap-1.5 py-1.5 px-2 rounded-md text-[13px] ${way === id ? 'bg-[var(--bg-elevated)] text-[var(--text-primary)] shadow-sm font-medium' : 'text-[var(--text-secondary)]'}`}
              >
                <Icon className="w-4 h-4 shrink-0" aria-hidden="true" /> {label}
              </button>
            ))}
          </div>

          {way === 'list' && (
            <>
              {mine.length > 0 && (
                <section className="space-y-2" aria-label={tx('Mes agents d’étude', 'My study agents')}>
                  <h3 className="text-xs font-medium text-[var(--text-secondary)]">{tx('Mes agents d’étude', 'My study agents')}</h3>
                  <ul className="grid grid-cols-2 lg:grid-cols-4 gap-3">
                    {mine.map(({ id, name, does, mission, gives, words, method, checks, limits, sources, refs }) => (
                      <li key={id} className="contents">
                        <button
                          type="button"
                          data-mine={id}
                          disabled={taken.includes(id)}
                          aria-pressed={card?.spec_id === id}
                          onClick={() => setCard({ role: 'custom', spec_id: id, name, does, mission, gives, words, method, checks, limits, sources, refs })}
                          className={`${tile} ${card?.spec_id === id ? 'border-[var(--accent)]' : 'border-[var(--border-subtle)]'}`}
                        >
                          <Sparkles className="w-5 h-5 text-[var(--accent)]" aria-hidden="true" />
                          <span className="block text-sm font-medium text-[var(--text-primary)]">{name}</span>
                          <span className="block text-xs text-[var(--text-secondary)]">
                            {taken.includes(id) ? tx('Déjà dans l’équipe', 'Already in the team') : does}
                          </span>
                        </button>
                      </li>
                    ))}
                  </ul>
                </section>
              )}
              <h3 className="text-xs font-medium text-[var(--text-secondary)]">{tx('Agents prêts à l’emploi', 'Ready-made agents')}</h3>
              <ul className="grid grid-cols-2 lg:grid-cols-4 gap-3">
                {(more ? experts : experts.slice(0, 8)).map((x) => {
                  const Icon = EXPERT_ICON[x.role] || Sparkles;
                  return (
                    <li key={x.role} className="contents">
                      <button
                        type="button"
                        data-expert={x.role}
                        disabled={taken.includes(x.role)}
                        aria-pressed={card?.role === x.role}
                        onClick={() => setCard({ ...x })}
                        className={`${tile} ${card?.role === x.role ? 'border-[var(--accent)]' : 'border-[var(--border-subtle)]'}`}
                      >
                        <Icon className="w-5 h-5 text-[var(--accent)]" aria-hidden="true" />
                        <span className="block text-sm font-medium text-[var(--text-primary)]">{x.name}</span>
                        <span className="block text-xs text-[var(--text-secondary)]">
                          {taken.includes(x.role) ? tx('Déjà dans l’équipe', 'Already in the team') : x.does}
                        </span>
                      </button>
                    </li>
                  );
                })}
              </ul>
              {experts.length > 8 && (
                <button
                  type="button"
                  onClick={() => setMore(!more)}
                  aria-expanded={more}
                  className="min-h-6 text-xs text-[var(--text-secondary)] underline underline-offset-2"
                >
                  {more ? tx('Voir moins', 'Show less') : tx(`Voir les ${experts.length - 8} autres`, `Show ${experts.length - 8} more`)}
                </button>
              )}
            </>
          )}

          {way === 'agents' &&
            (agents.length ? (
              <ul className="grid sm:grid-cols-2 gap-3">
                {agents.map((a) => (
                  <li key={a.id} className="contents">
                    <button
                      type="button"
                      data-agent={a.id}
                      disabled={taken.includes(a.id)}
                      aria-pressed={card?.agent_id === a.id}
                      onClick={() =>
                        setCard({ role: 'agent', agent_id: a.id, name: a.name, does: a.mission.split('\n')[0], mission: a.mission, model: a.model })
                      }
                      className={`${tile} flex items-start gap-3 !space-y-0 ${card?.agent_id === a.id ? 'border-[var(--accent)]' : 'border-[var(--border-subtle)]'}`}
                    >
                      <AgentAvatar agent={a} size={32} dot={false} />
                      <span className="min-w-0">
                        <span className="block text-sm font-medium text-[var(--text-primary)]">{a.name}</span>
                        <span className="block text-xs text-[var(--text-secondary)] line-clamp-2">{a.mission.split('\n')[0]}</span>
                      </span>
                    </button>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="text-[13px] text-[var(--text-secondary)]">{tx('Vous n’avez pas encore d’agent.', 'You have no agent yet.')}</p>
            ))}

          <div className={`grid gap-4 ${way === 'sentence' ? 'md:grid-cols-2' : ''}`}>
            {way === 'sentence' && (
              <div className="space-y-2">
                <label htmlFor="spec-wish" className="block text-sm font-medium text-[var(--text-primary)]">
                  {tx('De quel agent avez-vous besoin ?', 'Which agent do you need?')}
                </label>
                <textarea
                  id="spec-wish"
                  rows={4}
                  maxLength={MAX}
                  value={wish}
                  onChange={(ev) => setWish(ev.target.value)}
                  placeholder={tx('Quelqu’un qui connaît les aides aux entreprises de ma région', 'Someone who knows the grants for businesses in my region')}
                  className={field}
                />
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs text-[var(--text-secondary)]">
                    {wish.length} / {MAX}
                  </span>
                  <button type="button" disabled={busy || wish.trim().length < 5} onClick={create} className={btn.secondary} data-testid="spec-create">
                    {busy && !card ? <Loader2 className="w-4 h-4 animate-spin" /> : <Sparkles className="w-4 h-4" aria-hidden="true" />}{' '}
                    {tx('Créer la carte', 'Create the card')}
                  </button>
                </div>
                <div className="flex flex-wrap gap-1.5">
                  {ideas.map((i) => (
                    <button
                      key={i}
                      type="button"
                      onClick={() => setWish(i)}
                      className="px-2 py-1 min-h-6 rounded-md border border-[var(--border-subtle)] text-xs text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
                    >
                      + {i}
                    </button>
                  ))}
                </div>
              </div>
            )}
            {asksRole && (
              <fieldset className="space-y-1.5" data-testid="agent-duty">
                <legend className="text-sm font-medium text-[var(--text-primary)]">{tx(`Que doit faire ${card!.name} ?`, `What should ${card!.name} do?`)}</legend>
                {(
                  [
                    ['search', tx('Chercher', 'Search'), tx('Il cherche sa part et rend une note courte avec ses sources.', 'It searches its part and gives back a short note with its sources.')],
                    ['produce', tx('Produire', 'Produce'), tx('Il écrit ou code le résultat, seul.', 'It writes or codes the result, alone.')],
                    ['review', tx('Relire', 'Read again'), tx('Il signale trois points au plus. Il ne décide pas seul que c’est juste.', 'It points at three things at most. It does not decide alone what is right.')],
                    ['advise', tx('Conseiller', 'Advise'), tx('Il donne son avis avant le départ. Il n’écrit rien du résultat.', 'It gives its opinion before the start. It writes nothing of the result.')],
                  ] as const
                ).map(([id, name, does]) => (
                  <label key={id} className="flex items-start gap-2 text-[13px] text-[var(--text-primary)]">
                    <input type="radio" name="duty" checked={duty === id} onChange={() => setDuty(id)} className="mt-0.5 accent-[var(--accent)]" data-duty={id} />
                    <span>
                      <span className="font-medium">{name}</span> <span className="text-[var(--text-secondary)]">{does}</span>
                    </span>
                  </label>
                ))}
                <p className="text-xs text-[var(--text-secondary)]">
                  {tx('Il vient avec ses réglages. Cela ne change ni vos droits, ni le budget, ni les vérifications.', 'It comes with its settings. This changes neither your rights, nor the budget, nor the checks.')}
                </p>
              </fieldset>
            )}
            {card && (
              <section
                className="rounded-[var(--radius-panel)] border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-3 space-y-2"
                data-testid="spec-card"
                aria-label={tx('Aperçu de la carte créée', 'Preview of the card')}
              >
                <div className="flex items-center justify-between text-xs text-[var(--text-secondary)]">
                  <span className="flex items-center gap-1.5">
                    <Eye className="w-3.5 h-3.5" aria-hidden="true" /> {tx('Aperçu de la carte créée', 'Preview of the card')}
                  </span>
                  <span>{tx('Prêt à ajouter', 'Ready to add')}</span>
                </div>
                <div className="rounded-[var(--radius-control)] border border-[var(--border-subtle)] bg-[var(--bg-main)] divide-y divide-[var(--border-subtle)] text-xs text-[var(--text-secondary)]">
                  <div className="p-3">
                    {card.role === 'custom' ? (
                      <input
                        aria-label={tx('Nom de l’agent', 'Name of the agent')}
                        value={card.name}
                        maxLength={60}
                        onChange={(ev) => setCard({ ...card, name: ev.target.value })}
                        className={`${field} !py-1 font-medium`}
                      />
                    ) : (
                      <span className="text-sm font-medium text-[var(--text-primary)]">{card.name}</span>
                    )}
                    <span className="block mt-1">{card.does}</span>
                  </div>
                  <p className="p-3">
                    <span className="block font-medium text-[var(--text-primary)]">{tx('Mission', 'Mission')}</span>
                    {card.mission}
                  </p>
                  {(card.method || card.checks || card.limits) && (
                    <div className="p-3 space-y-1.5">
                      <CardMore card={card} />
                    </div>
                  )}
                  <div className="p-3">
                    <span className="block font-medium text-[var(--text-primary)] mb-1">
                      {tx('Outils, en lecture par défaut', 'Tools, reading by default')}
                    </span>
                    <span className="flex flex-wrap gap-1.5">
                      {(
                        [
                          [Globe, tx('Recherche web', 'Web search')],
                          [FileText, 'Documents'],
                          [Calculator, tx('Tableaux', 'Tables')],
                        ] as const
                      ).map(([Icon, label]) => (
                        <span key={label} className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded border border-[var(--border-subtle)]">
                          <Icon className="w-3 h-3" aria-hidden="true" /> {label}
                        </span>
                      ))}
                    </span>
                  </div>
                  <label className="block p-3 font-medium text-[var(--text-primary)]">
                    {tx('Sa liberté', 'Its freedom')}
                    {ofAgent ? (
                      <span className="block font-normal">{tx('Celle de l’agent.', 'The one of the agent.')}</span>
                    ) : (
                      <select
                        value={card.level || ''}
                        data-testid="spec-level"
                        onChange={(ev) => setCard({ ...card, level: ev.target.value as FreedomLevel | '' })}
                        className={`${field} mt-1.5 font-normal`}
                      >
                        <option value="">
                          {tx(`Celle de l’étude : ${levelText(freedom)[0].toLowerCase()}`, `The one of the study: ${levelText(freedom)[0].toLowerCase()}`)}
                        </option>
                        {(['read', 'ask', 'free'] as const).map((l) => (
                          <option key={l} value={l}>
                            {levelText(l)[0]}
                          </option>
                        ))}
                      </select>
                    )}
                    <span className="block mt-1 font-normal text-[var(--text-secondary)]">{levelText(card.level || freedom)[1]}</span>
                  </label>
                  <p className="p-3">
                    <span className="font-medium text-[var(--text-primary)]">{tx('Modèle : ', 'Model: ')}</span>
                    {used
                      ? `${used.name} · ${used.isLocal ? 'local' : tx('en ligne', 'online')}${used.fit?.verdict === 'fits' ? ` · ${tx('adapté à votre ordinateur', 'fits your computer')}` : ''}`
                      : tx('celui de l’équipe', 'the one of the team')}
                  </p>
                  {e && (
                    <p className="p-3 text-[var(--text-primary)]" data-testid="spec-effect">
                      {tx(`Effet estimé : ${costText(e)}, environ ${e.minutes} min de plus.`, `Estimated effect: ${costText(e)}, about ${e.minutes} more min.`)}
                    </p>
                  )}
                </div>
              </section>
            )}
          </div>
          {error && (
            <p role="alert" className="text-xs text-[var(--danger)]">
              {error}
            </p>
          )}
        </div>
        <footer className="flex flex-wrap items-center justify-between gap-2 p-4 mt-3 border-t border-[var(--border-subtle)]">
          <span className="text-xs text-[var(--text-secondary)]">
            {tx('La carte rejoint cette étude seulement. Vous pourrez la retirer ensuite.', 'The card joins this study only. You can remove it later.')}
          </span>
          <span className="flex gap-2">
            <button type="button" onClick={onClose} className={btn.secondary}>
              {tx('Annuler', 'Cancel')}
            </button>
            <button type="button" disabled={!card || busy || !card.name.trim()} onClick={add} className={btn.primary} data-testid="spec-add">
              <UserPlus className="w-4 h-4" aria-hidden="true" /> {tx('Ajouter à l’équipe', 'Add to the team')}
            </button>
          </span>
        </footer>
      </div>
    </div>
  );
};

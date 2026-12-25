// The agent in plain words: what it is, what it will be able to do, and a trial before it starts.
import React from 'react';
import {
  ArrowRight,
  Check as Tick,
  CheckCircle2,
  ChevronDown,
  Clock,
  Database,
  Eye,
  Info,
  Loader2,
  Lock,
  Monitor,
  Play,
  ShieldCheck,
  SlidersHorizontal,
  Wallet,
  XCircle,
} from 'lucide-react';
import type { AgentTrial, AIModel } from '../../../types';
import { tx } from '../../../i18n';
import { missingModel } from '../../../lib/models';
import { toolLabel } from '../../../lib/agentWarnings';
import { speedText } from '../../../lib/hardware';
import { useAppStore } from '../../../store/appStore';
import { MoneyField } from '../../MoneyField';
import { btn, field, panel } from '../../ui';
import { MessageMarkdown } from '../../MessageMarkdown';
import { duration, money } from '../../studies/shared';
import { AgentAvatar, useToolGroups } from '../shared';
import { MemoryField, MissionField, ModelFields } from '../AgentFields';
import { LevelChoice, levelText } from '../Freedom';
import { toolWord, withTool } from '../../../lib/toolWords';
import { ToolPresets, ToolSummary } from '../ToolChoices';
import { abilities, type Spec, type TabProps } from './shared';
import { WhenChoice } from './WhenChoice';

export type SimplePart = 'name' | 'mission' | 'model' | 'tools' | 'memory' | 'task' | 'freedom' | 'budget';

/** A line of the card. Pressed, it opens under itself what changes it: nobody is sent elsewhere. */
const Row: React.FC<{
  id: SimplePart;
  name: string;
  icon?: React.ReactNode;
  help?: string;
  open: boolean;
  onOpen: (id: SimplePart | '') => void;
  edit: React.ReactNode;
  children: React.ReactNode;
}> = ({ id, name, icon, help, open, onOpen, edit, children }) => (
  <div className="border-t border-[var(--border-subtle)]" data-setting={id} data-testid={`simple-${id}`}>
    <button
      type="button"
      aria-expanded={open}
      aria-label={`${tx('Changer', 'Change')} : ${name}`}
      onClick={() => onOpen(open ? '' : id)}
      className="w-full grid grid-cols-1 sm:grid-cols-[11rem_1fr] gap-x-4 gap-y-1 px-4 py-2.5 text-left text-[13px] hover:bg-[var(--bg-surface)] focus-visible:-outline-offset-2"
    >
      <span className="text-[var(--text-secondary)]">{name}</span>
      <span className="min-w-0 flex items-start gap-2.5 text-[var(--text-primary)]">
        {icon}
        <span className="min-w-0 flex-1 break-words">
          {children}
          {help && <span className="block text-xs text-[var(--text-secondary)]">{help}</span>}
        </span>
        <ChevronDown className={`w-4 h-4 mt-0.5 shrink-0 text-[var(--text-secondary)] ${open ? 'rotate-180' : ''}`} aria-hidden="true" />
      </span>
    </button>
    {open && <div className="px-4 pb-4 pt-1 space-y-3">{edit}</div>}
  </div>
);

export const Trial: React.FC<{ trial: AgentTrial }> = ({ trial }) => (
  <div className="space-y-2 text-[13px]" data-testid="agent-trial" role="status">
    <p className="font-medium text-[var(--text-primary)]">
      {trial.nothingNew
        ? tx('Essai fini : rien à vous dire', 'Trial done: nothing to tell you')
        : trial.text
          ? tx('Essai fini, voici sa réponse', 'Trial done, here is its answer')
          : tx('Essai fini, sans réponse', 'Trial done, without an answer')}
      <span className="font-normal text-xs text-[var(--text-secondary)]">
        {' '}
        · {duration(trial.ms)}
        {trial.costUsd === null ? '' : ` · ${money(trial.costUsd)}`}
      </span>
    </p>
    {trial.text ? (
      <div className="prose-chat prose-small max-h-96 overflow-y-auto break-words" tabIndex={0}>
        <MessageMarkdown content={trial.text} />
      </div>
    ) : (
      !trial.nothingNew && (
        <p className="text-[var(--warning)]" data-testid="trial-empty">
          {tx('Le modèle n’a rien écrit. Réessayez, ou choisissez un autre modèle.', 'The model wrote nothing. Try again, or choose another model.')}
        </p>
      )
    )}
    {trial.refused.length > 0 && (
      <p className="text-xs text-[var(--text-secondary)]" data-testid="trial-refused">
        {tx('Bloqué pendant l’essai, et demandé en vrai : ', 'Blocked during the trial, and asked for real: ')}
        {[...new Set(trial.refused.map((r) => toolLabel(r.tool)))].join(', ')}
      </p>
    )}
    {trial.stray.length > 0 && (
      <p className="text-xs text-[var(--warning)]" data-testid="trial-stray">
        {tx('Chiffres absents de ce qu’il a lu, donc calculés ou inventés : ', 'Figures that are in nothing it read, so worked out or made up: ')}
        {trial.stray.map((n) => n.toLocaleString(tx('fr-FR', 'en-US'))).join(' ; ')}
      </p>
    )}
    <details>
      <summary className="py-1 text-xs text-[var(--text-secondary)] cursor-pointer">{tx('Voir ce qu’il a fait', 'See what it did')}</summary>
      <ol className="space-y-1.5 text-xs text-[var(--text-secondary)]">
        {trial.steps.map((s, i) => (
          <li key={i}>
            <span className="text-[var(--text-primary)]">
              {s.n}. {s.name}
            </span>
            {s.tools.length > 0 && ` · ${s.tools.map(toolLabel).join(', ')}`}
            <div className="prose-chat prose-small max-h-40 overflow-y-auto break-words" tabIndex={0}>
              <MessageMarkdown content={s.text} />
            </div>
          </li>
        ))}
      </ol>
    </details>
  </div>
);

/** Amounts that are often enough, a day. */
const DAILY = [0, 1, 3, 10];

export const SimpleTab: React.FC<
  TabProps & {
    models: AIModel[];
    existing: boolean;
    trial: AgentTrial | null;
    testing: boolean;
    busy: boolean;
    /** The line open now: one at a time. */
    open: SimplePart | '';
    onOpen: (id: SimplePart | '') => void;
    onTest: () => void;
    onStop: () => void;
    onActivate: () => void;
    onMore: () => void;
  }
> = ({ spec, set, models, existing, trial, testing, busy, open, onOpen, onTest, onStop, onActivate, onMore }) => {
  const defaults = useAppStore((s) => s.modelDefaults);
  const providers = useAppStore((s) => s.providerStatus);
  const groups = useToolGroups();
  const id = spec.model || defaults[spec.locality];
  const model = models.find((m) => m.fullId === id);
  const { can, cannot } = abilities(spec);
  const tools =
    spec.tools === null ? [tx('Tous ceux d’OpenLab', 'All those of OpenLab')] : (groups || []).filter((g) => spec.tools!.includes(g.id)).map((g) => g.label);
  const known = (groups || []).map((g) => g.id);
  const row = (id: SimplePart) => ({ id, open: open === id, onOpen });
  const display = useAppStore((s) => s.usageDisplay);
  const rate = display.currency === 'EUR' ? display.eurPerUsd || 0.92 : 1;
  const small = 'w-4 h-4 mt-0.5 shrink-0 text-[var(--text-secondary)]';
  const good = model?.isLocal && model.fit?.speed === 'fast';

  return (
    <div className="grid grid-cols-1 lg:grid-cols-[1fr_21rem] gap-5 items-start" data-testid="builder-card">
      <section className={`${panel} min-w-0`}>
        <header className="flex items-center gap-3 px-4 py-3.5">
          <AgentAvatar agent={{ name: spec.name || 'A', avatar: spec.avatar, status: 'active' } as any} size={40} dot={false} />
          <div className="flex-1 min-w-0">
            <h2 className="text-base font-semibold text-[var(--text-primary)] truncate">{spec.name}</h2>
            <p className={`text-xs flex items-center gap-1.5 ${spec.name.trim() ? 'text-[var(--success)]' : 'text-[var(--warning)]'}`}>
              <span className={`w-1.5 h-1.5 rounded-full ${spec.name.trim() ? 'bg-[var(--success)]' : 'bg-[var(--warning)]'}`} aria-hidden="true" />
              {!spec.name.trim() ? tx('Il lui manque un nom', 'It needs a name') : existing ? tx('En service', 'At work') : tx('Prêt à être activé', 'Ready to be activated')}
            </p>
          </div>
          <button type="button" onClick={onMore} className={btn.ghost} data-testid="builder-change">
            <SlidersHorizontal className="w-4 h-4" aria-hidden="true" /> {tx('Plus de réglages', 'More settings')}
          </button>
        </header>
        <div>
          <Row
            {...row('name')}
            name={tx('Nom', 'Name')}
            edit={
              <input
                autoFocus
                data-testid="simple-name-field"
                value={spec.name}
                maxLength={80}
                aria-label={tx('Nom de l’agent', 'Name of the agent')}
                onChange={(e) => set({ name: e.target.value })}
                className={field}
              />
            }
          >
            {spec.name || <span className="text-[var(--warning)]">{tx('Donnez-lui un nom.', 'Give it a name.')}</span>}
          </Row>
          <Row {...row('mission')} name={tx('Mission', 'Mission')} edit={<MissionField draft={spec} set={set} />}>
            {spec.mission}
          </Row>
          <Row
            {...row('model')}
            name={tx('Modèle recommandé pour mon ordinateur', 'Recommended model for my computer')}
            icon={<Monitor className={small} aria-hidden="true" />}
            help={
              model
                ? model.isLocal
                  ? speedText(model.fit) || tx('Sur cet ordinateur, gratuit.', 'On this computer, free.')
                  : tx('En ligne : votre demande quitte l’ordinateur.', 'Online: your request leaves the computer.')
                : undefined
            }
            edit={<ModelFields draft={spec} set={set} models={models} />}
          >
            {model?.name || (id && missingModel(id, providers).name) || tx('Aucun modèle : choisissez-en un', 'No model: choose one')}
            {good && (
              <span className="ml-2 px-1.5 py-0.5 rounded-[var(--radius-control)] bg-[var(--bg-surface)] border border-[var(--accent)] text-xs text-[var(--accent)]">
                {tx('Recommandé', 'Recommended')}
              </span>
            )}
          </Row>
          <Row
            {...row('tools')}
            name={tx('Outils', 'Tools')}
            edit={
              <>
                <ToolSummary draft={spec} groups={groups || []} />
                <fieldset>
                  <legend className="mb-1.5 text-[13px] font-medium text-[var(--text-primary)]">{tx('Ce qu’il peut utiliser', 'What it may use')}</legend>
                  <div className="grid gap-x-4 gap-y-1.5 sm:grid-cols-2">
                    {(groups || []).map((g) => {
                      const on = toolWord(spec, g.id) !== 'no';
                      return (
                        <label key={g.id} className="flex items-start gap-2 text-[13px] text-[var(--text-primary)] cursor-pointer" data-tool={g.id}>
                          <input
                            type="checkbox"
                            checked={on}
                            onChange={() => {
                              if (on) return set(withTool(spec, g.id, 'no', known));
                              // Given back as its level of freedom says, never more.
                              const { [g.id]: _, ...perms } = spec.perms;
                              set({ perms, tools: spec.tools === null || spec.tools.includes(g.id) ? spec.tools : [...spec.tools, g.id] });
                            }}
                            className="mt-1 accent-[var(--accent)]"
                          />
                          <span>
                            {g.label}
                            <span className="block text-xs text-[var(--text-secondary)]">{g.help}</span>
                          </span>
                        </label>
                      );
                    })}
                  </div>
                </fieldset>
                <ToolPresets draft={spec} set={set} agentId={`simple-${spec.name}`} />
              </>
            }
          >
            <span className="flex flex-wrap gap-1.5">
              {tools.map((t) => (
                <span key={t} className="px-2 py-0.5 rounded-[var(--radius-control)] border border-[var(--border-subtle)] bg-[var(--bg-surface)] text-xs">
                  {t}
                </span>
              ))}
              {!tools.length && tx('Aucun : il écrit et réfléchit seulement.', 'None: it only writes and thinks.')}
            </span>
          </Row>
          <Row {...row('memory')} name={tx('Mémoire', 'Memory')} icon={<Database className={small} aria-hidden="true" />} edit={<MemoryField draft={spec} set={set} />}>
            {spec.shared_memory
              ? tx('Se souvient de ce que vous lui dites, et connaît votre profil.', 'Remembers what you tell it, and knows your profile.')
              : tx('Se souvient seulement de ce que vous lui dites.', 'Only remembers what you tell it.')}
          </Row>
          <Row
            {...row('task')}
            edit={<WhenChoice spec={spec} set={set} />}
            name={tx('Tâche', 'Task')}
            icon={<Clock className={small} aria-hidden="true" />}
            help={spec.task.on ? spec.task.prompt || spec.mission : undefined}
          >
            {spec.task.on
              ? spec.task.schedule.replace(/^./, (c) => c.toUpperCase())
              : tx('Aucune : il répond quand vous lui écrivez.', 'None: it answers when you write to it.')}
          </Row>
          <Row
            {...row('freedom')}
            name={tx('Sa liberté', 'Its freedom')}
            icon={<ShieldCheck className={small} aria-hidden="true" />}
            help={levelText(spec.freedom.level)[1]}
            edit={
              <LevelChoice
                wide
                name="simple-freedom"
                value={spec.freedom.level}
                onChange={(level) => set({ freedom: { ...spec.freedom, level }, execution_mode: level === 'read' ? 'Plan' : 'Auto' })}
              />
            }
          >
            {levelText(spec.freedom.level)[0]}
          </Row>
          <Row
            {...row('budget')}
            name={tx('Budget', 'Budget')}
            icon={<Wallet className={small} aria-hidden="true" />}
            help={
              model?.isLocal
                ? tx('Un modèle local ne coûte rien.', 'A local model costs nothing.')
                : tx('Il s’arrête quand ce montant est atteint.', 'It stops when this amount is reached.')
            }
            edit={
              <div className="space-y-2" data-testid="simple-budget-edit">
                <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
                  <div className="segments" role="group" aria-label={tx('Montant par jour, au plus', 'Amount a day, at most')}>
                    {DAILY.map((n) => {
                      const usd = n / rate;
                      const on = Math.abs(spec.daily_cap_usd - usd) < 0.005;
                      return (
                        <button key={n} type="button" data-on={on} data-amount={n} aria-pressed={on} onClick={() => set({ daily_cap_usd: usd })}>
                          {n ? money(usd).replace(/[.,]00(?=\D|$)/, '') : tx('Sans limite', 'No limit')}
                        </button>
                      );
                    })}
                  </div>
                  <label className="flex items-center gap-2 text-[13px] text-[var(--text-secondary)]">
                    {tx('ou un autre montant par jour', 'or another amount a day')}
                    <MoneyField testId="simple-budget-amount" usd={spec.daily_cap_usd} onChange={(daily_cap_usd) => set({ daily_cap_usd })} />
                  </label>
                </div>
                <p className="text-xs text-[var(--text-secondary)]">
                  {tx('Ce plafond compte pour les modèles payants seulement. Atteint, il s’arrête et vous le dit.', 'This cap only counts for paid models. Once reached, it stops and tells you.')}
                </p>
              </div>
            }
          >
            {spec.daily_cap_usd > 0
              ? `${money(spec.daily_cap_usd)} ${tx('par jour, au plus', 'a day, at most')}`
              : model?.isLocal
                ? money(0)
                : tx('Pas de limite propre à cet agent', 'No limit of its own')}
          </Row>
        </div>
      </section>

      <aside className={`${panel} min-w-0`} data-testid="builder-preview">
        <header className="px-4 py-3.5">
          <h2 className="text-sm font-semibold text-[var(--text-primary)] flex items-center gap-2">
            <Eye className="w-4 h-4 text-[var(--text-secondary)]" aria-hidden="true" /> {tx('Aperçu avant activation', 'Preview before activation')}
          </h2>
          <p className="mt-0.5 text-xs text-[var(--text-secondary)]">
            {tx('Ce que votre agent pourra faire, et ce qu’il ne fera pas.', 'What your agent will be able to do, and what it will not do.')}
          </p>
        </header>
        <div className="px-4 py-3 border-t border-[var(--border-subtle)]">
          <h3 className="text-[13px] font-semibold text-[var(--text-primary)]">{tx('Pourra', 'Will be able to')}</h3>
          <ul className="mt-1.5 space-y-1.5">
            {can.map((c) => (
              <li key={c} className="flex items-start gap-2 text-[13px] text-[var(--text-primary)]">
                <CheckCircle2 className="w-4 h-4 mt-0.5 shrink-0 text-[var(--success)]" aria-hidden="true" /> {c}
              </li>
            ))}
          </ul>
        </div>
        <div className="px-4 py-3 border-t border-[var(--border-subtle)]">
          <h3 className="text-[13px] font-semibold text-[var(--text-primary)]">{tx('Ne pourra pas', 'Will not be able to')}</h3>
          <ul className="mt-1.5 space-y-1.5">
            {cannot.map(([c, why]) => (
              <li key={c} className="flex items-start gap-2 text-[13px] text-[var(--text-primary)]">
                <XCircle className="w-4 h-4 mt-0.5 shrink-0 text-[var(--danger)]" aria-hidden="true" />
                <span>
                  {c}
                  <span className="block text-xs text-[var(--text-secondary)]">{why}</span>
                </span>
              </li>
            ))}
          </ul>
        </div>
        <div className="px-4 py-3.5 border-t border-[var(--border-subtle)] space-y-3">
          {trial ? (
            <Trial trial={trial} />
          ) : (
            <p className="flex items-start gap-2 text-xs text-[var(--text-secondary)]">
              <Info className="w-4 h-4 shrink-0" aria-hidden="true" />
              {tx(
                'L’essai lit et cherche pour de vrai, mais n’envoie, ne modifie et ne supprime rien.',
                'The trial reads and searches for real, but sends, changes and deletes nothing.'
              )}
            </p>
          )}
          <div className="grid grid-cols-2 gap-2">
            {testing ? (
              <button type="button" onClick={onStop} className={btn.secondary} data-testid="builder-stop">
                <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" /> {tx('Arrêter', 'Stop')}
              </button>
            ) : (
              <button type="button" onClick={onTest} disabled={busy} className={btn.secondary} data-testid="builder-test">
                <Play className="w-4 h-4" aria-hidden="true" /> {trial ? tx('Tester encore', 'Test again') : tx('Tester', 'Test')}
              </button>
            )}
            <button type="button" onClick={onActivate} disabled={busy} className={btn.primary} data-testid="builder-activate">
              {existing ? (
                <>
                  <Tick className="w-4 h-4" aria-hidden="true" /> {tx('Enregistrer', 'Save')}
                </>
              ) : (
                <>
                  {tx('Activer', 'Activate')} <ArrowRight className="w-4 h-4" aria-hidden="true" />
                </>
              )}
            </button>
          </div>
        </div>
      </aside>
      <p className="lg:col-span-2 flex items-center gap-2 text-xs text-[var(--text-secondary)]">
        <Lock className="w-3.5 h-3.5" aria-hidden="true" />{' '}
        {tx(
          'Vous choisissez sa liberté, et vous la reprenez en un clic. Tout ce qu’il fait est dans son journal.',
          'You choose its freedom, and take it back in one click. Everything it does is in its journal.'
        )}
      </p>
    </div>
  );
};

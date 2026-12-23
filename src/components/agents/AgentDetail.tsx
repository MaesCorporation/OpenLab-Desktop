// Everything about one agent, by theme. Shown in the agents screen, and beside its conversation.
import React, { useCallback, useEffect, useState } from 'react';
import { MessageSquare, MoreHorizontal, Pause, Play, Pencil } from 'lucide-react';
import type { Agent, AgentDecision, AgentDetail as Detail, AIModel, MemoryData, Project, ScheduledTask, Skill, WorkspaceStatus } from '../../types';
import { api, getCredentials } from '../../services/api';
import { formatMoney } from '../../lib/format';
import { useAppStore } from '../../store/appStore';
import { tx, txMap } from '../../i18n';
import { btn, EmptyState, Tabs } from '../ui';
import { FileEditor } from '../memory/FileEditor';
import { FollowUps, Goals, Memories, Proposals } from '../memory/sections';
import { Permissions } from '../proactive/Permissions';
import { fmtDate, RunCard } from '../proactive/RunCard';
import { WatchPanel } from '../proactive/WatchPanel';
import { TasksView } from '../TasksView';
import { missingModel, modelLabel } from '../../lib/models';
import { JournalPanel } from './Freedom';
import { BrainFields, ContextFields, ControlFields, MissionFields, ProactivityFields, type AgentDraft } from './AgentFields';
import { AgentWarnings } from './AgentWarnings';
import { AgentAvatar, agentState } from './shared';

export type AgentTab = 'overview' | 'goals' | 'memory' | 'tasks' | 'watch' | 'channels' | 'permissions' | 'history' | 'settings';

const OUTCOME = txMap({
  told: ['il vous en a parlé', 'told you'],
  acted: ['il a lancé un travail', 'started some work'],
  proposed: ['il propose un souvenir', 'suggests a memory'],
  quiet: ['rien d’important', 'nothing important'],
  unsure: ['pas assez sûr', 'not sure enough'],
  muted: ['sujet que vous avez écarté', 'subject you set aside'],
  limit: ['limite de messages du jour', 'daily message limit'],
  cooldown: ['déjà dit récemment', 'said recently'],
  budget: ['budget atteint', 'budget reached'],
  refused: ['réponse du modèle refusée', 'model answer refused'],
});

/** Why an agent spoke, or kept quiet. */
export const Decisions: React.FC<{ decisions: AgentDecision[]; agents?: Agent[] }> = ({ decisions, agents = [] }) => {
  const display = useAppStore((s) => s.usageDisplay);
  if (!decisions.length) return <p className="text-[13px] text-[var(--text-secondary)]">{tx('Aucune vérification pour l’instant.', 'No check yet.')}</p>;
  return (
    <ul data-testid="decisions">
      {decisions.map((d) => (
        <li key={d.id} className="py-2 border-b border-[var(--border-subtle)] last:border-0 text-[13px]">
          <div className="text-[var(--text-primary)]">
            {agents.find((a) => a.id === d.agent_id)?.name && `${agents.find((a) => a.id === d.agent_id)!.name} · `}
            {OUTCOME[d.outcome] || d.outcome}
          </div>
          {d.reason && <p className="text-[var(--text-secondary)]">{d.reason}</p>}
          <p className="text-xs text-[var(--text-secondary)]">
            {[fmtDate(d.at), d.trigger, d.cost_usd !== null && formatMoney(d.cost_usd, display)].filter(Boolean).join(' · ')}
          </p>
        </li>
      ))}
    </ul>
  );
};

interface Props {
  id: string;
  agents: Agent[];
  models: AIModel[];
  projects: Project[];
  skills: Skill[];
  version: number;
  initialTab?: AgentTab;
  /** Beside the conversation: no "talk" button. */
  beside?: boolean;
  onOpenConversation: (id: string) => void;
  onOpenChannels?: () => void;
  onSelect?: (id: string) => void;
  /** Opens it in the builder. */
  onBuild?: () => void;
}

export const AgentDetail: React.FC<Props> = ({ id, agents, models, projects, skills, version, initialTab = 'overview', beside = false, onOpenConversation, onOpenChannels, onSelect, onBuild }) => {
  const onComputer = getCredentials().kind === 'app';
  const display = useAppStore((s) => s.usageDisplay);
  const providers = useAppStore((s) => s.providerStatus);
  const [d, setD] = useState<Detail | null>(null);
  const [ws, setWs] = useState<WorkspaceStatus | null>(null);
  const [tab, setTab] = useState<AgentTab>(initialTab);
  const [error, setError] = useState('');
  const [menu, setMenu] = useState(false);

  const load = useCallback(() => {
    api
      .agent(id)
      .then(setD)
      .catch((e) => setError(e.message));
  }, [id]);
  useEffect(load, [load, version]);
  useEffect(() => setTab(initialTab), [initialTab, id]);
  useEffect(() => {
    if (onComputer)
      api
        .workspace()
        .then(setWs)
        .catch(() => setWs(null));
  }, [onComputer, version]);

  if (!d || d.agent.id !== id) return <div className="p-5 text-sm text-[var(--danger)]">{error}</div>;
  const a = d.agent;
  const state = agentState(a);
  const change = async (p: Promise<Detail>) => {
    setError('');
    setMenu(false);
    try {
      setD(await p);
      return true;
    } catch (e: any) {
      setError(e.message || String(e));
      return false;
    }
  };
  /** The lists answer for every agent: read this one again. */
  const act = async (p: Promise<MemoryData>) => {
    setError('');
    try {
      await p;
      load();
      return true;
    } catch (e: any) {
      setError(e.message || String(e));
      return false;
    }
  };

  const tabs: { id: AgentTab; label: string; count?: number }[] = [
    { id: 'overview', label: tx('Vue d’ensemble', 'Overview') },
    { id: 'goals', label: tx('Objectifs', 'Goals'), count: d.goals.filter((g) => g.status === 'active').length + d.items.length },
    { id: 'memory', label: tx('Mémoire', 'Memory'), count: d.memories.length },
    { id: 'tasks', label: tx('Tâches', 'Tasks'), count: d.tasks.length },
    { id: 'watch', label: tx('Surveillance', 'Watching'), count: d.sources.length },
    ...(onComputer ? [{ id: 'channels' as const, label: tx('Canaux', 'Channels'), count: d.channels.length }] : []),
    ...(onComputer ? [{ id: 'permissions' as const, label: tx('Autorisations', 'Permissions'), count: d.grants.length }] : []),
    { id: 'history', label: tx('Historique', 'History') },
    ...(onComputer ? [{ id: 'settings' as const, label: tx('Réglages', 'Settings') }] : []),
  ];
  const used = a.effective_model || a.model;
  const model = models.find((m) => m.fullId === used);
  const gone = used && !model ? missingModel(used, providers) : null;
  const files = ws?.enabled && !ws.missing;
  const fact = (label: string, value: React.ReactNode) => (
    <div className="flex gap-3 py-1.5 border-b border-[var(--border-subtle)] last:border-0">
      <dt className="w-32 shrink-0 text-[var(--text-secondary)]">{label}</dt>
      <dd className="min-w-0 text-[var(--text-primary)]">{value}</dd>
    </div>
  );

  return (
    <div className="space-y-4" data-testid="agent-detail">
      <header className="flex flex-wrap items-center gap-3">
        <AgentAvatar agent={a} size={40} />
        <div className="min-w-0 flex-1 basis-40">
          <h2 className="text-base font-semibold text-[var(--text-primary)] truncate">{a.name}</h2>
          <p className={`text-xs ${state.tone}`}>{state.text}</p>
        </div>
        <div className="flex items-center gap-2">
          {onBuild && !beside && a.status !== 'archived' && (
            <button onClick={onBuild} data-testid="agent-build" className={btn.secondary}>
              <Pencil className="w-4 h-4" aria-hidden="true" /> {tx('Modifier', 'Change')}
            </button>
          )}
          {!beside && a.status !== 'archived' && (
            <button onClick={() => onOpenConversation(a.conversation_id)} data-testid="agent-talk" className={btn.primary}>
              <MessageSquare className="w-4 h-4" aria-hidden="true" /> {tx('Discuter', 'Talk')}
            </button>
          )}
          {a.status === 'active' && (
            <button onClick={() => change(api.changeAgent(id, 'pause'))} className={btn.secondary}>
              <Pause className="w-4 h-4" aria-hidden="true" /> {tx('Pause', 'Pause')}
            </button>
          )}
          {a.status === 'paused' && onComputer && (
            <button onClick={() => change(api.changeAgent(id, 'resume'))} className={btn.secondary}>
              <Play className="w-4 h-4" aria-hidden="true" /> {tx('Reprendre', 'Resume')}
            </button>
          )}
          {a.status === 'archived' && onComputer && (
            <button onClick={() => change(api.changeAgent(id, 'restore'))} className={btn.primary}>
              {tx('Restaurer', 'Restore')}
            </button>
          )}
          {onComputer && a.status !== 'archived' && (
            <div className="relative" onBlur={(e) => !e.currentTarget.contains(e.relatedTarget as Node) && setMenu(false)}>
              <button onClick={() => setMenu(!menu)} aria-haspopup="menu" aria-expanded={menu} aria-label={tx('Autres actions', 'More actions')} className={btn.icon}>
                <MoreHorizontal className="w-4 h-4" aria-hidden="true" />
              </button>
              {menu && (
                <div role="menu" className="absolute right-0 top-full mt-1 w-44 p-1 z-20 rounded-[var(--radius-panel)] border border-[var(--border-subtle)] bg-[var(--bg-elevated)] shadow-lg">
                  <button role="menuitem" onClick={() => (onBuild ? onBuild() : setTab('settings'), setMenu(false))} className={`${btn.ghost} w-full !justify-start`}>
                    {tx('Modifier', 'Edit')}
                  </button>
                  <button
                    role="menuitem"
                    onClick={async () => {
                      setMenu(false);
                      try {
                        const copy = await api.changeAgent(id, 'duplicate');
                        onSelect?.(copy.agent.id);
                      } catch (e: any) {
                        setError(e.message);
                      }
                    }}
                    className={`${btn.ghost} w-full !justify-start`}
                  >
                    {tx('Dupliquer', 'Duplicate')}
                  </button>
                  <button
                    role="menuitem"
                    onClick={() =>
                      window.confirm(tx(`Archiver « ${a.name} » ? Il s’arrête et quitte la liste. Sa conversation, sa mémoire et son historique sont gardés, et vous pourrez le restaurer.`, `Archive “${a.name}”? It stops and leaves the list. Its conversation, memory and history are kept, and you can restore it.`)) &&
                      change(api.changeAgent(id, 'archive'))
                    }
                    className={`${btn.ghost} w-full !justify-start`}
                  >
                    {tx('Archiver', 'Archive')}
                  </button>
                </div>
              )}
            </div>
          )}
        </div>
      </header>
      {error && (
        <p role="alert" className="text-sm text-[var(--danger)]">
          {error}
        </p>
      )}
      {tab !== 'settings' && a.status !== 'archived' && <AgentWarnings agent={a} />}
      <Tabs tabs={tabs} value={tab} onChange={setTab} label={a.name} />

      {tab === 'overview' && (
        <div className="space-y-5">
          {a.mission ? <p className="text-sm text-[var(--text-primary)] whitespace-pre-wrap">{a.mission}</p> : <p className="text-sm text-[var(--text-secondary)]">{tx('Pas encore de mission. Écrivez-la dans Réglages.', 'No mission yet. Write it in Settings.')}</p>}
          <Proposals proposed={d.proposed} act={act} agents={[]} onOpenConversation={onOpenConversation} />
          <dl className="text-[13px]">
            {fact(tx('Modèle', 'Model'), [a.model ? '' : tx('par défaut :', 'default:'), model ? modelLabel(model) : gone ? `${gone.name} · ${gone.provider} · ${gone.why}` : tx('aucun modèle', 'no model'), a.locality === 'local' ? tx('(sur cet ordinateur seulement)', '(on this computer only)') : a.locality === 'cloud' ? tx('(en ligne seulement)', '(online only)') : ''].filter(Boolean).join(' '))}
            {a.project_ids.length > 0 && fact(tx('Projets', 'Projects'), a.project_ids.map((p) => projects.find((x) => x.id === p)?.name).filter(Boolean).join(', '))}
            {fact(
              tx('Initiative', 'Initiative'),
              a.proactivity.enabled
                ? `${{ discreet: tx('discret', 'discreet'), balanced: tx('équilibré', 'balanced'), eager: tx('très présent', 'very present') }[a.proactivity.level]}, ${a.proactivity.from} – ${a.proactivity.to}${d.check?.nextAt && a.status === 'active' ? ` · ${tx('prochaine vérification', 'next check')} ${fmtDate(d.check.nextAt)}` : ''}${(d.check?.slower || 1) > 1 ? ` · ${tx('ralenti à votre demande', 'slowed down as you asked')}` : ''}`
                : tx('il répond seulement quand vous lui parlez', 'it only answers when you talk to it')
            )}
            {fact(tx('Dépensé', 'Spent'), `${formatMoney(d.cost.today, display)} ${tx('aujourd’hui', 'today')}${a.daily_cap_usd > 0 ? ` / ${formatMoney(a.daily_cap_usd, display)}` : ''} · ${formatMoney(d.cost.month, display)} ${tx('ce mois-ci', 'this month')}`)}
            {d.channels.length > 0 && fact(tx('Joignable sur', 'Reachable on'), d.channels.map((c) => `${c.label}${c.kind === 'group' ? ` (${c.title})` : ''}`).join(', '))}
          </dl>
          <section>
            <h3 className="text-sm font-medium text-[var(--text-primary)] mb-1.5">{tx('Derniers travaux', 'Latest work')}</h3>
            {d.runs.length === 0 ? <p className="text-[13px] text-[var(--text-secondary)]">{tx('Aucun travail pour l’instant.', 'No work yet.')}</p> : <ul className="space-y-1.5">{d.runs.slice(0, 4).map((r) => <RunCard key={r.id} run={r} showTitle onOpenConversation={onOpenConversation} onChanged={load} />)}</ul>}
          </section>
        </div>
      )}
      {tab === 'goals' && (
        <div className="space-y-6">
          <Goals goals={d.goals} projects={projects} act={act} agents={[]} agentId={id} />
          <FollowUps items={d.items} goals={d.goals} act={act} agents={[]} agentId={id} />
        </div>
      )}
      {tab === 'memory' && (
        <div className="space-y-6">
          <Proposals proposed={d.proposed} act={act} agents={[]} onOpenConversation={onOpenConversation} />
          <Memories memories={d.memories} projects={projects} act={act} agents={[]} agentId={id} onOpenConversation={onOpenConversation} />
          <p className="text-xs text-[var(--text-secondary)]">
            {a.shared_memory ? tx('Il connaît aussi votre profil et la mémoire commune, dans l’écran Mémoire. Les autres agents ne voient pas cette page.', 'It also knows your profile and the shared memory, in the Memory screen. The other agents do not see this page.') : tx('Il ne connaît que cette page.', 'It only knows this page.')}
          </p>
          {files && <FileEditor path={`agents/${id}/TOOLS.md`} version={version} rows={6} help={tx('Comment il doit se servir de ses outils. Ce texte ne donne aucune autorisation.', 'How it should use its tools. This text gives no permission.')} />}
        </div>
      )}
      {tab === 'tasks' && <TasksView embedded agentId={id} tasks={d.tasks} projects={projects} models={models} skills={skills} locks={false} onRefresh={() => load()} onOpenConversation={onOpenConversation} />}
      {tab === 'watch' && <WatchPanel agentId={id} projects={projects} version={version} />}
      {tab === 'channels' && (
        <div className="space-y-3">
          {d.channels.length === 0 ? (
            <EmptyState title={tx('Pas encore joignable depuis une messagerie', 'Not reachable from a messaging application yet')} action={onOpenChannels && <button onClick={onOpenChannels} className={btn.secondary}>{tx('Relier un canal', 'Link a channel')}</button>}>
              {tx('Une fois Telegram relié, écrivez /use suivi de son nom pour lui parler.', 'Once Telegram is linked, send /use followed by its name to talk to it.')}
            </EmptyState>
          ) : (
            <>
              <ul className="text-sm text-[var(--text-primary)] space-y-1.5">
                {d.channels.map((c, i) => (
                  <li key={i}>
                    {c.label} · <span className="text-[var(--text-secondary)]">{c.kind === 'group' ? tx(`groupe « ${c.title} », sans accès à votre mémoire`, `group “${c.title}”, without access to your memory`) : tx('discussion privée', 'private chat')}</span>
                  </li>
                ))}
              </ul>
              {onOpenChannels && (
                <button onClick={onOpenChannels} className={btn.secondary}>
                  {tx('Gérer les canaux', 'Manage the channels')}
                </button>
              )}
            </>
          )}
        </div>
      )}
      {tab === 'permissions' && <Permissions version={version} agentId={id} />}
      {tab === 'history' && (
        <div className="space-y-6">
          <section>
            <h3 className="text-sm font-medium text-[var(--text-primary)] mb-1.5">{tx('Pourquoi il a parlé, ou s’est tu', 'Why it spoke, or kept quiet')}</h3>
            <Decisions decisions={d.decisions} />
          </section>
          <section>
            <h3 className="text-sm font-medium text-[var(--text-primary)] mb-1.5">{tx('Travaux', 'Work')}</h3>
            <ul className="space-y-1.5">
              {d.runs.map((r) => (
                <RunCard key={r.id} run={r} showTitle onOpenConversation={onOpenConversation} onChanged={load} />
              ))}
            </ul>
          </section>
        </div>
      )}
      {tab === 'settings' && <Settings key={`${a.id}:${a.version}`} agent={a} onReload={load} models={models} projects={projects} skills={skills} onSave={(patch) => change(api.saveAgent({ id, version: a.version, ...patch }))} />}
    </div>
  );
};

/** One save for the whole form, so that it is clear what is kept. */
const Settings: React.FC<{ agent: Agent; onReload: () => void; models: AIModel[]; projects: Project[]; skills: Skill[]; onSave: (patch: Partial<AgentDraft>) => Promise<boolean> }> = ({ agent, onReload, models, projects, skills, onSave }) => {
  const [patch, setPatch] = useState<Partial<AgentDraft>>({});
  const [saved, setSaved] = useState(false);
  const draft = { ...agent, ...patch } as AgentDraft;
  const set = (p: Partial<AgentDraft>) => {
    setSaved(false);
    setPatch((x) => ({ ...x, ...p }));
  };
  const section = (title: string, body: React.ReactNode) => (
    <section className="space-y-3 pb-5 border-b border-[var(--border-subtle)] last:border-0">
      <h3 className="text-sm font-semibold text-[var(--text-primary)]">{title}</h3>
      {body}
    </section>
  );
  return (
    <form
      className="space-y-5"
      data-testid="agent-settings"
      onSubmit={async (e) => {
        e.preventDefault();
        if (await onSave(patch)) {
          setPatch({});
          setSaved(true);
        }
      }}
    >
      {section(tx('Mission', 'Mission'), <MissionFields draft={draft} set={set} />)}
      {section(tx('Cerveau', 'Brain'), <BrainFields draft={draft} set={set} models={models} />)}
      {section(tx('Contexte', 'Context'), <ContextFields draft={draft} set={set} models={models} projects={projects} skills={skills} />)}
      {section(tx('Proactivité', 'Initiative'), <ProactivityFields draft={draft} set={set} />)}
      {section(tx('Contrôle', 'Control'), <ControlFields draft={draft} set={set} />)}
      {section(
        tx('Journal de sa liberté', 'Journal of its freedom'),
        <JournalPanel
          kind="agent"
          id={agent.id}
          freedom={agent.freedom}
          rules={Object.values(agent.perms).filter((r) => typeof r === 'object').length}
          onTakenBack={() => (setPatch(({ freedom: _f, perms: _p, execution_mode: _m, ...rest }) => rest), onReload())}
        />
      )}
      <AgentWarnings agent={patch.model === undefined && patch.locality === undefined ? draft : { ...draft, effective_model: undefined }} />
      <div className="sticky bottom-0 py-3 bg-[var(--bg-main)] flex items-center justify-end gap-3">
        <span role="status" className="text-xs text-[var(--text-secondary)]">
          {saved ? tx('Enregistré.', 'Saved.') : Object.keys(patch).length ? tx('Modifications non enregistrées', 'Unsaved changes') : ''}
        </span>
        <button type="submit" disabled={!Object.keys(patch).length} className={btn.primary}>
          {tx('Enregistrer', 'Save')}
        </button>
      </div>
    </form>
  );
};

export type { ScheduledTask };

// Managing the agents. Talking to one is done in its conversation: this screen only leads there.
import React, { useEffect, useRef, useState } from 'react';
import { ArrowLeft, Bot, Plus, Upload, X } from 'lucide-react';
import type { Agent, AgentStoredDraft, AIModel, MCPServer, Project, Skill } from '../types';
import { api, getCredentials } from '../services/api';
import { tx } from '../i18n';
import { AgentAvatar, agentState, ago } from './agents/shared';
import { AgentDetail, type AgentTab } from './agents/AgentDetail';
import { AgentBuilder } from './agents/builder/AgentBuilder';
import { Catalog } from './agents/CatalogView';
import { ChannelsPanel } from './agents/ChannelsPanel';
import { btn, EmptyState, ScreenHeader, Tabs } from './ui';

interface Props {
  models: AIModel[];
  projects: Project[];
  skills: Skill[];
  /** Changes when anything about the agents moves. */
  version: number;
  selected?: { id: string; tab?: AgentTab } | null;
  /** The builder: a new agent, one to change, or a draft. null: the list. */
  building: { agentId?: string; draftId?: string } | null;
  onBuild: (what: { agentId?: string; draftId?: string } | null) => void;
  onCreated: (conversationId: string) => void;
  onOpenSkills: () => void;
  servers: MCPServer[];
  onUpdateServers: (s: MCPServer[]) => void;
  onUpdateSkills: (s: Skill[]) => void;
  /** `first`: a message already written for the user, who sends it or not. */
  onOpenConversation: (id: string, first?: string) => void;
}

export const AgentsView: React.FC<Props> = ({ models, projects, skills, version, selected, building, onBuild, onCreated, onOpenSkills, servers, onUpdateServers, onUpdateSkills, onOpenConversation }) => {
  const onNew = () => onBuild({});
  const onComputer = getCredentials().kind === 'app';
  const [agents, setAgents] = useState<Agent[] | null>(null);
  const [current, setCurrent] = useState<string | null>(selected?.id || null);
  const [part, setPart] = useState<'agents' | 'catalog' | 'channels'>('agents');
  const [drafts, setDrafts] = useState<AgentStoredDraft[]>([]);
  const importer = useRef<HTMLInputElement>(null);
  const [error, setError] = useState('');

  useEffect(() => {
    api
      .agents()
      .then((r) => setAgents(r.agents))
      .catch(() => setAgents([]));
  }, [version]);
  useEffect(() => {
    if (selected?.id) setCurrent(selected.id);
  }, [selected]);

  useEffect(() => {
    if (onComputer && !building) api.agentDrafts().then((r) => setDrafts(r.drafts)).catch(() => {});
  }, [version, building]);

  if (!agents) return null;
  if (building && onComputer)
    return (
      <AgentBuilder
        key={`${building.agentId}:${building.draftId}`}
        {...building}
        models={models}
        projects={projects}
        skills={skills}
        agents={agents}
        onClose={() => onBuild(null)}
        onDone={(conversationId) => (conversationId ? onCreated(conversationId) : onBuild(null))}
        onOpenSkills={onOpenSkills}
        onOpenChannels={() => (onBuild(null), setPart('channels'))}
        onOpenDraft={(draftId) => onBuild({ draftId })}
        servers={servers}
        onUpdateServers={onUpdateServers}
        onUpdateSkills={onUpdateSkills}
        stamp={version}
      />
    );
  const readFile = async (f?: File) => {
    if (!f) return;
    setError('');
    try {
      const r = await api.importAgent(await f.text());
      setDrafts(r.drafts);
      onBuild({ draftId: r.id });
    } catch (e: any) {
      setError(e.message || String(e));
    }
  };
  const shown = agents.find((a) => a.id === current) || null;
  const archived = agents.filter((a) => a.status === 'archived');
  const line = (a: Agent) => {
    const s = agentState(a);
    return (
      <li key={a.id}>
        <button
          onClick={() => setCurrent(a.id)}
          aria-current={current === a.id ? 'true' : undefined}
          data-testid="agent-line"
          className={`w-full text-left p-2.5 rounded-[var(--radius-control)] flex items-start gap-3 ${current === a.id ? 'bg-[var(--bg-surface)]' : 'hover:bg-[var(--bg-surface)]'}`}
        >
          <AgentAvatar agent={a} size={32} />
          <span className="min-w-0 flex-1">
            <span className="flex items-baseline gap-2">
              <span className="text-sm text-[var(--text-primary)] truncate">{a.name}</span>
              <span className="ml-auto shrink-0 text-[11px] text-[var(--text-muted)]">{ago(a.last_activity)}</span>
            </span>
            {a.mission && <span className="block text-xs text-[var(--text-secondary)] truncate">{a.mission.split('\n')[0]}</span>}
            <span className={`block text-xs ${s.tone}`}>{s.text}</span>
          </span>
        </button>
      </li>
    );
  };

  return (
    <div className="flex-1 min-w-0 overflow-y-auto px-5 sm:px-8 py-6" data-testid="agents">
      <div className="max-w-5xl mx-auto space-y-5">
        <ScreenHeader
          title="Agents"
          context={tx('Chacun a sa mission, sa mémoire et son travail. Vous leur parlez dans Récents, comme dans n’importe quelle conversation.', 'Each has its mission, its memory and its work. You talk to them in Recents, like in any other chat.')}
          actions={
            onComputer && (
              <>
              <input ref={importer} type="file" accept=".json,application/json" hidden data-testid="agents-import" onChange={(e) => (void readFile(e.target.files?.[0]), (e.target.value = ''))} />
              <button onClick={() => importer.current?.click()} className={btn.ghost}>
                <Upload className="w-4 h-4" aria-hidden="true" /> {tx('Importer', 'Import')}
              </button>
              <button onClick={onNew} data-testid="agents-new" className={btn.primary}>
                <Plus className="w-4 h-4" aria-hidden="true" /> {tx('Nouvel agent', 'New agent')}
              </button>
              </>
            )
          }
        />
        {onComputer && (
          <Tabs
            tabs={[
              { id: 'agents', label: 'Agents' },
              { id: 'catalog', label: tx('Catalogue', 'Catalogue') },
              { id: 'channels', label: tx('Canaux', 'Channels') },
            ]}
            value={part}
            onChange={setPart}
            label="Agents"
          />
        )}
        {error && (
          <p role="alert" className="text-[13px] text-[var(--danger)]">
            {error}
          </p>
        )}
        {part === 'agents' && drafts.length > 0 && (
          <section aria-label={tx('Brouillons', 'Drafts')} data-testid="agent-drafts">
            <h2 className="text-xs text-[var(--text-secondary)]">{tx('Brouillons', 'Drafts')}</h2>
            <ul className="mt-1.5 flex flex-wrap gap-2">
              {drafts.map((d) => (
                <li key={d.id} className="flex items-center rounded-[var(--radius-control)] border border-[var(--border-subtle)]">
                  <button onClick={() => onBuild({ draftId: d.id })} className={btn.ghost}>
                    {d.spec.name || tx('Sans nom', 'Untitled')} <span className="text-xs font-normal text-[var(--text-muted)]">{ago(d.updated_at)}</span>
                  </button>
                  <button onClick={async () => setDrafts((await api.removeAgentDraft(d.id)).drafts)} aria-label={`${tx('Supprimer le brouillon', 'Delete the draft')} ${d.spec.name || ''}`} className={btn.icon}>
                    <X className="w-3.5 h-3.5" aria-hidden="true" />
                  </button>
                </li>
              ))}
            </ul>
          </section>
        )}
        {part === 'catalog' ? (
          <Catalog agents={agents} models={models} onAdded={onOpenConversation} onOpen={onOpenConversation} />
        ) : part === 'channels' ? (
          <ChannelsPanel agents={agents.filter((a) => a.status !== 'archived')} />
        ) : agents.length === 0 ? (
          <EmptyState
            icon={<Bot className="w-7 h-7" />}
            title={tx('Aucun agent pour le moment', 'No agent yet')}
            action={
              onComputer && (
                <>
                  <button onClick={() => setPart('catalog')} className={btn.primary} data-testid="open-catalog">
                    {tx('Voir le catalogue', 'See the catalogue')}
                  </button>
                  <button onClick={onNew} className={btn.secondary}>
                    {tx('Créer le premier', 'Create the first one')}
                  </button>
                </>
              )
            }
          >
            {tx('Un agent garde le fil : il connaît sa mission, travaille aux heures que vous fixez, et vous demande avant d’agir.', 'An agent keeps track: it knows its mission, works at the hours you set, and asks before it acts.')}
          </EmptyState>
        ) : (
          <div className="grid grid-cols-1 lg:grid-cols-[18rem_1fr] gap-6 items-start">
            <div className={shown ? 'hidden lg:block' : ''}>
              <ul className="space-y-px">{agents.filter((a) => a.status !== 'archived').map(line)}</ul>
              {archived.length > 0 && (
                <details className="mt-4">
                  <summary className="px-2.5 py-1 text-xs text-[var(--text-secondary)] cursor-pointer">{tx(`Archivés (${archived.length})`, `Archived (${archived.length})`)}</summary>
                  <ul className="mt-1 space-y-px">{archived.map(line)}</ul>
                </details>
              )}
            </div>
            <div className="min-w-0">
              {shown ? (
                <>
                  <button onClick={() => setCurrent(null)} className={`${btn.ghost} lg:hidden mb-3`}>
                    <ArrowLeft className="w-4 h-4" aria-hidden="true" /> {tx('Tous les agents', 'All agents')}
                  </button>
                  <AgentDetail
                    key={shown.id}
                    id={shown.id}
                    agents={agents}
                    models={models}
                    projects={projects}
                    skills={skills}
                    version={version}
                    initialTab={selected?.id === shown.id ? selected.tab : undefined}
                    onOpenConversation={onOpenConversation}
                    onOpenChannels={() => setPart('channels')}
                    onSelect={setCurrent}
                    onBuild={onComputer ? () => onBuild({ agentId: shown.id }) : undefined}
                  />
                </>
              ) : (
                <p className="hidden lg:block py-10 text-center text-[13px] text-[var(--text-secondary)]">{tx('Choisissez un agent pour voir ce qu’il sait, fait et attend.', 'Choose an agent to see what it knows, does and waits for.')}</p>
              )}
            </div>
          </div>
        )}
      </div>
    </div>
  );
};

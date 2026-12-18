// Managing the agents. Talking to one is done in its conversation: this screen only leads there.
import React, { useEffect, useState } from 'react';
import { ArrowLeft, Bot, Plus } from 'lucide-react';
import type { Agent, AIModel, Project, Skill } from '../types';
import { api, getCredentials } from '../services/api';
import { tx } from '../i18n';
import { AgentAvatar, agentState, ago } from './agents/shared';
import { AgentDetail, type AgentTab } from './agents/AgentDetail';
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
  onNew: () => void;
  /** `first`: a message already written for the user, who sends it or not. */
  onOpenConversation: (id: string, first?: string) => void;
}

export const AgentsView: React.FC<Props> = ({ models, projects, skills, version, selected, onNew, onOpenConversation }) => {
  const onComputer = getCredentials().kind === 'app';
  const [agents, setAgents] = useState<Agent[] | null>(null);
  const [current, setCurrent] = useState<string | null>(selected?.id || null);
  const [part, setPart] = useState<'agents' | 'catalog' | 'channels'>('agents');

  useEffect(() => {
    api
      .agents()
      .then((r) => setAgents(r.agents))
      .catch(() => setAgents([]));
  }, [version]);
  useEffect(() => {
    if (selected?.id) setCurrent(selected.id);
  }, [selected]);

  if (!agents) return null;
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
              <button onClick={onNew} data-testid="agents-new" className={btn.primary}>
                <Plus className="w-4 h-4" aria-hidden="true" /> {tx('Nouvel agent', 'New agent')}
              </button>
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

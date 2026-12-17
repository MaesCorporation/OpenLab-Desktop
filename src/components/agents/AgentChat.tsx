// What the conversation of an agent has more than another one: who it is, and everything about it one click away.
import React from 'react';
import { PanelRight, Pause, Play, X } from 'lucide-react';
import type { Agent, AIModel, Message, Project, Skill } from '../../types';
import { api, getCredentials } from '../../services/api';
import { formatMoney } from '../../lib/format';
import { useAppStore } from '../../store/appStore';
import { tx } from '../../i18n';
import { btn } from '../ui';
import { FeedbackButtons } from '../proactive/InboxList';
import { AgentDetail } from './AgentDetail';
import { useAgentWarnings } from './AgentWarnings';
import { AgentAvatar, agentState } from './shared';

export const AgentChatHeader: React.FC<{ agent: Agent; open: boolean; onToggle: () => void }> = ({ agent, open, onToggle }) => {
  const state = agentState(agent);
  const [warning] = useAgentWarnings(agent);
  const onComputer = getCredentials().kind === 'app';
  return (
    <div className="shrink-0 px-4 sm:px-8 py-2 border-b border-[var(--border-subtle)] flex items-center gap-3" data-testid="agent-header">
      <AgentAvatar agent={agent} size={28} />
      <div className="min-w-0">
        <h1 className="text-sm font-medium text-[var(--text-primary)] truncate">{agent.name}</h1>
        <p className={`text-xs truncate ${state.tone}`}>
          {state.text}
          {agent.mission && <span className="text-[var(--text-secondary)]"> · {agent.mission.split('\n')[0]}</span>}
        </p>
        {/* It must not look ready when it is not. */}
        {warning && agent.status !== 'archived' && (
          <p data-testid="agent-header-warning" title={warning.text} className="text-xs truncate text-[var(--warning)]">
            {warning.text}
          </p>
        )}
      </div>
      <div className="ml-auto flex items-center gap-1 shrink-0">
        {agent.status === 'active' && (
          <button onClick={() => api.changeAgent(agent.id, 'pause').catch(() => {})} title={tx('Mettre en pause', 'Pause')} aria-label={tx(`Mettre ${agent.name} en pause`, `Pause ${agent.name}`)} className={btn.icon}>
            <Pause className="w-4 h-4" aria-hidden="true" />
          </button>
        )}
        {agent.status === 'paused' && onComputer && (
          <button onClick={() => api.changeAgent(agent.id, 'resume').catch(() => {})} title={tx('Reprendre', 'Resume')} aria-label={tx(`Relancer ${agent.name}`, `Start ${agent.name} again`)} className={btn.icon}>
            <Play className="w-4 h-4" aria-hidden="true" />
          </button>
        )}
        <button onClick={onToggle} aria-expanded={open} title={tx('Ce qu’il sait et fait', 'What it knows and does')} aria-label={tx('Ce qu’il sait et fait', 'What it knows and does')} data-testid="agent-panel-toggle" className={btn.icon}>
          <PanelRight className="w-4 h-4" aria-hidden="true" />
        </button>
      </div>
    </div>
  );
};

export const AgentSidePanel: React.FC<{
  agent: Agent;
  agents: Agent[];
  models: AIModel[];
  projects: Project[];
  skills: Skill[];
  version: number;
  onClose: () => void;
  onOpenConversation: (id: string) => void;
  onOpenAgents: () => void;
}> = ({ agent, onClose, onOpenAgents, ...rest }) => (
  <aside aria-label={agent.name} data-testid="agent-panel" className="fixed inset-y-0 right-0 z-30 w-full sm:w-[26rem] lg:static lg:z-auto lg:w-[24rem] xl:w-[28rem] shrink-0 h-full border-l border-[var(--border-subtle)] bg-[var(--bg-main)] overflow-y-auto">
    <div className="flex items-center justify-between px-4 pt-3">
      <button onClick={onOpenAgents} className={btn.ghost}>
        {tx('Gérer les agents', 'Manage the agents')}
      </button>
      <button onClick={onClose} aria-label={tx('Fermer le panneau', 'Close the panel')} className={btn.icon}>
        <X className="w-4 h-4" aria-hidden="true" />
      </button>
    </div>
    <div className="px-4 pb-6 pt-2">
      <AgentDetail id={agent.id} beside onOpenChannels={onOpenAgents} {...rest} />
    </div>
  </aside>
);

/** Under a message the agent sent by itself: why, what it cost, and what the user thinks of it. */
export const WhyLine: React.FC<{ message: Message; onStarted?: () => void }> = ({ message, onStarted }) => {
  const display = useAppStore((s) => s.usageDisplay);
  const [started, setStarted] = React.useState<number[]>([]);
  const m = message.meta;
  if (!m?.proactive) return null;
  return (
    <div className="mt-1.5 space-y-1.5" data-testid="why">
      {m.actions && m.actions.length > 0 && m.notificationId && (
        <div className="flex flex-wrap gap-2">
          {m.actions.map((a, i) => (
            <button
              key={i}
              title={a.prompt}
              disabled={started.includes(i)}
              onClick={async () => {
                setStarted((x) => [...x, i]);
                await api.startProposal(m.notificationId!, i).catch(() => setStarted((x) => x.filter((n) => n !== i)));
                onStarted?.();
              }}
              className={btn.secondary}
            >
              {started.includes(i) ? tx('Lancé', 'Started') : a.title}
            </button>
          ))}
        </div>
      )}
      <div className="flex flex-wrap items-center gap-x-2 text-xs text-[var(--text-secondary)]">
        <span>
          {tx('Pourquoi je te parle :', 'Why I am writing:')} {m.why || tx('travail que vous m’avez confié', 'work you gave me')}
          {typeof m.costUsd === 'number' && m.costUsd > 0 && ` · ${formatMoney(m.costUsd, display)}`}
        </span>
        {m.notificationId && <FeedbackButtons id={m.notificationId} />}
      </div>
    </div>
  );
};

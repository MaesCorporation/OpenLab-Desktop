// What waits for the user, what is going on, what happened, and whether everything works.
import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { CheckCircle2, Search } from 'lucide-react';
import type { Agent, AgentDecision, AgentRun, InboxItem, MemoryData, ToolApproval } from '../../types';
import { api, getCredentials } from '../../services/api';
import { useSecureSurface } from '../../extensions/registry';
import { tx } from '../../i18n';
import { btn, EmptyState, field, Screen, Tabs } from '../ui';
import { AgentAvatar, agentState } from '../agents/shared';
import { Decisions } from '../agents/AgentDetail';
import { Proposals } from '../memory/sections';
import { ApprovalCard } from './ApprovalCard';
import { HealthPanel } from './HealthPanel';
import { InboxList, needsUser } from './InboxList';
import { Permissions } from './Permissions';
import { RunCard } from './RunCard';
import { SearchHistory } from './SearchHistory';
import { SkillHistory } from './SkillHistory';

type Tab = 'todo' | 'running' | 'history' | 'permissions' | 'health';

interface Props {
  approvals: ToolApproval[];
  onApprovalResolved: (id: string) => void;
  agents: Agent[];
  /** Change when a run moves, when a message arrives or is read, when the memory changes. */
  version: number;
  inboxVersion: number;
  memoryVersion: number;
  sourcesVersion: number;
  searchesVersion: number;
  onOpenConversation: (id: string) => void;
  onNewAgent: () => void;
}

export const ActivityView: React.FC<Props> = ({ approvals, onApprovalResolved, agents, version, inboxVersion, memoryVersion, sourcesVersion, searchesVersion, onOpenConversation, onNewAgent }) => {
  const onComputer = getCredentials().kind === 'app';
  const [tab, setTab] = useState<Tab>('todo');
  const [items, setItems] = useState<InboxItem[] | null>(null);
  const [memory, setMemory] = useState<MemoryData | null>(null);
  const [runs, setRuns] = useState<AgentRun[]>([]);
  const [error, setError] = useState('');
  useSecureSurface(approvals.length > 0);

  // Requests have their own cards, and suggestions of memories theirs.
  const keep = useCallback((r: { notifications: InboxItem[] }) => setItems(r.notifications.filter((n) => n.kind !== 'approval' && n.dedupe_key !== 'memory-proposed')), []);
  useEffect(() => {
    api
      .inbox()
      .then(keep)
      .catch((e) => setError(e.message));
  }, [keep, inboxVersion]);
  useEffect(() => {
    api
      .memory()
      .then(setMemory)
      .catch(() => {});
  }, [memoryVersion]);
  const loadRuns = useCallback(() => {
    api
      .listRuns(200)
      .then((r) => setRuns(r.runs))
      .catch(() => {});
  }, []);
  useEffect(loadRuns, [loadRuns, version]);

  const act = async (p: Promise<MemoryData>) => {
    setError('');
    try {
      setMemory(await p);
      return true;
    } catch (e: any) {
      setError(e.message || String(e));
      return false;
    }
  };

  const unread = (items || []).filter((n) => !n.read_at);
  const todo = unread.filter(needsUser);
  const news = unread.filter((n) => !needsUser(n));
  const proposed = memory?.proposed || [];
  const active = runs.filter((r) => ['queued', 'running', 'waiting_approval'].includes(r.status));
  const waiting = approvals.length + proposed.length + todo.length;

  return (
    <Screen title={tx('Activité', 'Activity')} testId="activity">
      {error && (
        <p role="alert" className="text-sm text-[var(--danger)]">
          {error}
        </p>
      )}
      <Tabs
        label={tx('Activité', 'Activity')}
        value={tab}
        onChange={setTab}
        tabs={[
          { id: 'todo', label: tx('À traiter', 'To do'), count: waiting },
          { id: 'running', label: tx('En cours', 'In progress'), count: active.length },
          { id: 'history', label: tx('Historique', 'History') },
          ...(onComputer ? [{ id: 'permissions' as const, label: tx('Autorisations', 'Permissions') }] : []),
          { id: 'health', label: tx('Santé', 'Health') },
        ]}
      />

      {tab === 'todo' && items && (
        <div className="space-y-6">
          {approvals.length > 0 && (
            <section className="space-y-3">
              {approvals.map((a) => (
                <ApprovalCard key={a.id} approval={a} onResolved={onApprovalResolved} />
              ))}
            </section>
          )}
          <Proposals proposed={proposed} act={act} agents={agents} onOpenConversation={onOpenConversation} />
          {todo.length > 0 && <InboxList items={todo} agents={agents} onChanged={keep} onOpenConversation={onOpenConversation} />}
          {news.length > 0 && (
            <section>
              <div className="flex items-center justify-between gap-3">
                <h2 className="text-sm font-medium text-[var(--text-primary)]">{tx('À lire', 'To read')}</h2>
                <button onClick={async () => keep(await api.markInbox(news.map((n) => n.id), 'read'))} className={btn.ghost}>
                  {tx('Tout marquer comme lu', 'Mark all as read')}
                </button>
              </div>
              <InboxList items={news} agents={agents} onChanged={keep} onOpenConversation={onOpenConversation} />
            </section>
          )}
          {waiting === 0 && news.length === 0 && (
            <EmptyState
              icon={<CheckCircle2 className="w-7 h-7" />}
              title={tx('Rien ne vous attend', 'Nothing is waiting for you')}
              action={
                onComputer &&
                agents.length === 0 && (
                  <button onClick={onNewAgent} className={btn.secondary}>
                    {tx('Créer un agent', 'Create an agent')}
                  </button>
                )
              }
            >
              {tx('Les demandes d’accord, les souvenirs proposés et les erreurs arrivent ici.', 'Requests for consent, suggested memories and errors come here.')}
            </EmptyState>
          )}
        </div>
      )}

      {tab === 'running' && (
        <div className="space-y-6">
          {active.length === 0 ? (
            <EmptyState title={tx('Aucun travail en cours', 'No work in progress')}>{tx('Les tâches, les relances et les messages reçus apparaissent ici pendant qu’ils sont traités.', 'Tasks, follow-ups and received messages show up here while they are handled.')}</EmptyState>
          ) : (
            <ul className="space-y-1.5">
              {active.map((r) => (
                <RunCard key={r.id} run={r} agent={agents.find((a) => a.id === r.agent_id)} showTitle onOpenConversation={onOpenConversation} onChanged={loadRuns} />
              ))}
            </ul>
          )}
          {agents.length > 0 && (
            <section>
              <h2 className="text-sm font-medium text-[var(--text-primary)] mb-1">{tx('Vos agents', 'Your agents')}</h2>
              <ul>
                {agents.map((a) => (
                  <li key={a.id} className="py-2 flex items-center gap-3 border-b border-[var(--border-subtle)] last:border-0">
                    <AgentAvatar agent={a} size={24} />
                    <button onClick={() => onOpenConversation(a.conversation_id)} className="text-sm text-[var(--text-primary)] hover:underline truncate">
                      {a.name}
                    </button>
                    <span className={`ml-auto text-xs ${agentState(a).tone}`}>{agentState({ ...a, waiting: active.filter((r) => r.agent_id === a.id && r.status === 'waiting_approval').length, running: active.filter((r) => r.agent_id === a.id && r.status === 'running').length }).text}</span>
                  </li>
                ))}
              </ul>
            </section>
          )}
        </div>
      )}

      {tab === 'history' && <History runs={runs} items={items || []} agents={agents} version={version} searchesVersion={searchesVersion} onChanged={keep} onOpenConversation={onOpenConversation} />}
      {tab === 'permissions' && <Permissions version={version} />}
      {tab === 'health' && <HealthPanel version={version + inboxVersion + sourcesVersion} />}
    </Screen>
  );
};

type What = 'runs' | 'messages' | 'decisions' | 'searches' | 'skills';
const PERIODS = { day: 1, week: 7, month: 30, all: 0 } as const;
/** '' for no limit. */
const daysAgo = (n: number) => (n ? new Date(Date.now() - n * 86_400_000).toISOString() : '');

const History: React.FC<{
  runs: AgentRun[];
  items: InboxItem[];
  agents: Agent[];
  version: number;
  searchesVersion: number;
  onChanged: (r: { notifications: InboxItem[] }) => void;
  onOpenConversation: (id: string) => void;
}> = ({ runs, items, agents, version, searchesVersion, onChanged, onOpenConversation }) => {
  const [what, setWhat] = useState<What>('runs');
  const [who, setWho] = useState('*');
  const [state, setState] = useState('*');
  const [period, setPeriod] = useState<keyof typeof PERIODS>('all');
  const [query, setQuery] = useState('');
  const [decisions, setDecisions] = useState<AgentDecision[]>([]);
  useEffect(() => {
    if (what !== 'decisions') return;
    api
      .decisions(200)
      .then((r) => setDecisions(r.decisions))
      .catch(() => {});
  }, [what, version]);

  const since = daysAgo(PERIODS[period]);
  const q = query.trim().toLowerCase();
  const ok = (agent: string | undefined, at: string, ...texts: (string | undefined | null)[]) => (who === '*' || (agent || '') === who) && at >= since && (!q || texts.join(' ').toLowerCase().includes(q));
  const shownRuns = useMemo(() => runs.filter((r) => r.finished_at && (state === '*' || (state === 'failed' ? ['failed', 'interrupted'].includes(r.status) : r.status === state)) && ok(r.agent_id, r.created_at, r.title, r.output_text, r.error_message)), [runs, who, state, period, q]);
  const shownItems = items.filter((n) => ok(n.agent_id, n.updated_at, n.title, n.body));
  const shownDecisions = decisions.filter((d) => ok(d.agent_id, d.at, d.reason, d.trigger));
  const select = `${field} !w-auto !py-1.5`;
  const empty = { runs: shownRuns, messages: shownItems, decisions: shownDecisions, searches: null, skills: null }[what]?.length === 0;

  return (
    <div className="space-y-4" data-testid="history">
      <div className="flex flex-wrap gap-2">
        <select value={what} onChange={(e) => setWhat(e.target.value as What)} aria-label={tx('Type', 'Type')} className={select}>
          <option value="runs">{tx('Travaux', 'Work')}</option>
          <option value="messages">{tx('Messages', 'Messages')}</option>
          <option value="decisions">{tx('Décisions des agents', 'Decisions of the agents')}</option>
          <option value="searches">{tx('Recherches web', 'Web searches')}</option>
          <option value="skills">Skills</option>
        </select>
        {what === 'runs' && (
          <select value={state} onChange={(e) => setState(e.target.value)} aria-label={tx('État', 'State')} className={select}>
            <option value="*">{tx('Tous les états', 'Any state')}</option>
            <option value="succeeded">{tx('Réussis', 'Succeeded')}</option>
            <option value="failed">{tx('En échec', 'Failed')}</option>
            <option value="cancelled">{tx('Annulés', 'Cancelled')}</option>
          </select>
        )}
        {agents.length > 0 && (
          <select value={who} onChange={(e) => setWho(e.target.value)} aria-label="Agent" className={select}>
            <option value="*">{tx('Tous les agents', 'All agents')}</option>
            <option value="">{tx('Sans agent', 'No agent')}</option>
            {agents.map((a) => (
              <option key={a.id} value={a.id}>
                {a.name}
              </option>
            ))}
          </select>
        )}
        <select value={period} onChange={(e) => setPeriod(e.target.value as keyof typeof PERIODS)} aria-label={tx('Période', 'Period')} className={select}>
          <option value="all">{tx('Depuis le début', 'From the start')}</option>
          <option value="day">{tx('24 dernières heures', 'Last 24 hours')}</option>
          <option value="week">{tx('7 derniers jours', 'Last 7 days')}</option>
          <option value="month">{tx('30 derniers jours', 'Last 30 days')}</option>
        </select>
        <div className="relative flex-1 min-w-40">
          <Search className="w-3.5 h-3.5 absolute left-3 top-1/2 -translate-y-1/2 text-[var(--text-muted)]" aria-hidden="true" />
          <input value={query} onChange={(e) => setQuery(e.target.value)} placeholder={tx('Chercher…', 'Search…')} aria-label={tx('Chercher', 'Search')} className={`${field} !pl-8 !py-1.5`} />
        </div>
      </div>
      {empty && <p className="py-6 text-center text-[13px] text-[var(--text-secondary)]">{tx('Rien à montrer avec ces filtres.', 'Nothing to show with these filters.')}</p>}
      {what === 'runs' && (
        <ul className="space-y-1.5">
          {shownRuns.map((r) => (
            <RunCard key={r.id} run={r} agent={agents.find((a) => a.id === r.agent_id)} showTitle onOpenConversation={onOpenConversation} />
          ))}
        </ul>
      )}
      {what === 'messages' && <InboxList items={shownItems} agents={agents} onChanged={onChanged} onOpenConversation={onOpenConversation} />}
      {what === 'searches' && <SearchHistory agents={agents} version={searchesVersion} keep={(s) => ok(s.agent_id, s.at, s.query, s.detail)} />}
      {what === 'skills' && <SkillHistory agents={agents} version={searchesVersion} keep={(e) => ok(e.agent_id, e.at, e.name, e.detail)} />}
      {what === 'decisions' && !empty && <Decisions decisions={shownDecisions} agents={agents} />}
    </div>
  );
};

import React, { useCallback, useEffect, useState } from 'react';
import { ShieldCheck } from 'lucide-react';
import type { AgentRun, Project, ToolApproval, ToolGrant } from '../../types';
import { api } from '../../services/api';
import { useSecureSurface } from '../../extensions/registry';
import { tx, txMap } from '../../i18n';
import { ApprovalCard, toolLabel } from './ApprovalCard';
import { HealthPanel } from './HealthPanel';
import { InboxList } from './InboxList';
import { fmtDate, RunCard } from './RunCard';
import { WatchPanel } from './WatchPanel';

type Tab = 'todo' | 'runs' | 'sources' | 'permissions' | 'health';

const DECISION = txMap({
  executed: ['acceptée', 'allowed'],
  approved: ['acceptée', 'allowed'],
  executing: ['en cours', 'running'],
  failed: ['acceptée, en échec', 'allowed, failed'],
  denied: ['refusée', 'denied'],
  expired: ['sans réponse', 'not answered'],
});
const BY = txMap({ desktop: ['sur l’ordinateur', 'on the computer'], paired_device: ['sur un appareil', 'on a device'], telegram: ['sur Telegram', 'on Telegram'] });

interface ActivityViewProps {
  approvals: ToolApproval[];
  onApprovalResolved: (id: string) => void;
  /** Changes when a run moves. */
  version: number;
  /** Changes when a message arrives or is read. */
  inboxVersion: number;
  sourcesVersion: number;
  projects: Project[];
  onOpenConversation: (id: string) => void;
}

/** What the agent did and what it waits for. */
export const ActivityView: React.FC<ActivityViewProps> = ({ approvals, onApprovalResolved, version, inboxVersion, sourcesVersion, projects, onOpenConversation }) => {
  const [tab, setTab] = useState<Tab>('todo');
  const onComputer = Boolean((window as any).electronAPI);
  useSecureSurface(approvals.length > 0);

  const tabs: [Tab, string][] = [
    ['todo', tx('À traiter', 'To do')],
    ['runs', tx('Exécutions', 'Runs')],
    ['sources', tx('Surveillance', 'Watching')],
    ...(onComputer ? ([['permissions', tx('Autorisations', 'Permissions')]] as [Tab, string][]) : []),
    ['health', tx('Santé', 'Health')],
  ];

  return (
    <div className="flex-1 overflow-y-auto px-5 sm:px-8 py-6" data-testid="activity">
      <div className="max-w-4xl mx-auto space-y-5">
        <h1 className="text-xl font-semibold tracking-tight text-[var(--text-primary)]">{tx('Activité', 'Activity')}</h1>
        <div role="tablist" className="flex flex-wrap gap-1 border-b border-[var(--border-subtle)]">
          {tabs.map(([id, label]) => (
            <button
              key={id}
              role="tab"
              aria-selected={tab === id}
              onClick={() => setTab(id)}
              className={`px-3 py-2 text-sm border-b-2 -mb-px ${
                tab === id ? 'border-[var(--accent)] text-[var(--text-primary)]' : 'border-transparent text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
              }`}
            >
              {label}
              {id === 'todo' && approvals.length > 0 && ` (${approvals.length})`}
            </button>
          ))}
        </div>

        {tab === 'todo' && (
          <div className="space-y-3">
            {approvals.map((a) => (
              <ApprovalCard key={a.id} approval={a} onResolved={onApprovalResolved} />
            ))}
            <InboxList version={inboxVersion} onOpenConversation={onOpenConversation} />
          </div>
        )}
        {tab === 'runs' && <Runs version={version} onOpenConversation={onOpenConversation} />}
        {tab === 'sources' && <WatchPanel projects={projects} version={sourcesVersion} />}
        {tab === 'health' && <HealthPanel version={version + inboxVersion + sourcesVersion} />}
        {tab === 'permissions' && <Permissions version={version} />}
      </div>
    </div>
  );
};

const Runs: React.FC<{ version: number; onOpenConversation: (id: string) => void }> = ({ version, onOpenConversation }) => {
  const [runs, setRuns] = useState<AgentRun[] | null>(null);
  const load = useCallback(() => {
    api
      .listRuns(100)
      .then((r) => setRuns(r.runs))
      .catch(() => setRuns([]));
  }, []);
  useEffect(load, [load, version]);
  if (!runs) return null;
  if (!runs.length) return <p className="text-sm text-[var(--text-secondary)]">{tx('Aucune exécution pour l’instant.', 'No runs yet.')}</p>;
  return (
    <ul className="space-y-2 p-3 rounded-2xl bg-[var(--bg-surface)] border border-[var(--border-subtle)]">
      {runs.map((r) => (
        <RunCard key={r.id} run={r} showTitle onOpenConversation={onOpenConversation} onChanged={load} />
      ))}
    </ul>
  );
};

const Permissions: React.FC<{ version: number }> = ({ version }) => {
  const [data, setData] = useState<{ grants: ToolGrant[]; history: ToolApproval[] }>({ grants: [], history: [] });
  useEffect(() => {
    api
      .grants()
      .then(setData)
      .catch(() => {});
  }, [version]);
  const change = async (action: 'revoke' | 'convert' | 'revoke-all', id?: string) => setData(await api.changeGrant(action, id));
  const scopeName = (g: ToolGrant) =>
    g.scope === 'global' ? tx('partout', 'everywhere') : `${{ project: tx('projet', 'project'), task: tx('tâche', 'task'), goal: tx('objectif', 'goal') }[g.scope]} « ${g.scopeName} »`;
  return (
    <div className="space-y-6">
      <section className="space-y-2">
        <div className="flex items-center justify-between gap-3">
          <h2 className="text-sm font-medium text-[var(--text-primary)]">{tx('Ce qui est autorisé sans demander', 'Allowed without asking')}</h2>
          {data.grants.length > 0 && (
            <button onClick={() => change('revoke-all')} className="text-xs text-[var(--danger)] hover:underline">
              {tx('Tout retirer', 'Revoke all')}
            </button>
          )}
        </div>
        {data.grants.length === 0 && <p className="text-sm text-[var(--text-secondary)]">{tx('Aucune autorisation durable.', 'No lasting permission.')}</p>}
        <ul className="space-y-2">
          {data.grants.map((g) => (
            <li key={g.id} className="p-3 rounded-xl bg-[var(--bg-surface)] border border-[var(--border-subtle)] flex items-start gap-3 text-xs">
              <ShieldCheck className={`w-4 h-4 shrink-0 ${g.legacy ? 'text-[var(--warning)]' : 'text-[var(--success)]'}`} aria-hidden="true" />
              <div className="min-w-0 flex-1 text-[var(--text-secondary)]">
                <span className="text-[var(--text-primary)]">{toolLabel(g.tool)}</span> · {g.summary} · {scopeName(g)}
                <div className="text-[var(--text-muted)] mt-0.5">
                  {g.legacy
                    ? tx('Ancienne autorisation : sans limite ni fin.', 'Old permission: no limit and no end.')
                    : tx(
                        `Jusqu’au ${fmtDate(g.expiresAt)} · utilisée ${g.usesCount} fois${g.maxUses ? ` sur ${g.maxUses}` : ''}`,
                        `Until ${fmtDate(g.expiresAt)} · used ${g.usesCount}${g.maxUses ? ` of ${g.maxUses}` : ''} times`
                      )}
                </div>
              </div>
              {g.legacy && (
                <button onClick={() => change('convert', g.id)} className="text-[var(--accent)] hover:underline shrink-0">
                  {tx('Limiter à 30 jours', 'Limit to 30 days')}
                </button>
              )}
              <button onClick={() => change('revoke', g.id)} className="text-[var(--danger)] hover:underline shrink-0">
                {tx('Retirer', 'Revoke')}
              </button>
            </li>
          ))}
        </ul>
      </section>
      <section className="space-y-2">
        <h2 className="text-sm font-medium text-[var(--text-primary)]">{tx('Décisions passées', 'Past decisions')}</h2>
        <ul className="space-y-1.5">
          {data.history.map((a) => (
            <li key={a.id} className="text-xs text-[var(--text-secondary)]">
              <span className="text-[var(--text-muted)]">{fmtDate(a.decidedAt || a.createdAt)}</span> · {toolLabel(a.tool)} · {DECISION[a.status || ''] || a.status}{' '}
              {a.decidedBy && BY[a.decidedBy]}
              <code className="block truncate text-[var(--text-muted)]">{JSON.stringify(a.args)}</code>
            </li>
          ))}
        </ul>
      </section>
    </div>
  );
};

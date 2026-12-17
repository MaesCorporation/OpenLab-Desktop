import React, { useState } from 'react';
import { ChevronDown, ChevronRight, Square } from 'lucide-react';
import type { Agent, AgentRun, AgentRunStep } from '../../types';
import { api } from '../../services/api';
import { useAppStore } from '../../store/appStore';
import { formatMoney, plainText } from '../../lib/format';
import { tx, txMap } from '../../i18n';

export const fmtDate = (iso?: string | null) => (iso ? new Date(iso).toLocaleString(tx('fr-FR', 'en-US'), { dateStyle: 'medium', timeStyle: 'short' }) : '—');

const STATUS = txMap({
  queued: ['en attente', 'queued'],
  running: ['en cours', 'running'],
  waiting_approval: ['attend votre accord', 'needs your consent'],
  succeeded: ['réussie', 'succeeded'],
  failed: ['échouée', 'failed'],
  cancelled: ['annulée', 'cancelled'],
  interrupted: ['interrompue', 'interrupted'],
  suspended: ['suspendue', 'suspended'],
});
const TRIGGER = txMap({
  manual: ['manuelle', 'manual'],
  schedule: ['planifiée', 'scheduled'],
  'catch-up': ['rattrapage', 'catch-up'],
  heartbeat: ['vérification', 'check-up'],
  follow_up: ['relance', 'follow-up'],
  event: ['événement', 'event'],
  delegated: ['sous-tâche', 'subtask'],
  channel: ['message reçu', 'message received'],
});
const TONE: Record<string, string> = {
  succeeded: 'text-[var(--success)]',
  failed: 'text-[var(--danger)]',
  interrupted: 'text-[var(--danger)]',
  waiting_approval: 'text-[var(--warning)]',
};

const duration = (from?: string | null, to?: string | null) => {
  if (!from || !to) return '';
  const s = Math.max(0, Math.round((Date.parse(to) - Date.parse(from)) / 1000));
  return s < 60 ? `${s} s` : `${Math.floor(s / 60)} min ${s % 60} s`;
};

/** One run: how it went, what it cost, what it did. */
export const RunCard: React.FC<{ run: AgentRun; agent?: Agent; showTitle?: boolean; onOpenConversation?: (id: string) => void; onChanged?: () => void }> = ({
  run,
  agent,
  showTitle,
  onOpenConversation,
  onChanged,
}) => {
  const display = useAppStore((s) => s.usageDisplay);
  const [steps, setSteps] = useState<AgentRunStep[] | null>(null);
  const active = ['queued', 'running', 'waiting_approval'].includes(run.status);
  const late = run.scheduled_for && run.started_at ? Date.parse(run.started_at) - Date.parse(run.scheduled_for) : 0;
  return (
    <li className="p-3 rounded-[var(--radius-control)] border border-[var(--border-subtle)] text-xs" data-testid="run" data-status={run.status}>
      <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-[var(--text-secondary)]">
        {agent && <span>{agent.name}</span>}
        {showTitle && <span className="text-[13px] text-[var(--text-primary)] font-medium">{run.title}</span>}
        <span className={TONE[run.status] || 'text-[var(--text-secondary)]'}>{STATUS[run.status] || run.status}</span>
        <span>{fmtDate(run.started_at || run.created_at)}</span>
        <span>{TRIGGER[run.trigger] || run.trigger}</span>
        {late > 120_000 && <span>{tx(`${Math.round(late / 60_000)} min de retard`, `${Math.round(late / 60_000)} min late`)}</span>}
        {run.attempt > 1 && <span>{tx(`essai ${run.attempt} sur ${run.max_attempts}`, `try ${run.attempt} of ${run.max_attempts}`)}</span>}
        {run.finished_at && <span>{duration(run.started_at, run.finished_at)}</span>}
        {run.cost_usd !== null && <span>{formatMoney(run.cost_usd, display)}</span>}
        {run.nothing_new && <span>{tx('rien de nouveau', 'nothing new')}</span>}
        {run.conversation_id && onOpenConversation && (
          <button onClick={() => onOpenConversation(run.conversation_id)} className="text-[var(--accent)] hover:underline">
            {tx('ouvrir la conversation', 'open the conversation')}
          </button>
        )}
        <button
          onClick={async () => setSteps(steps ? null : (await api.getRun(run.id)).steps)}
          aria-expanded={Boolean(steps)}
          className="flex items-center gap-0.5 hover:text-[var(--text-primary)]"
        >
          {steps ? <ChevronDown className="w-3 h-3" aria-hidden="true" /> : <ChevronRight className="w-3 h-3" aria-hidden="true" />}
          {tx('détail', 'details')}
        </button>
        {active && (
          <button
            onClick={async () => {
              await api.cancelRun(run.id);
              onChanged?.();
            }}
            className="ml-auto flex items-center gap-1 px-2 py-0.5 rounded border border-[var(--border-subtle)] text-[var(--text-secondary)] hover:text-[var(--danger)]"
          >
            <Square className="w-3 h-3" aria-hidden="true" /> {tx('Annuler', 'Cancel')}
          </button>
        )}
      </div>
      {(run.error_message || run.output_text) && (
        <p className={`whitespace-pre-wrap line-clamp-4 mt-1 ${run.error_message ? 'text-[var(--danger)]' : 'text-[var(--text-secondary)]'}`}>
          {run.error_message || plainText(run.output_text)}
        </p>
      )}
      {steps && (
        <div className="mt-2 pt-2 border-t border-[var(--border-subtle)] space-y-1.5 text-[var(--text-secondary)]">
          {run.model && (
            <p>
              {tx('Modèle :', 'Model:')} <code>{run.model}</code> {run.route_reason && `(${run.route_reason})`}
            </p>
          )}
          {run.unavailable.length > 0 && (
            <p>
              {tx('Outils indisponibles :', 'Unavailable tools:')} {run.unavailable.map((u) => `${u.name} (${u.reason})`).join(', ')}
            </p>
          )}
          <ol className="space-y-1">
            {steps.map((s) => (
              <li key={s.id}>
                <span className="text-[var(--text-muted)]">{s.seq}.</span> <code>{s.name || s.type}</code> · {STATUS[s.status] || s.status}{' '}
                {duration(s.started_at, s.finished_at)}
                {s.input_json_redacted && <code className="block truncate text-[var(--text-muted)]">{s.input_json_redacted}</code>}
                {s.error_message && <span className="block text-[var(--danger)]">{s.error_message}</span>}
              </li>
            ))}
          </ol>
        </div>
      )}
    </li>
  );
};

// Messages of the agents: who, what, why, when, and what can be done about it.
import React, { useState } from 'react';
import { AlertTriangle, Bell, CircleDollarSign, Lightbulb, MessageSquareText, Play, X } from 'lucide-react';
import type { Agent, InboxItem } from '../../types';
import { api } from '../../services/api';
import { tx } from '../../i18n';
import { btn } from '../ui';
import { plainText } from '../../lib/format';
import { ago } from '../agents/shared';

const icons = (): Record<string, React.ReactNode> => ({
  error: <AlertTriangle className="w-4 h-4 text-[var(--danger)]" aria-label={tx('Erreur', 'Error')} />,
  budget: <CircleDollarSign className="w-4 h-4 text-[var(--warning)]" aria-label="Budget" />,
  insight: <Lightbulb className="w-4 h-4" aria-hidden="true" />,
  reminder: <Bell className="w-4 h-4" aria-label={tx('Rappel', 'Reminder')} />,
});

/** Does it ask for a decision, or report a failure? The rest can simply be read. */
export const needsUser = (n: InboxItem) =>
  ['error', 'budget', 'reminder'].includes(n.kind) || (n.kind === 'insight' && Boolean(n.payload?.ask || (n.payload?.actions?.length && !n.payload.started)));

export const FeedbackButtons: React.FC<{ id: string; given?: string; onDone?: (r: { notifications: InboxItem[] }) => void }> = ({ id, given = '', onDone }) => {
  const [said, setSaid] = useState(given);
  const [answer, setAnswer] = useState('');
  const judge = async (kind: 'useful' | 'useless' | 'less') => {
    setSaid(kind);
    try {
      const r = await api.judgeMessage(id, kind);
      setAnswer(r.text);
      onDone?.(r);
    } catch {
      setSaid(given);
    }
  };
  if (answer || said)
    return (
      <span role="status" className="text-xs text-[var(--text-secondary)]">
        {answer ||
          { useful: tx('Jugé utile', 'Marked useful'), useless: tx('Jugé inutile', 'Marked not useful'), less: tx('Moins souvent', 'Less often') }[said]}
      </span>
    );
  return (
    <span className="flex flex-wrap gap-1">
      {(
        [
          ['useful', tx('Utile', 'Useful')],
          ['useless', tx('Pas utile', 'Not useful')],
          ['less', tx('Moins souvent', 'Less often')],
        ] as const
      ).map(([k, l]) => (
        <button
          key={k}
          onClick={() => judge(k)}
          className="px-1.5 py-1 rounded text-xs text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-surface)]"
        >
          {l}
        </button>
      ))}
    </span>
  );
};

interface Props {
  items: InboxItem[];
  agents: Agent[];
  onChanged: (r: { notifications: InboxItem[] }) => void;
  onOpenConversation: (id: string) => void;
}

export const InboxList: React.FC<Props> = ({ items, agents, onChanged, onOpenConversation }) => {
  const mark = async (id: string, status: 'read' | 'dismissed') => onChanged(await api.markInbox([id], status));
  return (
    <ul data-testid="inbox">
      {items.map((n) => {
        const agent = agents.find((a) => a.id === n.agent_id);
        return (
          <li key={n.id} data-testid="inbox-item" className="py-3 flex items-start gap-3 border-b border-[var(--border-subtle)] last:border-0">
            <span className="mt-0.5 shrink-0 text-[var(--text-secondary)]">
              {icons()[n.kind] || <MessageSquareText className="w-4 h-4" aria-hidden="true" />}
            </span>
            <div className="min-w-0 flex-1 space-y-1">
              <p className={`text-sm text-[var(--text-primary)] ${n.read_at ? '' : 'font-medium'}`}>
                {agent && <span className="text-[var(--text-secondary)] font-normal">{agent.name} · </span>}
                {n.title}
                {n.count > 1 && <span className="ml-1.5 text-xs font-normal text-[var(--text-secondary)]">{tx(`${n.count} fois`, `${n.count} times`)}</span>}
                {!n.read_at && <span className="sr-only"> {tx('(non lu)', '(unread)')}</span>}
              </p>
              {n.body && n.body !== n.title && <p className="text-[13px] text-[var(--text-secondary)] whitespace-pre-wrap line-clamp-6">{plainText(n.body)}</p>}
              {n.payload?.actions?.length > 0 && !n.payload.started && (
                <div className="flex flex-wrap gap-2 pt-1">
                  {n.payload.actions.map((a: { title: string; prompt: string }, i: number) => (
                    <button
                      key={i}
                      title={a.prompt}
                      onClick={async () => {
                        await api.startProposal(n.id, i);
                        onChanged(await api.inbox());
                      }}
                      className={btn.secondary}
                    >
                      <Play className="w-3.5 h-3.5" aria-hidden="true" /> {a.title}
                    </button>
                  ))}
                </div>
              )}
              <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-[var(--text-secondary)]">
                <span>{ago(n.updated_at)}</span>
                {n.conversation_id && (
                  <button
                    onClick={() => {
                      mark(n.id, 'read');
                      onOpenConversation(n.conversation_id);
                    }}
                    className="py-1 text-[var(--text-primary)] underline underline-offset-2"
                  >
                    {tx('Ouvrir la conversation', 'Open the conversation')}
                  </button>
                )}
                {!n.read_at && (
                  <button onClick={() => mark(n.id, 'read')} className="py-1 hover:text-[var(--text-primary)]">
                    {tx('Marquer comme lu', 'Mark as read')}
                  </button>
                )}
                {(n.agent_id || n.kind === 'insight') && <FeedbackButtons id={n.id} given={n.feedback} onDone={onChanged} />}
              </div>
            </div>
            <button
              onClick={() => mark(n.id, 'dismissed')}
              title={tx('Retirer', 'Remove')}
              aria-label={`${tx('Retirer', 'Remove')} : ${n.title}`}
              className={btn.icon}
            >
              <X className="w-3.5 h-3.5" aria-hidden="true" />
            </button>
          </li>
        );
      })}
    </ul>
  );
};

import React, { useCallback, useEffect, useState } from 'react';
import { AlertTriangle, Bell, Check, CircleDollarSign, Lightbulb, MessageSquareText, Play, ThumbsDown, X } from 'lucide-react';
import type { InboxItem } from '../../types';
import { api } from '../../services/api';
import { tx } from '../../i18n';
import { fmtDate } from './RunCard';

const ICONS: Record<string, React.ReactNode> = {
  error: <AlertTriangle className="w-4 h-4 text-[var(--danger)]" aria-hidden="true" />,
  budget: <CircleDollarSign className="w-4 h-4 text-[var(--warning)]" aria-hidden="true" />,
  insight: <Lightbulb className="w-4 h-4 text-[var(--accent)]" aria-hidden="true" />,
  reminder: <Bell className="w-4 h-4 text-[var(--accent)]" aria-hidden="true" />,
};

/** Messages of the agent, newest first. Requests for consent are shown apart, with their buttons. */
export const InboxList: React.FC<{ version: number; onOpenConversation: (id: string) => void }> = ({ version, onOpenConversation }) => {
  const [items, setItems] = useState<InboxItem[] | null>(null);
  const keep = useCallback((r: { notifications: InboxItem[] }) => setItems(r.notifications.filter((n) => n.kind !== 'approval')), []);
  useEffect(() => {
    api
      .inbox()
      .then(keep)
      .catch(() => setItems([]));
  }, [keep, version]);
  if (!items) return null;
  const unread = items.filter((n) => !n.read_at);
  const mark = async (ids: string[] | 'all', status: 'read' | 'dismissed', useless = false) => keep(await api.markInbox(ids, status, useless));

  return (
    <section className="space-y-2" data-testid="inbox">
      <div className="flex items-center justify-between gap-3">
        <h2 className="text-sm font-medium text-[var(--text-primary)]">{tx('Messages', 'Messages')}</h2>
        {unread.length > 0 && (
          <button onClick={() => mark('all', 'read')} className="flex items-center gap-1 text-xs text-[var(--text-secondary)] hover:text-[var(--text-primary)]">
            <Check className="w-3.5 h-3.5" aria-hidden="true" /> {tx('Tout marquer comme lu', 'Mark all as read')}
          </button>
        )}
      </div>
      {items.length === 0 && <p className="text-sm text-[var(--text-secondary)]">{tx('Aucun message.', 'No messages.')}</p>}
      <ul className="space-y-2">
        {items.map((n) => (
          <li
            key={n.id}
            data-testid="inbox-item"
            className={`p-3 rounded-xl border flex items-start gap-3 ${n.read_at ? 'border-[var(--border-subtle)]' : 'border-[var(--accent)]/50 bg-[var(--bg-surface)]'}`}
          >
            <span className="mt-0.5 shrink-0">{ICONS[n.kind] || <MessageSquareText className="w-4 h-4 text-[var(--text-secondary)]" aria-hidden="true" />}</span>
            <div className="min-w-0 flex-1">
              <div className="text-sm text-[var(--text-primary)]">
                {n.title}
                {n.count > 1 && <span className="ml-1.5 text-[11px] text-[var(--text-muted)]">× {n.count}</span>}
                {!n.read_at && <span className="sr-only">{tx('(non lu)', '(unread)')}</span>}
              </div>
              {n.body && <p className="text-xs text-[var(--text-secondary)] whitespace-pre-wrap line-clamp-6 mt-0.5">{n.body}</p>}
              {n.payload?.actions?.length > 0 && !n.payload.started && (
                <div className="flex flex-wrap gap-2 mt-2">
                  {n.payload.actions.map((a: { title: string; prompt: string }, i: number) => (
                    <button
                      key={i}
                      title={a.prompt}
                      onClick={async () => {
                        await api.startProposal(n.id, i);
                        keep(await api.inbox());
                      }}
                      className="flex items-center gap-1 px-2.5 py-1 rounded-lg border border-[var(--border-subtle)] text-xs text-[var(--text-primary)] hover:bg-[var(--bg-surface-hover)]"
                    >
                      <Play className="w-3 h-3" aria-hidden="true" /> {a.title}
                    </button>
                  ))}
                </div>
              )}
              <div className="flex flex-wrap items-center gap-3 mt-1.5 text-[11px] text-[var(--text-muted)]">
                <span>{fmtDate(n.updated_at)}</span>
                {n.conversation_id && (
                  <button
                    onClick={() => {
                      mark([n.id], 'read');
                      onOpenConversation(n.conversation_id);
                    }}
                    className="text-[var(--accent)] hover:underline"
                  >
                    {tx('Ouvrir la conversation', 'Open the conversation')}
                  </button>
                )}
                {!n.read_at && (
                  <button onClick={() => mark([n.id], 'read')} className="hover:text-[var(--text-primary)]">
                    {tx('Marquer comme lu', 'Mark as read')}
                  </button>
                )}
                <button onClick={() => mark([n.id], 'dismissed', true)} className="flex items-center gap-1 hover:text-[var(--text-primary)]">
                  <ThumbsDown className="w-3 h-3" aria-hidden="true" /> {tx('Inutile', 'Not useful')}
                </button>
              </div>
            </div>
            <button onClick={() => mark([n.id], 'dismissed')} aria-label={`${tx('Retirer', 'Remove')} : ${n.title}`} className="p-1 text-[var(--text-muted)] hover:text-[var(--text-primary)]">
              <X className="w-3.5 h-3.5" />
            </button>
          </li>
        ))}
      </ul>
    </section>
  );
};

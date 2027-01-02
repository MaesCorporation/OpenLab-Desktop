import { useState } from 'react';
import { useT, tx } from '../i18n';
import { api } from '../services/api';
import type { LongWork } from '../store/appStore';
import { toolLabel } from './proactive/ApprovalCard';

const howLong = (ms: number) => {
  const min = Math.max(1, Math.round(ms / 60_000));
  return min < 60 ? `${min} min` : `${Math.floor(min / 60)} h ${String(min % 60).padStart(2, '0')}`;
};

/** A tool that has been working for minutes: nothing stops it but its user, who can let go of it alone. */
export function LongWorkLine({ work }: { work: LongWork }) {
  useT();
  // Told again every few minutes, with a new object: the time is read then.
  const [left, setLeft] = useState(false);
  const silent = work.answers === false;
  return (
    <li className="flex flex-wrap items-center gap-x-2 gap-y-1 px-3 py-1.5 rounded-xl bg-[var(--bg-surface)] border border-[var(--border-subtle)]">
      <span className="flex-1 min-w-0 text-[var(--text-primary)]">
        {toolLabel(work.name)}{' '}
        <span className="text-[var(--text-secondary)]">
          {tx('· au travail depuis plus de', '· working for more than')} {howLong(work.lasted)}.{' '}
          {silent ? tx('Il ne répond plus : il est peut-être bloqué.', 'It no longer answers: it may be stuck.') : work.answers ? tx('Il répond toujours.', 'It still answers.') : ''}
        </span>
      </span>
      <button
        type="button"
        disabled={left}
        onClick={() => {
          setLeft(true);
          api.skipTool(work.conversationId, work.id).catch(() => setLeft(false));
        }}
        title={tx('La réponse continue sans lui.', 'The answer goes on without it.')}
        className="shrink-0 underline underline-offset-2 hover:text-[var(--text-primary)] disabled:opacity-50"
      >
        {tx('Ne plus l’attendre', 'Stop waiting for it')}
      </button>
    </li>
  );
}

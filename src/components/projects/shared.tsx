// What the screens of the projects share.
import React, { useMemo, useState } from 'react';
import { FolderKanban, Plus, Search } from 'lucide-react';
import type { ProjectStatus } from '../../types';
import { tx, txMap } from '../../i18n';
import { btn, field, panel } from '../ui';

export const STATUS = txMap({ active: ['Actif', 'Active'], paused: ['En pause', 'Paused'], done: ['Terminé', 'Done'] });
export const STATUSES: ProjectStatus[] = ['active', 'paused', 'done'];

/** Colours of the theme only: they stay readable in light and in dark. */
export const COLORS: Record<string, { name: [string, string]; ink: string }> = {
  '': { name: ['Gris', 'Grey'], ink: 'text-[var(--text-secondary)]' },
  blue: { name: ['Bleu', 'Blue'], ink: 'text-[var(--info)]' },
  green: { name: ['Vert', 'Green'], ink: 'text-[var(--success)]' },
  amber: { name: ['Ambre', 'Amber'], ink: 'text-[var(--warning)]' },
  red: { name: ['Rouge', 'Red'], ink: 'text-[var(--danger)]' },
};

export const ProjectIcon: React.FC<{ color?: string; className?: string }> = ({ color = '', className = 'w-4 h-4' }) => <FolderKanban className={`${className} shrink-0 ${(COLORS[color] || COLORS['']).ink}`} aria-hidden="true" />;

/** Offers a text as a file. */
export function download(filename: string, body: string, type = 'application/json') {
  const url = URL.createObjectURL(new Blob([body], { type: `${type};charset=utf-8` }));
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.click();
  URL.revokeObjectURL(url);
}

export const row = 'flex flex-wrap items-center gap-x-3 gap-y-1 py-1.5 border-b border-[var(--border-subtle)] last:border-0';
export const rowButton = 'flex-1 basis-56 min-w-0 flex items-center gap-3 px-2 py-1.5 text-left rounded-[var(--radius-control)] hover:bg-[var(--bg-surface)]';

export const Failure: React.FC<{ message: string }> = ({ message }) =>
  message ? (
    <p role="alert" className="text-[13px] text-[var(--danger)] whitespace-pre-line">
      {message}
    </p>
  ) : null;

export interface Candidate {
  id: string;
  label: string;
  hint?: string;
  icon?: React.ReactNode;
}

/** « Add something that exists »: a button, then the list under it, with a filter. */
export const Attach: React.FC<{ label: string; empty: string; candidates: Candidate[]; onPick: (id: string) => Promise<unknown>; testId?: string }> = ({ label, empty, candidates, onPick, testId }) => {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const [error, setError] = useState('');
  const q = query.trim().toLowerCase();
  const shown = useMemo(() => candidates.filter((c) => !q || `${c.label} ${c.hint || ''}`.toLowerCase().includes(q)).slice(0, 30), [candidates, q]);
  if (!open)
    return (
      <button type="button" data-testid={testId} onClick={() => setOpen(true)} className={btn.secondary}>
        <Plus className="w-4 h-4" aria-hidden="true" /> {label}
      </button>
    );
  return (
    <div
      className={`${panel} basis-full w-full p-2 space-y-2 bg-[var(--bg-elevated)]`}
      data-owns-escape
      onKeyDown={(e) => {
        if (e.key !== 'Escape') return;
        e.preventDefault();
        e.stopPropagation();
        setOpen(false);
      }}
    >
      <div className="flex items-center gap-2">
        <div className="relative flex-1">
          <Search className="w-3.5 h-3.5 absolute left-3 top-1/2 -translate-y-1/2 text-[var(--text-muted)]" aria-hidden="true" />
          <input autoFocus value={query} onChange={(e) => setQuery(e.target.value)} placeholder={tx('Filtrer…', 'Filter…')} aria-label={label} className={`${field} !pl-8`} />
        </div>
        <button type="button" onClick={() => setOpen(false)} className={btn.ghost}>
          {tx('Fermer', 'Close')}
        </button>
      </div>
      <Failure message={error} />
      {shown.length === 0 ? (
        <p className="px-2 py-1 text-[13px] text-[var(--text-secondary)]">{candidates.length ? tx('Rien ne correspond.', 'Nothing matches.') : empty}</p>
      ) : (
        <ul className="max-h-64 overflow-y-auto">
          {shown.map((c) => (
            <li key={c.id}>
              <button
                type="button"
                data-testid="attach-candidate"
                onClick={async () => {
                  setError('');
                  try {
                    await onPick(c.id);
                    setOpen(false);
                    setQuery('');
                  } catch (e: any) {
                    setError(e.message || String(e));
                  }
                }}
                className="w-full flex items-center gap-2 px-2 py-1.5 text-left text-[13px] text-[var(--text-primary)] rounded-[var(--radius-control)] hover:bg-[var(--bg-surface-hover)]"
              >
                {c.icon}
                <span className="truncate">{c.label}</span>
                {c.hint && <span className="ml-auto shrink-0 text-xs text-[var(--text-secondary)]">{c.hint}</span>}
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
};

import React, { useState } from 'react';
import { Info, AlertTriangle, XCircle, X } from 'lucide-react';

import { tx } from '../i18n';
export interface Notice {
  id: string;
  level: 'info' | 'warning' | 'error';
  message: string;
}

/** One-off messages from the backend (data import, recovery, restore). */
export const Notices: React.FC<{ notices: Notice[] }> = ({ notices }) => {
  const [dismissed, setDismissed] = useState<string[]>([]);
  const visible = notices.filter((n) => !dismissed.includes(n.id));
  if (visible.length === 0) return null;
  const styles = {
    info: 'border-sky-500/40 bg-sky-500/10 text-[var(--info)]',
    warning: 'border-[var(--warning)] text-[var(--warning)]',
    error: 'border-red-500/40 bg-red-500/10 text-[var(--danger)]',
  };
  const icons = { info: Info, warning: AlertTriangle, error: XCircle };
  return (
    <div className="px-4 pt-3 space-y-2" aria-live="polite">
      {visible.map((n) => {
        const Icon = icons[n.level] || Info;
        return (
          <div key={n.id} role={n.level === 'info' ? 'status' : 'alert'} className={`flex items-start gap-2 p-3 rounded-[var(--radius-control)] border text-xs ${styles[n.level] || styles.info}`}>
            <Icon className="w-4 h-4 shrink-0" aria-hidden="true" />
            <span className="flex-1 break-words">{n.message}</span>
            <button onClick={() => setDismissed((d) => [...d, n.id])} aria-label={tx('Masquer ce message', 'Dismiss this message')} className="p-0.5 rounded hover:bg-[var(--bg-surface-hover)]">
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        );
      })}
    </div>
  );
};

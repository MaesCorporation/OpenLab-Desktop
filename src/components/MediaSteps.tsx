// Many photos and videos in one message: each is looked at on its own, and the user sees where it stands.
import React from 'react';
import { Eye } from 'lucide-react';
import { tx } from '../i18n';

export interface MediaProgress {
  total: number;
  done: number;
  name?: string;
  /** Pictures of this file already looked at. */
  part?: number;
  parts?: number;
  errors?: { name: string; why: string }[];
}

export const MediaSteps: React.FC<{ media: MediaProgress; over: boolean }> = ({ media: m, over }) => {
  const at = Math.min(m.total, m.done + (m.part && m.parts ? m.part / m.parts : 0));
  const finished = over || m.done >= m.total;
  return (
    <div role="status" className="mb-2 max-w-md text-xs text-[var(--text-secondary)]" data-testid="media-steps" data-done={m.done} data-total={m.total}>
      <p className="flex items-center gap-1.5">
        <Eye className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
        <span className="truncate">
          {finished
            ? tx(`${m.done} médias regardés sur ${m.total}`, `${m.done} media looked at out of ${m.total}`)
            : tx(`Média ${m.done + 1} sur ${m.total} : ${m.name || ''}`, `Media ${m.done + 1} of ${m.total}: ${m.name || ''}`)}
        </span>
      </p>
      {!finished && (
        <div
          className="mt-1.5 h-1 rounded-full bg-[var(--bg-surface-hover)] overflow-hidden"
          role="progressbar"
          aria-valuemin={0}
          aria-valuemax={m.total}
          aria-valuenow={m.done}
          aria-label={tx('Médias regardés', 'Media looked at')}
        >
          <div className="h-full rounded-full bg-[var(--accent)] transition-[width]" style={{ width: `${(at / m.total) * 100}%` }} />
        </div>
      )}
      {m.errors?.map((e) => (
        <p key={e.name} className="mt-1 text-[var(--danger)]">
          {tx(`${e.name} : ${e.why}`, `${e.name}: ${e.why}`)}
        </p>
      ))}
    </div>
  );
};

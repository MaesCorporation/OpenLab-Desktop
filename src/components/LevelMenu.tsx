// The small menu of the composer that sets how much the model thinks: only the levels it really has, and nothing else.
import React, { useEffect, useRef } from 'react';
import { Check } from 'lucide-react';
import type { AIModel } from '../types';
import { tx } from '../i18n';
import { levelHint, levelLabel } from '../lib/reasoning';

export const LevelMenu: React.FC<{ model: AIModel; value: string; onChange: (level: string) => void }> = ({ model, value, onChange }) => {
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => box.current?.querySelector<HTMLElement>('[aria-checked=true]')?.focus(), []);
  const move = (e: React.KeyboardEvent) => {
    const step = { ArrowDown: 1, ArrowUp: -1 }[e.key];
    if (!step) return;
    e.preventDefault();
    const all = [...box.current!.querySelectorAll<HTMLElement>('[role=menuitemradio]')];
    all[(all.indexOf(document.activeElement as HTMLElement) + step + all.length) % all.length]?.focus();
  };
  return (
    <div
      ref={box}
      role="menu"
      aria-label={tx('Niveau de réflexion', 'Thinking level')}
      data-testid="level-menu"
      onKeyDown={move}
      className="absolute bottom-full right-0 mb-1.5 w-56 max-h-[60vh] overflow-y-auto bg-[var(--bg-elevated)] border border-[var(--border-subtle)] rounded-xl shadow-2xl p-1 z-50"
    >
      <p className="px-2.5 pt-1 pb-1.5 text-xs text-[var(--text-secondary)]">{tx('Niveau de réflexion', 'Thinking level')}</p>
      {['', ...model.reasoning!.levels].map((l) => {
        const on = value === l;
        return (
          <button
            key={l || 'auto'}
            type="button"
            role="menuitemradio"
            aria-checked={on}
            data-level={l || 'auto'}
            onClick={() => onChange(l)}
            className={`w-full flex items-center gap-2 text-left px-2.5 py-1 rounded-lg hover:bg-[var(--bg-surface-hover)] ${on ? 'bg-[var(--accent)]/10' : ''}`}
          >
            <span className="flex-1 min-w-0">
              <span className={`block text-[13px] ${on ? 'text-[var(--accent)] font-medium' : 'text-[var(--text-primary)]'}`}>{levelLabel(l)}</span>
              <span className="block text-[11px] text-[var(--text-secondary)]">{levelHint(l, model)}</span>
            </span>
            {on && <Check className="w-3.5 h-3.5 shrink-0 text-[var(--accent)]" aria-hidden="true" />}
          </button>
        );
      })}
    </div>
  );
};

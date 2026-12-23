// How much the model thinks: only the levels it really has, each with its honest effect. Never a button for show.
import React, { useId } from 'react';
import type { AIModel } from '../types';
import { tx } from '../i18n';
import { adjustable, levelEffect, levelLabel, whyNot } from '../lib/reasoning';

export const ReasoningPicker: React.FC<{ model?: AIModel; value: string; onChange: (level: string) => void; label?: string }> = ({
  model,
  value,
  onChange,
  label,
}) => {
  const id = useId();
  const title = label || tx('Niveau de réflexion', 'Thinking level');
  if (!adjustable(model))
    return (
      <p className="text-xs text-[var(--text-secondary)]" data-testid="reasoning-none">
        <span className="font-medium">{title} :</span> {whyNot(model) || tx('choisissez d’abord un modèle.', 'choose a model first.')}
      </p>
    );
  const levels = ['', ...model!.reasoning!.levels];
  const shown = levels.includes(value) ? value : '';
  return (
    <div className="space-y-1.5" data-testid="reasoning">
      <span id={id} className="block text-xs font-medium text-[var(--text-secondary)]">
        {title}
      </span>
      <div role="radiogroup" aria-labelledby={id} className="flex flex-wrap gap-1">
        {levels.map((l) => (
          <button
            key={l || 'auto'}
            type="button"
            role="radio"
            aria-checked={shown === l}
            data-level={l || 'auto'}
            onClick={() => onChange(l)}
            className={`px-2 py-1 min-h-6 rounded-md text-xs border ${
              shown === l
                ? 'border-[var(--accent)] bg-[var(--accent)] text-[var(--accent-fg)]'
                : 'border-[var(--border-subtle)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
            }`}
          >
            {levelLabel(l)}
          </button>
        ))}
      </div>
      <p className="text-xs text-[var(--text-secondary)]" aria-live="polite" data-testid="reasoning-effect">
        {levelEffect(shown, model)}
      </p>
    </div>
  );
};

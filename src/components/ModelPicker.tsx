// A model in a form: a button that says exactly what is used, and the wide panel to choose another one.
import React, { useId, useRef, useState } from 'react';
import { ChevronDown, Cpu } from 'lucide-react';
import type { AIModel } from '../types';
import { tx } from '../i18n';
import { costOf, missingModel, modelLabel, providerLabel, whereLabel } from '../lib/models';
import { useAppStore } from '../store/appStore';
import { ModelPanel } from './ModelPanel';
import { btn, field } from './ui';

interface Props {
  label: string;
  models: AIModel[];
  value: string;
  onChange: (fullId: string) => void;
  where?: 'any' | 'local' | 'cloud';
  /** What no choice means: the default model, or nothing at all. */
  empty: 'default' | { label: string };
  testId?: string;
  /** Its name is read aloud, not shown: a table already says it. */
  bare?: boolean;
  /** As wide as its words, with the name alone: for a list of members. */
  small?: boolean;
}

/** Its name, then who runs it, where, and whether it is free; or why it cannot be used now. */
function useModelText(models: AIModel[]) {
  const providers = useAppStore((s) => s.providerStatus);
  return (id: string) => {
    const m = models.find((x) => x.fullId === id);
    if (m) {
      const cost = { local: tx('gratuit', 'free'), free: tx('gratuit', 'free'), paid: tx('payant', 'paid'), unknown: tx('prix inconnu', 'unknown price') }[costOf(m)];
      return { name: m.name, about: `${providerLabel(m.providerName, m.providerId)} · ${whereLabel(m.isLocal)} · ${cost}`, full: modelLabel(m), problem: '' };
    }
    const gone = missingModel(id, providers);
    return {
      name: gone.name,
      about: `${gone.provider} · ${whereLabel(gone.isLocal)}`,
      full: `${gone.name} · ${gone.provider} · ${whereLabel(gone.isLocal)}`,
      problem: tx(`Introuvable : ${gone.why || 'il n’y est plus'}. Choisissez un modèle disponible.`, `Not found: ${gone.why || 'it is no longer there'}. Choose an available model.`),
    };
  };
}

export const ModelPicker: React.FC<Props> = ({ label, models, value, onChange, where = 'any', empty, testId, bare = false, small = false }) => {
  const [open, setOpen] = useState(false);
  const trigger = useRef<HTMLButtonElement>(null);
  const id = useId();
  const defaults = useAppStore((s) => s.modelDefaults);
  const textOf = useModelText(models);
  const byDefault = empty === 'default' ? defaults[where] : '';
  const shown = value ? textOf(value) : byDefault ? textOf(byDefault) : null;
  const none =
    empty === 'default'
      ? where === 'local'
        ? tx('Aucun modèle local par défaut : choisissez-en un', 'No default local model: choose one')
        : tx('Aucun modèle par défaut : choisissez-en un', 'No default model: choose one')
      : empty.label;
  return (
    <div className={small ? 'shrink-0' : 'space-y-1.5'} data-testid={testId}>
      <span id={id} className={bare || small ? 'sr-only' : 'block text-[13px] font-medium text-[var(--text-primary)]'}>
        {label}
      </span>
      <button
        ref={trigger}
        type="button"
        aria-haspopup="dialog"
        aria-expanded={open}
        aria-labelledby={`${id} ${id}-value`}
        onClick={() => setOpen(true)}
        className={small ? `${btn.secondary} max-w-44` : `${field} flex items-center gap-2.5 text-left`}
      >
        {!small && <Cpu className="w-4 h-4 shrink-0 text-[var(--accent)]" aria-hidden="true" />}
        <span id={`${id}-value`} className={small ? 'min-w-0 truncate' : 'flex-1 min-w-0'} data-testid={testId && `${testId}-value`}>
          {small ? (
            shown?.name || none
          ) : shown ? (
            <>
              <span className="block text-[13px] break-words">{shown.name}</span>
              <span className="block text-xs text-[var(--text-secondary)] break-words">
                {!value && `${tx('Par défaut', 'Default')} · `}
                {shown.about}
              </span>
            </>
          ) : (
            <span className="text-[13px] text-[var(--text-secondary)]">{none}</span>
          )}
          {!small && shown?.problem && <span className="block text-xs text-[var(--warning)]">{shown.problem}</span>}
        </span>
        <ChevronDown className="w-4 h-4 shrink-0 text-[var(--text-secondary)]" aria-hidden="true" />
      </button>
      {open && (
        <ModelPanel
          title={label}
          models={models}
          value={value}
          onChange={onChange}
          where={where}
          empty={empty === 'default' ? { label: tx('Celui par défaut', 'The default one'), help: byDefault ? textOf(byDefault).full : none } : { label: empty.label }}
          onClose={() => {
            setOpen(false);
            trigger.current?.focus();
          }}
        />
      )}
    </div>
  );
};

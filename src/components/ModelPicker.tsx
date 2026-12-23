// A model in a form: a button that says exactly what is used, and the searchable list under it.
import React, { useId, useRef, useState } from 'react';
import { ChevronDown, Search } from 'lucide-react';
import type { AIModel } from '../types';
import { tx } from '../i18n';
import { missingModel, modelLabel, whereLabel } from '../lib/models';
import { useAppStore } from '../store/appStore';
import { ModelList } from './ModelList';
import { field, panel } from './ui';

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
}

/** "qwen3.5:4b · Ollama · local", or the same with the reason when it cannot be used now. */
function useModelText(models: AIModel[]) {
  const providers = useAppStore((s) => s.providerStatus);
  return (id: string) => {
    const m = models.find((x) => x.fullId === id);
    if (m) return { text: modelLabel(m), problem: '' };
    const gone = missingModel(id, providers);
    return { text: `${gone.name} · ${gone.provider} · ${whereLabel(gone.isLocal)}`, problem: gone.why || tx('introuvable', 'not found') };
  };
}

export const ModelPicker: React.FC<Props> = ({ label, models, value, onChange, where = 'any', empty, testId, bare = false }) => {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const trigger = useRef<HTMLButtonElement>(null);
  const box = useRef<HTMLDivElement>(null);
  const id = useId();
  const defaults = useAppStore((s) => s.modelDefaults);
  const textOf = useModelText(models);
  const byDefault = empty === 'default' ? defaults[where] : '';
  const shown = value ? textOf(value) : byDefault ? textOf(byDefault) : null;
  const none = empty === 'default' ? (where === 'local' ? tx('Aucun modèle local par défaut : choisissez-en un', 'No default local model: choose one') : tx('Aucun modèle par défaut : choisissez-en un', 'No default model: choose one')) : empty.label;

  const close = () => {
    setOpen(false);
    setQuery('');
    trigger.current?.focus();
  };
  const pick = (model: string) => {
    onChange(model);
    close();
  };

  return (
    <div className="space-y-1.5" data-testid={testId}>
      <span id={id} className={bare ? 'sr-only' : 'block text-[13px] font-medium text-[var(--text-primary)]'}>
        {label}
      </span>
      <button ref={trigger} type="button" aria-haspopup="listbox" aria-expanded={open} aria-labelledby={`${id} ${id}-value`} onClick={() => setOpen(!open)} className={`${field} flex items-center gap-2 text-left`}>
        <span id={`${id}-value`} className="flex-1 min-w-0" data-testid={testId && `${testId}-value`}>
          <span className="block truncate">
            {!value && shown && <span className="text-[var(--text-secondary)]">{tx('Par défaut :', 'Default:')} </span>}
            {shown ? shown.text : <span className="text-[var(--text-secondary)]">{none}</span>}
          </span>
          {shown?.problem && <span className="block text-xs text-[var(--warning)]">{shown.problem}</span>}
        </span>
        <ChevronDown className={`w-4 h-4 shrink-0 text-[var(--text-secondary)] ${open ? 'rotate-180' : ''}`} aria-hidden="true" />
      </button>
      {open && (
        <div
          ref={box}
          data-owns-escape
          className={`${panel} bg-[var(--bg-elevated)] overflow-hidden`}
          onKeyDown={(e) => {
            if (e.key !== 'Escape') return;
            // Closes the list, not the window around it.
            e.preventDefault();
            e.stopPropagation();
            close();
          }}
        >
          <div className="relative border-b border-[var(--border-subtle)]">
            <Search className="w-3.5 h-3.5 absolute left-3 top-1/2 -translate-y-1/2 text-[var(--text-muted)]" aria-hidden="true" />
            <input
              autoFocus
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              onKeyDown={(e) => {
                if (e.key !== 'ArrowDown' && e.key !== 'Enter') return;
                e.preventDefault();
                const first = box.current?.querySelector<HTMLElement>('[role=option]:not([aria-disabled=true])');
                if (e.key === 'Enter' && query) first?.click();
                else first?.focus();
              }}
              placeholder={where === 'local' ? tx('Rechercher un modèle local…', 'Search a local model…') : tx('Rechercher un modèle ou un fournisseur…', 'Search a model or a provider…')}
              aria-label={tx('Rechercher un modèle', 'Search a model')}
              className="w-full pl-9 pr-3 py-2 bg-transparent text-[13px] text-[var(--text-primary)] placeholder-[var(--text-muted)]"
            />
          </div>
          {!query && (
            <button type="button" onClick={() => pick('')} aria-pressed={!value} className={`w-full text-left px-3 py-1.5 text-[13px] text-[var(--text-primary)] hover:bg-[var(--bg-surface-hover)] border-b border-[var(--border-subtle)] ${value ? '' : 'bg-[var(--bg-surface)]'}`}>
              {empty === 'default' ? tx('Celui par défaut', 'The default one') : empty.label}
              {empty === 'default' && <span className="block text-xs text-[var(--text-secondary)]">{byDefault ? textOf(byDefault).text : none}</span>}
            </button>
          )}
          <ModelList models={models} selectedModel={value} filter={query} where={where} onSelect={pick} className="max-h-72" />
        </div>
      )}
    </div>
  );
};

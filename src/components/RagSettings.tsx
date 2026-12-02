import React from 'react';
import type { AppSettings } from '../types';

interface Props {
  settings: AppSettings;
  onUpdateSetting: <K extends keyof AppSettings>(key: K, value: AppSettings[K]) => Promise<void>;
}

/** Settings › Capacités: how project documents are embedded for retrieval. */
export const RagSettings: React.FC<Props> = ({ settings, onUpdateSetting }) => {
  const rag = { embeddings: 'hash', ollamaModel: 'nomic-embed-text', ...(settings.rag || {}) } as { embeddings: 'hash' | 'ollama'; ollamaModel: string };
  return (
    <div className="p-4 rounded-2xl bg-[var(--bg-surface)] border border-[var(--border-subtle)] space-y-2 text-xs text-[var(--text-secondary)]">
      <h3 className="text-sm font-medium text-[var(--text-primary)]">Recherche dans les documents des projets</h3>
      <label className="flex items-center gap-2">
        Embeddings
        <select
          value={rag.embeddings}
          onChange={(e) => onUpdateSetting('rag', { ...rag, embeddings: e.target.value as 'hash' | 'ollama' })}
          className="px-2 py-1 rounded-lg bg-[var(--bg-main)] border border-[var(--border-subtle)]"
        >
          <option value="hash">Intégrés (hors ligne, lexicaux)</option>
          <option value="ollama">Ollama (sémantiques, locaux)</option>
        </select>
      </label>
      {rag.embeddings === 'ollama' && (
        <label className="flex items-center gap-2">
          Modèle Ollama
          <input
            defaultValue={rag.ollamaModel}
            onBlur={(e) => onUpdateSetting('rag', { ...rag, ollamaModel: e.target.value.trim() || 'nomic-embed-text' })}
            className="px-2 py-1 rounded-lg bg-[var(--bg-main)] border border-[var(--border-subtle)] font-mono-code"
            aria-label="Modèle d’embeddings Ollama"
          />
        </label>
      )}
      <p className="text-[11px] text-[var(--text-muted)]">
        Avec Ollama, installez d’abord le modèle (<code>ollama pull nomic-embed-text</code>). Si Ollama est arrêté, OpenLab revient
        automatiquement aux embeddings intégrés. Le changement s’applique aux documents ajoutés ensuite.
      </p>
    </div>
  );
};

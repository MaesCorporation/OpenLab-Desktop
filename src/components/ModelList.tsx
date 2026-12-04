import React, { useMemo } from 'react';
import { Wrench, Eye, Brain, KeyRound, WifiOff, Download } from 'lucide-react';
import type { AIModel } from '../types';
import { useAppStore } from '../store/appStore';
import { getCredentials } from '../services/api';
import { formatContext, formatPerM, PRICE_SOURCE_LABEL } from '../lib/format';

import { tx, txMap } from '../i18n';
interface ModelListProps {
  models: AIModel[];
  selectedModel: string;
  filter: string;
  onSelect: (fullId: string) => void;
}

const STATUS_LABEL = txMap({
  offline: ['hors ligne', 'offline'],
  'no-key': ['clé API manquante', 'API key missing'],
  'bad-key': ['clé API refusée', 'API key rejected'],
  locked: ['verrouillé', 'locked'],
  error: ['erreur', 'error'],
});

/** Model picker body: grouped by provider, with prices, context, capabilities and provider status. */
export const ModelList: React.FC<ModelListProps> = ({ models, selectedModel, filter, onSelect }) => {
  const display = useAppStore((s) => s.usageDisplay);
  const providerStatus = useAppStore((s) => s.providerStatus);

  const groups = useMemo(() => {
    const q = filter.trim().toLowerCase();
    const filtered = q ? models.filter((m) => `${m.name} ${m.id} ${m.providerName}`.toLowerCase().includes(q)) : models;
    const map = new Map<string, { name: string; isLocal: boolean; items: AIModel[] }>();
    for (const m of filtered) {
      if (!map.has(m.providerId)) map.set(m.providerId, { name: m.providerName, isLocal: m.isLocal, items: [] });
      map.get(m.providerId)!.items.push(m);
    }
    // Local providers first, then cloud, alphabetical inside.
    return [...map.entries()].sort(([, a], [, b]) => (a.isLocal === b.isLocal ? a.name.localeCompare(b.name) : a.isLocal ? -1 : 1));
  }, [models, filter]);

  const problems = providerStatus.filter((p) => p.status !== 'online');

  return (
    <div className="max-h-80 overflow-y-auto" role="listbox" aria-label={tx('Modèles disponibles', 'Available models')}>
      {groups.length === 0 && (
        <div className="px-2 py-3 text-xs text-[var(--text-muted)] text-center">
          {filter
            ? tx('Aucun modèle ne correspond.', 'No matching model.')
            : tx(
                'Aucun modèle détecté. Téléchargez-en un, lancez Ollama, LM Studio ou vLLM, ou ajoutez une clé API dans Paramètres.',
                'No model found. Download one, start Ollama, LM Studio or vLLM, or add an API key in Settings.'
              )}
        </div>
      )}
      {!filter && getCredentials().kind === 'app' && (
        <button
          onClick={() => window.dispatchEvent(new Event('openlab:open-local-models'))}
          className="w-full flex items-center gap-2 px-2.5 py-1.5 mb-1 rounded-lg text-xs text-[var(--text-primary)] hover:bg-[var(--bg-surface)]"
        >
          <Download className="w-3.5 h-3.5" /> {tx('Télécharger un modèle', 'Download a model')}
        </button>
      )}
      {groups.map(([pid, g]) => (
        <div key={pid} className="mb-1">
          <div className="sticky top-0 z-10 px-2 py-1 text-[10px] uppercase tracking-wider text-[var(--text-muted)] bg-[var(--bg-sidebar)] flex items-center gap-1.5">
            {g.name}
            <span className={`px-1 rounded text-[9px] normal-case ${g.isLocal ? 'bg-emerald-500/15 text-[var(--success)]' : 'bg-sky-500/15 text-[var(--info)]'}`}>
              {g.isLocal ? 'Local' : 'API'}
            </span>
            <span className="ml-auto normal-case">{g.items.length}</span>
          </div>
          {g.items.map((m) => {
            const selected = selectedModel === m.fullId;
            return (
              <button
                key={m.fullId}
                role="option"
                aria-selected={selected}
                onClick={() => onSelect(m.fullId)}
                className={`w-full text-left px-2.5 py-1.5 rounded-lg hover:bg-[var(--bg-surface)] flex items-center justify-between gap-2 ${
                  selected ? 'bg-[var(--bg-surface)] text-[var(--accent)]' : 'text-[var(--text-primary)]'
                }`}
              >
                <div className="min-w-0">
                  <div className="text-xs font-medium truncate">{m.name}</div>
                  <div className="flex items-center gap-1.5 text-[10px] text-[var(--text-muted)]">
                    {m.context ? (
                      <span>
                        {formatContext(m.context)} {tx('contexte', 'context')}
                      </span>
                    ) : (
                      <span>{tx('contexte ?', 'context ?')}</span>
                    )}
                    {m.supportsTools && <Wrench className="w-3 h-3" aria-label={tx('Outils', 'Tools')} />}
                    {m.supportsVision && <Eye className="w-3 h-3" aria-label="Vision" />}
                    {m.supportsReasoning && <Brain className="w-3 h-3" aria-label={tx('Raisonnement', 'Reasoning')} />}
                  </div>
                </div>
                <span
                  className="text-[10px] text-right shrink-0 text-[var(--text-secondary)]"
                  title={`${PRICE_SOURCE_LABEL[m.priceSource] || m.priceSource} — ${tx('prix par million de tokens (entrée / sortie)', 'price per million tokens (input / output)')}`}
                >
                  {m.isLocal ? (
                    <span className="text-[var(--success)]">{tx('Gratuit', 'Free')}</span>
                  ) : m.priceIn === null ? (
                    <span className="text-[var(--warning)]">{tx('prix inconnu', 'unknown price')}</span>
                  ) : (
                    <>
                      {m.priceSource === 'openrouter-reference' && '≈ '}
                      {formatPerM(m.priceIn, display)} / {formatPerM(m.priceOut, display)}
                      <span className="block text-[9px] text-[var(--text-muted)]">{tx('par M tokens', 'per M tokens')}</span>
                    </>
                  )}
                </span>
              </button>
            );
          })}
        </div>
      ))}
      {problems.length > 0 && (
        <div className="mt-1 pt-1 border-t border-[var(--border-subtle)] space-y-0.5">
          {problems.map((p) => (
            <div key={p.id} className="flex items-center gap-1.5 px-2 py-1 text-[10px] text-[var(--text-muted)]">
              {p.status === 'offline' ? <WifiOff className="w-3 h-3" /> : <KeyRound className="w-3 h-3 text-[var(--warning)]" />}
              <span className="truncate">
                {p.name} : {STATUS_LABEL[p.status] || p.status}
                {p.error && p.status !== 'offline' ? ` (${p.error})` : ''}
              </span>
            </div>
          ))}
        </div>
      )}
    </div>
  );
};

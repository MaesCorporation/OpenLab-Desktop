import React, { useCallback, useEffect, useState } from 'react';
import { Cpu, Cloud, RefreshCw, Check, ExternalLink } from 'lucide-react';
import { api } from '../services/api';
import { LocalModelsPanel } from './LocalModelsPanel';
import type { ProviderConfig } from '../types';

import { tx } from '../i18n';
interface Detected {
  id: string;
  name: string;
  type: string;
  base_url: string;
  enabled: boolean;
  online: boolean;
  models: string[];
}

interface Props {
  providers: ProviderConfig[];
  /** Called with the chosen model id ("provider:model"), or null when skipped. */
  onDone: (defaultModel: string | null, providers?: ProviderConfig[]) => void;
}

/**
 * First launch: finds the local AI servers that answer on this computer (Ollama,
 * LM Studio, llama.cpp…) and lets the user pick a model, or add a cloud key.
 * Nothing is enabled without a click; everything can be changed later in Settings.
 */
export const OnboardingWizard: React.FC<Props> = ({ providers, onDone }) => {
  const [detected, setDetected] = useState<Detected[] | null>(null);
  const [choice, setChoice] = useState('');
  const [tab, setTab] = useState<'local' | 'cloud'>('local');
  const [cloudId, setCloudId] = useState('');
  const [key, setKey] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const cloud = providers.filter((p) => !detected?.some((d) => d.id === p.id) && !/127\.0\.0\.1|localhost/.test(p.base_url));

  const detect = useCallback(async () => {
    setDetected(null);
    try {
      const r = await api.detectLocalProviders();
      setDetected(r.local);
      const first = r.local.find((d) => d.online && d.models.length);
      setChoice((c) => c || (first ? `${first.id}:${first.models[0]}` : ''));
    } catch (e: any) {
      setDetected([]);
      setError(e?.message || String(e));
    }
  }, []);

  useEffect(() => {
    detect();
  }, [detect]);

  const useLocal = async () => {
    if (!choice) return;
    setBusy(true);
    setError('');
    try {
      const [pid] = choice.split(':');
      const d = detected?.find((x) => x.id === pid);
      let list: ProviderConfig[] | undefined;
      if (d && !d.enabled) list = (await api.saveProvider({ id: d.id, name: d.name, type: d.type, base_url: d.base_url, enabled: true })).providers;
      onDone(choice, list);
    } catch (e: any) {
      setError(e?.message || String(e));
    } finally {
      setBusy(false);
    }
  };

  const useCloud = async () => {
    const p = providers.find((x) => x.id === cloudId);
    if (!p || !key.trim()) return;
    setBusy(true);
    setError('');
    try {
      const list = (await api.saveProvider({ ...p, api_key: key.trim(), enabled: true })).providers;
      onDone(null, list);
    } catch (e: any) {
      setError(e?.message || String(e));
    } finally {
      setBusy(false);
    }
  };

  const online = (detected || []).filter((d) => d.online);

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="ob-title"
      data-testid="onboarding"
    >
      <div className="w-full max-w-lg rounded-2xl bg-[var(--bg-elevated)] border border-[var(--border-subtle)] shadow-2xl p-6 space-y-4">
        <div>
          <h2 id="ob-title" className="text-lg font-semibold text-[var(--text-primary)]">
            {tx('Choisissons un modèle', 'Let’s pick a model')}
          </h2>
          <p className="text-sm text-[var(--text-secondary)] mt-1">
            {tx(
              'OpenLab fonctionne avec un modèle sur votre ordinateur (rien ne sort de la machine) ou avec un service en ligne, avec votre propre clé.',
              'OpenLab works with a model on your computer (nothing leaves the machine) or with an online service, using your own key.'
            )}
          </p>
        </div>

        <div role="tablist" className="flex gap-1 p-1 rounded-lg bg-[var(--bg-surface)]">
          {(
            [
              ['local', Cpu],
              ['cloud', Cloud],
            ] as const
          ).map(([id, Icon]) => (
            <button
              key={id}
              role="tab"
              aria-selected={tab === id}
              onClick={() => setTab(id)}
              className={`flex-1 flex items-center justify-center gap-1.5 py-1.5 rounded-md text-sm ${
                tab === id ? 'bg-[var(--bg-elevated)] text-[var(--text-primary)] shadow-sm' : 'text-[var(--text-secondary)]'
              }`}
            >
              <Icon size={14} /> {id === 'local' ? tx('Sur cet ordinateur', 'On this computer') : tx('En ligne', 'Online')}
            </button>
          ))}
        </div>

        {tab === 'local' && (
          <div className="space-y-3 max-h-[60vh] overflow-y-auto">
            <LocalModelsPanel compact onUse={(id) => onDone(id)} />
            {detected === null ? (
              <p className="text-sm text-[var(--text-secondary)]" aria-busy="true">
                {tx('Recherche des serveurs locaux (Ollama, LM Studio, llama.cpp)…', 'Looking for local servers (Ollama, LM Studio, llama.cpp)…')}
              </p>
            ) : online.length === 0 ? (
              <div className="text-sm text-[var(--text-secondary)] space-y-2" data-testid="onboarding-none">
                <p className="text-xs">
                  {tx('Vous préférez un autre logiciel ? Installez', 'Prefer another app? Install')}{' '}
                  <a href="https://ollama.com" target="_blank" rel="noreferrer" className="underline text-[var(--text-primary)]">
                    Ollama <ExternalLink size={11} className="inline" />
                  </a>{' '}
                  {tx('ou', 'or')}{' '}
                  <a href="https://lmstudio.ai" target="_blank" rel="noreferrer" className="underline text-[var(--text-primary)]">
                    LM Studio <ExternalLink size={11} className="inline" />
                  </a>
                  {tx(', téléchargez un modèle, puis cliquez sur « Rechercher à nouveau ».', ', download a model, then click “Search again”.')}
                </p>
              </div>
            ) : (
              <ul className="space-y-2 max-h-64 overflow-y-auto" data-testid="onboarding-detected">
                {online.map((d) => (
                  <li key={d.id} className="rounded-xl border border-[var(--border-subtle)] p-3">
                    <div className="flex items-center gap-2 text-sm font-medium text-[var(--text-primary)]">
                      <Check size={14} className="text-[var(--success)]" /> {d.name}
                      <span className="text-xs font-normal text-[var(--text-muted)]">{d.base_url}</span>
                    </div>
                    {d.models.length === 0 ? (
                      <p className="text-xs text-[var(--text-secondary)] mt-1">
                        {tx('Le serveur répond mais n’a aucun modèle chargé.', 'The server answers but has no model loaded.')}
                      </p>
                    ) : (
                      <div className="mt-2 flex flex-wrap gap-1.5" role="radiogroup" aria-label={tx(`Modèles de ${d.name}`, `${d.name} models`)}>
                        {d.models.map((m) => {
                          const id = `${d.id}:${m}`;
                          return (
                            <button
                              key={m}
                              role="radio"
                              aria-checked={choice === id}
                              onClick={() => setChoice(id)}
                              className={`px-2 py-1 rounded-md text-xs border ${
                                choice === id
                                  ? 'border-[var(--accent)] bg-[var(--accent)] text-[var(--accent-fg)]'
                                  : 'border-[var(--border-subtle)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                              }`}
                            >
                              {m}
                            </button>
                          );
                        })}
                      </div>
                    )}
                  </li>
                ))}
              </ul>
            )}
            <button onClick={detect} className="flex items-center gap-1.5 text-xs text-[var(--text-secondary)] hover:text-[var(--text-primary)]">
              <RefreshCw size={12} /> {tx('Rechercher à nouveau', 'Search again')}
            </button>
          </div>
        )}

        {tab === 'cloud' && (
          <div className="space-y-3">
            <label className="block text-sm text-[var(--text-secondary)]">
              {tx('Service', 'Service')}
              <select
                value={cloudId}
                onChange={(e) => setCloudId(e.target.value)}
                className="mt-1 w-full rounded-lg bg-[var(--bg-surface)] border border-[var(--border-subtle)] px-3 py-2 text-sm text-[var(--text-primary)]"
              >
                <option value="">{tx('Choisir…', 'Choose…')}</option>
                {cloud.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name}
                  </option>
                ))}
              </select>
            </label>
            <label className="block text-sm text-[var(--text-secondary)]">
              {tx('Clé d’API', 'API key')}
              <input
                type="password"
                autoComplete="off"
                value={key}
                onChange={(e) => setKey(e.target.value)}
                className="mt-1 w-full rounded-lg bg-[var(--bg-surface)] border border-[var(--border-subtle)] px-3 py-2 text-sm text-[var(--text-primary)]"
              />
            </label>
            <p className="text-xs text-[var(--text-muted)]">
              {tx(
                'La clé reste sur cet ordinateur et n’est envoyée qu’à ce service. Les modèles apparaîtront ensuite dans le sélecteur.',
                'The key stays on this computer and is only sent to this service. Its models will then show up in the picker.'
              )}
            </p>
          </div>
        )}

        {error && (
          <p role="alert" className="text-xs text-[var(--danger)]">
            {error}
          </p>
        )}

        <div className="flex justify-between items-center pt-1">
          <button onClick={() => onDone(null)} className="text-sm text-[var(--text-secondary)] hover:text-[var(--text-primary)]" data-testid="onboarding-skip">
            {tx('Plus tard', 'Later')}
          </button>
          {tab === 'local' ? (
            <button
              disabled={!choice || busy}
              onClick={useLocal}
              className="px-4 py-2 rounded-lg bg-[var(--accent)] text-[var(--accent-fg)] text-sm font-medium disabled:opacity-40"
            >
              {tx('Utiliser ce modèle', 'Use this model')}
            </button>
          ) : (
            <button
              disabled={!cloudId || !key.trim() || busy}
              onClick={useCloud}
              className="px-4 py-2 rounded-lg bg-[var(--accent)] text-[var(--accent-fg)] text-sm font-medium disabled:opacity-40"
            >
              {tx('Enregistrer la clé', 'Save the key')}
            </button>
          )}
        </div>
      </div>
    </div>
  );
};

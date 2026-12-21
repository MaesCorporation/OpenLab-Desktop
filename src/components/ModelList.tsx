// The list of models, the same everywhere: what runs on this computer first, by server, then what is online.
// A local server that does not answer keeps its line and says so: nothing disappears without a word.
import React, { useMemo, useState } from 'react';
import { Brain, Check, Download, Eye, RefreshCw, Wrench } from 'lucide-react';
import type { AIModel } from '../types';
import { tx } from '../i18n';
import { formatContext, formatPerM, PRICE_SOURCE_LABEL } from '../lib/format';
import { groupModels, providerLabel, providerState, startHint, type ModelGroup } from '../lib/models';
import { api, getCredentials } from '../services/api';
import { useAppStore } from '../store/appStore';
import { TOO_BIG } from '../lib/hardware';
import { ModelsHelp } from './ModelsExplained';

interface ModelListProps {
  models: AIModel[];
  selectedModel: string;
  filter: string;
  onSelect: (fullId: string) => void;
  /** Only where the agent may work. */
  where?: 'any' | 'local' | 'cloud';
  className?: string;
}

/** An online provider can offer hundreds of models: the rest comes with the search, or on request. */
const SHOWN_ONLINE = 8;
const SHOWN_FOUND = 60;

export const refreshModels = () => window.dispatchEvent(new Event('openlab:refresh-models'));

/** Up and down go from a model to the next. */
const move = (e: React.KeyboardEvent<HTMLElement>) => {
  const step = { ArrowDown: 1, ArrowUp: -1 }[e.key];
  if (!step) return;
  const all = [...e.currentTarget.querySelectorAll<HTMLElement>('[role=option]:not([aria-disabled=true])')];
  const at = all.indexOf(document.activeElement as HTMLElement);
  if (at < 0) return;
  e.preventDefault();
  e.stopPropagation();
  all[at + step]?.focus();
};

export const ModelList: React.FC<ModelListProps> = ({ models, selectedModel, filter, onSelect, where = 'any', className = 'max-h-80' }) => {
  const providers = useAppStore((s) => s.providerStatus);
  const loading = useAppStore((s) => s.modelsLoading);
  const groups = useMemo(() => groupModels(models, providers, filter).filter((g) => where === 'any' || g.isLocal === (where === 'local')), [models, providers, filter, where]);
  const local = groups.filter((g) => g.isLocal);
  const online = groups.filter((g) => !g.isLocal);
  const broken = providers.filter((p) => p.kind === 'cloud' && !['online', 'no-key'].includes(p.status));
  const onComputer = getCredentials().kind === 'app';
  const section = (title: string, list: ModelGroup[], extra?: React.ReactNode) => (
    <div role="group" aria-label={title}>
      <div className="sticky top-0 z-10 flex items-center justify-between gap-2 px-2 py-1 bg-[var(--bg-elevated)] border-b border-[var(--border-subtle)]">
        <span className="text-xs font-semibold text-[var(--text-primary)]">{title}</span>
        {extra}
      </div>
      {list.map((g) => (
        <Group key={g.id} group={g} selected={selectedModel} searching={Boolean(filter.trim())} onSelect={onSelect} onComputer={onComputer} />
      ))}
    </div>
  );
  return (
    <div className={`${className} overflow-y-auto`} role="listbox" aria-label={tx('Modèles disponibles', 'Available models')} aria-busy={loading} onKeyDown={move} data-testid="model-list">
      {where !== 'cloud' &&
        section(
          tx('Sur cet ordinateur', 'On this computer'),
          local,
          <span className="flex items-center gap-1">
            {onComputer && (
              <button type="button" onClick={() => window.dispatchEvent(new Event('openlab:open-local-models'))} className="flex items-center gap-1 px-1.5 rounded text-xs text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-surface)]">
                <Download className="w-3.5 h-3.5" aria-hidden="true" /> {tx('Télécharger', 'Download')}
              </button>
            )}
            <button type="button" onClick={refreshModels} disabled={loading} data-testid="refresh-models" className="flex items-center gap-1 px-1.5 rounded text-xs text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-surface)]">
              <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} aria-hidden="true" /> {loading ? tx('Recherche…', 'Looking…') : tx('Actualiser', 'Refresh')}
            </button>
          </span>
        )}
      {where !== 'cloud' && local.length === 0 && <p className="px-2 py-2 text-xs text-[var(--text-secondary)]">{tx('Aucun modèle local ne correspond.', 'No local model matches.')}</p>}
      {where !== 'local' && online.length > 0 && section(tx('En ligne', 'Online'), online)}
      {where !== 'local' && online.length === 0 && <p className="px-2 py-2 text-xs text-[var(--text-secondary)]">{filter ? tx('Aucun modèle en ligne ne correspond.', 'No online model matches.') : tx('Aucun modèle en ligne. Ajoutez une clé dans Paramètres › Fournisseurs et modèles.', 'No online model. Add a key in Settings › Providers and models.')}</p>}
      {where !== 'local' &&
        !filter &&
        broken.map((p) => (
          <p key={p.id} className="px-2 py-1 text-xs text-[var(--text-secondary)]">
            {providerLabel(p.name, p.id)} <span className="text-[var(--warning)]">· {providerState(p)}</span>
          </p>
        ))}
      <p className="px-2 py-1">
        <ModelsHelp />
      </p>
    </div>
  );
};

const Group: React.FC<{ group: ModelGroup; selected: string; searching: boolean; onSelect: (id: string) => void; onComputer: boolean }> = ({ group: g, selected, searching, onSelect, onComputer }) => {
  const [all, setAll] = useState(false);
  const limit = all ? Infinity : g.isLocal || searching ? SHOWN_FOUND : SHOWN_ONLINE;
  // The chosen one is always in sight.
  const shown = g.items.filter((m, i) => i < limit || m.fullId === selected);
  const off = g.status && g.status.status !== 'online' ? providerState(g.status) : '';
  const detected = g.status?.status === 'disabled' && g.status.detected;
  const turnOn = async () => {
    const { providers } = await api.bootstrap();
    const p = providers.find((x: { id: string }) => x.id === g.id);
    if (p) await api.saveProvider({ ...p, api_key: undefined, enabled: true });
    refreshModels();
  };
  return (
    <div role="group" aria-label={providerLabel(g.name, g.id)} data-provider={g.id} className="py-1">
      <div className="flex flex-wrap items-center gap-x-2 px-2 py-0.5 text-xs text-[var(--text-secondary)]">
        <span className="font-medium">{providerLabel(g.name, g.id)}</span>
        {off ? <span className={detected ? 'text-[var(--success)]' : 'text-[var(--warning)]'}>{off}</span> : <span>{g.items.length || tx('aucun modèle', 'no model')}</span>}
        {detected && onComputer && (
          <button type="button" onClick={turnOn} className="px-1.5 rounded underline text-[var(--text-primary)]">
            {tx('Activer', 'Turn on')}
          </button>
        )}
      </div>
      {((off && !detected) || (g.isLocal && !off && !g.items.length)) && <p className="px-2 text-xs text-[var(--text-secondary)]">{startHint(g.id)}</p>}
      {shown.map((m) => (
        <Row key={m.fullId} model={m} selected={m.fullId === selected} onSelect={() => onSelect(m.fullId)} />
      ))}
      {g.items.length === 0 &&
        g.status?.known?.slice(0, 6).map((id) => (
          <div key={id} role="option" aria-selected={selected === `${g.id}:${id}`} aria-disabled="true" className="flex items-center justify-between gap-2 px-2 py-1 text-[13px] text-[var(--text-secondary)]">
            <span className="truncate">{id}</span>
            <span className="shrink-0 text-xs">{tx('indisponible', 'unavailable')}</span>
          </div>
        ))}
      {shown.length < g.items.length && (
        <button type="button" onClick={() => setAll(true)} className="px-2 text-xs text-[var(--text-secondary)] hover:text-[var(--text-primary)] underline">
          {tx(`Afficher les ${g.items.length} modèles`, `Show all ${g.items.length} models`)}
        </button>
      )}
    </div>
  );
};

const Row: React.FC<{ model: AIModel; selected: boolean; onSelect: () => void }> = ({ model: m, selected, onSelect }) => {
  const display = useAppStore((s) => s.usageDisplay);
  const ready = m.isLocal || m.hasKey !== false;
  return (
    <button
      type="button"
      role="option"
      aria-selected={selected}
      data-model={m.fullId}
      onClick={onSelect}
      className={`w-full text-left px-2 py-1 rounded-[var(--radius-control)] flex items-center gap-2 hover:bg-[var(--bg-surface-hover)] ${selected ? 'bg-[var(--bg-surface-hover)]' : ''}`}
    >
      <Check className={`w-3.5 h-3.5 shrink-0 text-[var(--text-primary)] ${selected ? '' : 'invisible'}`} aria-hidden="true" />
      <span className="min-w-0 flex-1">
        <span className="block text-[13px] text-[var(--text-primary)] truncate">{m.name}</span>
        <span className="flex flex-wrap items-center gap-x-1.5 text-[11px] text-[var(--text-secondary)]">
          <span>{providerLabel(m.providerName, m.providerId)}</span>
          <span>· {m.isLocal ? 'local' : tx('en ligne', 'online')}</span>
          <span className={ready ? 'text-[var(--success)]' : 'text-[var(--warning)]'}>· {ready ? tx('disponible', 'available') : tx('clé API manquante', 'API key missing')}</span>
          {m.fit?.verdict === 'fits' && <span>· {tx('adapté à votre ordinateur', 'fits your computer')}</span>}
          {m.context ? <span>· {formatContext(m.context)}</span> : null}
          {m.supportsTools && <Wrench className="w-3 h-3" aria-label={tx('Outils', 'Tools')} />}
          {m.supportsVision && <Eye className="w-3 h-3" aria-label="Vision" />}
          {m.supportsReasoning && <Brain className="w-3 h-3" aria-label={tx('Raisonnement', 'Reasoning')} />}
        </span>
        {m.fit?.verdict === 'too-big' && <span className="block text-[11px] text-[var(--warning)]">{TOO_BIG()}</span>}
      </span>
      <span className="text-[11px] text-right shrink-0 text-[var(--text-secondary)]" title={`${PRICE_SOURCE_LABEL[m.priceSource] || m.priceSource} — ${tx('prix par million de tokens (entrée / sortie)', 'price per million tokens (input / output)')}`}>
        {m.isLocal ? (
          tx('gratuit', 'free')
        ) : m.priceIn === null ? (
          tx('prix inconnu', 'unknown price')
        ) : (
          <>
            {m.priceSource === 'openrouter-reference' && '≈ '}
            {formatPerM(m.priceIn, display)} / {formatPerM(m.priceOut, display)}
            <span className="block">{tx('par M tokens', 'per M tokens')}</span>
          </>
        )}
      </span>
    </button>
  );
};

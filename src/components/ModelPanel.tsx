// Choosing a model, the same everywhere: a wide panel over the page, a search, plain filters. What runs on this computer
// comes first, then what is free online, then what is paid: a free model never hides behind the others.
import React, { useMemo, useState } from 'react';
import { createPortal } from 'react-dom';
import { Brain, Check, Cloud, Download, Eye, Laptop, Loader2, Plus, RefreshCw, Search, TriangleAlert, Wrench, X } from 'lucide-react';
import type { AIModel, ProviderStatus } from '../types';
import { tx } from '../i18n';
import { TOO_BIG } from '../lib/hardware';
import { formatContext, formatPerM, PRICE_SOURCE_LABEL } from '../lib/format';
import { costOf, missingModel, pickModels, providerLabel, providerState, startHint, type ModelFilter, rank } from '../lib/models';
import { api, getCredentials } from '../services/api';
import { useAppStore } from '../store/appStore';
import { useDialog } from './dialog';
import { ModelsHelp } from './ModelsExplained';
import { btn, field } from './ui';

export const refreshModels = () => window.dispatchEvent(new Event('openlab:refresh-models'));

/** An online provider can offer hundreds of models: the paid ones come by handfuls. The free ones are all there. */
const HANDFUL = 24;
const note = 'text-xs text-[var(--text-secondary)]';
const tag = 'inline-flex items-center gap-1 whitespace-nowrap';

const Price: React.FC<{ m: AIModel }> = ({ m }) => {
  const display = useAppStore((s) => s.usageDisplay);
  const cost = costOf(m);
  if (cost === 'local') return <>{tx('Gratuit', 'Free')}</>;
  if (cost === 'free') return <>{display.currency === 'EUR' ? '0 €' : '$0'}</>;
  if (cost === 'unknown') return <>{tx('Prix inconnu', 'Unknown price')}</>;
  return (
    <span title={`${PRICE_SOURCE_LABEL[m.priceSource] || m.priceSource} · ${tx('par million de tokens : lus / écrits', 'per million tokens: read / written')}`}>
      {m.priceSource === 'openrouter-reference' && '≈ '}
      {m.priceRequest ? (
        <>
          {formatPerM(m.priceRequest, display)}
          <span className="block font-normal text-[11px] text-[var(--text-secondary)]">{tx('par demande', 'each request')}</span>
        </>
      ) : (
        <>
          {formatPerM(m.priceIn, display)} / {formatPerM(m.priceOut, display)}
          <span className="block font-normal text-[11px] text-[var(--text-secondary)]">{tx('par million de tokens', 'per million tokens')}</span>
        </>
      )}
    </span>
  );
};

const Row: React.FC<{ model: AIModel; selected: boolean; onSelect: () => void }> = ({ model: m, selected, onSelect }) => {
  const ready = m.isLocal || m.hasKey !== false;
  return (
    <button
      type="button"
      role="option"
      aria-selected={selected}
      data-model={m.fullId}
      data-cost={costOf(m)}
      onClick={onSelect}
      className={`w-full text-left px-3 py-2.5 rounded-[var(--radius-control)] border flex items-start gap-3 ${selected ? 'border-[var(--accent)] bg-[color-mix(in_oklab,var(--accent)_7%,transparent)]' : 'border-transparent hover:border-[var(--border-strong)] hover:bg-[var(--bg-surface)]'}`}
    >
      <Check className={`w-4 h-4 mt-0.5 shrink-0 text-[var(--accent)] ${selected ? '' : 'invisible'}`} aria-hidden="true" />
      <span className="min-w-0 flex-1">
        <span className="block text-[13px] font-medium text-[var(--text-primary)] break-words">{m.name}</span>
        <span className={`mt-0.5 flex flex-wrap items-center gap-x-3 gap-y-0.5 ${note}`}>
          <span className={tag}>
            {m.isLocal ? <Laptop className="w-3 h-3" aria-hidden="true" /> : <Cloud className="w-3 h-3" aria-hidden="true" />}
            {providerLabel(m.providerName, m.providerId)} · {m.isLocal ? 'local' : 'API'}
          </span>
          {ready ? (
            <span className={`${tag} text-[var(--success)]`}>{tx('disponible', 'available')}</span>
          ) : (
            <span className={`${tag} text-[var(--warning)]`}>{tx('clé à ajouter', 'key to add')}</span>
          )}
          {m.fit?.verdict === 'fits' && <span className={tag}>{tx('adapté à votre ordinateur', 'fits your computer')}</span>}
          {m.context ? <span className={tag} title={tx('Ce qu’il peut lire d’un coup. Mille jetons font environ 750 mots.', 'What it can read at once. A thousand tokens are about 750 words.')}>{tx(`lit ${formatContext(m.context)} jetons`, `reads ${formatContext(m.context)} tokens`)}</span> : null}
          {m.maxOutput && !m.isLocal ? <span className={tag} title={tx('Sa plus longue réponse', 'Its longest answer')}>{tx(`écrit ${formatContext(m.maxOutput)} au plus`, `writes ${formatContext(m.maxOutput)} at most`)}</span> : null}
          {m.supportsVision && (
            <span className={tag}>
              <Eye className="w-3 h-3" aria-hidden="true" /> {tx('voit les images', 'sees pictures')}
            </span>
          )}
          {m.supportsTools && (
            <span className={tag}>
              <Wrench className="w-3 h-3" aria-hidden="true" /> {tx('outils', 'tools')}
            </span>
          )}
          {m.supportsReasoning && (
            <span className={tag}>
              <Brain className="w-3 h-3" aria-hidden="true" /> {tx('réflexion', 'thinking')}
            </span>
          )}
        </span>
        {m.fit?.verdict === 'too-big' && <span className="mt-0.5 block text-xs text-[var(--warning)]">{TOO_BIG()}</span>}
      </span>
      <span className={`shrink-0 text-right text-xs font-medium ${['free', 'local'].includes(costOf(m)) ? 'text-[var(--success)]' : 'text-[var(--text-primary)]'}`}>
        <Price m={m} />
      </span>
    </button>
  );
};

/** A server of this computer that offers nothing now: it keeps its line, with what to do. */
const Silent: React.FC<{ p: ProviderStatus; chosen: string; onComputer: boolean }> = ({ p, chosen, onComputer }) => {
  const found = p.status === 'disabled' && p.detected;
  const turnOn = async () => {
    const { providers } = await api.bootstrap();
    const all = providers.find((x: { id: string }) => x.id === p.id);
    if (all) await api.saveProvider({ ...all, api_key: undefined, enabled: true });
    refreshModels();
  };
  return (
    <div data-provider={p.id} className="flex flex-wrap items-center gap-x-3 gap-y-1 px-3 py-1.5 text-xs text-[var(--text-secondary)]">
      <span className="font-medium text-[var(--text-primary)]">{providerLabel(p.name, p.id)}</span>
      <span className={found ? 'text-[var(--success)]' : ''}>{providerState(p) || tx('aucun modèle', 'no model')}</span>
      {found && onComputer ? (
        <button type="button" onClick={turnOn} className={btn.secondary}>
          {tx('Activer', 'Turn on')}
        </button>
      ) : (
        <span>{startHint(p.id)}</span>
      )}
      {p.known?.slice(0, 6).map((id) => (
        <span key={id} role="option" aria-selected={chosen === `${p.id}:${id}`} aria-disabled="true" className="basis-full min-h-6 leading-6 break-words">
          {id} <span className="text-[var(--warning)]">{tx('indisponible', 'unavailable')}</span>
        </span>
      ))}
    </div>
  );
};

/** Up and down go from a model to the next. */
const move = (e: React.KeyboardEvent<HTMLElement>) => {
  const step = { ArrowDown: 1, ArrowUp: -1 }[e.key];
  if (!step) return;
  const all = [...e.currentTarget.querySelectorAll<HTMLElement>('[role=option]:not([aria-disabled=true])')];
  const at = all.indexOf(document.activeElement as HTMLElement);
  e.preventDefault();
  all[at < 0 ? 0 : at + step]?.focus();
};

export interface ModelPanelProps {
  title: string;
  models: AIModel[];
  value: string;
  onChange: (fullId: string) => void;
  onClose: () => void;
  /** Only where it may work. */
  where?: 'any' | 'local' | 'cloud';
  /** What no choice means, offered first. */
  empty?: { label: string; help?: string };
  /** Something about the model in use, above the list. */
  extra?: React.ReactNode;
}

export const ModelPanel: React.FC<ModelPanelProps> = ({ title, models, value, onChange, onClose, where = 'any', empty, extra }) => {
  const providers = useAppStore((s) => s.providerStatus);
  const loading = useAppStore((s) => s.modelsLoading);
  const [f, setF] = useState<ModelFilter>({ query: '', where, cost: 'any', sort: 'fit' });
  const [paid, setPaid] = useState(HANDFUL);
  const dialog = useDialog(true, onClose);
  const list = useMemo(() => pickModels(models, f), [models, f]);
  const onComputer = getCredentials().kind === 'app';
  const gone = value && !models.some((m) => m.fullId === value) ? missingModel(value, providers) : null;
  const change = (patch: Partial<ModelFilter>) => (setF({ ...f, ...patch }), setPaid(HANDFUL));
  const pick = (id: string) => (onChange(id), onClose());
  const local = list.filter((m) => m.isLocal);
  const free = list.filter((m) => costOf(m) === 'free');
  const bought = list.filter((m) => costOf(m) === 'paid');
  const unknown = list.filter((m) => costOf(m) === 'unknown');
  const linked = providers.filter((p) => p.kind === 'cloud' && p.status === 'online').map((p) => providerLabel(p.name, p.id));
  const broken = providers.filter((p) => p.kind === 'cloud' && !['online', 'no-key'].includes(p.status));
  const words = f.query.trim().toLowerCase();
  const silent = providers.filter((p) => p.kind === 'local' && !models.some((m) => m.providerId === p.id) && (!words || `${p.name} ${(p.known || []).join(' ')}`.toLowerCase().includes(words))).sort((a, b) => rank(a.id) - rank(b.id));
  const openLocal = () => (onClose(), window.dispatchEvent(new Event('openlab:open-local-models')));
  const openProviders = () => (onClose(), window.dispatchEvent(new CustomEvent('openlab:open-settings', { detail: 'providers' })));

  const rows = (l: AIModel[]) => l.map((m) => <Row key={m.fullId} model={m} selected={m.fullId === value} onSelect={() => pick(m.fullId)} />);
  /** By server, when the order is the usual one: a name alone does not say which one answers. */
  const byServer = (l: AIModel[]) =>
    f.sort !== 'fit'
      ? rows(l)
      : [...new Set(l.map((m) => m.providerId))].sort((a, b) => rank(a) - rank(b)).map((id) => (
          <div key={id} role="group" data-provider={id} aria-label={providerLabel(l.find((m) => m.providerId === id)!.providerName, id)}>
            {rows(l.filter((m) => m.providerId === id))}
          </div>
        ));
  const section = (id: string, name: string, count: number, body: React.ReactNode, side?: React.ReactNode) => (
    <section aria-label={name} data-group={id} className="space-y-0.5">
      <header className="sticky top-0 z-10 flex flex-wrap items-center gap-x-3 gap-y-1 px-1 py-2 bg-[var(--bg-elevated)]">
        <h3 className="text-xs font-semibold text-[var(--text-primary)]">
          {name} {count > 0 && <span className="font-normal text-[var(--text-secondary)]">{count}</span>}
        </h3>
        <span className="ml-auto flex items-center gap-1">{side}</span>
      </header>
      {body}
    </section>
  );
  const segments = <T extends string>(name: string, now: T, options: [T, string][], onPick: (v: T) => void) => (
    <div className="segments" role="group" aria-label={name}>
      {options.map(([id, label]) => (
        <button key={id} type="button" data-on={now === id} data-filter={id} aria-pressed={now === id} onClick={() => onPick(id)}>
          {label}
        </button>
      ))}
    </div>
  );

  return createPortal(
    <div
      className="fixed inset-0 z-[60] flex items-start sm:items-center justify-center p-3 sm:p-6 bg-black/40"
      onMouseDown={(e) => e.target === e.currentTarget && onClose()}
      data-owns-escape
      onKeyDown={(e) => {
        if (e.key !== 'Escape') return;
        // Closes the panel, not the window around it.
        e.preventDefault();
        e.stopPropagation();
        onClose();
      }}
    >
      <div
        ref={dialog}
        role="dialog"
        aria-modal="true"
        aria-label={title}
        data-testid="model-panel"
        className="w-full max-w-3xl max-h-[min(46rem,92vh)] flex flex-col rounded-[var(--radius-panel)] border border-[var(--border-strong)] bg-[var(--bg-elevated)] shadow-2xl"
      >
        <header className="flex items-center gap-3 px-4 pt-3.5 pb-2">
          <h2 className="flex-1 text-sm font-semibold text-[var(--text-primary)]">{title}</h2>
          <button type="button" onClick={onClose} aria-label={tx('Fermer', 'Close')} className={btn.icon}>
            <X className="w-4 h-4" aria-hidden="true" />
          </button>
        </header>
        <div className="px-4 pb-3 space-y-2.5 border-b border-[var(--border-subtle)]">
          <div className="relative">
            <Search className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 text-[var(--text-secondary)] pointer-events-none" aria-hidden="true" />
            <input
              data-autofocus
              type="search"
              value={f.query}
              onChange={(e) => change({ query: e.target.value })}
              onKeyDown={(e) => {
                if (e.key !== 'ArrowDown' && e.key !== 'Enter') return;
                e.preventDefault();
                const first = dialog.current?.querySelector<HTMLElement>('[data-model]');
                if (e.key === 'Enter' && f.query) first?.click();
                else first?.focus();
              }}
              data-testid="model-search"
              placeholder={tx('Un nom de modèle ou de fournisseur', 'The name of a model or of a provider')}
              aria-label={tx('Rechercher un modèle', 'Search a model')}
              className={`${field} !pl-9`}
            />
          </div>
          <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
            {where === 'any' && segments(tx('Où il tourne', 'Where it runs'), f.where, [['any', tx('Partout', 'Anywhere')], ['local', 'Local'], ['cloud', tx('En ligne', 'Online')]], (w) => change({ where: w }))}
            {where !== 'local' && segments(tx('Prix', 'Price'), f.cost, [['any', tx('Tous les prix', 'Any price')], ['free', tx('Gratuit', 'Free')], ['paid', tx('Payant', 'Paid')]], (cost) => change({ cost }))}
            <label className={`flex items-center gap-1.5 ${note}`}>
              {tx('Trier par', 'Sort by')}
              <select value={f.sort} onChange={(e) => change({ sort: e.target.value as ModelFilter['sort'] })} data-testid="model-sort" className={`${field} !w-auto !py-1.5 !text-[13px]`}>
                <option value="fit">{tx('Pertinence', 'Relevance')}</option>
                <option value="price">{tx('Prix croissant', 'Lowest price')}</option>
                <option value="context">{tx('Ce qu’il lit d’un coup', 'How much it reads')}</option>
              </select>
            </label>
          </div>
          {extra}
        </div>

        <div className="flex-1 min-h-0 overflow-y-auto px-3 pb-3 space-y-2" role="listbox" aria-label={tx('Modèles disponibles', 'Available models')} aria-busy={loading} onKeyDown={move} data-testid="model-list">
          {gone && !f.query && (
            <p role="status" data-testid="model-gone" className="mt-3 flex items-start gap-2 px-3 py-2.5 rounded-[var(--radius-control)] border border-[var(--warning)] text-xs text-[var(--text-primary)]">
              <TriangleAlert className="w-4 h-4 shrink-0 text-[var(--warning)]" aria-hidden="true" />
              <span className="min-w-0 break-words">
                <strong className="font-medium">{gone.name}</strong> {tx('est introuvable :', 'cannot be found:')} {gone.provider}, {gone.why || tx('il n’y est plus', 'it is no longer there')}.{' '}
                {tx('Choisissez un modèle disponible ci-dessous.', 'Choose an available model below.')}
              </span>
            </p>
          )}
          {empty && !f.query && (
            <button
              type="button"
              onClick={() => pick('')}
              aria-pressed={!value}
              data-testid="model-default"
              className={`w-full mt-3 text-left px-3 py-2.5 rounded-[var(--radius-control)] border text-[13px] text-[var(--text-primary)] ${value ? 'border-[var(--border-subtle)] hover:border-[var(--border-strong)]' : 'border-[var(--accent)]'}`}
            >
              {empty.label}
              {empty.help && <span className={`block break-words ${note}`}>{empty.help}</span>}
            </button>
          )}
          {f.where !== 'cloud' &&
            f.cost !== 'paid' &&
            section(
              'local',
              tx('Sur cet ordinateur', 'On this computer'),
              local.length,
              <>
                {byServer(local)}
                {!local.length && <p className={`px-3 py-1.5 ${note}`}>{f.query ? tx('Aucun modèle local ne porte ce nom.', 'No local model has this name.') : tx('Aucun modèle local prêt.', 'No local model ready.')}</p>}
                {silent.map((p) => (
                  <Silent key={p.id} p={p} chosen={value} onComputer={onComputer} />
                ))}
              </>,
              <>
                {onComputer && (
                  <button type="button" onClick={openLocal} className={`${btn.ghost} text-xs`}>
                    <Download className="w-3.5 h-3.5" aria-hidden="true" /> {tx('Télécharger', 'Download')}
                  </button>
                )}
                <button type="button" onClick={refreshModels} disabled={loading} data-testid="refresh-models" className={`${btn.ghost} text-xs`}>
                  {loading ? <Loader2 className="w-3.5 h-3.5 animate-spin" aria-hidden="true" /> : <RefreshCw className="w-3.5 h-3.5" aria-hidden="true" />} {tx('Actualiser', 'Refresh')}
                </button>
              </>
            )}
          {f.where !== 'local' &&
            f.cost !== 'paid' &&
            (free.length > 0 || !f.query) &&
            section(
              'free',
              tx('En ligne, gratuits', 'Online, free'),
              free.length,
              free.length ? (
                <>
                  <p className={`px-3 pb-1 ${note}`}>{tx('Vos demandes partent chez le fournisseur, qui fixe ses limites d’usage.', 'Your requests go to the provider, which sets its own limits of use.')}</p>
                  {byServer(free)}
                </>
              ) : (
                <div className="px-3 py-1.5 space-y-2" data-testid="no-free">
                  <p className={note}>
                    {linked.length
                      ? tx(`Aucun modèle gratuit chez ${linked.join(', ')} pour l’instant.`, `No free model at ${linked.join(', ')} for now.`)
                      : tx('Aucun fournisseur en ligne n’est relié.', 'No online provider is linked.')}{' '}
                    {tx('Un modèle local ne coûte rien ; un autre fournisseur, comme OpenRouter, en propose parfois.', 'A local model costs nothing; another provider, such as OpenRouter, sometimes has some.')}
                  </p>
                  {onComputer && (
                    <div className="flex flex-wrap gap-2">
                      <button type="button" onClick={openLocal} className={btn.secondary}>
                        <Laptop className="w-4 h-4" aria-hidden="true" /> {tx('Prendre un modèle local', 'Take a local model')}
                      </button>
                      <button type="button" onClick={openProviders} className={btn.secondary}>
                        <Plus className="w-4 h-4" aria-hidden="true" /> {tx('Ajouter un fournisseur', 'Add a provider')}
                      </button>
                    </div>
                  )}
                </div>
              )
            )}
          {f.where !== 'local' &&
            f.cost !== 'free' &&
            (bought.length > 0 || f.cost === 'paid') &&
            section(
              'paid',
              tx('En ligne, payants', 'Online, paid'),
              bought.length,
              <>
                {byServer(bought.slice(0, paid))}
                {!bought.length && <p className={`px-3 py-1.5 ${note}`}>{tx('Aucun modèle payant ne correspond.', 'No paid model matches.')}</p>}
                {bought.length > paid && (
                  <button type="button" onClick={() => setPaid(paid + 60)} className={`${btn.ghost} text-xs`} data-testid="more-paid">
                    {tx(`Voir la suite (${bought.length - paid} de plus)`, `Show more (${bought.length - paid} left)`)}
                  </button>
                )}
              </>
            )}
          {f.where !== 'local' && f.cost === 'any' && unknown.length > 0 && section('unknown', tx('En ligne, prix non communiqué', 'Online, price not given'), unknown.length, byServer(unknown))}
          {f.where !== 'local' &&
            !f.query &&
            broken.map((p) => (
              <p key={p.id} className={`px-3 ${note}`}>
                {providerLabel(p.name, p.id)} <span className="text-[var(--warning)]">· {providerState(p)}</span>
              </p>
            ))}
          {!list.length && f.query && <p className={`px-3 py-2 ${note}`}>{tx('Aucun modèle ne correspond à ces mots.', 'No model matches these words.')}</p>}
          <p className="px-3 pt-1">
            <ModelsHelp />
          </p>
        </div>
      </div>
    </div>,
    document.body
  );
};

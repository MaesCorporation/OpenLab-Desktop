import React, { useEffect, useMemo, useState } from 'react';
import type { AppSettings, UsageStats } from '../types';
import { api } from '../services/api';
import { useAppStore } from '../store/appStore';
import { formatMoney, formatPerM, formatTokens, PRICE_SOURCE_LABEL } from '../lib/format';

type PriceDraft = { in: string; out: string; cacheRead: string };

interface Props {
  settings: AppSettings;
  onUpdateSetting: <K extends keyof AppSettings>(key: K, value: AppSettings[K]) => Promise<void>;
}

const field = 'px-2 py-1 rounded-lg bg-[var(--bg-main)] border border-[var(--border-subtle)] text-xs text-[var(--text-primary)]';

/** Settings › Utilisation: statistics, budget, currency, editable prices. */
export const UsageSettingsPanel: React.FC<Props> = ({ settings, onUpdateSetting }) => {
  const display = useAppStore((s) => s.usageDisplay);
  const models = useAppStore((s) => s.models);
  const live = useAppStore((s) => s.usage);
  const [period, setPeriod] = useState<UsageStats['period']>('30d');
  const [stats, setStats] = useState<UsageStats | null>(null);
  const [filter, setFilter] = useState('');
  const [drafts, setDrafts] = useState<Record<string, PriceDraft>>({});

  useEffect(() => {
    api.getUsage(period).then(setStats).catch(() => setStats(null));
  }, [period, live]);

  const budget = settings.budget || { monthlyCapUsd: 0, blockPaidOverCap: false };
  const overrides = settings.modelPrices || {};
  const cloudModels = useMemo(
    () =>
      models
        .filter((m) => !m.isLocal)
        .filter((m) => !filter || `${m.name} ${m.providerName}`.toLowerCase().includes(filter.toLowerCase()))
        .sort((a, b) => Number(a.priceIn !== null) - Number(b.priceIn !== null) || a.name.localeCompare(b.name))
        .slice(0, 200),
    [models, filter]
  );

  const savePrice = async (fullId: string) => {
    const d = drafts[fullId];
    const next = { ...overrides };
    if (!d || (d.in === '' && d.out === '')) delete next[fullId];
    else next[fullId] = { in: Number(d.in), out: Number(d.out), ...(d.cacheRead !== '' ? { cacheRead: Number(d.cacheRead) } : {}) };
    await onUpdateSetting('modelPrices', next);
    setDrafts((x) => ({ ...x, [fullId]: undefined as unknown as PriceDraft }));
  };

  const box = 'p-4 rounded-2xl bg-[var(--bg-surface)] border border-[var(--border-subtle)] space-y-3';

  return (
    <div className="space-y-5">
      <div className={box}>
        <div className="flex flex-wrap items-center gap-1">
          {(['day', '7d', '30d', 'month', 'all'] as const).map((p) => (
            <button
              key={p}
              onClick={() => setPeriod(p)}
              aria-pressed={period === p}
              className={`px-2.5 py-1 rounded-lg text-xs ${period === p ? 'bg-[var(--accent)] text-[var(--accent-fg)]' : 'bg-[var(--bg-main)] text-[var(--text-secondary)]'}`}
            >
              {{ day: 'Aujourd’hui', '7d': '7 jours', '30d': '30 jours', month: 'Ce mois', all: 'Tout' }[p]}
            </button>
          ))}
        </div>
        {stats && (
          <>
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-xs">
              {[
                ['Requêtes', String(stats.summary.requests)],
                ['Coût', formatMoney(stats.summary.cost_usd, display, { estimated: stats.summary.estimated > 0 })],
                ['Tokens locaux', formatTokens(stats.summary.local_tokens)],
                ['Tokens API', formatTokens(stats.summary.api_tokens)],
              ].map(([k, v]) => (
                <div key={k} className="p-2.5 rounded-xl bg-[var(--bg-main)]">
                  <div className="text-[10px] text-[var(--text-muted)]">{k}</div>
                  <div className="text-base text-[var(--text-primary)]">{v}</div>
                </div>
              ))}
            </div>
            {(stats.summary.estimated > 0 || stats.summary.unknown_cost > 0) && (
              <p className="text-[11px] text-[var(--warning)]">
                {stats.summary.estimated > 0 && `${stats.summary.estimated} requête(s) au comptage estimé (≈). `}
                {stats.summary.unknown_cost > 0 && `${stats.summary.unknown_cost} requête(s) sans prix connu, exclues du coût.`}
              </p>
            )}
            <table className="w-full text-[11px] text-[var(--text-secondary)]">
              <thead>
                <tr className="text-left text-[var(--text-muted)]">
                  <th className="font-normal py-1">Modèle</th>
                  <th className="font-normal text-right">Requêtes</th>
                  <th className="font-normal text-right">Entrée</th>
                  <th className="font-normal text-right">Sortie</th>
                  <th className="font-normal text-right">Cache</th>
                  <th className="font-normal text-right">Coût</th>
                </tr>
              </thead>
              <tbody>
                {stats.byModel.map((r) => (
                  <tr key={`${r.provider}:${r.model}`} className="border-t border-[var(--border-subtle)]">
                    <td className="py-1 truncate max-w-[200px]">
                      {r.model} <span className="text-[var(--text-muted)]">· {r.provider}</span>
                    </td>
                    <td className="text-right">{r.requests}</td>
                    <td className="text-right">{formatTokens(r.tokens_in)}</td>
                    <td className="text-right">{formatTokens(r.tokens_out)}</td>
                    <td className="text-right">{formatTokens(r.tokens_cache_read + r.tokens_cache_write)}</td>
                    <td className="text-right">{r.is_local ? 'local' : r.unknown_cost === r.requests ? 'prix inconnu' : formatMoney(r.cost_usd, display, { estimated: r.estimated > 0 })}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </>
        )}
      </div>

      <div className={box}>
        <h3 className="text-sm font-medium text-[var(--text-primary)]">Budget mensuel</h3>
        <div className="flex flex-wrap items-center gap-3 text-xs text-[var(--text-secondary)]">
          <label className="flex items-center gap-2">
            Plafond (USD)
            <input
              type="number"
              min={0}
              step="0.5"
              defaultValue={budget.monthlyCapUsd || ''}
              onBlur={(e) => onUpdateSetting('budget', { ...budget, monthlyCapUsd: Number(e.target.value) || 0 })}
              className={`${field} w-24`}
              aria-label="Plafond mensuel en dollars"
            />
          </label>
          <label className="flex items-center gap-2 cursor-pointer">
            <input
              type="checkbox"
              checked={Boolean(budget.blockPaidOverCap)}
              onChange={(e) => onUpdateSetting('budget', { ...budget, blockPaidOverCap: e.target.checked })}
              className="accent-[var(--accent)]"
            />
            Bloquer les modèles payants au-delà du plafond
          </label>
        </div>
        <p className="text-[11px] text-[var(--text-muted)]">Une notification est envoyée à 80 % puis à 100 % du plafond. Les modèles locaux ne sont jamais bloqués.</p>
      </div>

      <div className={box}>
        <h3 className="text-sm font-medium text-[var(--text-primary)]">Affichage</h3>
        <div className="flex flex-wrap items-center gap-3 text-xs text-[var(--text-secondary)]">
          <label className="flex items-center gap-2">
            Devise
            <select
              value={display.currency}
              onChange={(e) => onUpdateSetting('usageDisplay', { ...display, currency: e.target.value as 'USD' | 'EUR' })}
              className={field}
            >
              <option value="USD">Dollar (USD)</option>
              <option value="EUR">Euro (EUR)</option>
            </select>
          </label>
          {display.currency === 'EUR' && (
            <label className="flex items-center gap-2">
              1 $ =
              <input
                type="number"
                step="0.01"
                min={0}
                defaultValue={display.eurPerUsd}
                onBlur={(e) => onUpdateSetting('usageDisplay', { ...display, eurPerUsd: Number(e.target.value) || display.eurPerUsd })}
                className={`${field} w-20`}
                aria-label="Taux de change euro pour un dollar"
              />
              € (taux saisi par vous)
            </label>
          )}
          <label className="flex items-center gap-2 cursor-pointer">
            <input
              type="checkbox"
              checked={display.showWidget}
              onChange={(e) => onUpdateSetting('usageDisplay', { ...display, showWidget: e.target.checked })}
              className="accent-[var(--accent)]"
            />
            Afficher le widget de consommation dans la barre latérale
          </label>
        </div>
      </div>

      <div className={box}>
        <h3 className="text-sm font-medium text-[var(--text-primary)]">Prix des modèles</h3>
        <p className="text-[11px] text-[var(--text-muted)]">
          OpenLab n’invente aucun prix. Sources : coût facturé (OpenRouter), tarif OpenRouter, prix public de référence OpenRouter pour
          les fournisseurs directs (marqué ≈), ou votre saisie, prioritaire. Prix en dollars par million de tokens.
        </p>
        <label className="flex items-center gap-2 text-xs text-[var(--text-secondary)] cursor-pointer">
          <input
            type="checkbox"
            checked={settings.pricing?.useOpenRouterReference !== false}
            onChange={(e) => onUpdateSetting('pricing', { ...(settings.pricing || {}), useOpenRouterReference: e.target.checked })}
            className="accent-[var(--accent)]"
          />
          Utiliser les prix publics d’OpenRouter comme référence (une requête anonyme vers openrouter.ai)
        </label>
        <input value={filter} onChange={(e) => setFilter(e.target.value)} placeholder="Filtrer les modèles…" aria-label="Filtrer les modèles" className={`${field} w-full`} />
        <div className="max-h-72 overflow-y-auto space-y-1">
          {cloudModels.length === 0 && <p className="text-[11px] text-[var(--text-muted)]">Aucun modèle API détecté.</p>}
          {cloudModels.map((m) => {
            const d = drafts[m.fullId];
            const ov = overrides[m.fullId];
            return (
              <div key={m.fullId} className="flex flex-wrap items-center gap-2 px-2 py-1.5 rounded-lg bg-[var(--bg-main)] text-[11px]">
                <span className="flex-1 min-w-[160px] truncate text-[var(--text-primary)]" title={m.fullId}>
                  {m.name} <span className="text-[var(--text-muted)]">· {m.providerName}</span>
                </span>
                <span className={m.priceIn === null ? 'text-[var(--warning)]' : 'text-[var(--text-muted)]'} title={PRICE_SOURCE_LABEL[m.priceSource]}>
                  {m.priceIn === null ? 'prix inconnu' : `${formatPerM(m.priceIn, display)} / ${formatPerM(m.priceOut, display)}`}
                </span>
                {(['in', 'out', 'cacheRead'] as const).map((k) => (
                  <input
                    key={k}
                    type="number"
                    step="0.01"
                    min={0}
                    placeholder={{ in: 'entrée', out: 'sortie', cacheRead: 'cache' }[k]}
                    aria-label={`Prix ${k} pour ${m.name}`}
                    value={d ? d[k] : ov?.[k] ?? ''}
                    onChange={(e) =>
                      setDrafts((x) => ({
                        ...x,
                        [m.fullId]: { ...(x[m.fullId] || { in: String(ov?.in ?? ''), out: String(ov?.out ?? ''), cacheRead: String(ov?.cacheRead ?? '') }), [k]: e.target.value },
                      }))
                    }
                    className={`${field} w-16`}
                  />
                ))}
                {d && (
                  <button onClick={() => savePrice(m.fullId)} className="px-2 py-1 rounded-lg bg-[var(--accent)] text-[var(--accent-fg)]">
                    Enregistrer
                  </button>
                )}
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
};

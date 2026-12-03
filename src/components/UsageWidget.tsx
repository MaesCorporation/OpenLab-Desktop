import React, { useEffect, useRef, useState } from 'react';
import { ChevronDown, ChevronUp, X } from 'lucide-react';
import type { UsageStats } from '../types';
import { appStore, useAppStore } from '../store/appStore';
import { api } from '../services/api';
import { formatMoney, formatTokens } from '../lib/format';

import { tx, txMap } from '../i18n';
const PERIOD_LABEL = txMap({ day: ['Jour', 'Day'], '7d': ['7 j', '7 d'], '30d': ['30 j', '30 d'], month: ['Mois', 'Month'], all: ['Tout', 'All'] });
const PERIODS: Array<{ id: UsageStats['period'] }> = [{ id: 'day' }, { id: '7d' }, { id: '30d' }, { id: 'month' }, { id: 'all' }];

/** 14-day sparkline of tokens (local + API). */
const Sparkline: React.FC<{ days: UsageStats['byDay'] }> = ({ days }) => {
  const w = 84;
  const h = 18;
  const vals = days.map((d) => d.local_tokens + d.api_tokens);
  const max = Math.max(1, ...vals);
  const pts = vals.map((v, i) => `${(i / Math.max(1, vals.length - 1)) * w},${h - (v / max) * (h - 2) - 1}`).join(' ');
  return (
    <svg width={w} height={h} viewBox={`0 0 ${w} ${h}`} aria-label={tx('Tokens des 14 derniers jours', 'Tokens over the last 14 days')} role="img">
      <polyline points={pts} fill="none" stroke="var(--accent)" strokeWidth="1.5" strokeLinejoin="round" strokeLinecap="round" />
    </svg>
  );
};

/**
 * Sidebar usage card, just above the profile block (slot `sidebar.footer`).
 * Updated live through the WebSocket (`usage_updated`) at the end of every reply.
 */
export const UsageWidget: React.FC<{ onOpenSettings: () => void; onUpdateDisplay: (d: Partial<ReturnType<typeof appStore.get>['usageDisplay']>) => void }> = ({
  onOpenSettings,
  onUpdateDisplay,
}) => {
  const usage = useAppStore((s) => s.usage);
  const display = useAppStore((s) => s.usageDisplay);
  const [open, setOpen] = useState(false);
  const [period, setPeriod] = useState<UsageStats['period']>('30d');
  const [detail, setDetail] = useState<UsageStats | null>(null);
  const [tab, setTab] = useState<'model' | 'provider'>('model');
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    api
      .getUsage(period)
      .then(setDetail)
      .catch(() => setDetail(null));
  }, [open, period, usage]);

  useEffect(() => {
    if (!open) return;
    const onDoc = (e: MouseEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && setOpen(false);
    document.addEventListener('mousedown', onDoc);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', onDoc);
      document.removeEventListener('keydown', onKey);
    };
  }, [open]);

  if (!display.showWidget || !usage) return null;
  const t = usage.today;
  const m = usage.month;
  const est = t.estimated > 0 || m.estimated > 0;
  const tokensToday = t.local_tokens + t.api_tokens;
  const localShare = tokensToday ? t.local_tokens / tokensToday : 0;

  return (
    <div ref={ref} className="relative px-2.5 pb-1" data-ol-slot="sidebar.footer.usage">
      <div className="rounded-xl bg-[var(--bg-surface)] border border-[var(--border-subtle)]">
        <div className="flex items-center">
          <button
            onClick={() => setOpen((o) => !o)}
            aria-expanded={open}
            aria-haspopup="dialog"
            className="flex-1 min-w-0 text-left px-2.5 py-2 rounded-xl hover:bg-[var(--bg-surface-hover)] focus-visible:outline-2 focus-visible:outline-[var(--accent)]"
            data-testid="usage-widget"
          >
            <div className="flex items-center justify-between text-[11px] text-[var(--text-secondary)]">
              <span>
                {tx('Aujourd’hui', 'Today')} <strong className="text-[var(--text-primary)]">{formatMoney(t.cost_usd, display, { estimated: est })}</strong>
              </span>
              <span>
                {tx('Mois', 'Month')} <strong className="text-[var(--text-primary)]">{formatMoney(m.cost_usd, display, { estimated: est })}</strong>
              </span>
            </div>
            {!display.widgetCollapsed && (
              <div className="mt-1.5 flex items-center gap-2">
                <div className="flex-1 min-w-0">
                  <div className="text-[10px] text-[var(--text-muted)]">{tx(`${formatTokens(tokensToday)} tokens aujourd’hui`, `${formatTokens(tokensToday)} tokens today`)}</div>
                  <div className="mt-0.5 h-1.5 rounded-full overflow-hidden bg-[var(--bg-main)] flex" title={`Local ${Math.round(localShare * 100)} % · API ${Math.round((1 - localShare) * 100)} %`}>
                    <span className="h-full bg-emerald-400" style={{ width: `${localShare * 100}%` }} />
                    <span className="h-full bg-sky-400" style={{ width: `${tokensToday ? (1 - localShare) * 100 : 0}%` }} />
                  </div>
                </div>
                <Sparkline days={usage.byDay} />
              </div>
            )}
          </button>
          <button
            onClick={() => onUpdateDisplay({ widgetCollapsed: !display.widgetCollapsed })}
            aria-label={display.widgetCollapsed ? tx('Déplier le widget de consommation', 'Expand the usage widget') : tx('Replier le widget de consommation', 'Collapse the usage widget')}
            className="p-1.5 mr-1 rounded-lg text-[var(--text-muted)] hover:text-[var(--text-primary)]"
          >
            {display.widgetCollapsed ? <ChevronDown className="w-3.5 h-3.5" /> : <ChevronUp className="w-3.5 h-3.5" />}
          </button>
        </div>
      </div>

      {open && (
        <div
          role="dialog"
          aria-label={tx('Détail de la consommation', 'Usage details')}
          className="absolute bottom-full left-2.5 mb-2 w-[360px] max-h-[70vh] overflow-y-auto p-3 rounded-2xl bg-[var(--bg-sidebar)] border border-[var(--border-subtle)] shadow-2xl z-50 space-y-3"
        >
          <div className="flex items-center justify-between">
            <h3 className="text-sm font-medium text-[var(--text-primary)]">{tx('Consommation', 'Usage')}</h3>
            <button onClick={() => setOpen(false)} aria-label={tx('Fermer', 'Close')} className="p-1 rounded hover:bg-[var(--bg-surface)]">
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
          <div className="flex gap-1" role="tablist" aria-label={tx('Période', 'Period')}>
            {PERIODS.map((p) => (
              <button
                key={p.id}
                role="tab"
                aria-selected={period === p.id}
                onClick={() => setPeriod(p.id)}
                className={`px-2 py-0.5 rounded text-[11px] ${period === p.id ? 'bg-[var(--accent)] text-[var(--accent-fg)]' : 'bg-[var(--bg-surface)] text-[var(--text-secondary)]'}`}
              >
                {PERIOD_LABEL[p.id]}
              </button>
            ))}
          </div>
          {detail && (
            <>
              <div className="grid grid-cols-2 gap-2 text-[11px]">
                <div className="p-2 rounded-lg bg-[var(--bg-surface)]">
                  <div className="text-[var(--text-muted)]">{tx('Coût', 'Cost')}</div>
                  <div className="text-sm text-[var(--text-primary)]">{formatMoney(detail.summary.cost_usd, display, { estimated: detail.summary.estimated > 0 })}</div>
                  {detail.summary.unknown_cost > 0 && <div className="text-[var(--warning)]">+ {detail.summary.unknown_cost} {tx('sans prix connu', 'with no known price')}</div>}
                </div>
                <div className="p-2 rounded-lg bg-[var(--bg-surface)]">
                  <div className="text-[var(--text-muted)]">Tokens</div>
                  <div className="text-sm text-[var(--text-primary)]">{formatTokens(detail.summary.local_tokens + detail.summary.api_tokens)}</div>
                  <div className="text-[var(--text-muted)]">
                    local {formatTokens(detail.summary.local_tokens)} · API {formatTokens(detail.summary.api_tokens)}
                  </div>
                </div>
              </div>
              <div className="flex gap-1 text-[11px]" role="tablist" aria-label={tx('Répartition', 'Breakdown')}>
                {(['model', 'provider'] as const).map((k) => (
                  <button
                    key={k}
                    role="tab"
                    aria-selected={tab === k}
                    onClick={() => setTab(k)}
                    className={`px-2 py-0.5 rounded ${tab === k ? 'bg-[var(--bg-surface)] text-[var(--text-primary)]' : 'text-[var(--text-muted)]'}`}
                  >
                    {k === 'model' ? tx('Par modèle', 'By model') : tx('Par fournisseur', 'By provider')}
                  </button>
                ))}
              </div>
              <table className="w-full text-[10px] text-[var(--text-secondary)]">
                <thead>
                  <tr className="text-[var(--text-muted)] text-left">
                    <th className="font-normal py-1">{tab === 'model' ? tx('Modèle', 'Model') : tx('Fournisseur', 'Provider')}</th>
                    <th className="font-normal text-right">{tx('Entrée', 'Input')}</th>
                    <th className="font-normal text-right">{tx('Sortie', 'Output')}</th>
                    <th className="font-normal text-right">Cache</th>
                    <th className="font-normal text-right">{tx('Coût', 'Cost')}</th>
                  </tr>
                </thead>
                <tbody>
                  {(tab === 'model' ? detail.byModel : detail.byProvider).map((r) => (
                    <tr key={`${r.provider}:${r.model || ''}`} className="border-t border-[var(--border-subtle)]">
                      <td className="py-1 pr-1 max-w-[120px] truncate" title={r.model ? `${r.provider} · ${r.model}` : r.provider}>
                        {r.model || r.provider}
                      </td>
                      <td className="text-right">{formatTokens(r.tokens_in)}</td>
                      <td className="text-right">{formatTokens(r.tokens_out)}</td>
                      <td className="text-right">{formatTokens(r.tokens_cache_read + r.tokens_cache_write)}</td>
                      <td className="text-right">
                        {r.is_local ? 'local' : r.unknown_cost === r.requests ? '?' : formatMoney(r.cost_usd, display, { estimated: r.estimated > 0 })}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </>
          )}
          <button onClick={onOpenSettings} className="text-[11px] text-[var(--accent)] hover:underline">
            {tx('Paramètres › Utilisation', 'Settings › Usage')}
          </button>
        </div>
      )}
    </div>
  );
};

import React from 'react';
import type { Message } from '../types';
import { useAppStore } from '../store/appStore';
import { formatContext, formatMoney, formatTokens } from '../lib/format';

/** Conversation header: cumulative cost and context-window fill of the last turn. */
export const ConversationUsageBar: React.FC<{ messages: Message[] }> = ({ messages }) => {
  const display = useAppStore((s) => s.usageDisplay);
  const models = useAppStore((s) => s.models);
  const withUsage = messages.filter((m) => m.role === 'assistant' && m.usage);
  if (withUsage.length === 0) return null;

  let total = 0;
  let unknown = 0;
  let estimated = false;
  for (const m of withUsage) {
    const u = m.usage!;
    if (u.costKnown && u.costUsd !== null) total += u.costUsd;
    else unknown++;
    if (u.estimated || u.priceSource === 'openrouter-reference') estimated = true;
  }

  const last = withUsage[withUsage.length - 1];
  const lu = last.usage!;
  const used = lu.input + lu.cacheRead + lu.cacheWrite + lu.output;
  const model = models.find((m) => m.fullId === `${last.provider}:${last.model}`);
  const ctx = model?.context || null;
  const ratio = ctx ? Math.min(1, used / ctx) : null;

  return (
    <div className="flex items-center justify-end gap-3 px-4 py-1.5 text-[11px] text-[var(--text-muted)]" data-testid="conversation-usage">
      <span title={unknown ? `${unknown} réponse(s) sans prix connu, non comptée(s)` : 'Coût cumulé de cette conversation'}>
        Coût : {formatMoney(total, display, { estimated })}
        {unknown ? ' + ?' : ''}
      </span>
      <span
        className="flex items-center gap-1.5"
        title={ctx ? `${formatTokens(used)} / ${formatContext(ctx)} tokens utilisés au dernier tour` : 'Taille de contexte inconnue pour ce modèle'}
      >
        Contexte
        {ratio !== null ? (
          <>
            <span className="w-20 h-1.5 rounded-full bg-[var(--bg-surface)] overflow-hidden" role="meter" aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(ratio * 100)} aria-label="Remplissage du contexte">
              <span
                className={`block h-full ${ratio > 0.85 ? 'bg-red-400' : ratio > 0.6 ? 'bg-amber-400' : 'bg-emerald-400'}`}
                style={{ width: `${Math.max(2, ratio * 100)}%` }}
              />
            </span>
            {Math.round(ratio * 100)} %
          </>
        ) : (
          <span>?</span>
        )}
      </span>
    </div>
  );
};

import React from 'react';
import type { Message } from '../types';
import { useAppStore } from '../store/appStore';
import { formatMoney, formatTokens, PRICE_SOURCE_LABEL } from '../lib/format';

/**
 * Discreet line under an assistant reply: model · tokens in/out · cost · latency · tokens/s.
 * "≈" when counts were estimated; details (cache, tool rounds, price source) on hover.
 */
export const MessageUsageLine: React.FC<{ message: Message }> = ({ message }) => {
  const display = useAppStore((s) => s.usageDisplay);
  const u = message.usage;
  if (!u) {
    // Messages written before usage tracking existed.
    return message.model ? <span>{message.model}</span> : null;
  }
  const est = u.estimated;
  const inTotal = u.input + u.cacheRead + u.cacheWrite;
  const cost =
    u.costSource === 'local' ? 'gratuit (local)' : u.costKnown ? formatMoney(u.costUsd, display, { estimated: est || u.priceSource === 'openrouter-reference' }) : 'prix inconnu';
  const details = [
    `Entrée : ${inTotal} tokens (dont cache lu ${u.cacheRead}, cache écrit ${u.cacheWrite})`,
    `Sortie : ${u.output} tokens${u.reasoning ? ` (dont raisonnement ${u.reasoning})` : ''}`,
    `Tours d’outils : ${Math.max(0, u.rounds - 1)}`,
    `Prix : ${PRICE_SOURCE_LABEL[u.priceSource] || u.priceSource}${u.price ? ` — ${u.price.in} $ / ${u.price.out} $ par M` : ''}`,
    u.costSource === 'reported' ? 'Coût : montant facturé par le fournisseur' : '',
    est ? 'Comptage estimé : le serveur n’a pas renvoyé l’usage' : '',
    u.firstTokenMs !== null ? `Premier token : ${(u.firstTokenMs / 1000).toFixed(2)} s` : '',
    u.toolsDisabled ? 'Outils désactivés : non pris en charge par ce modèle' : '',
  ]
    .filter(Boolean)
    .join('\n');

  return (
    <span className="flex flex-wrap items-center gap-x-1.5" title={details} data-testid="message-usage">
      {message.model && <span>{message.model}</span>}
      <span aria-hidden="true">·</span>
      <span>
        {est ? '≈ ' : ''}
        {formatTokens(inTotal)} → {formatTokens(u.output)} tokens
      </span>
      <span aria-hidden="true">·</span>
      <span>{cost}</span>
      <span aria-hidden="true">·</span>
      <span>{(u.latencyMs / 1000).toFixed(1)} s</span>
      {u.tokensPerSec ? (
        <>
          <span aria-hidden="true">·</span>
          <span>{u.tokensPerSec} tok/s</span>
        </>
      ) : null}
    </span>
  );
};

import { levelLabel } from '../lib/reasoning';
import React from 'react';
import type { Message } from '../types';
import { useAppStore } from '../store/appStore';
import { formatMoney, formatTokens, PRICE_SOURCE_LABEL } from '../lib/format';

import { tx } from '../i18n';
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
    u.costSource === 'local'
      ? tx('gratuit (local)', 'free (local)')
      : u.priceSource === 'subscription'
        ? tx('abonnement', 'subscription')
        : u.costKnown
        ? formatMoney(u.costUsd, display, { estimated: est || u.priceSource === 'openrouter-reference' })
        : tx('prix inconnu', 'unknown price');
  const thought = message.meta?.reasoning;
  const details = [
    tx(
      `Entrée : ${inTotal} tokens (dont cache lu ${u.cacheRead}, cache écrit ${u.cacheWrite})`,
      `Input: ${inTotal} tokens (cache read ${u.cacheRead}, cache written ${u.cacheWrite})`
    ),
    tx(
      `Sortie : ${u.output} tokens${u.reasoning ? ` (dont raisonnement ${u.reasoning})` : ''}`,
      `Output: ${u.output} tokens${u.reasoning ? ` (reasoning ${u.reasoning})` : ''}`
    ),
    tx(`Tours d’outils : ${Math.max(0, u.rounds - 1)}`, `Tool rounds: ${Math.max(0, u.rounds - 1)}`),
    `${tx('Prix :', 'Price:')} ${PRICE_SOURCE_LABEL[u.priceSource] || u.priceSource}${u.price ? ` — ${u.price.in} $ / ${u.price.out} $ ${tx('par M', 'per M')}` : ''}`,
    u.costSource === 'reported' ? tx('Coût : montant facturé par le fournisseur', 'Cost: amount billed by the provider') : '',
    est ? tx('Comptage estimé : le serveur n’a pas renvoyé l’usage', 'Estimated count: the server did not return usage') : '',
    u.firstTokenMs !== null ? tx(`Premier token : ${(u.firstTokenMs / 1000).toFixed(2)} s`, `First token: ${(u.firstTokenMs / 1000).toFixed(2)} s`) : '',
    thought
      ? tx(
          `Réflexion : ${levelLabel(thought.level)}. Envoyé au modèle : ${JSON.stringify(thought.sent)}`,
          `Thinking: ${levelLabel(thought.level)}. Sent to the model: ${JSON.stringify(thought.sent)}`
        )
      : '',
    u.toolsDisabled ? tx('Outils désactivés : non pris en charge par ce modèle', 'Tools off: not supported by this model') : '',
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
      {thought && (
        <>
          <span aria-hidden="true">·</span>
          <span data-testid="message-reasoning">
            {tx(`réflexion : ${levelLabel(thought.level).toLowerCase()}`, `thinking: ${levelLabel(thought.level).toLowerCase()}`)}
          </span>
        </>
      )}
    </span>
  );
};

import type { UsageDisplay } from '../types';

import { tx } from '../i18n';
const loc = () => tx('fr-FR', 'en-US');
/** French writes 12,50 $; English writes $12.50. */
const money = (s: string, eur: boolean) => tx(eur ? `${s} €` : `${s} $`, eur ? `€${s}` : `$${s}`);

/** Money stored in USD, displayed in USD or EUR (user-entered rate, no network call). */
export function formatMoney(usd: number | null | undefined, display: UsageDisplay, { estimated = false } = {}): string {
  if (usd === null || usd === undefined || !Number.isFinite(usd)) return tx('prix inconnu', 'unknown price');
  const eur = display.currency === 'EUR';
  const v = eur ? usd * (display.eurPerUsd || 0) : usd;
  const abs = Math.abs(v);
  const digits = abs === 0 ? 2 : abs < 0.01 ? 4 : abs < 1 ? 3 : 2;
  const s = v.toLocaleString(loc(), { minimumFractionDigits: digits, maximumFractionDigits: digits });
  return `${estimated ? '≈ ' : ''}${money(s, eur)}`;
}

export function formatTokens(n: number | null | undefined): string {
  const v = Number(n) || 0;
  if (v >= 1_000_000) return `${(v / 1_000_000).toLocaleString(loc(), { maximumFractionDigits: 1 })} M`;
  if (v >= 10_000) return `${Math.round(v / 1000).toLocaleString(loc())} k`;
  if (v >= 1000) return `${(v / 1000).toLocaleString(loc(), { maximumFractionDigits: 1 })} k`;
  return v.toLocaleString(loc());
}

type Tokens = { local_tokens: number; api_tokens: number; subscription_tokens: number };
export const allTokens = (u: Tokens) => u.local_tokens + u.api_tokens + (u.subscription_tokens || 0);
/** "local 2 k · API 5 k": a kind that was not used is left out. */
export const tokensByRoute = (u: Tokens) =>
  [
    ['local', u.local_tokens],
    ['API', u.api_tokens],
    [tx('abonnement', 'subscription'), u.subscription_tokens],
  ]
    .filter(([, n]) => n)
    .map(([k, n]) => `${k} ${formatTokens(n as number)}`)
    .join(' · ');

/** What a line of the usage cost: what is not known is said, never shown as free. */
export const rowCost = (r: { route: string; unknown_cost: number; requests: number; cost_usd: number; estimated: number }, display: UsageDisplay) =>
  r.route === 'local' ? 'local' : r.route === 'subscription' ? tx('abonnement', 'subscription') : r.unknown_cost === r.requests ? tx('prix inconnu', 'unknown price') : `${formatMoney(r.cost_usd, display, { estimated: r.estimated > 0 })}${r.unknown_cost ? ' +' : ''}`;

/** Price per million tokens. */
export function formatPerM(usdPerM: number | null | undefined, display: UsageDisplay): string {
  if (usdPerM === null || usdPerM === undefined) return tx('prix inconnu', 'unknown price');
  if (usdPerM === 0) return '0';
  const v = display.currency === 'EUR' ? usdPerM * display.eurPerUsd : usdPerM;
  return money(v.toLocaleString(loc(), { maximumFractionDigits: v < 1 ? 3 : 2 }), display.currency === 'EUR');
}

export function formatContext(n: number | null | undefined): string {
  if (!n) return '';
  return n >= 1_000_000 ? `${(n / 1_000_000).toLocaleString(loc(), { maximumFractionDigits: 1 })} M` : `${Math.round(n / 1000)} k`;
}

/** Markdown of a model as plain text, for a short preview. */
export const plainText = (md: string) =>
  md
    .replace(/^\s*(```|~~~).*$/gm, '')
    .replace(/^#{1,6}\s+/gm, '')
    .replace(/(\*\*|__)(?=\S)(.+?)(?<=\S)\1/g, '$2')
    .replace(/`([^`\n]+)`/g, '$1')
    .replace(/^(\s*)[*-]\s+/gm, '$1• ')
    .replace(/!?\[([^\]\n]*)\]\([^)\s]+\)/g, '$1')
    .replace(/\n{2,}/g, '\n')
    .trim();

const priceSourceLabels = (): Record<string, string> => ({
  local: tx('Local (gratuit)', 'Local (free)'),
  subscription: tx('Compris dans votre abonnement', 'Included in your subscription'),
  override: tx('Prix saisi par vous', 'Price you entered'),
  venice: tx('Tarif Venice', 'Venice price'),
  openrouter: tx('Tarif OpenRouter', 'OpenRouter price'),
  'openrouter-reference': tx('Prix public de référence (OpenRouter)', 'Public reference price (OpenRouter)'),
  reported: tx('Coût facturé par le fournisseur', 'Cost billed by the provider'),
  unknown: tx('Prix inconnu', 'Unknown price'),
  legacy: tx('Ancien calcul (inexact)', 'Old calculation (inexact)'),
});
/** Read at render time, so it follows the current language. */
export const PRICE_SOURCE_LABEL: Record<string, string> = new Proxy({} as Record<string, string>, {
  get: (_t, k) => priceSourceLabels()[String(k)],
});

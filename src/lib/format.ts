import type { UsageDisplay } from '../types';

/** Money stored in USD, displayed in USD or EUR (user-entered rate, no network call). */
export function formatMoney(usd: number | null | undefined, display: UsageDisplay, { estimated = false } = {}): string {
  if (usd === null || usd === undefined || !Number.isFinite(usd)) return 'prix inconnu';
  const eur = display.currency === 'EUR';
  const v = eur ? usd * (display.eurPerUsd || 0) : usd;
  const abs = Math.abs(v);
  const digits = abs === 0 ? 2 : abs < 0.01 ? 4 : abs < 1 ? 3 : 2;
  const s = v.toLocaleString('fr-FR', { minimumFractionDigits: digits, maximumFractionDigits: digits });
  return `${estimated ? '≈ ' : ''}${eur ? `${s} €` : `${s} $`}`;
}

export function formatTokens(n: number | null | undefined): string {
  const v = Number(n) || 0;
  if (v >= 1_000_000) return `${(v / 1_000_000).toLocaleString('fr-FR', { maximumFractionDigits: 1 })} M`;
  if (v >= 10_000) return `${Math.round(v / 1000).toLocaleString('fr-FR')} k`;
  if (v >= 1000) return `${(v / 1000).toLocaleString('fr-FR', { maximumFractionDigits: 1 })} k`;
  return v.toLocaleString('fr-FR');
}

/** Price per million tokens. */
export function formatPerM(usdPerM: number | null | undefined, display: UsageDisplay): string {
  if (usdPerM === null || usdPerM === undefined) return '?';
  if (usdPerM === 0) return '0';
  const v = display.currency === 'EUR' ? usdPerM * display.eurPerUsd : usdPerM;
  return `${v.toLocaleString('fr-FR', { maximumFractionDigits: v < 1 ? 3 : 2 })}${display.currency === 'EUR' ? ' €' : ' $'}`;
}

export function formatContext(n: number | null | undefined): string {
  if (!n) return '';
  return n >= 1_000_000 ? `${(n / 1_000_000).toLocaleString('fr-FR', { maximumFractionDigits: 1 })} M` : `${Math.round(n / 1000)} k`;
}

export const PRICE_SOURCE_LABEL: Record<string, string> = {
  local: 'Local (gratuit)',
  override: 'Prix saisi par vous',
  openrouter: 'Tarif OpenRouter',
  'openrouter-reference': 'Prix public de référence (OpenRouter)',
  reported: 'Coût facturé par le fournisseur',
  unknown: 'Prix inconnu',
  legacy: 'Ancien calcul (inexact)',
};

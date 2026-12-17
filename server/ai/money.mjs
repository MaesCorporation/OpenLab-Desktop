// Costs are kept in US dollars, the currency of the providers. They are said in the currency the user reads.
import { getServerLang } from '../i18n.mjs';

/** Same rule as the interface (src/store/appStore.ts): the currency chosen, else the one of the language. */
export function currencyOf(display, lang) {
  if (display?.currencyChosen || display?.currency === 'EUR') return display.currency;
  return lang === 'en' ? 'USD' : 'EUR';
}

export function money(db, usd) {
  const display = db.getSetting('usageDisplay', {}) || {};
  const en = getServerLang() === 'en';
  const eur = currencyOf(display, getServerLang()) === 'EUR';
  const amount = eur ? usd * (Number(display.eurPerUsd) || 0.92) : usd;
  const n = amount.toLocaleString(en ? 'en-US' : 'fr-FR', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  return en ? `${eur ? '€' : '$'}${n}` : `${n} ${eur ? '€' : '$'}`;
}

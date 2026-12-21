// Minimal i18n: French is the source language, English is provided.
// t('key', { name }) → string; missing keys fall back to French, then to the key.
import { useSyncExternalStore } from 'react';
import { fr } from './fr';
import { en } from './en';

export type Lang = 'fr' | 'en';
export type MessageKey = keyof typeof fr;
const DICTS: Record<Lang, Partial<Record<MessageKey, string>>> = { fr, en };
export const LANGS: { id: Lang; label: string }[] = [
  { id: 'fr', label: 'Français' },
  { id: 'en', label: 'English' },
];

const CACHE_KEY = 'openlab_lang';
let lang: Lang = (() => {
  try {
    const v = localStorage.getItem(CACHE_KEY);
    if (v === 'en' || v === 'fr') return v;
    // First start: the language of the system, which the first screen lets the user change.
    const system = (window as any).electronAPI?.locale || navigator.language || 'fr';
    return /^fr\b/i.test(system) ? 'fr' : 'en';
  } catch {
    return 'fr';
  }
})();
// The page language must match the UI from the first paint (screen readers, hyphenation).
if (typeof document !== 'undefined') document.documentElement.lang = lang;
const listeners = new Set<() => void>();

export function setLang(next: string | undefined | null) {
  const l: Lang = next === 'en' ? 'en' : 'fr';
  document.documentElement.lang = l;
  if (l === lang) return;
  lang = l;
  try {
    localStorage.setItem(CACHE_KEY, l);
  } catch {
    // ignore
  }
  listeners.forEach((f) => f());
}

export const getLang = () => lang;

export function t(key: MessageKey, vars?: Record<string, string | number>): string {
  let s = DICTS[lang][key] ?? fr[key] ?? key;
  if (vars) for (const [k, v] of Object.entries(vars)) s = s.split(`{${k}}`).join(String(v));
  return s;
}

/**
 * Inline translation for UI text: tx('Annuler', 'Cancel'). French is the source text;
 * keyed messages (t) stay for strings shared with extensions and themes.
 */
export function tx(frText: string, enText: string): string {
  return lang === 'en' ? enText : frText;
}

/**
 * A label table read at render time: txMap({ daily: ['Quotidienne', 'Daily'] }).daily
 * gives the text in the current language. For module-level constants.
 */
export function txMap(table: Record<string, readonly [string, string]>): Record<string, string> {
  return new Proxy({} as Record<string, string>, {
    get: (_t, k) => {
      const v = table[String(k)];
      return v ? tx(v[0], v[1]) : undefined;
    },
  });
}

/** Same as useT, for inline texts: re-renders on language change and returns tx. */
export function useTx() {
  useSyncExternalStore(
    (l) => {
      listeners.add(l);
      return () => listeners.delete(l);
    },
    () => lang
  );
  return tx;
}

/** Re-renders the component when the language changes; returns t. */
export function useT() {
  useSyncExternalStore(
    (l) => {
      listeners.add(l);
      return () => listeners.delete(l);
    },
    () => lang
  );
  return t;
}

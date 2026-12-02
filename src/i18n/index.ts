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
    return v === 'en' ? 'en' : 'fr';
  } catch {
    return 'fr';
  }
})();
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

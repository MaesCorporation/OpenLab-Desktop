// What a list of the catalogue says of an entry, and how it is narrowed. Only what the source gives: nothing is guessed.
import type { CatalogMcp, CatalogSkill } from '../types';
import { tx } from '../i18n';

export type Entry = ({ type: 'skill' } & CatalogSkill) | ({ type: 'mcp' } & CatalogMcp);
export type Sort = 'fit' | 'downloads' | 'stars' | 'recent' | 'name';
export interface Filters {
  type: 'all' | 'skill' | 'mcp';
  /** Skills only: where they are looked for. */
  source: 'catalog' | 'github';
  sort: Sort;
  /** Servers: on this computer, or at an address of someone else. */
  where: '' | 'local' | 'remote';
  official: boolean;
  /** Without a key nor an account to give. */
  open: boolean;
  topic: string;
  language: string;
}
export const noFilters = (type: Filters['type'] = 'all'): Filters => ({ type, source: 'catalog', sort: 'fit', where: '', official: false, open: false, topic: '', language: '' });

export const sorts = (): [Sort, string][] => [
  ['fit', tx('Les plus proches', 'Closest')],
  ['downloads', tx('Téléchargements', 'Downloads')],
  ['stars', tx('Étoiles', 'Stars')],
  ['recent', tx('Les plus récents', 'Most recent')],
  ['name', tx('Nom', 'Name')],
];

const SMALL: Record<string, RegExp> = {
  fr: /\b(les?|des|une?|pour|avec|vos|votre|dans|sur)\b/gi,
  en: /\b(the|and|for|with|your|from|to|of|in)\b/gi,
  es: /\b(los|las|una|para|con|desde|del|tus)\b/gi,
  de: /\b(der|die|das|und|für|mit|von|ein)\b/gi,
};
/** The language a description seems to be written in. '' when a few words are not enough to tell. */
export function languageSeen(text: string): string {
  if (/[\u3040-\u30ff]/.test(text)) return 'ja';
  if (/[\u4e00-\u9fff]/.test(text)) return 'zh';
  if (/[\u0400-\u04ff]/.test(text)) return 'ru';
  const marks = Object.entries(SMALL).map(([l, re]) => [l, (text.match(re) || []).length] as const);
  const [best, next] = marks.sort((a, b) => b[1] - a[1]);
  return best[1] > next[1] ? best[0] : '';
}
export const languageLabel = (code: string) => new Intl.DisplayNames([tx('fr', 'en')], { type: 'language' }).of(code) || code;

export const descriptionOf = (e: Entry) => (e.type === 'skill' ? e.summary : e.description);
export const idOf = (e: Entry) => (e.type === 'skill' ? `skill:${e.source}:${e.ref}` : `mcp:${e.id}`);
export const needsKey = (e: Entry) => e.type === 'mcp' && e.fields.some((f) => f.required || f.secret);

/** What is left once the filters are on. The sort is the one of the source, put together again when both kinds are shown. */
export function narrow(all: Entry[], f: Filters): Entry[] {
  const kept = all.filter(
    (e) =>
      (f.type === 'all' || e.type === f.type) &&
      (!f.where || (e.type === 'mcp' && (e.kind === 'remote') === (f.where === 'remote'))) &&
      (!f.official || (e.type === 'skill' && e.official)) &&
      (!f.open || !needsKey(e)) &&
      (!f.topic || (e.type === 'skill' && e.topics.includes(f.topic))) &&
      (!f.language || languageSeen(descriptionOf(e)) === f.language)
  );
  const by: Partial<Record<Sort, (a: Entry, b: Entry) => number>> = {
    downloads: (a, b) => (b.downloads ?? -1) - (a.downloads ?? -1),
    stars: (a, b) => (b.stars ?? -1) - (a.stars ?? -1),
    recent: (a, b) => (b.updatedAt || '').localeCompare(a.updatedAt || ''),
    name: (a, b) => a.name.localeCompare(b.name),
  };
  return by[f.sort] ? [...kept].sort(by[f.sort]) : kept;
}
export const topicsOf = (all: Entry[]) => [...new Set(all.flatMap((e) => (e.type === 'skill' ? e.topics : [])))].sort();
export const languagesOf = (all: Entry[]) => [...new Set(all.map((e) => languageSeen(descriptionOf(e))).filter(Boolean))].sort();
/** 12 345 → « 12 k ». */
export const short = (n: number) => (n < 1000 ? String(n) : new Intl.NumberFormat(tx('fr-FR', 'en-US'), { notation: 'compact', maximumFractionDigits: 1 }).format(n));

export const topicLabel = (t: string) =>
  ({
    agents: 'agents',
    knowledge: tx('savoir', 'knowledge'),
    integrations: tx('services reliés', 'integrations'),
    security: tx('sécurité', 'security'),
    productivity: tx('productivité', 'productivity'),
    development: tx('développement', 'development'),
    data: tx('données', 'data'),
    communication: 'communication',
    media: tx('médias', 'media'),
    finance: 'finance',
    automation: tx('automatisation', 'automation'),
  })[t] || t.replace(/-/g, ' ');

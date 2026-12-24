// What the files of a study share: small helpers, and how far a study goes.
export const fail = (message, status = 400) => Object.assign(new Error(message), { status });
export const iso = () => new Date().toISOString();
export const text = (v, max) =>
  String(v ?? '')
    .trim()
    .slice(0, max);
/** Cut between two words. */
export const short = (v, max) => {
  const t = text(v, 1000).replace(/\s+/g, ' ');
  return t.length <= max ? t : `${t.slice(0, max).replace(/\s+\S*$/, '')}…`;
};
export const isTable = (l) => /^\s*\|.*\|\s*$/.test(l);

/** The most a member may write, in tokens, for what nobody reads as it is. The report has its own room. */
export const WRITES = { queries: 1000, note: 3000, verdicts: 2000 };

/** Of several searches in one place, what may be said: one answer is enough to say that it answered. */
export const bestState = (list) => ['answered', 'failed', 'unsent'].find((x) => list.includes(x)) || 'unsent';

/** How far a study goes. `seeks`: the most searches one specialist makes by itself, if its model can (able.mjs). */
export const LEVELS = {
  quick: { rounds: 1, asks: 3, queries: 2, expertQueries: 1, pages: 3, claims: 6, exchanges: 1, seeks: 2, think: 'none' },
  balanced: { rounds: 2, asks: 4, queries: 3, expertQueries: 1, pages: 6, claims: 12, exchanges: 3, seeks: 5, think: 'low' },
  deep: { rounds: 3, asks: 6, queries: 5, expertQueries: 2, pages: 12, claims: 20, exchanges: 6, seeks: 10, think: '' },
};

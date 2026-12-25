// What the files of a study share: small helpers, and how far a study goes.
import { tr } from '../i18n.mjs';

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

/**
 * A mission as the lead writes it: “goal | format | sources | not this”. What is missing is left out; a line without a bar is
 * the goal alone. `unneeded`: nobody has to be called for that.
 */
export function missionOf(line) {
  const said = String(line || '').trim();
  const aside = /^(?:inutile|pas utile|non nécessaire|not needed|unneeded|not useful)(?!\p{L})[\s,:.–—-]*(?:ici|here)?[\s,:.–—-]*(.*)$/iu.exec(said);
  if (aside) return { text: '', unneeded: true, why: short(aside[1].replace(/[|.\s]+$/, ''), 160) };
  const names = [tr('Objectif', 'Goal'), tr('Format attendu', 'Format expected'), tr('À viser', 'Aim at'), tr('Ne traite pas', 'Leave aside')];
  const colon = tr(' :', ':');
  const fields = said.split('|').map((x) => x.replace(/^\s*(?:objectif|format attendu|format|sources ou outils(?: à viser)?|sources|ce qu’il ne traite pas|ne traite pas|goal|format expected|sources or tools|leave aside)\s*:\s*/i, '').trim());
  if (fields.length === 1) return { text: said, unneeded: false, why: '' };
  return { text: names.flatMap((n, i) => (fields[i] && !/^(?:[-–—.…]+|rien|aucune?|none|nothing)$/i.test(fields[i]) ? [`${n}${colon} ${fields[i]}`] : [])).join('\n'), unneeded: false, why: '' };
}

/** What every agent gives back: four short parts, that the only writer reads. */
export const noteAsk = (app = false) =>
  tr(
    `Lis le travail des autres, puis rends une note courte, avec ces quatre titres et rien d’autre :
1. Trouvé : un fait par ligne, chacun avec sa source [S…]. Ne répète pas ce qui est déjà écrit.
2. ${app ? 'Exemples : cinq au plus, une ligne chacun, « accepté : … » ou « refusé : … », avec des valeurs.' : 'Passage : pour chaque fait, les mots de la source qui le prouvent, en une ligne.'}
3. Pas trouvé : ce qui manque, ou « rien ».
4. Doute : ce qui est incertain, ou ce que tu contredis chez les autres, ou « rien ».`,
    `Read the work of the others, then give back a short note, with these four titles and nothing else:
1. Found: one fact a line, each with its source [S…]. Do not repeat what is already written.
2. ${app ? 'Examples: five at most, one line each, “accepted: …” or “refused: …”, with values.' : 'Passage: for each fact, the words of the source that prove it, in one line.'}
3. Not found: what is missing, or “nothing”.
4. Doubt: what is uncertain, or what you contradict in the work of the others, or “nothing”.`
  );

/** The facts of the first part of a note that name no source. A note made another way has none to tell. */
export function unsourced(note) {
  const out = [];
  let on = false;
  for (const line of String(note || '').split('\n')) {
    const bare = line.replace(/[*#_]/g, '').trim();
    const title = /^(?:\d\s*[.)]\s*)?(trouvé|found|passage|exemples|examples|pas trouvé|not found|doute|doubt)s?(?!\p{L})[^:]{0,40}:?\s*(.*)$/iu.exec(bare);
    const named = title && (/^\d\s*[.)]/.test(bare) || /[:]/.test(bare) || !title[2] || /^\s*#/.test(line));
    if (named) on = /^(?:trouvé|found)$/i.test(title[1]);
    const fact = (named ? title[2] : bare).replace(/^[-•\d.)\s]+/, '').trim();
    if (on && fact.length > 25 && !/\[\s*S?\s*\d+/.test(fact) && !fact.startsWith('@')) out.push(fact);
  }
  return out.slice(0, 5);
}

/** What a note says is missing or doubtful: its third and fourth parts, when they are not “nothing”. */
export function gapsIn(note) {
  const out = [];
  let on = false;
  for (const line of String(note || '').split('\n')) {
    const bare = line.replace(/[*#_]/g, '').trim();
    const title = /^(?:\d\s*[.)]\s*)?(trouvé|found|passage|exemples|examples|pas trouvé|not found|doute|doubt)s?(?!\p{L})[^:]{0,40}:?\s*(.*)$/iu.exec(bare);
    const named = title && (/^\d\s*[.)]/.test(bare) || bare.includes(':') || !title[2]);
    if (named) on = /^(?:pas trouvé|not found|doute|doubt)$/i.test(title[1]);
    const said = (named ? title[2] : bare).replace(/^[-•\s]+/, '').trim();
    if (on && said.length > 8 && !/^(?:rien|aucune?|nothing|none|néant)(?!\p{L})/iu.test(said) && !said.startsWith('@')) out.push(short(said, 200));
  }
  return out.slice(0, 6);
}

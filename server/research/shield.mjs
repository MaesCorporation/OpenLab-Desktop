// A study reads pages that anyone may have written, and an agent of the user brings its memory, its documents and its tools.
// What it may do alone is what the user set in its own card: the same rules as at home (agents/freedom.mjs), neither more nor
// less. What the code holds here, whatever a page says: no search of the study carries away what is the user's own, who writes
// or codes has no tool that goes out unless its card always allows it, and an address that is not one of the sources is taken out of what is written.
import { ruleOf } from '../agents/freedom.mjs';
import { tr } from '../i18n.mjs';
import { readsPrivateData } from '../proactive/policy.mjs';
import { classifyTool } from '../security/policy.mjs';

const OUTSIDE = /^(?:connector_http_fetch$|connector_web_search$|browser_|mcp__|study_)/;
/** The steps where the team looks for things; in the others someone writes or codes. */
const SEEKS = new Set(['search', 'work', 'answer', 'reply', 'critique']);

/**
 * The tools of who writes or codes: the box, and what reads here. One that goes out only when the user always allowed it to
 * this agent, in its card.
 */
export const homeOnly = (tools, perms = {}) =>
  tools.filter(
    (t) => ruleOf(perms, t.name).rule === 'always' || t.name.startsWith('sandbox_') || (!OUTSIDE.test(t.name) && classifyTool(t.name, {}, t) === 'read')
  );
export const seeks = (kind) => SEEKS.has(kind);

/** Addresses the study did not read nor was given are taken out: an address can carry anything. The words stay. */
export function knownLinks(text, known) {
  const ok = (url) => known.has(url.replace(/[).,;:!?]+$/, '')) || known.has(url);
  return String(text)
    .replace(/!\[([^\]]*)\]\(\s*<?(https?:[^)\s>]*)>?[^)]*\)/gi, '$1')
    .replace(/\[([^\]]*)\]\(\s*<?(https?:[^)\s>]*)>?[^)]*\)/gi, (all, words, url) => (ok(url) ? all : words))
    .replace(/(?<![\](<"'=/\w])https?:\/\/[^\s<>)\]]+/gi, (url) => (ok(url) ? url : tr('(adresse retirée)', '(address taken out)')));
}

/** Methods of Research. */
export const shield = {
  /** What members read of the user during a study, by study: a search may not carry it away. */
  _heard(id, words) {
    this.privates ??= new Map();
    const list = this.privates.get(id) || [];
    for (const w of [words].flat()) if (String(w || '').trim().length > 3 && !list.includes(w)) list.push(String(w).slice(0, 100_000));
    this.privates.set(id, list.slice(-60));
  },

  /** What a tool of the user gave back: kept in mind, so that no search carries it away. */
  _overheard(id, e) {
    if (e.type === 'tool_result' && !e.isError && readsPrivateData(String(e.name))) this._heard(id, e.output);
  },
};

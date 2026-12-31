// When a conversation no longer fits in what the model can hold: the old outputs are left out, all at once, and the work
// goes on. What was done and why stays. SWE-agent keeps the last five (arXiv 2405.15793); it does as well as a summary by
// a model (The Complexity Trap, arXiv 2508.21433); all at once, the beginning stays in the cache of the provider (Context
// Has a Price, arXiv 2611.22238, measured with Gemma 4 too).
const KEPT = 5;
const SHORT = 400;
const LAST = 2000;

/** The provider refused because of the length. */
export const isTooLong = (err) => err?.providerStatus >= 400 && ![401, 403, 429].includes(err.providerStatus) && /context|too long|too many tokens|maximum.{0,40}token|n_ctx/i.test(err.providerBody || '');

/** Its server could not read what the model wrote (llama.cpp): the model must say it otherwise, waiting changes nothing. */
export const isUnreadable = (err) => err?.providerStatus === 500 && /failed to parse|expected.{0,30}format|peg-native|unexpected end of|invalid (?:json|tool)/i.test(err.providerBody || '');

const isOutput = (m) => typeof m.content === 'string' && (m.role === 'tool' || (m.role === 'user' && m.content.startsWith('<exit_code>')));
const without = (m, content) => ({ ...m, content });

/**
 * @param {object[]} messages
 * @returns {object[]|null} the same ones, lighter; null when nothing more can be left out
 */
export function lighter(messages) {
  const outputs = messages.flatMap((m, i) => (isOutput(m) && m.content.length > SHORT ? [i] : []));
  const last = messages.findLastIndex(isOutput);
  const recent = new Set(messages.flatMap((m, i) => (isOutput(m) ? [i] : [])).slice(-KEPT));
  const old = outputs.filter((i) => !recent.has(i));
  // The old ones first; then all but the last; then the last one is cut.
  const [gone, cut] = old.length ? [old, []] : outputs.some((i) => i !== last) ? [outputs.filter((i) => i !== last), []] : [[], outputs.filter((i) => messages[i].content.length > LAST * 1.5)];
  if (!gone.length && !cut.length) return null;
  return messages.map((m, i) =>
    gone.includes(i)
      ? without(m, `[Old output left out: ${m.content.split('\n').length} lines. Do it again if you need it.]`)
      : cut.includes(i)
        ? without(m, `${m.content.slice(0, LAST / 2)}\n[… cut …]\n${m.content.slice(-LAST / 2)}`)
        : m
  );
}

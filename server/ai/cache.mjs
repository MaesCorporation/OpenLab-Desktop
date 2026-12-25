// The beginning of a request that will be sent again, marked for the providers that keep it only when they are told where
// it ends. The others do it by themselves, as long as the beginning is the same: nothing is added to their requests.
//
// Checked in December 2026. Anthropic (platform.claude.com, “Prompt caching”): `cache_control` on a block, four at most,
// read again within 5 minutes; a write costs a quarter more than a plain read, so only what will be read again is marked.
// OpenRouter (openrouter.ai, “Prompt Caching”): the same marks for Claude and for a few models served by Alibaba; OpenAI,
// DeepSeek, Gemini 2.5 and the others need none.
const MARK = { cache_control: { type: 'ephemeral' } };
const ON_OPENROUTER = /^~?anthropic\/|^(?:qwen\/(?:qwen3-max|qwen-plus|qwen3\.6-plus|qwen3-coder-plus|qwen3-coder-flash)|deepseek\/deepseek-v3\.2)$/;

export const wantsMarks = (type, modelId) => type === 'anthropic' || (type === 'openrouter' && ON_OPENROUTER.test(modelId));

/**
 * A text in blocks, each one marked but the last.
 * @param {number[]} [stable]  where the parts that stay the same end, in characters
 */
export function parts(text, stable = []) {
  const ends = [...new Set(stable)].filter((n) => n > 0 && n <= text.length).sort((a, b) => a - b);
  const out = ends.map((n, i) => ({ type: 'text', text: text.slice(ends[i - 1] || 0, n), ...MARK }));
  const rest = text.slice(ends.at(-1) || 0);
  return rest || !out.length ? [...out, { type: 'text', text: rest }] : out;
}

/** The same in the messages of OpenRouter. `messages`: those of OpenLab, where `stable` is written. */
export function markOpenAI(body, messages, stableSystem) {
  const first = body[0]?.role === 'system' ? 1 : 0;
  return body.map((m, i) => {
    if (i < first) return stableSystem ? { ...m, content: parts(m.content, [m.content.length]) } : m;
    const stable = messages[i - first]?.stable;
    return stable?.length && typeof m.content === 'string' ? { ...m, content: parts(m.content, stable) } : m;
  });
}

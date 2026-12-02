// Token usage normalization and cost computation, per provider API.
//
// Normalized usage (all integers, tokens):
//   input       uncached prompt tokens (billed at the input price)
//   cacheRead   prompt tokens read from a cache
//   cacheWrite  prompt tokens written to a cache
//   output      generated tokens, reasoning included (billed at the output price)
//   reasoning   part of `output` spent on reasoning (informational)
//   reportedCostUsd  cost reported by the provider itself (OpenRouter), or null
//   estimated   true when counts were guessed (no usage returned)
//
// Field semantics checked against each provider's documentation (2026-12):
//   OpenAI chat completions: prompt_tokens INCLUDES prompt_tokens_details.cached_tokens.
//   OpenRouter: same shape + usage.cost (credits = USD), always returned.
//   DeepSeek: prompt_cache_hit_tokens / prompt_cache_miss_tokens.
//   Anthropic: input_tokens EXCLUDES cache_creation_input_tokens and cache_read_input_tokens;
//              message_delta usage is cumulative.
//   Gemini: promptTokenCount INCLUDES cachedContentTokenCount; thoughtsTokenCount billed as output.
//   Ollama: prompt_eval_count, prompt_eval_cached_count, eval_count (+ durations in ns).

export function emptyUsage() {
  return { input: 0, cacheRead: 0, cacheWrite: 0, output: 0, reasoning: 0, reportedCostUsd: null, estimated: false };
}

const n = (v) => (Number.isFinite(Number(v)) ? Math.max(0, Math.floor(Number(v))) : 0);

/** OpenAI-compatible `usage` object (OpenAI, OpenRouter, Groq, Mistral, DeepSeek, vLLM, LM Studio, llama.cpp). */
export function fromOpenAIUsage(u) {
  if (!u || typeof u !== 'object') return null;
  const prompt = n(u.prompt_tokens);
  let cacheRead = n(u.prompt_tokens_details?.cached_tokens);
  const cacheWrite = n(u.prompt_tokens_details?.cache_write_tokens);
  if (!cacheRead && u.prompt_cache_hit_tokens !== undefined) cacheRead = n(u.prompt_cache_hit_tokens); // DeepSeek
  return {
    input: Math.max(0, prompt - cacheRead - cacheWrite),
    cacheRead,
    cacheWrite,
    output: n(u.completion_tokens),
    reasoning: n(u.completion_tokens_details?.reasoning_tokens),
    reportedCostUsd: typeof u.cost === 'number' && Number.isFinite(u.cost) ? u.cost : null,
    estimated: false,
  };
}

/** Anthropic: merge message_start usage with cumulative message_delta usage. */
export function fromAnthropicUsage(start, delta) {
  const s = start || {};
  const d = delta || {};
  const pick = (k) => (d[k] !== undefined && d[k] !== null ? d[k] : s[k]);
  if (!start && !delta) return null;
  return {
    input: n(pick('input_tokens')),
    cacheRead: n(pick('cache_read_input_tokens')),
    cacheWrite: n(pick('cache_creation_input_tokens')),
    output: n(pick('output_tokens')),
    reasoning: 0,
    reportedCostUsd: null,
    estimated: false,
  };
}

/** Gemini usageMetadata (last chunk carries the totals). */
export function fromGeminiUsage(m) {
  if (!m || typeof m !== 'object') return null;
  const prompt = n(m.promptTokenCount) + n(m.toolUsePromptTokenCount);
  const cacheRead = n(m.cachedContentTokenCount);
  const thoughts = n(m.thoughtsTokenCount);
  return {
    input: Math.max(0, prompt - cacheRead),
    cacheRead,
    cacheWrite: 0,
    output: n(m.candidatesTokenCount) + thoughts,
    reasoning: thoughts,
    reportedCostUsd: null,
    estimated: false,
  };
}

/** Ollama final chunk (done: true). */
export function fromOllamaChunk(c) {
  if (!c || !c.done) return null;
  const cached = n(c.prompt_eval_cached_count);
  return {
    input: Math.max(0, n(c.prompt_eval_count) - cached),
    cacheRead: cached,
    cacheWrite: 0,
    output: n(c.eval_count),
    reasoning: 0,
    reportedCostUsd: null,
    estimated: false,
    evalDurationMs: c.eval_duration ? c.eval_duration / 1e6 : undefined,
  };
}

/** Rough fallback when a server returns no usage at all (~4 characters per token). */
export function estimateUsage(promptText, outputText) {
  return {
    input: Math.ceil(String(promptText || '').length / 4),
    cacheRead: 0,
    cacheWrite: 0,
    output: Math.ceil(String(outputText || '').length / 4),
    reasoning: 0,
    reportedCostUsd: null,
    estimated: true,
  };
}

/** Sum of several rounds (tool loop). */
export function addUsage(a, b) {
  if (!b) return a;
  return {
    input: a.input + b.input,
    cacheRead: a.cacheRead + b.cacheRead,
    cacheWrite: a.cacheWrite + b.cacheWrite,
    output: a.output + b.output,
    reasoning: a.reasoning + b.reasoning,
    reportedCostUsd:
      a.reportedCostUsd === null && b.reportedCostUsd === null ? null : (a.reportedCostUsd || 0) + (b.reportedCostUsd || 0),
    estimated: a.estimated || b.estimated,
  };
}

export const totalInput = (u) => u.input + u.cacheRead + u.cacheWrite;

/**
 * Cost in USD.
 * @param {object} usage  normalized usage
 * @param {{in:number,out:number,cacheRead?:number|null,cacheWrite?:number|null}|null} price  USD per million tokens
 * @param {{isLocal?:boolean}} [opts]
 * @returns {{costUsd:number|null, known:boolean, source:'local'|'reported'|'price'|'unknown'}}
 */
export function computeCost(usage, price, { isLocal = false } = {}) {
  if (isLocal) return { costUsd: 0, known: true, source: 'local' };
  if (usage.reportedCostUsd !== null && usage.reportedCostUsd !== undefined) {
    return { costUsd: usage.reportedCostUsd, known: true, source: 'reported' };
  }
  if (!price || !Number.isFinite(price.in) || !Number.isFinite(price.out)) return { costUsd: null, known: false, source: 'unknown' };
  const cacheRead = Number.isFinite(price.cacheRead) ? price.cacheRead : price.in;
  const cacheWrite = Number.isFinite(price.cacheWrite) ? price.cacheWrite : price.in;
  const cost = (usage.input * price.in + usage.cacheRead * cacheRead + usage.cacheWrite * cacheWrite + usage.output * price.out) / 1_000_000;
  return { costUsd: cost, known: true, source: 'price' };
}

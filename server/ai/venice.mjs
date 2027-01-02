// Venice AI (api.venice.ai): an online provider, never "local" nor "free". What it is worth and what its models take come
// from its own catalogue. Checked in December 2026 on GET /models?type=text and on real answers:
//   model_spec.pricing.{input,output,cache_input,cache_write}.usd   USD per million tokens; absent = unknown price
//   model_spec.capabilities.reasoningEffortOptions                  the levels, `max` included, sent as `reasoning_effort`
//   cost.usd                                                        what was billed, beside `usage` and not inside it
//   venice_parameters.include_venice_system_prompt                  true by default: about 1,500 tokens added to every call
import { fromVenice } from './reasoning.mjs';

export const VENICE_URL = 'https://api.venice.ai/api/v1';

/** By its address too: many people entered it as a "custom" endpoint before OpenLab knew it. */
export function isVenice(provider) {
  if (provider?.type === 'venice') return true;
  try {
    return /(^|\.)venice\.ai$/.test(new URL(provider.base_url).hostname);
  } catch {
    return false;
  }
}

/** The dialect a provider speaks, whatever type it was saved with. */
export const dialectOf = (provider) => (isVenice(provider) ? 'venice' : provider?.type);

const usd = (v) => (typeof v?.usd === 'number' && v.usd >= 0 ? v.usd : null);

export function fromVeniceModel(m) {
  const spec = m.model_spec || {};
  const can = spec.capabilities || {};
  const p = spec.pricing || {};
  const [pin, pout] = [usd(p.input), usd(p.output)];
  return {
    id: m.id,
    name: spec.name || m.id,
    context: spec.availableContextTokens || m.context_length || null,
    maxOutput: Number(spec.maxCompletionTokens) || null,
    price: pin === null || pout === null ? null : { in: pin, out: pout, cacheRead: usd(p.cache_input), cacheWrite: usd(p.cache_write) },
    supportsTools: can.supportsFunctionCalling ?? null,
    supportsVision: can.supportsVision ?? null,
    supportsReasoning: can.supportsReasoning ?? null,
    reasoning: fromVenice(can),
  };
}

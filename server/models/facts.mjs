// What is known of a model, to choose how it works (regime.mjs): its size, what it can read, whether it takes tools.
// Asked to its server or found in the catalogue of its provider; never guessed.
import { isLocalProvider, parseModelId } from '../ai/router.mjs';
import { ollamaContextFromShow, sizeFromShow } from '../ai/catalog.mjs';
import { chooseRegime } from './regime.mjs';

const KEPT_MS = 600_000;

/**
 * @param {{db:object, pricing:object, engine?:object}} deps
 * @returns {(model:string) => Promise<{id:string, native:boolean|null, totalParamsB?:number, isMoE?:boolean, effectiveContext?:number}>}
 */
export function modelFacts({ db, pricing, engine = null }) {
  const kept = new Map();
  const ask = async (full) => {
    const { providerId, modelId: id } = parseModelId(full);
    const p = db.listProviders().find((x) => x.id === providerId);
    if (!p) {
      const m = engine?.models().find((x) => x.fullId === full);
      return { id: m?.name || id, native: m?.supportsTools ?? null };
    }
    if (p.type === 'ollama') {
      const res = await fetch(`${p.base_url.replace(/\/$/, '')}/api/show`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ model: id }), signal: AbortSignal.timeout(2500) });
      const show = res.ok ? await res.json() : null;
      return { id, native: show?.capabilities ? show.capabilities.includes('tools') : null, ...sizeFromShow(show), effectiveContext: ollamaContextFromShow(show) || undefined };
    }
    const known = pricing.reference(p, id);
    return { id, native: known?.supportsTools ?? null, effectiveContext: known?.context || undefined, local: isLocalProvider(p) };
  };
  return async (full) => {
    const old = kept.get(full);
    if (old && Date.now() - old.at < KEPT_MS) return old.value;
    const value = await ask(full).catch(() => ({ id: parseModelId(full).modelId, native: null }));
    kept.set(full, { at: Date.now(), value });
    return value;
  };
}

/** Under this size, a command written in a block is followed better than a call (docs/BANC.md). */
const TEXT_UNDER_B = 7;

/** @param {'strict'|'libre'|''} choice of the user, for this conversation or for this model */
export function howToWork(facts, choice = '') {
  const size = facts.totalParamsB ?? (Number(/(?:^|[-_:])(\d+(?:\.\d+)?)b(?=$|[-_:.])/i.exec(facts.id)?.[1]) || undefined);
  return { ...chooseRegime(facts, choice), native: facts.native !== false && !(size > 0 && size < TEXT_UNDER_B) };
}

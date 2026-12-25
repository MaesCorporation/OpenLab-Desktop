// What is known of one model before it is given work: how much it reads at once, and whether it calls tools. Asked of the
// same places as the list of models (catalog.mjs), and kept for ten minutes. No name of a model is written here.
import { discoverModels } from './catalog.mjs';

const KEEP = 600_000;
/** What the router opens at most for a long message with Ollama, whatever the model could read (router.mjs, _ollamaFiles). */
const OPENED = 32_768;

/**
 * @param {object} deps
 * @param {() => object[]} deps.providers
 * @param {() => object[]} [deps.engine]  the models of the built-in engine
 * @param {() => boolean} [deps.localOnly]
 * @returns {(fullId:string) => Promise<{context:number|null, supportsTools:boolean|null} | null>} null: nobody can say
 */
export function abilityLookup({ providers, pricing, engine = () => [], localOnly = () => false }) {
  const kept = new Map();
  const ask = async (fullId) => {
    const own = engine().find((m) => m.fullId === fullId);
    if (own) return own;
    const provider = providers().find((p) => p.id === fullId.split(':')[0]);
    if (!provider) return null;
    const { models } = await discoverModels([provider], pricing, { localOnly: localOnly() });
    const found = models.find((m) => m.fullId === fullId);
    return found && provider.type === 'ollama' && found.context ? { ...found, context: Math.min(found.context, OPENED) } : found;
  };
  return async (fullId) => {
    const old = kept.get(fullId);
    if (old && Date.now() - old.at < KEEP) return old.value;
    const m = await ask(fullId).catch(() => null);
    const value = m ? { context: m.context || null, supportsTools: m.supportsTools ?? null, ...(m.sizeBytes ? { sizeBytes: m.sizeBytes } : {}) } : null;
    // A server that did not answer is asked again next time.
    if (value) kept.set(fullId, { at: Date.now(), value });
    return value;
  };
}

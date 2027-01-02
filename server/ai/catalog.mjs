// Model discovery for every configured provider, with prices, context size,
// capabilities and provider status. No hardcoded model list or price: models
// come from each provider's own listing endpoint; prices from pricing.mjs.
import { isLocalProvider } from './router.mjs';
import { fromOpenRouterModel } from './pricing.mjs';
import { fromAnthropic, fromGemini, fromOllama, fromOpenAI } from './reasoning.mjs';
import { isPrivateHostUrl } from '../security/netguard.mjs';
import { isVenice } from './venice.mjs';

async function fetchJson(url, options = {}, timeoutMs = 2500) {
  const res = await fetch(url, { ...options, signal: AbortSignal.timeout(timeoutMs) });
  if (!res.ok) {
    const err = new Error(`HTTP ${res.status}`);
    err.status = res.status;
    throw err;
  }
  return res.json();
}

const base = (p) => p.base_url.replace(/\/$/, '');

/** Ollama: context length lives in model_info["<arch>.context_length"]. */
export function ollamaContextFromShow(show) {
  const info = show?.model_info || {};
  const key = Object.keys(info).find((k) => k.endsWith('.context_length'));
  return key ? Number(info[key]) || null : null;
}

/** What Ollama says of the size of a model: { totalParamsB, isMoE, activeParamsB }, as far as it says it. */
export function sizeFromShow(show) {
  const info = show?.model_info || {};
  const at = (end) => Number(info[Object.keys(info).find((k) => k.endsWith(end))]) || 0;
  const total = Number(info['general.parameter_count']) || 0;
  const written = /^([\d.]+)\s*([BM])$/i.exec(show?.details?.parameter_size || '');
  const totalParamsB = total ? total / 1e9 : written ? Number(written[1]) / (written[2].toUpperCase() === 'M' ? 1000 : 1) : undefined;
  return { ...(totalParamsB ? { totalParamsB } : {}), ...(show?.model_info ? { isMoE: at('.expert_count') > 0 } : {}) };
}

async function listOllama(p) {
  const tags = await fetchJson(`${base(p)}/api/tags`, {}, 1500);
  const models = tags.models || [];
  const details = await Promise.all(
    models.map((m) =>
      fetchJson(`${base(p)}/api/show`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ model: m.name }) }, 2500).catch(() => null)
    )
  );
  return models.map((m, i) => {
    const caps = details[i]?.capabilities || [];
    return {
      id: m.name,
      name: m.name,
      context: ollamaContextFromShow(details[i]),
      size: sizeFromShow(details[i]),
      sizeBytes: m.size || 0,
      supportsTools: caps.includes('tools'),
      supportsVision: caps.includes('vision'),
      supportsReasoning: caps.includes('thinking') || Boolean(fromOllama(details[i])),
      reasoning: fromOllama(details[i]),
    };
  });
}

/** llama-server names a model by the whole path of its file. */
const fileName = (id) => (/\.gguf$/i.test(id) ? String(id).split(/[\\/]/).pop() : id);

async function listOpenAICompat(p) {
  const headers = p.api_key ? { Authorization: `Bearer ${p.api_key}` } : {};
  const json = await fetchJson(`${base(p)}/models`, { headers }, isLocalProvider(p) ? 1500 : 5000);
  return (json.data || json.models || []).map((m) => ({
    id: m.id,
    name: m.name || fileName(m.id),
    // vLLM: max_model_len; LM Studio/llama.cpp sometimes expose context in meta.
    context: m.max_model_len || m.context_length || m.context_window || m.meta?.n_ctx_train || null,
    supportsTools: null,
    supportsVision: null,
    supportsReasoning: null,
  }));
}

async function listAnthropic(p) {
  const json = await fetchJson(`${base(p)}/models?limit=100`, { headers: { 'x-api-key': p.api_key, 'anthropic-version': '2023-06-01' } }, 5000);
  return (json.data || []).map((m) => ({
    id: m.id,
    name: m.display_name || m.id,
    context: m.max_input_tokens || null,
    supportsTools: true,
    supportsVision: true,
    supportsReasoning: m.capabilities ? Boolean(fromAnthropic(m)) : null,
    reasoning: fromAnthropic(m),
  }));
}

async function listGemini(p) {
  const json = await fetchJson(`${base(p)}/models?pageSize=200`, { headers: { 'x-goog-api-key': p.api_key } }, 5000);
  return (json.models || [])
    .filter((m) => (m.supportedGenerationMethods || []).includes('generateContent'))
    .map((m) => ({
      id: m.name.replace(/^models\//, ''),
      name: m.displayName || m.name,
      context: m.inputTokenLimit || null,
      supportsTools: true,
      supportsVision: null,
      supportsReasoning: typeof m.thinking === 'boolean' ? m.thinking : null,
      thinks: m.thinking,
    }));
}

/**
 * @param {object[]} providers  decrypted providers (db.listProviders())
 * @param {import('./pricing.mjs').PricingService} pricing
 * @param {object} [opts]
 * @param {{get:() => Record<string,string[]>, set:(v:object) => void}} [opts.seen] what each local server offered last:
 *   its models are named while it is stopped, instead of vanishing
 * @returns {Promise<{models:object[], providers:object[]}>}
 */
export async function discoverModels(providers, pricing, { localOnly = false, seen = null } = {}) {
  // Local-only mode: online providers are neither listed nor contacted.
  const enabled = providers.filter((p) => p.enabled && (!localOnly || (isLocalProvider(p) && isPrivateHostUrl(p.base_url))));
  const needsOpenRouter = enabled.some((p) => !isLocalProvider(p));
  if (needsOpenRouter && pricing) await pricing.openRouterCatalog();

  const statuses = [];
  const last = seen?.get() || {};
  const now = { ...last };
  const lists = await Promise.all(
    enabled.map(async (p) => {
      const local = isLocalProvider(p);
      const status = { id: p.id, name: p.name, kind: local ? 'local' : 'cloud', status: 'online', error: '', count: 0, hasKey: Boolean(p.api_key) };
      statuses.push(status);
      if (!local && !p.api_key && p.type !== 'openrouter') {
        status.status = p.key_locked ? 'locked' : 'no-key';
        return [];
      }
      try {
        let raw;
        if (p.type === 'ollama') raw = await listOllama(p);
        else if (p.type === 'anthropic') raw = await listAnthropic(p);
        else if (p.type === 'gemini') raw = await listGemini(p);
        else if (isVenice(p)) raw = (await pricing.veniceCatalog(p, { force: true })).list;
        else if (p.type === 'openrouter') raw = (await pricing.openRouterCatalog()).list;
        else raw = await listOpenAICompat(p);
        status.count = raw.length;
        if (local) now[p.id] = raw.map((m) => m.id).slice(0, 50);
        return raw.map((m) => {
          const priced = local ? { price: { in: 0, out: 0 }, source: 'local' } : pricing ? pricing.peek(p, m.id) : { price: null, source: 'unknown' };
          const ref = priced.meta;
          const same = local ? null : pricing?.reference(p, m.id)?.reasoning || null;
          return {
            fullId: `${p.id}:${m.id}`,
            id: m.id,
            name: m.name,
            providerId: p.id,
            providerName: p.name,
            isLocal: local,
            context: m.context || ref?.context || null,
            priceIn: priced.price ? priced.price.in : null,
            priceOut: priced.price ? priced.price.out : null,
            priceCacheRead: priced.price?.cacheRead ?? null,
            priceSource: priced.source,
            supportsTools: m.supportsTools ?? ref?.supportsTools ?? null,
            supportsVision: m.supportsVision ?? ref?.supportsVision ?? null,
            supportsReasoning: m.supportsReasoning ?? ref?.supportsReasoning ?? null,
            // The levels the model really has; null when it has none or does not say.
            reasoning: m.reasoning ?? (p.type === 'gemini' ? fromGemini(m.id, m.thinks, same) : p.type === 'openai' ? fromOpenAI(same) : null),
            sizeBytes: m.sizeBytes || 0,
            hasKey: local || Boolean(p.api_key),
          };
        });
      } catch (err) {
        status.status = local ? 'offline' : err.status === 401 || err.status === 403 ? 'bad-key' : 'error';
        if (local) status.known = last[p.id] || [];
        status.error = err.status ? `HTTP ${err.status}` : local ? 'Hors ligne' : String(err.message || err).slice(0, 120);
        return [];
      }
    })
  );
  // A local server that is not turned on in OpenLab is still looked for: it is said, never used by itself.
  const taken = new Set(enabled.map((p) => base(p)));
  await Promise.all(
    providers
      .filter((p) => !p.enabled && isLocalProvider(p) && isPrivateHostUrl(p.base_url))
      .map(async (p) => {
        const raw = taken.has(base(p)) ? null : await (p.type === 'ollama' ? listOllama(p) : listOpenAICompat(p)).catch(() => null);
        statuses.push({ id: p.id, name: p.name, kind: 'local', status: 'disabled', error: '', count: raw?.length || 0, hasKey: false, detected: Boolean(raw) });
      })
  );
  if (seen && JSON.stringify(now) !== JSON.stringify(last)) seen.set(now);
  return { models: lists.flat(), providers: statuses };
}

export { fromOpenRouterModel };

/**
 * First-launch wizard: probes every local provider (enabled or not) with a short
 * timeout and reports which ones answer and which models they serve. Nothing is
 * changed; the user picks what to enable.
 */
export async function detectLocalProviders(providers) {
  const local = providers.filter((p) => isLocalProvider(p));
  return Promise.all(
    local.map(async (p) => {
      try {
        const raw = p.type === 'ollama' ? await listOllama(p) : await listOpenAICompat(p);
        return { id: p.id, name: p.name, type: p.type, base_url: p.base_url, enabled: Boolean(p.enabled), online: true, models: raw.map((m) => m.id).slice(0, 50), details: raw.slice(0, 50).map((m) => ({ id: m.id, sizeBytes: m.sizeBytes || 0, tools: m.supportsTools ?? null, vision: m.supportsVision ?? null })) };
      } catch {
        return { id: p.id, name: p.name, type: p.type, base_url: p.base_url, enabled: Boolean(p.enabled), online: false, models: [], details: [] };
      }
    })
  );
}

/**
 * The thinking levels of one model, asked when a request is about to be sent: a level the model does not have is
 * never sent. Kept for ten minutes. null when the model has none, or when nobody can say.
 */
export function reasoningLookup(pricing) {
  const kept = new Map();
  const ask = async (p, id) => {
    if (p.type === 'ollama') return fromOllama(await fetchJson(`${base(p)}/api/show`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ model: id }) }, 2500));
    if (p.type === 'anthropic') return fromAnthropic(await fetchJson(`${base(p)}/models/${encodeURIComponent(id)}`, { headers: { 'x-api-key': p.api_key, 'anthropic-version': '2023-06-01' } }, 5000));
    if (isVenice(p)) return (await pricing?.veniceCatalog(p))?.byId.get(id)?.reasoning || null;
    if (!['openrouter', 'openai', 'gemini'].includes(p.type) || !pricing) return null;
    await pricing.openRouterCatalog();
    const same = pricing.reference(p, id)?.reasoning || null;
    return p.type === 'openrouter' ? same : p.type === 'openai' ? fromOpenAI(same) : fromGemini(id, undefined, same);
  };
  return async (p, id) => {
    const key = `${p.id}:${id}`;
    const old = kept.get(key);
    if (old && Date.now() - old.at < 600_000) return old.value;
    const value = await ask(p, id).catch(() => null);
    kept.set(key, { at: Date.now(), value });
    return value;
  };
}

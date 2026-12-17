// Model discovery for every configured provider, with prices, context size,
// capabilities and provider status. No hardcoded model list or price: models
// come from each provider's own listing endpoint; prices from pricing.mjs.
import { isLocalProvider } from './router.mjs';
import { fromOpenRouterModel } from './pricing.mjs';
import { isPrivateHostUrl } from '../security/netguard.mjs';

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
      sizeBytes: m.size || 0,
      supportsTools: caps.includes('tools'),
      supportsVision: caps.includes('vision'),
      supportsReasoning: caps.includes('thinking'),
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
    supportsReasoning: null,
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
      supportsReasoning: m.thinking === true ? true : null,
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
        else if (p.type === 'openrouter') raw = (await pricing.openRouterCatalog()).list;
        else raw = await listOpenAICompat(p);
        status.count = raw.length;
        if (local) now[p.id] = raw.map((m) => m.id).slice(0, 50);
        return raw.map((m) => {
          const priced = local ? { price: { in: 0, out: 0 }, source: 'local' } : pricing ? pricing.peek(p, m.id) : { price: null, source: 'unknown' };
          const ref = priced.meta;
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
        return { id: p.id, name: p.name, type: p.type, base_url: p.base_url, enabled: Boolean(p.enabled), online: true, models: raw.map((m) => m.id).slice(0, 50) };
      } catch {
        return { id: p.id, name: p.name, type: p.type, base_url: p.base_url, enabled: Boolean(p.enabled), online: false, models: [] };
      }
    })
  );
}

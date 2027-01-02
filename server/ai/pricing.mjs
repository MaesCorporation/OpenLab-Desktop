// Model prices (USD per million tokens). Never invented:
//   1. 'override'              — entered by the user (Settings › Fournisseurs)
//   2. 'openrouter'            — live OpenRouter catalog, for OpenRouter models
//   3. 'openrouter-reference'  — public OpenRouter list price of the same model, used as a
//                                labelled reference for direct providers (OpenAI, Anthropic…)
//   4. 'venice'                — Venice's own catalogue (venice.mjs)
//   5. 'unknown'               — shown as "prix inconnu"; costs are not computed
// Local providers are free ('local').

import { isLocalOnly } from '../proactive/policy.mjs';
import { fromOpenRouter } from './reasoning.mjs';
import { fromVeniceModel, isVenice } from './venice.mjs';

const OPENROUTER_MODELS = 'https://openrouter.ai/api/v1/models';

const TTL_MS = 6 * 3600_000;

/** Provider type → OpenRouter vendor prefix, for reference prices. */
/** Accepted by every model of api.deepseek.com, which stops at 8K on its own when a model does not think (api-docs.deepseek.com). */
const DEEPSEEK_MAX = 65_536;
const VENDOR = { openai: 'openai', anthropic: 'anthropic', gemini: 'google', mistral: 'mistralai', deepseek: 'deepseek' };

const perMillion = (v) => {
  const x = Number(v);
  return Number.isFinite(x) && x >= 0 ? Math.round(x * 1e6 * 1e6) / 1e6 : null;
};

/** OpenRouter model entry → normalized metadata. */
export function fromOpenRouterModel(m) {
  const pr = m.pricing || {};
  const pin = perMillion(pr.prompt);
  const pout = perMillion(pr.completion);
  const params = m.supported_parameters || [];
  return {
    id: m.id,
    name: m.name || m.id,
    context: m.context_length || m.top_provider?.context_length || null,
    maxOutput: Number(m.top_provider?.max_completion_tokens) > 0 ? Number(m.top_provider.max_completion_tokens) : null,
    // A negative price means "variable" (routers): treat as unknown.
    price: pin !== null && pout !== null ? { in: pin, out: pout, cacheRead: perMillion(pr.input_cache_read), cacheWrite: perMillion(pr.input_cache_write) } : null,
    params,
    supportsTools: params.includes('tools'),
    supportsReasoning: params.includes('reasoning') || params.includes('include_reasoning'),
    reasoning: fromOpenRouter(m.reasoning),
    supportsVision: (m.architecture?.input_modalities || []).includes('image'),
  };
}

/** Candidate OpenRouter ids for a direct-provider model id (e.g. claude-sonnet-4-5-20250929 → anthropic/claude-sonnet-4.5). */
export function referenceIds(providerType, modelId) {
  const vendor = VENDOR[providerType];
  if (!vendor) return [];
  const base = modelId.replace(/^models\//, '');
  const noDate = base.replace(/-\d{8}$/, '').replace(/-\d{4}-\d{2}-\d{2}$/, '');
  const dotted = noDate.replace(/(\d)-(\d)(?=$|-)/g, '$1.$2');
  return [...new Set([base, noDate, dotted].map((x) => `${vendor}/${x}`))];
}

export class PricingService {
  constructor(db, { fetchImpl = fetch } = {}) {
    this.db = db;
    this.fetch = fetchImpl;
    this.cache = { ts: 0, byId: new Map(), list: [] };
    this.loading = null;
  }

  async openRouterCatalog({ force = false } = {}) {
    if (!force && this.cache.list.length && Date.now() - this.cache.ts < TTL_MS) return this.cache;
    if (this.loading) return this.loading;
    if (isLocalOnly(this.db)) return this.cache;
    this.loading = (async () => {
      try {
        const res = await this.fetch(OPENROUTER_MODELS, { signal: AbortSignal.timeout(6000) });
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        const json = await res.json();
        const list = (json.data || []).map(fromOpenRouterModel);
        this.cache = { ts: Date.now(), byId: new Map(list.map((m) => [m.id, m])), list };
      } catch {
        // offline: keep the previous cache (possibly empty)
      } finally {
        this.loading = null;
      }
      return this.cache;
    })();
    return this.loading;
  }

  /** What Venice offers, with its prices and its levels. Kept like the other catalogue; offline, the last one stays. */
  async veniceCatalog(provider, { force = false, timeoutMs = 6000 } = {}) {
    this.venice ||= new Map();
    const key = provider.base_url.replace(/\/$/, '');
    const kept = this.venice.get(key);
    if (!force && kept && Date.now() - kept.ts < TTL_MS) return kept;
    if (isLocalOnly(this.db)) return kept || { ts: 0, byId: new Map(), list: [] };
    try {
      const res = await this.fetch(`${key}/models?type=text`, { headers: provider.api_key ? { Authorization: `Bearer ${provider.api_key}` } : {}, signal: AbortSignal.timeout(timeoutMs) });
      if (!res.ok) throw Object.assign(new Error(`HTTP ${res.status}`), { status: res.status });
      const list = ((await res.json()).data || []).filter((m) => !m.model_spec?.offline).map(fromVeniceModel);
      const now = { ts: Date.now(), byId: new Map(list.map((m) => [m.id, m])), list };
      this.venice.set(key, now);
      return now;
    } catch (err) {
      if (kept || !force) return kept || { ts: 0, byId: new Map(), list: [] };
      throw err;
    }
  }

  overrides() {
    return this.db.getSetting('modelPrices', {}) || {};
  }

  useReference() {
    return (this.db.getSetting('pricing', {}) || {}).useOpenRouterReference !== false;
  }

  /**
   * @returns {Promise<{price:{in:number,out:number,cacheRead?:number|null,cacheWrite?:number|null}|null, source:string}>}
   */
  async resolve(provider, modelId) {
    const ov = this.overrides()[`${provider.id}:${modelId}`];
    if (ov && Number.isFinite(Number(ov.in)) && Number.isFinite(Number(ov.out))) {
      return {
        price: {
          in: Number(ov.in),
          out: Number(ov.out),
          cacheRead: ov.cacheRead === '' || ov.cacheRead === undefined ? null : Number(ov.cacheRead),
          cacheWrite: ov.cacheWrite === '' || ov.cacheWrite === undefined ? null : Number(ov.cacheWrite),
        },
        source: 'override',
      };
    }
    if (isVenice(provider)) {
      const m = (await this.veniceCatalog(provider)).byId.get(modelId);
      return m?.price ? { price: m.price, source: 'venice' } : { price: null, source: 'unknown' };
    }
    if (provider.type === 'openrouter') {
      const m = (await this.openRouterCatalog()).byId.get(modelId);
      return m?.price ? { price: m.price, source: 'openrouter' } : { price: null, source: 'unknown' };
    }
    if (this.useReference()) {
      const { byId } = await this.openRouterCatalog();
      for (const id of referenceIds(provider.type, modelId)) {
        const m = byId.get(id);
        if (m?.price) return { price: m.price, source: 'openrouter-reference' };
      }
    }
    return { price: null, source: 'unknown' };
  }

  /**
   * Model's maximum output tokens, when its provider publishes it: OpenRouter catalog
   * (top_provider.max_completion_tokens) or Anthropic's models API (max_tokens). Cached.
   * @returns {Promise<number|null>}
   */
  async maxOutput(provider, modelId) {
    if (isVenice(provider)) return (await this.veniceCatalog(provider)).byId.get(modelId)?.maxOutput || null;
    if (provider.type === 'openrouter') return (await this.openRouterCatalog()).byId.get(modelId)?.maxOutput || null;
    const deepseek = /^https:\/\/api\.deepseek\.com(?:\/|$)/.test(provider.base_url || '');
    if ((provider.type !== 'anthropic' && !deepseek) || !provider.api_key) return null;
    this.anthropicMax ||= new Map();
    if (deepseek) {
      const key = `${provider.base_url}|${modelId}`;
      if (this.anthropicMax.has(key)) return this.anthropicMax.get(key);
      try {
        const res = await this.fetch(`${provider.base_url.replace(/\/$/, '')}/models`, { headers: { Authorization: `Bearer ${provider.api_key}` }, signal: AbortSignal.timeout(4000) });
        const max = res.ok ? Number((await res.json()).data?.find((m) => m.id === modelId)?.max_output_tokens) || DEEPSEEK_MAX : DEEPSEEK_MAX;
        if (res.ok) this.anthropicMax.set(key, max);
        return max;
      } catch {
        return DEEPSEEK_MAX;
      }
    }
    const key = `${provider.base_url}|${modelId}`;
    if (this.anthropicMax.has(key)) return this.anthropicMax.get(key);
    try {
      const res = await this.fetch(`${provider.base_url.replace(/\/$/, '')}/models/${encodeURIComponent(modelId)}`, {
        headers: { 'x-api-key': provider.api_key, 'anthropic-version': '2023-06-01' },
        signal: AbortSignal.timeout(4000),
      });
      const v = res.ok ? Number((await res.json()).max_tokens) : NaN;
      const max = v > 0 ? v : null;
      if (res.ok) this.anthropicMax.set(key, max);
      return max;
    } catch {
      return null;
    }
  }

  /** The same model at OpenRouter, for what a direct provider does not say about it. */
  reference(provider, modelId) {
    if (isVenice(provider)) return this.venice?.get(provider.base_url.replace(/\/$/, ''))?.byId.get(modelId) || null;
    if (provider.type === 'openrouter') return this.cache.byId.get(modelId) || null;
    for (const id of referenceIds(provider.type, modelId)) if (this.cache.byId.has(id)) return this.cache.byId.get(id);
    return null;
  }

  /** Synchronous lookup used while listing models (catalog already loaded). */
  peek(provider, modelId) {
    const ov = this.overrides()[`${provider.id}:${modelId}`];
    if (ov && Number.isFinite(Number(ov.in)) && Number.isFinite(Number(ov.out))) return { price: { in: Number(ov.in), out: Number(ov.out) }, source: 'override' };
    if (isVenice(provider)) {
      const m = this.reference(provider, modelId);
      return m?.price ? { price: m.price, source: 'venice' } : { price: null, source: 'unknown' };
    }
    if (provider.type === 'openrouter') {
      const m = this.cache.byId.get(modelId);
      return m?.price ? { price: m.price, source: 'openrouter' } : { price: null, source: 'unknown' };
    }
    if (this.useReference()) {
      for (const id of referenceIds(provider.type, modelId)) {
        const m = this.cache.byId.get(id);
        if (m?.price) return { price: m.price, source: 'openrouter-reference', meta: m };
      }
    }
    return { price: null, source: 'unknown' };
  }
}

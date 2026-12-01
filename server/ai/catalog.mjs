// Dynamic Model Discovery & Pricing Catalog (Ollama, LM Studio, llama.cpp, OpenRouter, Cloud Providers)

let openRouterCache = { ts: 0, models: [] };

const STATIC_CATALOG = {
  anthropic: [
    { id: 'claude-opus-4-5-20251101', name: 'Opus 4.5', context: 200000, priceIn: 15, priceOut: 75, supportsReasoning: true },
    { id: 'claude-sonnet-4-5-20250929', name: 'Sonnet 4.5', context: 200000, priceIn: 3, priceOut: 15, supportsReasoning: true },
    { id: 'claude-3-7-sonnet-20250219', name: 'Claude 3.7 Sonnet', context: 200000, priceIn: 3, priceOut: 15, supportsReasoning: true },
    { id: 'claude-3-5-haiku-20241022', name: 'Claude 3.5 Haiku', context: 200000, priceIn: 0.8, priceOut: 4, supportsReasoning: false },
  ],
  openai: [
    { id: 'gpt-4.1', name: 'GPT-4.1', context: 1000000, priceIn: 2, priceOut: 8, supportsReasoning: false },
    { id: 'gpt-4o', name: 'GPT-4o', context: 128000, priceIn: 2.5, priceOut: 10, supportsReasoning: false },
    { id: 'o3-mini', name: 'o3-mini', context: 200000, priceIn: 1.1, priceOut: 4.4, supportsReasoning: true },
  ],
  gemini: [
    { id: 'gemini-2.5-pro', name: 'Gemini 2.5 Pro', context: 1000000, priceIn: 1.25, priceOut: 10, supportsReasoning: true },
    { id: 'gemini-2.5-flash', name: 'Gemini 2.5 Flash', context: 1000000, priceIn: 0.15, priceOut: 0.6, supportsReasoning: true },
  ],
  groq: [
    { id: 'llama-3.3-70b-versatile', name: 'Llama 3.3 70B (Groq)', context: 128000, priceIn: 0.59, priceOut: 0.79, supportsReasoning: false },
    { id: 'deepseek-r1-distill-llama-70b', name: 'DeepSeek R1 70B (Groq)', context: 128000, priceIn: 0.75, priceOut: 0.99, supportsReasoning: true },
  ],
  mistral: [
    { id: 'mistral-large-latest', name: 'Mistral Large', context: 128000, priceIn: 2, priceOut: 6, supportsReasoning: false },
    { id: 'codestral-latest', name: 'Codestral', context: 256000, priceIn: 0.3, priceOut: 0.9, supportsReasoning: false },
  ],
  deepseek: [
    { id: 'deepseek-chat', name: 'DeepSeek V3', context: 64000, priceIn: 0.27, priceOut: 1.1, supportsReasoning: false },
    { id: 'deepseek-reasoner', name: 'DeepSeek R1', context: 64000, priceIn: 0.55, priceOut: 2.19, supportsReasoning: true },
  ],
};

async function fetchWithTimeout(url, options = {}, timeoutMs = 2000) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(url, { ...options, signal: controller.signal });
    return res;
  } finally {
    clearTimeout(timer);
  }
}

export async function discoverModels(providers) {
  const catalog = [];

  for (const provider of providers) {
    if (!provider.enabled) continue;

    if (provider.type === 'ollama') {
      try {
        const res = await fetchWithTimeout(`${provider.base_url.replace(/\/$/, '')}/api/tags`, {}, 1500);
        if (res.ok) {
          const data = await res.json();
          for (const m of data.models || []) {
            catalog.push({
              fullId: `ollama:${m.name}`,
              id: m.name,
              name: m.name,
              providerId: 'ollama',
              providerName: 'Ollama (Local)',
              isLocal: true,
              context: 32768,
              priceIn: 0,
              priceOut: 0,
              sizeBytes: m.size || 0,
              supportsReasoning: m.name.includes('r1') || m.name.includes('qwq') || m.name.includes('thinking'),
            });
          }
        }
      } catch {
        // Ollama offline; ignore silently
      }
      continue;
    }

    if (provider.id === 'lmstudio' || provider.id === 'llamacpp' || provider.id === 'custom') {
      try {
        const headers = provider.api_key ? { Authorization: `Bearer ${provider.api_key}` } : {};
        const res = await fetchWithTimeout(`${provider.base_url.replace(/\/$/, '')}/models`, { headers }, 1500);
        if (res.ok) {
          const data = await res.json();
          for (const m of data.data || []) {
            catalog.push({
              fullId: `${provider.id}:${m.id}`,
              id: m.id,
              name: m.id,
              providerId: provider.id,
              providerName: provider.name,
              isLocal: provider.id !== 'custom',
              context: 32768,
              priceIn: 0,
              priceOut: 0,
              supportsReasoning: false,
            });
          }
        }
      } catch {
        // Offline
      }
      continue;
    }

    if (provider.type === 'openrouter') {
      const now = Date.now();
      if (now - openRouterCache.ts > 10 * 60 * 1000 || openRouterCache.models.length === 0) {
        try {
          const res = await fetchWithTimeout('https://openrouter.ai/api/v1/models', {}, 4000);
          if (res.ok) {
            const json = await res.json();
            openRouterCache = {
              ts: now,
              models: (json.data || []).slice(0, 120).map((m) => ({
                fullId: `openrouter:${m.id}`,
                id: m.id,
                name: m.name || m.id,
                providerId: 'openrouter',
                providerName: 'OpenRouter',
                isLocal: false,
                context: m.context_length || 32768,
                priceIn: Number(m.pricing?.prompt || 0) * 1_000_000,
                priceOut: Number(m.pricing?.completion || 0) * 1_000_000,
                supportsReasoning: m.id.includes('r1') || m.id.includes('opus') || m.id.includes('o3') || m.id.includes('thinking'),
              })),
            };
          }
        } catch {
          // Network offline
        }
      }
      catalog.push(...openRouterCache.models);
      continue;
    }

    const staticList = STATIC_CATALOG[provider.id] || [];
    for (const m of staticList) {
      catalog.push({
        fullId: `${provider.id}:${m.id}`,
        id: m.id,
        name: m.name,
        providerId: provider.id,
        providerName: provider.name,
        isLocal: false,
        context: m.context,
        priceIn: m.priceIn,
        priceOut: m.priceOut,
        supportsReasoning: m.supportsReasoning,
        hasKey: Boolean(provider.api_key),
      });
    }
  }

  return catalog;
}

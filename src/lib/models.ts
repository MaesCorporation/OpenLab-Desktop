// How models are named, ordered and grouped, the same way in every picker.
import type { AIModel, ProviderStatus } from '../types';
import { tx } from '../i18n';

/** Local servers, in the order they are shown. The others follow by name. */
const ORDER = ['openlab', 'ollama', 'llamacpp', 'lmstudio', 'vllm', 'custom'];
export const rank = (id: string) => (ORDER.includes(id) ? ORDER.indexOf(id) : ORDER.length);

/** "Ollama (Local)" → "Ollama": the section already says it. */
export const providerLabel = (name: string, id = '') =>
  id === 'custom' && (/^custom/i.test(name) || /personnalis/i.test(name)) ? tx('Endpoint personnalisé', 'Custom endpoint') : name.replace(/\s*\((local|local server|serveur local)\)\s*$/i, '').replace(/^llama\.cpp server$/i, 'llama.cpp');

export const whereLabel = (isLocal: boolean) => (isLocal ? tx('local', 'local') : tx('en ligne', 'online'));

export const modelLabel = (m: AIModel) => `${m.name} · ${providerLabel(m.providerName, m.providerId)} · ${whereLabel(m.isLocal)}`;

/** A model that is not offered now: its server is stopped, or it was removed. Its name is in its id. */
export function missingModel(fullId: string, providers: ProviderStatus[]) {
  const at = fullId.indexOf(':');
  const id = fullId.slice(0, at);
  const p = providers.find((x) => x.id === id);
  const name = fullId.slice(at + 1);
  return { name: /\.gguf$/i.test(name) ? name.split(/[\\/]/).pop()! : name, provider: providerLabel(p?.name || id, id), isLocal: p ? p.kind === 'local' : ORDER.includes(id), why: p ? providerState(p) : tx('fournisseur désactivé', 'provider turned off') };
}

/** Why a provider offers nothing, in a few words. '' when it answers. */
export function providerState(p: ProviderStatus): string {
  switch (p.status) {
    case 'online':
      return p.count ? '' : tx('aucun modèle', 'no model');
    case 'offline':
      return tx('non détecté', 'not detected');
    case 'disabled':
      return p.detected ? tx('détecté, pas activé', 'detected, not turned on') : tx('non détecté', 'not detected');
    case 'no-key':
      return tx('clé API manquante', 'API key missing');
    case 'bad-key':
      return tx('clé API refusée', 'API key rejected');
    case 'locked':
      return tx('verrouillé', 'locked');
    default:
      return p.error || tx('erreur', 'error');
  }
}

/** What to do so that a local server shows up. */
export function startHint(id: string): string {
  const hints: Record<string, string> = {
    ollama: tx('Lancez Ollama, puis actualisez.', 'Start Ollama, then refresh.'),
    llamacpp: tx('Lancez llama-server sur le port 8080, puis actualisez.', 'Start llama-server on port 8080, then refresh.'),
    lmstudio: tx('Dans LM Studio, démarrez le serveur local, puis actualisez.', 'In LM Studio, start the local server, then refresh.'),
    vllm: tx('Lancez vLLM sur le port 8000, puis actualisez.', 'Start vLLM on port 8000, then refresh.'),
    custom: tx('Indiquez son adresse dans Paramètres › Fournisseurs et modèles.', 'Enter its address in Settings › Providers and models.'),
    openlab: tx('Aucun modèle téléchargé dans OpenLab.', 'No model downloaded in OpenLab.'),
  };
  return hints[id] || tx('Ce serveur ne répond pas.', 'This server does not answer.');
}

export interface ModelGroup {
  id: string;
  name: string;
  isLocal: boolean;
  items: AIModel[];
  status: ProviderStatus | null;
}

/** Local first, by server, then online. A local server without any model keeps its line, with the reason. */
export function groupModels(models: AIModel[], providers: ProviderStatus[], query = ''): ModelGroup[] {
  const q = query.trim().toLowerCase();
  const map = new Map<string, ModelGroup>();
  for (const p of providers) if (p.kind === 'local' && (!q || providerLabel(p.name, p.id).toLowerCase().includes(q))) map.set(p.id, { id: p.id, name: p.name, isLocal: true, items: [], status: p });
  for (const m of models) {
    if (q && !q.split(/\s+/).every((w) => `${m.name} ${m.id} ${m.providerName} ${whereLabel(m.isLocal)}`.toLowerCase().includes(w))) continue;
    if (!map.has(m.providerId)) map.set(m.providerId, { id: m.providerId, name: m.providerName, isLocal: m.isLocal, items: [], status: providers.find((p) => p.id === m.providerId) || null });
    map.get(m.providerId)!.items.push(m);
  }
  return [...map.values()].sort((a, b) => Number(b.isLocal) - Number(a.isLocal) || rank(a.id) - rank(b.id) || a.name.localeCompare(b.name));
}

/** A few gigabytes at most: it fills in a simple card well, and gets lost in long plans. */
export const isSmall = (m?: AIModel | null) => Boolean(m?.isLocal && ((m.sizeBytes || 0) > 0 ? m.sizeBytes! < 4e9 : /(?:^|[^\d.])[0-4](?:\.\d+)?b\b/i.test(m.id)));

/** The model that makes agents: on this computer first, the largest one that fits in it whole; else the usual one. */
export function makerFor(models: AIModel[], usual: string): string {
  const here = models
    .filter((m) => m.isLocal && m.fit?.verdict === 'fits' && m.supportsTools !== false && !/embed|rerank|whisper|tts/i.test(m.id))
    .sort((a, b) => (b.sizeBytes || 0) - (a.sizeBytes || 0));
  return here[0]?.fullId || usual;
}

export type Cost = 'local' | 'free' | 'paid' | 'unknown';
/** What it costs to use: on this computer, free online, paid online, or a price nobody gives. Never guessed. */
export function costOf(m: AIModel): Cost {
  if (m.isLocal) return 'local';
  if (m.priceIn === null || m.priceOut === null) return 'unknown';
  return m.priceIn === 0 && m.priceOut === 0 && !m.priceRequest ? 'free' : 'paid';
}
/** One figure to put prices in order: what an ordinary answer costs, three words read for one written. */
export const priceRank = (m: AIModel) => (m.isLocal ? 0 : m.priceIn === null ? Infinity : m.priceIn * 3 + (m.priceOut || 0) + (m.priceRequest || 0) * 1e6);

export interface ModelFilter {
  query: string;
  where: 'any' | 'local' | 'cloud';
  cost: 'any' | 'free' | 'paid';
  sort: 'fit' | 'price' | 'context';
}
/** The models left by the filters, in the order asked for. Local ones are free too: nothing leaves the computer. */
export function pickModels(models: AIModel[], f: ModelFilter): AIModel[] {
  const words = f.query.trim().toLowerCase().split(/\s+/).filter(Boolean);
  const said = (m: AIModel) => `${m.name} ${m.id} ${m.providerName} ${whereLabel(m.isLocal)}`.toLowerCase();
  const kept = models.filter((m) => {
    const cost = costOf(m);
    return (
      (f.where === 'any' || m.isLocal === (f.where === 'local')) &&
      (f.cost === 'any' || (f.cost === 'free' ? cost === 'free' || cost === 'local' : cost === 'paid')) &&
      words.every((w) => said(m).includes(w))
    );
  });
  const near = (m: AIModel) => {
    const name = m.name.toLowerCase();
    return (words[0] && name.startsWith(words[0]) ? 0 : words[0] && name.includes(words[0]) ? 1 : 2) * 10 + (m.fit?.verdict === 'too-big' ? 1 : 0);
  };
  return kept
    .map((m, i) => ({ m, i }))
    .sort((a, b) =>
      f.sort === 'price' ? priceRank(a.m) - priceRank(b.m) || a.i - b.i : f.sort === 'context' ? (b.m.context || 0) - (a.m.context || 0) || a.i - b.i : near(a.m) - near(b.m) || a.i - b.i
    )
    .map((x) => x.m);
}

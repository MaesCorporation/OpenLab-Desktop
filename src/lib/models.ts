// How models are named, ordered and grouped, the same way in every picker.
import type { AIModel, ProviderStatus } from '../types';
import { tx } from '../i18n';

/** Local servers, in the order they are shown. The others follow by name. */
const ORDER = ['openlab', 'ollama', 'llamacpp', 'lmstudio', 'vllm', 'custom'];
const rank = (id: string) => (ORDER.includes(id) ? ORDER.indexOf(id) : ORDER.length);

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
  return { name: /\.gguf$/i.test(name) ? name.split(/[\\/]/).pop()! : name, provider: providerLabel(p?.name || id, id), isLocal: p ? p.kind === 'local' : id !== 'custom' && ORDER.includes(id), why: p ? providerState(p) : tx('fournisseur désactivé', 'provider turned off') };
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

export interface ModelGroup {
  id: string;
  name: string;
  isLocal: boolean;
  items: AIModel[];
  status: ProviderStatus | null;
}

/** Running on this computer, but not turned on in OpenLab: worth a line, with its button. */
export const isDetected = (p?: ProviderStatus | null) => p?.status === 'disabled' && Boolean(p.detected);

/** Local first, by server, then online. What offers nothing now is left out. */
export function groupModels(models: AIModel[], providers: ProviderStatus[], query = ''): ModelGroup[] {
  const q = query.trim().toLowerCase();
  const map = new Map<string, ModelGroup>();
  for (const p of providers) if (isDetected(p) && (!q || providerLabel(p.name, p.id).toLowerCase().includes(q))) map.set(p.id, { id: p.id, name: p.name, isLocal: true, items: [], status: p });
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

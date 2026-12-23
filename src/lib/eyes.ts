import type { AIModel, LocalModelsState } from '../types';

/** The model proposed to describe pictures for one that does not see. Same choice in server/media/look.mjs. */
export function lightest<T extends Pick<AIModel, 'sizeBytes'>>(list: T[]): T | undefined {
  const size = (m: T) => m.sizeBytes || 0;
  const sized = list.filter((m) => size(m) > 0).sort((a, b) => size(a) - size(b));
  return sized.find((m) => size(m) >= 3e9) || sized[sized.length - 1] || list[0];
}

/** The closest model that sees and can be used now (not one whose key is missing): same provider, else on this computer, else online. */
export function whoSees(models: AIModel[], chosen: string): AIModel | undefined {
  const seers = models.filter((m) => m.supportsVision === true && (m.isLocal || m.hasKey !== false));
  const from = (id: string) => id.split(':')[0];
  const near = [seers.filter((m) => from(m.fullId) === from(chosen)), seers.filter((m) => m.isLocal), seers].find((l) => l.length);
  return near && lightest(near);
}

/**
 * What to install for the pictures to be seen: the sight of the model already chosen, else that of a model
 * already here, else the light one of the catalogue that fits this computer. `own`: it is the model chosen.
 */
export function sightToInstall(state: LocalModelsState, chosen: string): { name: string; bytes: number; own: boolean; added: boolean } | undefined {
  const lacking = state.installed.filter((m) => m.sight > 0);
  const own = lacking.find((m) => `openlab:${m.id}` === chosen);
  if (own) return { name: own.name, bytes: own.sight, own: true, added: true };
  const here = lightest(lacking.map((m) => ({ ...m, sizeBytes: m.size })));
  if (here) return { name: here.name, bytes: here.sight, own: false, added: true };
  const fits = state.supported ? state.catalog.filter((m) => m.vision && !m.installed && m.fit?.verdict !== 'too-big' && m.size + 1e9 < state.freeBytes) : [];
  const light = lightest(fits.map((m) => ({ ...m, sizeBytes: m.size })));
  return light && { name: light.name, bytes: light.size, own: false, added: false };
}

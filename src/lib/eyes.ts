import type { AIModel } from '../types';

/** The model proposed to describe pictures for one that does not see. Same choice in server/media/look.mjs. */
export function lightest<T extends Pick<AIModel, 'sizeBytes'>>(list: T[]): T | undefined {
  const size = (m: T) => m.sizeBytes || 0;
  const sized = list.filter((m) => size(m) > 0).sort((a, b) => size(a) - size(b));
  return sized.find((m) => size(m) >= 3e9) || sized[sized.length - 1] || list[0];
}

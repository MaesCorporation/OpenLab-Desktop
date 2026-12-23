// Which moments of a video a model is shown: spread along it, plus the ones where the picture changes, minus those
// that look the same. Nothing is asked of the user.

/** Kept for one video. The server takes no more (server/ai/attachments.mjs). */
export const MAX_FRAMES = 24;
/** Looked at in small before choosing. */
const MAX_LOOKS = 160;
/** Size of the small pictures: enough for a line of text that appears to be seen. */
export const LOOK_WIDTH = 64;
export const LOOK_HEIGHT = 36;
/** Difference of two small pictures where they differ most, out of 255: below, they are the same; above, something appeared or the scene changed. */
const SAME = 14;
const CUT = 40;

export interface Look {
  time: number;
  /** The picture in small, in shades of grey. */
  gray: Uint8Array;
}

/** The moments to look at in small: about two a second, fewer in a long video. */
export function looksAt(duration: number): number[] {
  const n = Math.min(MAX_LOOKS, Math.max(8, Math.ceil(duration * 2)));
  return Array.from({ length: n }, (_, i) => ((i + 0.5) * duration) / n);
}

/** Mean of the twentieth of the points that changed most: a word that appears counts as much as a new scene, the grain of the film does not. */
export function difference(a: Uint8Array, b: Uint8Array) {
  const by = new Uint32Array(256);
  for (let i = 0; i < a.length; i++) by[Math.abs(a[i] - b[i])]++;
  const most = Math.ceil(a.length / 20);
  let [left, sum] = [most, 0];
  for (let d = 255; d > 0 && left > 0; d--) {
    const n = Math.min(left, by[d]);
    sum += n * d;
    left -= n;
  }
  return sum / most;
}

/** @returns the times to keep, in order */
export function chooseMoments(looks: Look[], duration: number, max = MAX_FRAMES): number[] {
  if (!looks.length) return [];
  // The base: one a second at first, then fewer; a long video has more to say than a short one.
  const base = Math.min(max, 16, Math.max(2, duration <= 12 ? Math.ceil(duration) : 12 + Math.floor(duration / 60)));
  const nearest = (t: number) => looks.reduce((best, l, i) => (Math.abs(l.time - t) < Math.abs(looks[best].time - t) ? i : best), 0);
  const spread = new Set(Array.from({ length: base }, (_, i) => nearest(((i + 0.5) * duration) / base)));
  // A scene begins where the picture changes much more than it did just before.
  const steps = looks.map((l, i) => (i ? difference(l.gray, looks[i - 1].gray) : 0));
  const usual = [...steps].sort((a, b) => a - b)[Math.floor(steps.length / 2)];
  const cuts = steps
    .map((d, i) => ({ d, i }))
    .filter(({ d }) => d > CUT && d > usual * 3)
    .sort((a, b) => b.d - a.d)
    .slice(0, max);
  const kept: number[] = [];
  const wanted = [...cuts.map((c) => c.i), ...spread];
  for (const i of wanted) {
    if (kept.length >= max) break;
    // Compared with what comes just before and just after it only: a scene that comes back is worth showing again.
    const around = [Math.max(-1, ...kept.filter((k) => k <= i)), Math.min(looks.length, ...kept.filter((k) => k >= i))];
    if (around.some((k) => looks[k] && difference(looks[k].gray, looks[i].gray) < SAME)) continue;
    kept.push(i);
  }
  // A still video has one picture: its end is shown too, so that "nothing moved" can be seen.
  if (kept.length < 2) return [...new Set([looks[0].time, looks.at(-1)!.time])];
  return kept
    .sort((a, b) => a - b)
    .slice(0, max)
    .map((i) => looks[i].time);
}

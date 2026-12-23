// Does a model fit in this computer, and how fast will it answer? Memory is computed (the file, the conversation
// it keeps in mind, room to work, a margin); speed is an estimate in words, never a number.
const GB = 1024 ** 3;
/** Buffers of the engine while it computes. */
const WORK = 0.6 * GB;

/** Its file, and the second one that lets it see pictures. */
export const weightOf = (m) => m.size + (m.projector?.size || 0);

/** Memory a model needs to run with a conversation of `context` tokens. Without its layout, a tenth more is counted. */
export const needOf = (m, context) => m.size + (m.kv ? m.kv.perToken * context + (m.kv.fixed || 0) : m.size * 0.1 + 0.5 * GB) + WORK;

/** Memory OpenLab may count on. What the system and the other applications need is left out. */
export function memoryOf(hw) {
  const ram = Math.max(0, hw.ramTotal - Math.max(4 * GB, hw.ramTotal * 0.35));
  if (hw.gpu.kind === 'dedicated') return { fast: hw.gpu.vram - Math.max(GB, hw.gpu.vram * 0.1), slow: ram };
  // Shared by the screen, the system and the model: macOS itself keeps a third or a quarter of it.
  if (hw.gpu.kind === 'unified') return { fast: hw.ramTotal * 0.6, slow: hw.ramTotal * 0.1 };
  return { fast: 0, slow: ram };
}

/**
 * @returns {{verdict:'fits'|'partial'|'too-big', speed:'fast'|'ok'|'slow'|'', need:number}}
 *   'partial': part of it runs in the ordinary memory, next to the graphics card.
 */
export function fitOf(m, hw, context) {
  const need = needOf(m, context);
  const { fast, slow } = memoryOf(hw);
  if (need <= fast) return { verdict: 'fits', speed: 'fast', need };
  if (need > fast + slow) return { verdict: 'too-big', speed: '', need };
  // What is read again for each word, from the slow memory. A model of experts reads a part of itself only.
  const read = m.size * (m.moe ? 0.3 : 1) * (1 - Math.max(0, fast) / need);
  const speed = read <= 1.5 * GB ? (fast > 0 ? 'ok' : 'fast') : read <= 3.5 * GB ? 'ok' : 'slow';
  return { verdict: fast > 0 ? 'partial' : 'fits', speed, need };
}

/**
 * Where the sight of a model goes: on the card with it, in the ordinary memory when the card is full, nowhere when
 * there is no room left for it. The model itself is chosen without counting it: it answers as well without its sight.
 * @returns {'card'|'memory'|'none'}
 */
export function sightOf(m, hw, context) {
  if (!m.projector) return 'none';
  if (!hw) return 'card';
  const { verdict } = fitOf({ ...m, size: weightOf(m) }, hw, context);
  if (verdict === 'too-big') return fitOf(m, hw, context).verdict === 'too-big' ? 'memory' : 'none';
  return verdict === 'fits' ? 'card' : 'memory';
}

/**
 * The three proposals, from a catalogue sorted from the smallest to the largest. `powerful` is null when nothing
 * bigger really fits: it is then not proposed.
 */
export function pickModels(catalog, hw, context, freeBytes = Infinity) {
  const all = catalog.map((m) => ({ m, ...fitOf(m, hw, context) })).filter((x) => x.verdict !== 'too-big' && weightOf(x.m) + GB <= freeBytes);
  const easy = all.filter((x) => x.verdict === 'fits' && x.speed !== 'slow');
  const recommended = easy.at(-1) || all[0] || null;
  if (!recommended) return { recommended: null, light: null, powerful: null };
  const lighter = all.filter((x) => x.m.size <= recommended.m.size / 2 && x.speed !== 'slow');
  const stronger = all.filter((x) => x.m.size > recommended.m.size);
  return { recommended: recommended.m, light: lighter.at(-1)?.m || null, powerful: stronger[0]?.m || null };
}

// Discreet notification sounds, synthesised with Web Audio (no audio files, works
// offline). Played only when Settings → Notifications → "Effets sonores" is on.

export type SoundKind = 'done' | 'attention' | 'error';

let ctx: AudioContext | null = null;
let lastAt = 0;

const NOTES: Record<SoundKind, [number, number][]> = {
  // [frequency Hz, start offset s]
  done: [
    [660, 0],
    [880, 0.09],
  ],
  attention: [
    [880, 0],
    [880, 0.16],
  ],
  error: [
    [440, 0],
    [330, 0.12],
  ],
};

export function playSound(kind: SoundKind, volume = 0.08) {
  const now = Date.now();
  if (now - lastAt < 400) return; // never a burst of sounds
  lastAt = now;
  try {
    const AC = window.AudioContext || (window as any).webkitAudioContext;
    if (!AC) return;
    ctx = ctx || new AC();
    if (ctx.state === 'suspended') void ctx.resume();
    const t0 = ctx.currentTime + 0.01;
    for (const [freq, at] of NOTES[kind]) {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.value = freq;
      gain.gain.setValueAtTime(0, t0 + at);
      gain.gain.linearRampToValueAtTime(volume, t0 + at + 0.015);
      gain.gain.exponentialRampToValueAtTime(0.0001, t0 + at + 0.22);
      osc.connect(gain).connect(ctx.destination);
      osc.start(t0 + at);
      osc.stop(t0 + at + 0.25);
    }
  } catch {
    // audio unavailable: stay silent
  }
}

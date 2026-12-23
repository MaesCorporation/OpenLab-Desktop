// The sound of a file or of the microphone, as the speech model of this computer reads it: 16 kHz, one channel.
import { api } from '../services/api';

const RATE = 16000;
/** A piece of speech for the model: long enough to be understood, short enough to say when it was said. */
const PIECE = 25;
/** Beyond, decoding would take too much memory. */
export const MAX_SOUND_BYTES = 300 * 1024 * 1024;
export const MAX_SOUND_SECONDS = 2 * 3600;

/** @throws when there is no sound the browser can read. */
export async function soundOf(encoded: ArrayBuffer): Promise<{ samples: Float32Array; seconds: number }> {
  // Decoding in a 16 kHz context also resamples.
  const audio = await new OfflineAudioContext(1, 1, RATE).decodeAudioData(encoded);
  const samples = new Float32Array(audio.length);
  for (let c = 0; c < audio.numberOfChannels; c++) {
    const channel = audio.getChannelData(c);
    for (let i = 0; i < samples.length; i++) samples[i] += channel[i] / audio.numberOfChannels;
  }
  return { samples, seconds: audio.duration };
}

/** WAV in base64; '' for silence, in which speech models invent words. */
export function wavOf(samples: Float32Array): string {
  const view = new DataView(new ArrayBuffer(44 + samples.length * 2));
  const text = (at: number, s: string) => [...s].forEach((c, i) => view.setUint8(at + i, c.charCodeAt(0)));
  text(0, 'RIFF');
  view.setUint32(4, 36 + samples.length * 2, true);
  text(8, 'WAVEfmt ');
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true); // PCM
  view.setUint16(22, 1, true); // mono
  view.setUint32(24, RATE, true);
  view.setUint32(28, RATE * 2, true);
  view.setUint16(32, 2, true);
  view.setUint16(34, 16, true);
  text(36, 'data');
  view.setUint32(40, samples.length * 2, true);
  let peak = 0;
  for (let i = 0; i < samples.length; i++) {
    const v = Math.max(-1, Math.min(1, samples[i]));
    peak = Math.max(peak, Math.abs(v));
    view.setInt16(44 + i * 2, v * 0x7fff, true);
  }
  if (peak < 0.01) return '';
  const bytes = new Uint8Array(view.buffer);
  let binary = '';
  for (let i = 0; i < bytes.length; i += 0x8000) binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(binary);
}

/** Where to cut: at the quietest moment of the last seconds of a piece, not in the middle of a word. */
export function cutsOf(samples: Float32Array, rate = RATE, piece = PIECE): number[] {
  const out = [0];
  const window = Math.round(rate * 0.2);
  while (samples.length - out.at(-1)! > piece * rate) {
    const end = out.at(-1)! + piece * rate;
    let best = end;
    let low = Infinity;
    for (let at = end - 6 * rate; at + window <= end; at += window) {
      let sum = 0;
      for (let i = at; i < at + window; i++) sum += Math.abs(samples[i]);
      if (sum < low) {
        low = sum;
        best = at + Math.floor(window / 2);
      }
    }
    out.push(best);
  }
  return out;
}

/**
 * What is said in a sound or a video, by the speech model of this computer: nothing leaves it.
 * @returns the words with the second they start at; empty when nobody speaks
 */
export async function transcribeSound(file: Blob, onPart?: (done: number) => void, signal?: AbortSignal): Promise<{ time: number; text: string }[]> {
  const { samples, seconds } = await soundOf(await file.arrayBuffer());
  const cuts = cutsOf(samples.subarray(0, Math.min(seconds, MAX_SOUND_SECONDS) * RATE));
  const out: { time: number; text: string }[] = [];
  for (const [i, from] of cuts.entries()) {
    signal?.throwIfAborted();
    const wav = wavOf(samples.subarray(from, cuts[i + 1] ?? samples.length));
    const text = wav ? (await api.transcribe(wav, signal)).text.trim() : '';
    if (text) out.push({ time: from / RATE, text });
    onPart?.((i + 1) / cuts.length);
  }
  return out;
}
export const clock = (s: number) =>
  `${s >= 3600 ? `${Math.floor(s / 3600)}:` : ''}${String(Math.floor((s % 3600) / 60)).padStart(s >= 3600 ? 2 : 1, '0')}:${String(Math.floor(s % 60)).padStart(2, '0')}`;

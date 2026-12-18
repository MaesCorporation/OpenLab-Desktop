// Voice messages of the phones (Opus in an Ogg file) as what the local speech model reads: 16 kHz mono WAV.
// Everything stays in memory, on this computer.
import { tr } from '../i18n.mjs';

const RATE = 16000;
const MAX_SECONDS = 15 * 60;
const bad = (message) => Object.assign(new Error(message), { status: 422 });

/** The packets of the first stream of an Ogg file. */
export function oggPackets(buf) {
  const packets = [];
  let serial = null;
  let open = [];
  for (let p = 0; p + 27 <= buf.length; ) {
    if (buf.toString('latin1', p, p + 4) !== 'OggS') {
      // Damaged: go on with the next page.
      const next = buf.indexOf('OggS', p + 1, 'latin1');
      if (next < 0) break;
      p = next;
      open = [];
      continue;
    }
    const count = buf[p + 26];
    const lengths = buf.subarray(p + 27, p + 27 + count);
    let at = p + 27 + count;
    const own = buf.readUInt32LE(p + 14);
    serial ??= own;
    // A page that does not continue a packet forgets the piece that was waiting.
    if (!(buf[p + 5] & 1)) open = [];
    for (const n of lengths) {
      if (at + n > buf.length) return packets;
      if (own === serial) {
        open.push(buf.subarray(at, at + n));
        if (n < 255) {
          packets.push(Buffer.concat(open));
          open = [];
        }
      }
      at += n;
    }
    p = at;
  }
  return packets;
}

export function wavOf(samples) {
  const out = Buffer.alloc(44 + samples.length * 2);
  out.write('RIFF', 0, 'latin1');
  out.writeUInt32LE(36 + samples.length * 2, 4);
  out.write('WAVEfmt ', 8, 'latin1');
  out.writeUInt32LE(16, 16);
  out.writeUInt16LE(1, 20); // PCM
  out.writeUInt16LE(1, 22); // mono
  out.writeUInt32LE(RATE, 24);
  out.writeUInt32LE(RATE * 2, 28);
  out.writeUInt16LE(2, 32);
  out.writeUInt16LE(16, 34);
  out.write('data', 36, 'latin1');
  out.writeUInt32LE(samples.length * 2, 40);
  for (let i = 0; i < samples.length; i++) out.writeInt16LE(Math.round(Math.max(-1, Math.min(1, samples[i])) * 0x7fff), 44 + i * 2);
  return out;
}

/** @param {Buffer} buf @returns {Promise<{wav:Buffer, seconds:number}>} */
export async function oggToWav(buf) {
  const [head, , ...frames] = oggPackets(buf);
  if (head?.toString('latin1', 0, 8) !== 'OpusHead' || !frames.length) throw bad(tr('message vocal illisible', 'voice message cannot be read'));
  const channels = head[9] === 2 ? 2 : 1;
  const { OpusDecoder } = await import('opus-decoder');
  const decoder = new OpusDecoder({ sampleRate: RATE, channels, streamCount: 1, coupledStreamCount: channels - 1, channelMappingTable: channels === 2 ? [0, 1] : [0] });
  await decoder.ready;
  try {
    const parts = [];
    let length = 0;
    for (let i = 0; i < frames.length; i += 200) {
      const { channelData, samplesDecoded } = decoder.decodeFrames(frames.slice(i, i + 200));
      if (!samplesDecoded) continue;
      const mono = new Float32Array(samplesDecoded);
      for (const c of channelData) for (let s = 0; s < samplesDecoded; s++) mono[s] += c[s] / channelData.length;
      parts.push(mono);
      length += samplesDecoded;
      if (length > MAX_SECONDS * RATE) throw bad(tr('message vocal trop long (15 minutes au maximum)', 'voice message too long (15 minutes at most)'));
      await new Promise((r) => setImmediate(r));
    }
    const all = new Float32Array(length);
    let at = 0;
    for (const p of parts) {
      all.set(p, at);
      at += p.length;
    }
    // What the encoder adds before the first sound.
    const samples = all.subarray(Math.min(length, Math.round((head.readUInt16LE(10) * RATE) / 48000)));
    let peak = 0;
    for (const s of samples) peak = Math.max(peak, Math.abs(s));
    const seconds = samples.length / RATE;
    // Speech models invent words when given silence.
    if (peak < 0.01 || seconds < 0.3) throw bad(tr('je n’ai rien entendu', 'I heard nothing'));
    return { wav: wavOf(samples), seconds };
  } finally {
    decoder.free();
  }
}

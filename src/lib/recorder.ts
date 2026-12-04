// Microphone recording, returned as 16 kHz mono WAV (what the speech model reads).
const RATE = 16000;

export interface Recording {
  /** Stops and returns the WAV in base64, or '' when nothing was heard. */
  stop: () => Promise<string>;
  cancel: () => void;
}

export async function startRecording(): Promise<Recording> {
  const stream = await navigator.mediaDevices.getUserMedia({ audio: { channelCount: 1, noiseSuppression: true, echoCancellation: true } });
  const recorder = new MediaRecorder(stream);
  const chunks: Blob[] = [];
  recorder.ondataavailable = (e) => chunks.push(e.data);
  const stopped = new Promise<void>((resolve) => {
    recorder.onstop = () => {
      stream.getTracks().forEach((t) => t.stop());
      resolve();
    };
  });
  recorder.start();
  const end = async () => {
    if (recorder.state !== 'inactive') recorder.stop();
    await stopped;
  };
  return {
    cancel: () => void end(),
    stop: async () => {
      await end();
      return toWav(await new Blob(chunks).arrayBuffer());
    },
  };
}

async function toWav(encoded: ArrayBuffer): Promise<string> {
  if (!encoded.byteLength) return '';
  // Decoding in a 16 kHz context also resamples.
  const audio = await new OfflineAudioContext(1, 1, RATE).decodeAudioData(encoded);
  const channels = Array.from({ length: audio.numberOfChannels }, (_, i) => audio.getChannelData(i));
  const view = new DataView(new ArrayBuffer(44 + audio.length * 2));
  const text = (at: number, s: string) => [...s].forEach((c, i) => view.setUint8(at + i, c.charCodeAt(0)));
  text(0, 'RIFF');
  view.setUint32(4, 36 + audio.length * 2, true);
  text(8, 'WAVEfmt ');
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true); // PCM
  view.setUint16(22, 1, true); // mono
  view.setUint32(24, RATE, true);
  view.setUint32(28, RATE * 2, true);
  view.setUint16(32, 2, true);
  view.setUint16(34, 16, true);
  text(36, 'data');
  view.setUint32(40, audio.length * 2, true);
  let peak = 0;
  for (let i = 0; i < audio.length; i++) {
    let v = 0;
    for (const c of channels) v += c[i] / channels.length;
    v = Math.max(-1, Math.min(1, v));
    peak = Math.max(peak, Math.abs(v));
    view.setInt16(44 + i * 2, v * 0x7fff, true);
  }
  // Speech models invent words when given silence.
  if (peak < 0.01 || audio.duration < 0.3) return '';
  const bytes = new Uint8Array(view.buffer);
  let binary = '';
  for (let i = 0; i < bytes.length; i += 0x8000) binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(binary);
}

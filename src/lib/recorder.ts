// Microphone recording, returned as 16 kHz mono WAV (what the speech model reads).
const RATE = 16000;

export interface Recording {
  /** Stops and returns the WAV in base64, or '' when nothing was heard. */
  stop: () => Promise<string>;
  cancel: () => void;
}

const open = () => navigator.mediaDevices.getUserMedia({ audio: { channelCount: 1, noiseSuppression: true, echoCancellation: true } });

/** Someone speaks, then is silent for this long: the question is over. */
const PAUSE_MS = 1200;
/** Below this, it is the room. */
const LOUD = 0.015;

/**
 * Hands free: waits for a voice, and gives the recording once it stops. One question for one call.
 * @param onQuestion the WAV in base64
 */
export async function listen(onQuestion: (wav: string) => void): Promise<Recording> {
  const stream = await open();
  const context = new AudioContext();
  const meter = context.createAnalyser();
  context.createMediaStreamSource(stream).connect(meter);
  const samples = new Float32Array(meter.fftSize);
  let current = record(stream.clone());
  let began = performance.now();
  let spokeAt = 0;
  let loud = 0;
  const close = () => {
    clearInterval(timer);
    stream.getTracks().forEach((t) => t.stop());
    void context.close();
  };
  const timer = window.setInterval(async () => {
    meter.getFloatTimeDomainData(samples);
    const level = Math.sqrt(samples.reduce((a, v) => a + v * v, 0) / samples.length);
    const now = performance.now();
    loud = level > LOUD ? loud + 1 : 0;
    if (loud >= 3) spokeAt = now;
    if (spokeAt && now - spokeAt > PAUSE_MS) {
      close();
      onQuestion(await current.stop());
    } else if (!spokeAt && now - began > 8000) {
      // Nobody spoke: what the microphone heard until now is dropped.
      current.cancel();
      current = record(stream.clone());
      began = now;
    }
  }, 50);
  return {
    cancel: () => {
      close();
      current.cancel();
    },
    stop: () => {
      close();
      return current.stop();
    },
  };
}

export const startRecording = async (): Promise<Recording> => record(await open());

function record(stream: MediaStream): Recording {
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

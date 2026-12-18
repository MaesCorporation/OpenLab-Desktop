// Talking with a model: the microphone, the local transcription, then the answer read aloud as it arrives.
// Lives outside the screens, so that going from the welcome page to a chat does not cut it.
import { useSyncExternalStore } from 'react';
import { api } from '../services/api';
import { tx } from '../i18n';
import { listen, startRecording, type Recording } from './recorder';
import { readAlong, stopSpeaking, type Reader } from './speech';

export type Phase = 'idle' | 'listening' | 'transcribing' | 'thinking' | 'speaking';

export interface VoiceState {
  on: boolean;
  phase: Phase;
  /** The microphone stays open between two questions. Never chosen for the user. */
  handsFree: boolean;
  heard: string;
  error: string;
  /** Milliseconds since the user stopped talking. */
  times: { transcribed?: number; firstWord?: number; done?: number };
}

const start: VoiceState = { on: false, phase: 'idle', handsFree: false, heard: '', error: '', times: {} };
let state = start;
const listeners = new Set<() => void>();
const set = (patch: Partial<VoiceState>) => {
  state = { ...state, ...patch };
  listeners.forEach((l) => l());
};
export const useVoiceChat = () =>
  useSyncExternalStore(
    (l) => (listeners.add(l), () => listeners.delete(l)),
    () => state
  );
export const voiceOn = () => state.on;

/** Set by the app: sends what was heard, and stops an answer. */
let wire = { send: (_text: string) => {}, stop: () => {} };
export const wireVoice = (w: typeof wire) => {
  wire = w;
};

let recording: Recording | null = null;
let reader: Reader | null = null;
let saidAt = 0;
/** Changes at each question, at each stop: what comes late for an older one is dropped. */
let turn = 0;

const why = (e: any) =>
  e?.name === 'NotAllowedError'
    ? tx('Accès au micro refusé. Autorisez-le dans les réglages du système.', 'Microphone access denied. Allow it in your system settings.')
    : e?.name === 'NotFoundError'
      ? tx('Aucun micro détecté.', 'No microphone found.')
      : e?.message || String(e);

/** Silence: the voice, the answer under way, and the microphone. */
function hush() {
  turn++;
  reader?.stop();
  reader = null;
  stopSpeaking();
  if (state.phase === 'thinking' || state.phase === 'speaking') wire.stop();
  recording?.cancel();
  recording = null;
}

async function ask(wav: string, mine: number) {
  if (mine !== turn) return;
  if (!wav) {
    set({ phase: 'idle', error: state.handsFree ? '' : tx('Je n’ai rien entendu. Vérifiez le micro.', 'I heard nothing. Check the microphone.') });
    return again(mine);
  }
  saidAt = performance.now();
  set({ phase: 'transcribing', times: {}, error: '' });
  try {
    const { text } = await api.transcribe(wav);
    if (mine !== turn) return;
    if (!text.trim()) {
      set({ phase: 'idle', error: tx('Je n’ai pas compris. Répétez, un peu plus près du micro.', 'I did not understand. Say it again, a little closer to the microphone.') });
      return again(mine);
    }
    set({ phase: 'thinking', heard: text, times: { transcribed: performance.now() - saidAt } });
    reader = readAlong({
      onStart: () => mine === turn && set({ phase: 'speaking', times: { ...state.times, firstWord: performance.now() - saidAt } }),
      onEnd: () => {
        if (mine !== turn) return;
        reader = null;
        set({ phase: 'idle' });
        again(mine);
      },
      onError: (e) => mine === turn && set({ error: why(e) }),
    });
    wire.send(text);
  } catch (e) {
    if (mine === turn) set({ phase: 'idle', error: why(e) });
  }
}

/** Hands free: the next question can come. */
function again(mine: number) {
  if (state.on && state.handsFree && mine === turn && state.phase === 'idle') void talk();
}

/** The button: starts listening, ends the question, or cuts the answer to ask another one. */
export async function talk() {
  if (state.phase === 'listening') {
    const r = recording;
    recording = null;
    const mine = turn;
    if (r) await ask(await r.stop(), mine);
    // Tapped again while the microphone was still opening: nothing was said yet, so it closes.
    else {
      turn++;
      set({ phase: 'idle' });
    }
    return;
  }
  if (state.phase === 'transcribing') return;
  hush();
  const mine = turn;
  set({ phase: 'listening', error: '' });
  try {
    if (!(await api.transcribeReady()).ready) throw new Error(tx('Installez d’abord la dictée : Paramètres › Modèles locaux.', 'Install dictation first: Settings › Local models.'));
    if (!navigator.mediaDevices) throw new Error(tx('Le micro demande une connexion sécurisée (HTTPS).', 'The microphone needs a secure connection (HTTPS).'));
    const r = state.handsFree ? await listen((wav) => ((recording = null), void ask(wav, mine))) : await startRecording();
    if (mine !== turn) return r.cancel();
    recording = r;
  } catch (e) {
    if (mine === turn) set({ phase: 'idle', error: why(e) });
  }
}

/** Escape, or the button while it speaks: silence, and nothing else starts. */
export function interrupt() {
  hush();
  set({ phase: 'idle' });
}

export function openVoice() {
  set({ ...start, on: true });
}
export function closeVoice() {
  hush();
  set(start);
}
export function setHandsFree(handsFree: boolean) {
  if (state.phase === 'listening') hush();
  set({ handsFree, phase: state.phase === 'listening' ? 'idle' : state.phase });
}

// --- What the app tells --------------------------------------------------------------------------------

/** The answer so far. */
export const voiceDelta = (text: string) => reader?.feed(text);
export function voiceDone(text: string) {
  if (!state.on || !reader) return;
  set({ times: { ...state.times, done: performance.now() - saidAt } });
  reader.end(text);
}
export function voiceFailed(message: string) {
  if (!state.on || !reader) return;
  hush();
  set({ phase: 'idle', error: message });
}

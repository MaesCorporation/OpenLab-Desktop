// Reads answers aloud with the voices installed on this device (never an online voice).
import { useSyncExternalStore } from 'react';
import { getLang, tx } from '../i18n';

let state = { speakingId: '', autoRead: false };
const listeners = new Set<() => void>();
const set = (patch: Partial<typeof state>) => {
  state = { ...state, ...patch };
  listeners.forEach((l) => l());
};
const subscribe = (l: () => void) => {
  listeners.add(l);
  return () => listeners.delete(l);
};
export const useSpeech = () => useSyncExternalStore(subscribe, () => state);
export const isAutoRead = () => state.autoRead;

export function setAutoRead(autoRead: boolean) {
  set({ autoRead });
  if (!autoRead) stopSpeaking();
}

let run = 0;
export function stopSpeaking() {
  run++;
  window.speechSynthesis?.cancel();
  if (state.speakingId) set({ speakingId: '' });
}

// --- Speed and voice: they depend on the device, so they stay on it ------------------------------------
const PREFS_KEY = 'openlab_voice';
const readPrefs = () => {
  try {
    const p = JSON.parse(localStorage.getItem(PREFS_KEY) || '{}');
    return { rate: Math.min(1.8, Math.max(0.6, Number(p.rate) || 1)), voice: typeof p.voice === 'string' ? p.voice : '' };
  } catch {
    return { rate: 1, voice: '' };
  }
};
let prefs: { rate: number; voice: string } | null = null;
const getPrefs = () => (prefs ??= readPrefs());
export const useVoicePrefs = () => useSyncExternalStore(subscribe, getPrefs);
export function setVoicePrefs(patch: Partial<{ rate: number; voice: string }>) {
  prefs = { ...getPrefs(), ...patch };
  localStorage.setItem(PREFS_KEY, JSON.stringify(prefs));
  listeners.forEach((l) => l());
}

/** Markdown as a person would read it: no code, no symbols, no addresses. */
export function speakable(markdown: string): string[] {
  return markdown
    .replace(/```[\s\S]*?(```|$)/g, '\n')
    .replace(/!\[[^\]]*\]\([^)]*\)/g, '')
    .replace(/\[([^\]]+)\]\([^)]*\)/g, '$1')
    .replace(/https?:\/\/\S+/g, '')
    .replace(/^[ \t]*\|?[ \t:|-]*-{3,}[ \t:|-]*$/gm, '')
    .replace(/^[ \t]*(#{1,6}|>|[-*+])[ \t]+/gm, '')
    .replace(/[ \t]*\|[ \t]*/g, ', ')
    .replace(/\*\*|__|~~|[*`]/g, '')
    .split('\n')
    .map((l) => l.replace(/^[,\s]+|[,\s]+$/g, ''))
    .filter(Boolean);
}

function languageOf(text: string) {
  const count = (re: RegExp) => (text.match(re) || []).length;
  const fr = count(/\b(le|la|les|des|est|et|une|vous|que)\b/gi);
  const en = count(/\b(the|and|is|of|to|you|that|with)\b/gi);
  return fr === en ? getLang() : fr > en ? 'fr' : 'en';
}

export async function localVoices() {
  // The list arrives a moment after the first request.
  for (let i = 0; i < 20; i++) {
    const voices = window.speechSynthesis?.getVoices().filter((v) => v.localService) || [];
    if (voices.length) return voices;
    await new Promise((r) => setTimeout(r, 100));
  }
  throw new Error(tx('Aucune voix n’est installée sur cet appareil.', 'No voice is installed on this device.'));
}

/** The one the user chose, when it speaks this language; else the one of the system. */
function voiceFor(voices: SpeechSynthesisVoice[], lang: string) {
  const matching = voices.filter((v) => v.lang.toLowerCase().startsWith(lang));
  return matching.find((v) => v.voiceURI === getPrefs().voice) || matching.find((v) => v.default) || matching[0] || voices[0];
}
function utter(line: string, voice: SpeechSynthesisVoice) {
  const u = new SpeechSynthesisUtterance(line);
  u.voice = voice;
  u.lang = voice.lang;
  u.rate = getPrefs().rate;
  return u;
}

/** How much of an answer that still arrives can be read now: whole sentences, never the inside of a code block. */
export function readyUntil(text: string, from: number): number {
  let end = from;
  for (const m of text.slice(from).matchAll(/[.!?…:;]["»”)]*(?=\s)|\n/g)) end = from + m.index + m[0].length;
  const fences = [...text.slice(0, end).matchAll(/```/g)];
  if (fences.length % 2) end = Math.max(from, fences.at(-1)!.index);
  return end;
}

export interface Reader {
  /** The answer so far, from its beginning. */
  feed: (text: string) => void;
  /** The whole answer: nothing else comes. */
  end: (text: string) => void;
  stop: () => void;
}

/** Reads an answer aloud while it arrives, sentence after sentence. */
export function readAlong({ onStart, onEnd, onError }: { onStart: () => void; onEnd: () => void; onError: (e: unknown) => void }): Reader {
  stopSpeaking();
  const mine = run;
  let read = 0;
  let waiting = 0;
  let closed = false;
  let started = false;
  let finished = false;
  const voices = localVoices();
  // The order of the sentences is the order of this chain.
  let chain: Promise<unknown> = Promise.resolve();
  const finish = () => {
    if (!closed || waiting || finished || mine !== run) return;
    finished = true;
    set({ speakingId: '' });
    onEnd();
  };
  const say = (text: string) => {
    const lines = speakable(text);
    if (!lines.length) return;
    waiting += lines.length;
    chain = chain
      .then(async () => {
        const voice = voiceFor(await voices, languageOf(text));
        if (mine !== run) return;
        set({ speakingId: 'voice' });
        for (const line of lines) {
          const u = utter(line, voice);
          u.onstart = () => {
            if (started || mine !== run) return;
            started = true;
            onStart();
          };
          u.onend = u.onerror = () => {
            waiting--;
            finish();
          };
          window.speechSynthesis.speak(u);
        }
      })
      .catch((e) => {
        waiting -= lines.length;
        if (mine === run) onError(e);
        finish();
      });
  };
  return {
    feed: (text) => {
      const end = closed ? read : readyUntil(text, read);
      if (end <= read) return;
      say(text.slice(read, end));
      read = end;
    },
    end: (text) => {
      if (closed) return;
      closed = true;
      say(text.slice(read));
      finish();
    },
    stop: () => {
      closed = finished = true;
      if (mine === run) stopSpeaking();
    },
  };
}

export async function speak(id: string, markdown: string) {
  stopSpeaking();
  const mine = run;
  const lines = speakable(markdown);
  if (!lines.length) return;
  const voices = await localVoices();
  if (mine !== run) return;
  const voice = voiceFor(voices, languageOf(lines.join(' ')));
  set({ speakingId: id });
  lines.forEach((line, i) => {
    const u = utter(line, voice);
    if (i === lines.length - 1) u.onend = u.onerror = () => mine === run && set({ speakingId: '' });
    window.speechSynthesis.speak(u);
  });
}

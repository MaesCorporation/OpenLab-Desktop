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

async function localVoices() {
  // The list arrives a moment after the first request.
  for (let i = 0; i < 20; i++) {
    const voices = window.speechSynthesis?.getVoices().filter((v) => v.localService) || [];
    if (voices.length) return voices;
    await new Promise((r) => setTimeout(r, 100));
  }
  throw new Error(tx('Aucune voix n’est installée sur cet appareil.', 'No voice is installed on this device.'));
}

export async function speak(id: string, markdown: string) {
  stopSpeaking();
  const mine = run;
  const lines = speakable(markdown);
  if (!lines.length) return;
  const voices = await localVoices();
  if (mine !== run) return;
  const lang = languageOf(lines.join(' '));
  const matching = voices.filter((v) => v.lang.toLowerCase().startsWith(lang));
  const voice = matching.find((v) => v.default) || matching[0] || voices[0];
  set({ speakingId: id });
  lines.forEach((line, i) => {
    const u = new SpeechSynthesisUtterance(line);
    u.voice = voice;
    u.lang = voice.lang;
    if (i === lines.length - 1) u.onend = u.onerror = () => mine === run && set({ speakingId: '' });
    window.speechSynthesis.speak(u);
  });
}

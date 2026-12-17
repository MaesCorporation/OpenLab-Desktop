// The voice conversation, in place of the text field: one button, what it is doing, and how long it took.
import React, { useEffect, useState } from 'react';
import { Keyboard, Loader2, Mic, Square, Volume2 } from 'lucide-react';
import { tx } from '../i18n';
import { localVoices, setVoicePrefs, useVoicePrefs } from '../lib/speech';
import { closeVoice, interrupt, setHandsFree, talk, useVoiceChat } from '../lib/voiceChat';
import { btn, field } from './ui';

const seconds = (ms: number) => `${(ms / 1000).toLocaleString(tx('fr-FR', 'en-US'), { maximumFractionDigits: 1, minimumFractionDigits: 1 })} s`;

export const VoiceBar: React.FC = () => {
  const v = useVoiceChat();
  const prefs = useVoicePrefs();
  const [voices, setVoices] = useState<SpeechSynthesisVoice[]>([]);
  useEffect(() => {
    localVoices()
      .then(setVoices)
      .catch(() => {});
  }, []);

  // Space held: talk while it is down. Escape: silence, then back to the keyboard.
  useEffect(() => {
    const typing = (e: KeyboardEvent) => (e.target as HTMLElement).closest('input, select, textarea, button, a, summary, [role=dialog]');
    const down = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !e.defaultPrevented && !(e.target as HTMLElement).closest('[role=dialog]')) {
        e.preventDefault();
        if (v.phase === 'idle') closeVoice();
        else interrupt();
      } else if (e.code === 'Space' && !e.repeat && !typing(e) && v.phase !== 'listening') {
        e.preventDefault();
        void talk();
      }
    };
    const up = (e: KeyboardEvent) => {
      if (e.code === 'Space' && !typing(e) && v.phase === 'listening' && !v.handsFree) {
        e.preventDefault();
        void talk();
      }
    };
    window.addEventListener('keydown', down);
    window.addEventListener('keyup', up);
    return () => {
      window.removeEventListener('keydown', down);
      window.removeEventListener('keyup', up);
    };
  }, [v.phase, v.handsFree]);

  const say = {
    idle: tx('Cliquez, ou maintenez la barre d’espace, puis parlez.', 'Click, or hold the space bar, then speak.'),
    listening: v.handsFree ? tx('Micro ouvert. Je réponds dès que vous faites une pause.', 'Microphone open. I answer as soon as you pause.') : tx('Micro ouvert. Cliquez quand vous avez fini.', 'Microphone open. Click when you are done.'),
    transcribing: tx('Transcription sur cet ordinateur…', 'Transcribing on this computer…'),
    thinking: tx('Le modèle prépare sa réponse…', 'The model prepares its answer…'),
    speaking: tx('Réponse en cours. Cliquez pour l’interrompre et parler.', 'Answering. Click to interrupt it and speak.'),
  }[v.phase];
  const action = v.phase === 'listening' ? tx('Terminer', 'Finish') : v.phase === 'speaking' || v.phase === 'thinking' ? tx('Interrompre et parler', 'Interrupt and speak') : tx('Parler', 'Speak');
  const times = [
    v.times.transcribed !== undefined && `${tx('transcription', 'transcription')} ${seconds(v.times.transcribed)}`,
    v.times.firstWord !== undefined && `${tx('premier mot', 'first word')} ${seconds(v.times.firstWord)}`,
    v.times.done !== undefined && `${tx('réponse complète', 'whole answer')} ${seconds(v.times.done)}`,
  ].filter(Boolean);

  return (
    <div data-testid="voice-bar" data-phase={v.phase} className="rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-4 space-y-3">
      <div className="flex items-center gap-4">
        <button
          type="button"
          data-testid="voice-talk"
          onClick={() => void talk()}
          disabled={v.phase === 'transcribing'}
          aria-label={action}
          title={action}
          className={`shrink-0 w-14 h-14 rounded-full flex items-center justify-center transition-colors ${v.phase === 'listening' ? 'bg-[var(--danger)] text-[var(--bg-main)]' : 'bg-[var(--accent)] text-[var(--accent-fg)] hover:bg-[var(--accent-hover)]'}`}
        >
          {v.phase === 'listening' ? <Square className="w-5 h-5 fill-current" aria-hidden="true" /> : v.phase === 'transcribing' || v.phase === 'thinking' ? <Loader2 className="w-6 h-6 animate-spin" aria-hidden="true" /> : v.phase === 'speaking' ? <Volume2 className="w-6 h-6" aria-hidden="true" /> : <Mic className="w-6 h-6" aria-hidden="true" />}
        </button>
        <div className="flex-1 min-w-0">
          <p role="status" className="text-sm text-[var(--text-primary)]">
            {say}
          </p>
          {v.error ? (
            <p role="alert" className="text-[13px] text-[var(--danger)]">
              {v.error}
            </p>
          ) : (
            times.length > 0 && (
              <p className="text-xs text-[var(--text-secondary)]" data-testid="voice-times">
                {tx('Après votre dernier mot :', 'After your last word:')} {times.join(', ')}
              </p>
            )
          )}
        </div>
        <button type="button" onClick={closeVoice} className={btn.secondary} data-testid="voice-close">
          <Keyboard className="w-4 h-4" aria-hidden="true" /> {tx('Revenir au texte', 'Back to text')}
        </button>
      </div>
      <div className="flex flex-wrap items-center gap-x-5 gap-y-2 text-[13px] text-[var(--text-primary)]">
        <label className="flex items-center gap-2 min-h-6 cursor-pointer">
          <input type="checkbox" checked={v.handsFree} onChange={(e) => setHandsFree(e.target.checked)} className="accent-[var(--accent)]" data-testid="voice-hands-free" />
          {tx('Mains libres : le micro reste ouvert', 'Hands free: the microphone stays open')}
        </label>
        <label className="flex items-center gap-2">
          {tx('Vitesse', 'Speed')}
          <input type="range" min={0.6} max={1.8} step={0.1} value={prefs.rate} onChange={(e) => setVoicePrefs({ rate: Number(e.target.value) })} className="w-28 h-6 accent-[var(--accent)]" />
          <span className="tabular-nums text-[var(--text-secondary)]">{prefs.rate.toLocaleString(tx('fr-FR', 'en-US'), { minimumFractionDigits: 1 })}</span>
        </label>
        {voices.length > 1 && (
          <label className="flex items-center gap-2 min-w-0">
            {tx('Voix', 'Voice')}
            <select value={prefs.voice} onChange={(e) => setVoicePrefs({ voice: e.target.value })} className={`${field} !w-auto max-w-56 !py-1 !text-[13px]`}>
              <option value="">{tx('Selon la langue', 'By language')}</option>
              {voices.map((x) => (
                <option key={x.voiceURI} value={x.voiceURI}>
                  {x.name} ({x.lang})
                </option>
              ))}
            </select>
          </label>
        )}
      </div>
      <p className="text-xs text-[var(--text-secondary)]">{tx('Votre voix est transcrite sur cet ordinateur et n’est pas gardée. La réponse est lue par une voix installée ici.', 'Your voice is transcribed on this computer and not kept. The answer is read by a voice installed here.')}</p>
    </div>
  );
};

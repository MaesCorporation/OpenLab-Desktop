import { useT, tx } from '../i18n';
import { Slot } from '../extensions/registry';
import React, { useEffect, useRef, useState } from 'react';
import { ArrowUp, AudioLines, ChevronDown, Cpu, Folder, Headphones, Loader2, Mic, MicOff, Plus, ShieldCheck, Sparkles, Square, X, Zap } from 'lucide-react';
import { ModelList } from './ModelList';
import { subscriptionModels } from './Subscriptions';
import { LevelMenu } from './LevelMenu';
import { LongWorkLine } from './LongWorkLine';
import { ModeMenu, modeLabel } from './ModeMenu';
import { FolderChoice, FolderPill } from './FolderAccess';
import { appStore, useAppStore } from '../store/appStore';
import { adjustable, levelLabel } from '../lib/reasoning';
import { api, getCredentials } from '../services/api';
import { startRecording, type Recording } from '../lib/recorder';
import { setAutoRead, stopSpeaking, useSpeech } from '../lib/speech';
import { openVoice, talk, useVoiceChat, voiceOn } from '../lib/voiceChat';
import { VoiceBar } from './VoiceBar';
import { MAX_FILES, prepareFile, previewOf } from '../lib/attachments';
import { sightToInstall, whoSees } from '../lib/eyes';
import { sizeText } from '../lib/hardware';
import { FileWindow } from './files/FileWindow';
import type { Agent, AIModel, Attachment, LocalModelsState, Project, Skill } from '../types';
import { FileLogo } from './FileLogo';

interface ComposerProps {
  /** `eyes`: the model that describes the pictures to one that does not see. */
  onSend: (text: string, attachments: Attachment[], explicitSkillIds: string[], eyes?: string) => void;
  isStreaming: boolean;
  onStop?: () => void;
  models: AIModel[];
  selectedModel: string;
  onSelectModel: (fullId: string) => void;
  reasoningEffort: string;
  onChangeEffort: (level: string) => void;
  executionMode: 'Auto' | 'Demander' | 'Plan';
  onChangeExecutionMode: (m: 'Auto' | 'Demander' | 'Plan') => void;
  projects: Project[];
  selectedProjectId: string | null;
  onSelectProject: (id: string | null) => void;
  skills: Skill[];
  compact?: boolean;
  placeholder?: string;
  agent?: Agent | null;
}

export const Composer: React.FC<ComposerProps> = ({
  onSend,
  isStreaming,
  onStop,
  models,
  selectedModel,
  onSelectModel,
  reasoningEffort,
  onChangeEffort,
  executionMode,
  onChangeExecutionMode,
  projects,
  selectedProjectId,
  onSelectProject,
  skills,
  compact = false,
  placeholder,
  agent = null,
}) => {
  const t = useT();
  const [text, setText] = useState('');
  // A plugin panel that declared the "composer" permission can insert text here.
  useEffect(() => {
    const onInsert = (e: Event) => {
      const t = String((e as CustomEvent).detail || '').slice(0, 20000);
      if (t) setText((prev) => (prev ? `${prev}\n${t}` : t));
    };
    window.addEventListener('openlab:insert-text', onInsert);
    return () => window.removeEventListener('openlab:insert-text', onInsert);
  }, []);
  const [attachments, setAttachments] = useState<Attachment[]>([]);
  /** Files being prepared, and what is being done with each. */
  const [reading, setReading] = useState<{ key: string; name: string; step: string; stop: AbortController }[]>([]);
  const [fileErrors, setFileErrors] = useState<string[]>([]);
  const [viewing, setViewing] = useState<number | null>(null);
  const [selectedSkillIds, setSelectedSkillIds] = useState<string[]>([]);
  /** One menu at a time, closed by a click elsewhere or by Escape. */
  const [menu, setMenu] = useState<'project' | 'model' | 'level' | 'mode' | null>(null);
  const controls = useRef<HTMLDivElement>(null);
  const toggle = (m: NonNullable<typeof menu>) => setMenu(menu === m ? null : m);
  useEffect(() => {
    if (!menu) return;
    const onDown = (e: MouseEvent) => {
      if (!controls.current?.contains(e.target as Node)) setMenu(null);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      e.preventDefault();
      setMenu(null);
      controls.current?.querySelector<HTMLElement>(`[data-menu=${menu}]`)?.focus();
    };
    document.addEventListener('mousedown', onDown);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', onDown);
      document.removeEventListener('keydown', onKey);
    };
  }, [menu]);
  const [dictation, setDictation] = useState<'idle' | 'starting' | 'recording' | 'transcribing'>('idle');
  const [dictationError, setDictationError] = useState('');
  const { autoRead } = useSpeech();
  const [modelFilter, setModelFilter] = useState('');
  const fileInputRef = useRef<HTMLInputElement>(null);
  const recordingRef = useRef<Recording | null>(null);
  const dictationTimer = useRef<number | undefined>(undefined);

  const subscribed = useAppStore((s) => s.subscriptions);
  const activeModelObj = [...models, ...subscriptionModels(subscribed)].find((m) => m.fullId === selectedModel) || {
    fullId: selectedModel,
    name: selectedModel.split(':').slice(1).join(':') || selectedModel || tx('Aucun modèle', 'No model'),
    providerName: selectedModel.split(':')[0] || 'Local',
    isLocal: /^(openlab|ollama|llamacpp|lmstudio|vllm):/.test(selectedModel),
  };

  // Unknown (null) is not "no": the model is then left to answer.
  const blind = 'supportsVision' in activeModelObj && activeModelObj.supportsVision === false && attachments.some(previewOf);
  const [describer, setDescriber] = useState('');
  const seer = blind ? whoSees(models, selectedModel) : undefined;
  const [localModels, setLocalModels] = useState<LocalModelsState | null>(null);
  useEffect(() => {
    if (blind) api.localModels().then(setLocalModels, () => {});
  }, [blind, models]);
  const sight = blind && localModels ? sightToInstall(localModels, selectedModel) : undefined;
  // A local model was chosen: one of this computer is offered before the pictures are sent anywhere.
  const install = sight && (sight.own || !seer || (activeModelObj.isLocal && !seer.isLocal)) && (
    <button type="button" onClick={() => window.dispatchEvent(new Event('openlab:open-local-models'))} className="underline underline-offset-2" data-testid="add-sight">
      {sight.own
        ? tx(`lui ajouter la vision (${sizeText(sight.bytes)})`, `give it its sight (${sizeText(sight.bytes)})`)
        : sight.added
          ? tx(`${seer ? 'ajouter' : 'Ajouter'} la vision à ${sight.name} (${sizeText(sight.bytes)})`, `${seer ? 'give' : 'Give'} ${sight.name} its sight (${sizeText(sight.bytes)})`)
          : tx(`${seer ? 'installer' : 'Installer'} ${sight.name}, léger, qui les voit sur cet ordinateur (${sizeText(sight.bytes)})`, `${seer ? 'install' : 'Install'} ${sight.name}, a light one that sees them on this computer (${sizeText(sight.bytes)})`)}
    </button>
  );
  const folder = useAppStore((s) => s.folder);
  const inFolder = useAppStore((s) => s.inFolder);
  const verify = useAppStore((s) => s.verify);
  const waiting = useAppStore((s) => s.waiting);
  const longWork = useAppStore((s) => s.longWork);
  const onWaiting = (id: string, send = false) => window.dispatchEvent(new CustomEvent('openlab:waiting', { detail: { id, send } }));
  const known = (activeModelObj as AIModel).reasoning?.levels || [];
  const level = known.includes(reasoningEffort) ? reasoningEffort : '';
  const control = 'flex items-center gap-1 px-2 py-1.5 rounded-lg hover:bg-[var(--bg-surface)] border border-transparent hover:border-[var(--border-subtle)] transition-colors';
  const canSend = (text.trim() !== '' || attachments.length > 0) && !reading.length && (!blind || Boolean(describer));

  const nameOf = (id: string) => models.find((m) => m.fullId === id)?.name || id;
  const activeProject = projects.find((p) => p.id === selectedProjectId);

  const showSlashMenu = text.startsWith('/') && !text.includes(' ');
  const matchingSkills = showSlashMenu
    ? skills.filter(
        (s) => s.enabled && !s.missing?.length && (s.name.toLowerCase().includes(text.slice(1).toLowerCase()) || s.triggers.some((t) => t.toLowerCase().includes(text.toLowerCase())))
      )
    : [];

  const handleSubmit = () => {
    if (!canSend) return;
    onSend(text.trim(), attachments, selectedSkillIds, blind ? describer : undefined);
    setDescriber('');
    setText('');
    setAttachments([]);
    setFileErrors([]);
    setSelectedSkillIds([]);
  };

  const handleKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      handleSubmit();
    }
  };

  const addFiles = async (files: File[]) => {
    if (!files.length) return;
    setFileErrors([]);
    const room = Math.max(0, MAX_FILES - attachments.length - reading.length);
    const errors = files.length > room ? [tx(`${MAX_FILES} fichiers au maximum par message.`, `${MAX_FILES} files at most per message.`)] : [];
    const kept = files.slice(0, room);
    const jobs = kept.map((file) => ({ key: Math.random().toString(36), name: file.name, step: '', stop: new AbortController(), file }));
    setReading((all) => [...all, ...jobs]);
    for (const { key, file, stop } of jobs) {
      try {
        stop.signal.throwIfAborted();
        const ready = await prepareFile(file, (step) => setReading((all) => all.map((r) => (r.key === key ? { ...r, step } : r))), stop.signal);
        stop.signal.throwIfAborted();
        setAttachments((prev) => [...prev, ready]);
      } catch (e: any) {
        // Taken away by the user while it was read: nothing to say.
        if (!stop.signal.aborted) errors.push(`${file.name} : ${e?.message || e}`);
      } finally {
        setReading((all) => all.filter((r) => r.key !== key));
      }
    }
    setFileErrors(errors);
  };

  // A file of the Library, brought here with a request about it.
  const joinRef = useRef(addFiles);
  joinRef.current = addFiles;
  useEffect(() => {
    const on = (e: Event) => void joinRef.current((e as CustomEvent).detail);
    window.addEventListener('openlab:join', on);
    return () => window.removeEventListener('openlab:join', on);
  }, []);

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(e.target.files || []);
    e.target.value = '';
    addFiles(files);
  };

  const handlePaste = (e: React.ClipboardEvent) => {
    // Word and Excel copy a picture along with the text: the text is what is wanted.
    if (!e.clipboardData.files.length || e.clipboardData.getData('text/plain')) return;
    e.preventDefault();
    addFiles(Array.from(e.clipboardData.files));
  };

  const handleDrop = (e: React.DragEvent) => {
    if (!e.dataTransfer.files.length) return;
    e.preventDefault();
    addFiles(Array.from(e.dataTransfer.files));
  };

  const stopDictation = async () => {
    const rec = recordingRef.current;
    if (!rec) return;
    recordingRef.current = null;
    clearTimeout(dictationTimer.current);
    setDictation('transcribing');
    try {
      const wav = await rec.stop();
      const heard = wav ? (await api.transcribe(wav)).text : '';
      if (heard) setText((prev) => (prev.trim() ? `${prev.trimEnd()} ${heard}` : heard));
      else setDictationError(tx('Je n’ai rien entendu. Vérifiez le micro.', 'I heard nothing. Check the microphone.'));
    } catch (e: any) {
      setDictationError(e?.message || String(e));
    } finally {
      setDictation('idle');
    }
  };

  const toggleVoice = async () => {
    setDictationError('');
    if (dictation === 'recording') return stopDictation();
    if (dictation !== 'idle') return;
    stopSpeaking(); // the microphone would hear it
    setDictation('starting');
    try {
      if (!(await api.transcribeReady()).ready) {
        setDictation('idle');
        // One click to install it, next to the other local models.
        if (getCredentials().kind === 'app') window.dispatchEvent(new Event('openlab:open-local-models'));
        else setDictationError(tx('Installez d’abord la dictée sur l’ordinateur (Paramètres › Modèles locaux).', 'Install dictation on the computer first (Settings › Local models).'));
        return;
      }
      if (!navigator.mediaDevices) throw new Error(tx('Le micro demande une connexion sécurisée (HTTPS).', 'The microphone needs a secure connection (HTTPS).'));
      recordingRef.current = await startRecording();
      setDictation('recording');
      dictationTimer.current = window.setTimeout(stopDictation, 5 * 60_000);
    } catch (e: any) {
      setDictation('idle');
      setDictationError(
        e?.name === 'NotAllowedError'
          ? tx('Accès au micro refusé. Autorisez-le dans les réglages du système.', 'Microphone access denied. Allow it in your system settings.')
          : e?.name === 'NotFoundError'
            ? tx('Aucun micro détecté.', 'No microphone found.')
            : e?.message || String(e)
      );
    }
  };
  // The shortcut of the system: dictation, or the next question of a voice conversation.
  const dictateRef = useRef(toggleVoice);
  useEffect(() => {
    dictateRef.current = toggleVoice;
  });
  useEffect(() => {
    const onTalk = () => void (voiceOn() ? talk() : dictateRef.current());
    window.addEventListener('openlab:talk', onTalk);
    return () => window.removeEventListener('openlab:talk', onTalk);
  }, []);
  const voice = useVoiceChat();

  // Leaving the page turns the microphone off.
  useEffect(
    () => () => {
      clearTimeout(dictationTimer.current);
      recordingRef.current?.cancel();
    },
    []
  );

  const filteredModels = models.filter(
    (m) => m.name.toLowerCase().includes(modelFilter.toLowerCase()) || m.providerName.toLowerCase().includes(modelFilter.toLowerCase())
  );

  return (
    <div className="w-full max-w-3xl mx-auto">
      {(dictationError || dictation === 'recording' || dictation === 'transcribing') && (
        <p role="status" className={`mb-1.5 px-2 text-xs ${dictationError ? 'text-[var(--danger)]' : 'text-[var(--text-secondary)]'}`}>
          {dictationError ||
            (dictation === 'recording'
              ? tx('Je vous écoute… Cliquez sur le micro pour terminer.', 'Listening… Click the microphone to finish.')
              : tx('Transcription sur cet ordinateur…', 'Transcribing on your computer…'))}
        </p>
      )}
      {longWork.length > 0 && (
        <ul role="status" data-testid="long-work" className="mb-1.5 flex flex-col gap-1 text-xs text-[var(--text-secondary)]">
          {longWork.map((w) => (
            <LongWorkLine key={w.id} work={w} />
          ))}
        </ul>
      )}
      {waiting.length > 0 && (
        <ul role="status" data-testid="waiting" className="mb-1.5 flex flex-col gap-1 text-xs text-[var(--text-secondary)]">
          {waiting.map((w, i) => (
            <li key={w.id} className="flex items-center gap-2 px-3 py-1.5 rounded-xl bg-[var(--bg-surface)] border border-[var(--border-subtle)]">
              <span className="truncate flex-1 min-w-0 text-[var(--text-primary)]" title={w.text}>{w.text}</span>
              <span className="shrink-0 text-[var(--text-muted)]">{w.held ? tx('pas envoyé', 'not sent') : tx('en attente', 'waiting')}</span>
              {w.held && i === 0 && (
                <button type="button" onClick={() => onWaiting(w.id, true)} className="shrink-0 underline underline-offset-2 hover:text-[var(--text-primary)]">
                  {tx('Envoyer', 'Send')}
                </button>
              )}
              <button type="button" onClick={() => onWaiting(w.id)} aria-label={tx('Retirer ce message', 'Remove this message')} className="shrink-0 p-0.5 rounded hover:text-[var(--text-primary)]">
                <X className="w-3 h-3" aria-hidden="true" />
              </button>
            </li>
          ))}
        </ul>
      )}
      {(reading.length > 0 || blind || fileErrors.length > 0) && (
        <div role="status" data-testid="attachment-status" className="mb-1.5 px-2 text-xs text-[var(--danger)]">
          {reading.length > 0 && (
            <ul className="text-[var(--text-secondary)]">
              {reading.map((r) => (
                <li key={r.key} className="flex items-center gap-1.5">
                  <span className="truncate max-w-72">{r.name}</span> {r.step || tx('lecture…', 'reading…')}
                  <button type="button" onClick={() => (r.stop.abort(), setReading((all) => all.filter((x) => x.key !== r.key)))} aria-label={tx(`Ne pas joindre ${r.name}`, `Do not join ${r.name}`)} className="p-1 hover:text-[var(--text-primary)]">
                    <X className="w-3 h-3" aria-hidden="true" />
                  </button>
                </li>
              ))}
            </ul>
          )}
          {blind && (
            describer ? (
              <p className="text-[var(--text-secondary)]" data-testid="described-by">
                {tx(`${nameOf(describer)} regardera les images, ${activeModelObj.name} répondra.`, `${nameOf(describer)} will look at the pictures, ${activeModelObj.name} will answer.`)}{' '}
                <button type="button" onClick={() => setDescriber('')} className="underline underline-offset-2 hover:text-[var(--text-primary)]">
                  {tx('Annuler', 'Undo')}
                </button>
              </p>
            ) : (
              <p data-testid="blind">
                {tx(`${activeModelObj.name} ne voit pas les images. `, `${activeModelObj.name} cannot see pictures. `)}
                {seer ? (
                  <>
                    <button type="button" onClick={() => onSelectModel(seer.fullId)} className="underline underline-offset-2" data-testid="use-seer">
                      {tx(`Passer à ${seer.name}`, `Switch to ${seer.name}`)}
                    </button>
                    {install ? ', ' : tx(' ou ', ' or ')}
                    <button type="button" onClick={() => setDescriber(seer.fullId)} className="underline underline-offset-2" data-testid="use-describer">
                      {tx(`les faire décrire par ${seer.name}`, `have ${seer.name} describe them`)}
                    </button>
                    {!seer.isLocal && activeModelObj.isLocal && tx(' (en ligne : les images quittent l’ordinateur)', ' (online: the pictures leave the computer)')}
                    {install && <>{tx(' ou ', ' or ')}{install}</>}.
                  </>
                ) : install ? (
                  <>{sight.own ? tx('Vous pouvez ', 'You can ') : ''}{install}.</>
                ) : (
                  tx('Aucun modèle installé ne les voit : ajoutez-en un dans Paramètres › Modèles locaux.', 'No installed model sees them: add one in Settings › Local models.')
                )}
              </p>
            )
          )}
          {fileErrors.map((e) => (
            <p key={e}>{e}</p>
          ))}
        </div>
      )}
      {voice.on && <VoiceBar />}
      {/* Main Rounded Input Box */}
      <div hidden={voice.on} onDrop={handleDrop} onDragOver={(e) => e.dataTransfer.types.includes('Files') && e.preventDefault()} className="writing-box relative bg-[var(--bg-surface)] border border-[var(--border-subtle)] focus-within:border-[var(--border-strong)] rounded-2xl shadow-lg transition-colors">
        {/* Slash Command Skills Popover */}
        {showSlashMenu && matchingSkills.length > 0 && (
          <div className="absolute bottom-full left-0 mb-2 w-80 bg-[var(--bg-elevated)] border border-[var(--border-subtle)] rounded-xl shadow-2xl p-1.5 z-40">
            <div className="px-2.5 py-1 text-[11px] font-medium text-[var(--text-muted)] uppercase">{tx('Skills disponibles', 'Available skills')}</div>
            {matchingSkills.map((s) => (
              <button
                key={s.id}
                onClick={() => {
                  setSelectedSkillIds((prev) => (prev.includes(s.id) ? prev : [...prev, s.id]));
                  setText('');
                }}
                className="w-full text-left px-2.5 py-2 rounded-lg hover:bg-[var(--bg-surface-hover)] flex items-start gap-2"
              >
                <Sparkles className="w-4 h-4 text-[var(--accent)] shrink-0 mt-0.5" />
                <div className="min-w-0">
                  <div className="text-xs font-medium text-[var(--text-primary)]">{s.name}</div>
                  <div className="text-[11px] text-[var(--text-secondary)] truncate">{s.description}</div>
                </div>
              </button>
            ))}
          </div>
        )}

        {/* Active Skills / Attachments Chips */}
        {(attachments.length > 0 || selectedSkillIds.length > 0) && (
          <div className="flex flex-wrap gap-1.5 px-3.5 pt-3">
            {selectedSkillIds.map((sid) => {
              const sk = skills.find((s) => s.id === sid);
              if (!sk) return null;
              return (
                <span
                  key={sid}
                  className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-xs bg-[var(--accent)]/15 text-[var(--accent)] border border-[var(--accent)]/30"
                >
                  <Sparkles className="w-3 h-3" />
                  {sk.name}
                  <button onClick={() => setSelectedSkillIds((p) => p.filter((x) => x !== sid))}>
                    <X className="w-3 h-3" />
                  </button>
                </span>
              );
            })}
            {attachments.map((att, i) => (
              <span
                key={att.id}
                className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-xs bg-[var(--bg-elevated)] text-[var(--text-primary)] border border-[var(--border-subtle)]"
              >
                <button type="button" onClick={() => setViewing(i)} title={att.name} aria-label={tx(`Ouvrir ${att.name}`, `Open ${att.name}`)} className="inline-flex min-h-6 items-center gap-1.5">
                  {previewOf(att) ? (
                    <img src={previewOf(att)} alt="" className="w-8 h-8 -ml-1 rounded object-cover" />
                  ) : (
                    <FileLogo name={att.name} small />
                  )}
                  <span className="max-w-[140px] truncate">{att.name}</span>
                </button>
                {att.truncated && <span className="text-[var(--warning)]">{tx('coupé', 'cut')}</span>}
                {att.note && (
                  <span className="max-w-64 truncate text-[var(--warning)]" title={att.note} data-testid="attachment-note">
                    {att.note}
                  </span>
                )}
                <button aria-label={tx(`Retirer ${att.name}`, `Remove ${att.name}`)} onClick={() => setAttachments((p) => p.filter((x) => x.id !== att.id))}>
                  <X className="w-3 h-3 text-[var(--text-muted)] hover:text-[var(--text-primary)]" />
                </button>
              </span>
            ))}
            {viewing !== null && <FileWindow files={attachments.map((a) => ({ id: a.id, name: a.name, attachment: a }))} index={viewing} onMove={setViewing} onClose={() => setViewing(null)} />}
          </div>
        )}

        {/* Textarea */}
        <textarea
          value={text}
          onChange={(e) => setText(e.target.value)}
          onKeyDown={handleKeyDown}
          onPaste={handlePaste}
          rows={compact ? 2 : 3}
          placeholder={agent ? tx(`Écrire à ${agent.name}`, `Write to ${agent.name}`) : (isStreaming && tx('Ajouter un message : il sera lu pendant le travail', 'Add a message: it is read while the work goes on')) || placeholder || t('composer.placeholder')}
          aria-label={tx('Message', 'Message')}
          className="w-full bg-transparent text-[var(--text-primary)] placeholder-[var(--text-muted)] text-[15px] px-4 pt-3.5 pb-2 resize-none focus:outline-none max-h-52"
        />

        {/* Bottom Action Row inside Box */}
        <div className="flex items-center justify-between px-3 pb-2.5 pt-1">
          <div className="flex items-center gap-1">
            <input ref={fileInputRef} type="file" multiple className="hidden" onChange={handleFileChange} />
            <button
              onClick={() => fileInputRef.current?.click()}
              title={t('composer.attach')}
              aria-label={t('composer.attach')}
              className="p-2 rounded-lg text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-surface-hover)] transition-colors"
            >
              <Plus className="w-4 h-4" />
            </button>
            {!inFolder && !agent && !selectedModel.startsWith('sub-') && (
              <button
                type="button"
                aria-pressed={verify}
                data-testid="verify-toggle"
                onClick={() => appStore.set({ verify: !verify })}
                title={tx('Réponse vérifiée : OpenLab cherche, lit les pages, et compare chaque phrase à sa source.', 'Checked answer: OpenLab searches, reads the pages, and compares each sentence with its source.')}
                className={`flex items-center gap-1.5 px-2 py-1.5 rounded-lg text-xs transition-colors ${verify ? 'bg-[var(--accent)]/10 text-[var(--accent)]' : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-surface-hover)]'}`}
              >
                <ShieldCheck className="w-4 h-4" aria-hidden="true" /> {tx('Réponse vérifiée', 'Checked answer')}
              </button>
            )}
            <Slot
              id="chat.composer.toolbar"
              as="span"
              className="flex items-center gap-1"
              ctx={{
                insertText: (t) =>
                  setText((prev) =>
                    prev
                      ? `${prev}
${t}`
                      : t
                  ),
              }}
            />
          </div>

          <div className="flex items-center gap-1.5">
            <button
              onClick={toggleVoice}
              title={t('composer.dictate')}
              aria-label={dictation === 'recording' ? tx('Terminer la dictée', 'Finish dictation') : t('composer.dictate')}
              aria-pressed={dictation === 'recording'}
              disabled={dictation === 'starting' || dictation === 'transcribing'}
              data-testid="dictate"
              className={`p-2 rounded-lg transition-colors ${
                dictation === 'recording'
                  ? 'bg-red-500/20 text-[var(--danger)] animate-pulse'
                  : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-surface-hover)]'
              }`}
            >
              {dictation === 'recording' ? <MicOff className="w-4 h-4" /> : dictation === 'idle' ? <Mic className="w-4 h-4" /> : <Loader2 className="w-4 h-4 animate-spin" />}
            </button>

            <button
              onClick={() => setAutoRead(!autoRead)}
              aria-pressed={autoRead}
              data-testid="auto-read"
              title={t('composer.voice')}
              aria-label={t('composer.voice')}
              className={`p-2 rounded-lg transition-colors ${
                autoRead
                  ? 'bg-[var(--accent)]/20 text-[var(--accent)]'
                  : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-surface-hover)]'
              }`}
            >
              <AudioLines className="w-4 h-4" />
            </button>

            <button
              onClick={openVoice}
              data-testid="voice-chat"
              title={tx('Conversation vocale', 'Voice conversation')}
              aria-label={tx('Conversation vocale', 'Voice conversation')}
              className="p-2 rounded-lg transition-colors text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-surface-hover)]"
            >
              <Headphones className="w-4 h-4" />
            </button>

            {isStreaming && (
              <button
                onClick={onStop}
                title={t('composer.stop')}
                aria-label={t('composer.stop')}
                className="p-2 rounded-xl bg-[var(--accent)] hover:bg-[var(--accent-hover)] text-[var(--accent-fg)] transition-colors"
              >
                <Square className="w-4 h-4 fill-current" />
              </button>
            )}
            {(!isStreaming || canSend) && (
              <button
                onClick={handleSubmit}
                disabled={!canSend}
                title={t('composer.send')}
                aria-label={t('composer.send')}
                className="p-2 rounded-xl bg-[var(--accent)] hover:bg-[var(--accent-hover)] disabled:bg-[var(--border-subtle)] disabled:text-[var(--text-muted)] text-[var(--accent-fg)] transition-colors"
              >
                <ArrowUp className="w-4 h-4" />
              </button>
            )}
          </div>
        </div>
      </div>

      {/* Bottom Controls Bar (Project/Folder, Model/Effort, Auto) */}
      <div ref={controls} className="relative flex items-center justify-between gap-2 mt-2.5 px-1 text-xs text-[var(--text-secondary)]">
        <div className="flex items-center gap-1 relative min-w-0 whitespace-nowrap">
          {/* Project Selector */}
          <div className="relative">
            <button
              data-menu="project"
              aria-label={activeProject ? activeProject.name : t('composer.project')}
              aria-expanded={menu === 'project'}
              onClick={() => toggle('project')}
              className="flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg hover:bg-[var(--bg-surface)] border border-transparent hover:border-[var(--border-subtle)] transition-colors"
            >
              <Folder className="w-3.5 h-3.5 text-[var(--text-secondary)]" />
              {(activeProject || !folder) && <span className="text-[var(--text-secondary)] truncate max-w-32">{activeProject ? activeProject.name : t('composer.project')}</span>}
              <ChevronDown className="w-3 h-3" />
            </button>

            {menu === 'project' && (
              <div className="absolute bottom-full left-0 mb-1.5 w-60 bg-[var(--bg-elevated)] border border-[var(--border-subtle)] rounded-xl shadow-2xl p-1 z-50">
                <button
                  onClick={() => {
                    onSelectProject(null);
                    setMenu(null);
                  }}
                  className="w-full text-left px-2.5 py-1.5 rounded-lg hover:bg-[var(--bg-surface-hover)] text-xs text-[var(--text-secondary)]"
                >
                  {tx('Aucun projet (Global)', 'No project (global)')}
                </button>
                {projects.map((p) => (
                  <button
                    key={p.id}
                    onClick={() => {
                      onSelectProject(p.id);
                      setMenu(null);
                    }}
                    className={`w-full text-left px-2.5 py-1.5 rounded-lg hover:bg-[var(--bg-surface-hover)] text-xs flex items-center justify-between ${
                      selectedProjectId === p.id ? 'text-[var(--accent)] font-medium' : 'text-[var(--text-primary)]'
                    }`}
                  >
                    <span className="truncate">{p.name}</span>
                    <span className="text-[10px] text-[var(--text-muted)]">{p.documents.length} docs</span>
                  </button>
                ))}
                {!agent && <FolderChoice onDone={() => setMenu(null)} />}
              </div>
            )}
          </div>
          {!agent && <FolderPill />}
        </div>

        <div className="flex items-center justify-end gap-0.5 min-w-0">
          {/* The model, then how much it thinks: two buttons, each with its own menu. */}
          {/* In a narrow window its menu starts from the end of the bar: from the button, it would go under the sidebar. */}
          <div className="relative max-lg:static min-w-0">
            <button
              data-testid="composer-model"
              data-menu="model"
              aria-expanded={menu === 'model'}
              title={activeModelObj.name}
              onClick={() => toggle('model')}
              className={`${control} min-w-0 max-w-full`}
            >
              <Cpu className="w-3.5 h-3.5 shrink-0 text-[var(--accent)]" />
              <span className="text-[var(--text-primary)] font-medium min-w-0 max-w-[220px] truncate">{activeModelObj.name}</span>
              <ChevronDown className="w-3 h-3 shrink-0" />
            </button>

            {menu === 'model' && (
              <div className="absolute bottom-full right-0 mb-1.5 w-96 max-w-[calc(100vw-2rem)] bg-[var(--bg-elevated)] border border-[var(--border-subtle)] rounded-xl shadow-2xl p-2 z-50">
                <input
                  type="text"
                  value={modelFilter}
                  aria-label={tx('Rechercher un modèle', 'Search a model')}
                  onChange={(e) => setModelFilter(e.target.value)}
                  placeholder={tx('Rechercher un modèle ou un fournisseur…', 'Search a model or a provider…')}
                  className="w-full px-2.5 py-1.5 mb-2 text-xs bg-[var(--bg-sidebar)] border border-[var(--border-subtle)] rounded-lg text-[var(--text-primary)] focus:outline-none focus:border-[var(--accent)]"
                />
                <ModelList
                  models={models}
                  selectedModel={selectedModel}
                  filter={modelFilter}
                  subscriptions={!agent}
                  onSelect={(id) => {
                    onSelectModel(id);
                    setMenu(null);
                  }}
                />
              </div>
            )}
          </div>

          {adjustable(activeModelObj as AIModel) && (
            <div className="relative shrink-0">
              <button
                data-testid="composer-level"
                data-menu="level"
                aria-haspopup="menu"
                aria-expanded={menu === 'level'}
                aria-label={tx(`Niveau de réflexion : ${levelLabel(level)}`, `Thinking level: ${levelLabel(level)}`)}
                onClick={() => toggle('level')}
                className={`${control} ${menu === 'level' ? 'border-[var(--accent)]/50 bg-[var(--accent)]/5' : ''}`}
              >
                <span className="text-[var(--text-muted)]" aria-hidden="true">/</span>
                <span>{levelLabel(level)}</span>
                <ChevronDown className="w-3 h-3" />
              </button>
              {menu === 'level' && (
                <LevelMenu
                  model={activeModelObj as AIModel}
                  value={level}
                  onChange={(l) => {
                    onChangeEffort(l);
                    setMenu(null);
                  }}
                />
              )}
            </div>
          )}

          {/* Execution Mode Selector */}
          <div className="relative shrink-0">
            <button data-testid="composer-mode" data-menu="mode" aria-expanded={menu === 'mode'} onClick={() => toggle('mode')} className={control}>
              <Zap className="w-3.5 h-3.5 text-[var(--text-secondary)]" />
              <span>{modeLabel(executionMode)}</span>
              <ChevronDown className="w-3 h-3" />
            </button>
            {menu === 'mode' && (
              <ModeMenu
                value={executionMode}
                onChange={(m) => {
                  onChangeExecutionMode(m);
                  setMenu(null);
                }}
              />
            )}
          </div>
        </div>
      </div>
    </div>
  );
};

import { useT, tx, txMap } from '../i18n';
import { Slot } from '../extensions/registry';
import React, { useEffect, useRef, useState } from 'react';
import { Plus, Mic, MicOff, AudioLines, ArrowUp, Square, Folder, Sparkles, ChevronDown, X, Paperclip, Cpu, Zap } from 'lucide-react';
import { ModelList } from './ModelList';
import type { AIModel, Attachment, Project, Skill } from '../types';

interface ComposerProps {
  onSend: (text: string, attachments: Attachment[], explicitSkillIds: string[]) => void;
  isStreaming: boolean;
  onStop?: () => void;
  models: AIModel[];
  selectedModel: string;
  onSelectModel: (fullId: string) => void;
  reasoningEffort: 'Faible' | 'Moyen' | 'Élevé';
  onChangeEffort: (e: 'Faible' | 'Moyen' | 'Élevé') => void;
  executionMode: 'Auto' | 'Demander' | 'Plan';
  onChangeExecutionMode: (m: 'Auto' | 'Demander' | 'Plan') => void;
  projects: Project[];
  selectedProjectId: string | null;
  onSelectProject: (id: string | null) => void;
  skills: Skill[];
  compact?: boolean;
}

// Effort values are stored as-is (Faible/Moyen/Élevé); only the label is translated.
const EFFORT_LABEL = txMap({ Faible: ['Faible', 'Low'], Moyen: ['Moyen', 'Medium'], Élevé: ['Élevé', 'High'] });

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
  const [selectedSkillIds, setSelectedSkillIds] = useState<string[]>([]);
  const [showModelMenu, setShowModelMenu] = useState(false);
  const [showProjectMenu, setShowProjectMenu] = useState(false);
  const [showExecMenu, setShowExecMenu] = useState(false);
  const [isListening, setIsListening] = useState(false);
  const [voiceMode, setVoiceMode] = useState(false);
  const [modelFilter, setModelFilter] = useState('');
  const fileInputRef = useRef<HTMLInputElement>(null);
  const recognitionRef = useRef<any>(null);

  const activeModelObj = models.find((m) => m.fullId === selectedModel) || {
    fullId: selectedModel,
    name: selectedModel.split(':').slice(1).join(':') || selectedModel || tx('Aucun modèle', 'No model'),
    providerName: selectedModel.split(':')[0] || 'Local',
    isLocal: selectedModel.startsWith('ollama:') || selectedModel.startsWith('lmstudio:'),
  };

  const activeProject = projects.find((p) => p.id === selectedProjectId);

  const showSlashMenu = text.startsWith('/') && !text.includes(' ');
  const matchingSkills = showSlashMenu
    ? skills.filter(
        (s) => s.enabled && (s.name.toLowerCase().includes(text.slice(1).toLowerCase()) || s.triggers.some((t) => t.toLowerCase().includes(text.toLowerCase())))
      )
    : [];

  const handleSubmit = () => {
    if ((!text.trim() && attachments.length === 0) || isStreaming) return;
    onSend(text.trim(), attachments, selectedSkillIds);
    setText('');
    setAttachments([]);
    setSelectedSkillIds([]);
  };

  const handleKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      handleSubmit();
    }
  };

  const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(e.target.files || []);
    for (const file of files) {
      const isImage = file.type.startsWith('image/');
      const reader = new FileReader();
      reader.onload = () => {
        const result = reader.result as string;
        setAttachments((prev) => [
          ...prev,
          {
            id: `${Date.now()}_${file.name}`,
            name: file.name,
            type: file.type,
            size: file.size,
            textContent: isImage ? undefined : result.slice(0, 50000),
            dataUrl: isImage ? result : undefined,
          },
        ]);
      };
      if (isImage) reader.readAsDataURL(file);
      else reader.readAsText(file);
    }
    e.target.value = '';
  };

  const toggleVoice = () => {
    const SpeechRec = (window as any).SpeechRecognition || (window as any).webkitSpeechRecognition;
    if (!SpeechRec) {
      alert(
        tx(
          'La reconnaissance vocale Web Speech API n’est pas disponible sur ce navigateur.',
          'Web Speech API voice recognition is not available in this browser.'
        )
      );
      return;
    }
    if (isListening && recognitionRef.current) {
      recognitionRef.current.stop();
      setIsListening(false);
      return;
    }
    const rec = new SpeechRec();
    rec.lang = tx('fr-FR', 'en-US');
    rec.interimResults = true;
    rec.onresult = (ev: any) => {
      const transcript = Array.from(ev.results)
        .map((r: any) => r[0].transcript)
        .join('');
      setText(transcript);
    };
    rec.onend = () => setIsListening(false);
    recognitionRef.current = rec;
    rec.start();
    setIsListening(true);
  };

  const filteredModels = models.filter(
    (m) => m.name.toLowerCase().includes(modelFilter.toLowerCase()) || m.providerName.toLowerCase().includes(modelFilter.toLowerCase())
  );

  return (
    <div className="w-full max-w-3xl mx-auto">
      {/* Main Rounded Input Box */}
      <div className="relative bg-[var(--bg-surface)] border border-[var(--border-subtle)] focus-within:border-[var(--border-strong)] rounded-2xl shadow-lg transition-colors">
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
            {attachments.map((att) => (
              <span
                key={att.id}
                className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-xs bg-[var(--bg-elevated)] text-[var(--text-primary)] border border-[var(--border-subtle)]"
              >
                <Paperclip className="w-3 h-3 text-[var(--text-secondary)]" />
                <span className="max-w-[140px] truncate">{att.name}</span>
                <button onClick={() => setAttachments((p) => p.filter((x) => x.id !== att.id))}>
                  <X className="w-3 h-3 text-[var(--text-muted)] hover:text-[var(--text-primary)]" />
                </button>
              </span>
            ))}
          </div>
        )}

        {/* Textarea */}
        <textarea
          value={text}
          onChange={(e) => setText(e.target.value)}
          onKeyDown={handleKeyDown}
          rows={compact ? 2 : 3}
          placeholder={t('composer.placeholder')}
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
              aria-label={t('composer.dictate')}
              className={`p-2 rounded-lg transition-colors ${
                isListening
                  ? 'bg-red-500/20 text-[var(--danger)] animate-pulse'
                  : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-surface-hover)]'
              }`}
            >
              {isListening ? <MicOff className="w-4 h-4" /> : <Mic className="w-4 h-4" />}
            </button>

            <button
              onClick={() => setVoiceMode(!voiceMode)}
              title={t('composer.voice')}
              aria-label={t('composer.voice')}
              className={`p-2 rounded-lg transition-colors ${
                voiceMode
                  ? 'bg-[var(--accent)]/20 text-[var(--accent)]'
                  : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-surface-hover)]'
              }`}
            >
              <AudioLines className="w-4 h-4" />
            </button>

            {isStreaming ? (
              <button
                onClick={onStop}
                title={t('composer.stop')}
                aria-label={t('composer.stop')}
                className="p-2 rounded-xl bg-[var(--accent)] hover:bg-[var(--accent-hover)] text-[var(--accent-fg)] transition-colors"
              >
                <Square className="w-4 h-4 fill-current" />
              </button>
            ) : (
              <button
                onClick={handleSubmit}
                disabled={!text.trim() && attachments.length === 0}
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
      <div className="flex flex-wrap items-center justify-between gap-2 mt-2.5 px-1 text-xs text-[var(--text-secondary)]">
        <div className="flex items-center gap-2 relative">
          {/* Project Selector */}
          <div className="relative">
            <button
              onClick={() => {
                setShowProjectMenu(!showProjectMenu);
                setShowModelMenu(false);
                setShowExecMenu(false);
              }}
              className="flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg hover:bg-[var(--bg-surface)] border border-transparent hover:border-[var(--border-subtle)] transition-colors"
            >
              <Folder className="w-3.5 h-3.5 text-[var(--text-secondary)]" />
              <span className="text-[var(--text-secondary)]">{activeProject ? activeProject.name : t('composer.project')}</span>
              <ChevronDown className="w-3 h-3" />
            </button>

            {showProjectMenu && (
              <div className="absolute bottom-full left-0 mb-1.5 w-60 bg-[var(--bg-elevated)] border border-[var(--border-subtle)] rounded-xl shadow-2xl p-1 z-50">
                <button
                  onClick={() => {
                    onSelectProject(null);
                    setShowProjectMenu(false);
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
                      setShowProjectMenu(false);
                    }}
                    className={`w-full text-left px-2.5 py-1.5 rounded-lg hover:bg-[var(--bg-surface-hover)] text-xs flex items-center justify-between ${
                      selectedProjectId === p.id ? 'text-[var(--accent)] font-medium' : 'text-[var(--text-primary)]'
                    }`}
                  >
                    <span className="truncate">{p.name}</span>
                    <span className="text-[10px] text-[var(--text-muted)]">{p.documents.length} docs</span>
                  </button>
                ))}
              </div>
            )}
          </div>
        </div>

        <div className="flex items-center gap-1.5">
          {/* Model & Reasoning Effort Selector */}
          <div className="relative">
            <button
              onClick={() => {
                setShowModelMenu(!showModelMenu);
                setShowProjectMenu(false);
                setShowExecMenu(false);
              }}
              className="flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg hover:bg-[var(--bg-surface)] border border-transparent hover:border-[var(--border-subtle)] transition-colors"
            >
              <Cpu className="w-3.5 h-3.5 text-[var(--accent)]" />
              <span className="text-[var(--text-primary)] font-medium max-w-[160px] truncate">{activeModelObj.name}</span>
              <span className="text-[var(--text-muted)]">/ {EFFORT_LABEL[reasoningEffort] ?? reasoningEffort}</span>
              <ChevronDown className="w-3 h-3" />
            </button>

            {showModelMenu && (
              <div className="absolute bottom-full right-0 mb-1.5 w-80 bg-[var(--bg-elevated)] border border-[var(--border-subtle)] rounded-xl shadow-2xl p-2 z-50">
                <input
                  type="text"
                  value={modelFilter}
                  onChange={(e) => setModelFilter(e.target.value)}
                  placeholder={tx('Filtrer modèles (Ollama, OpenRouter…)', 'Filter models (Ollama, OpenRouter…)')}
                  className="w-full px-2.5 py-1.5 mb-2 text-xs bg-[var(--bg-sidebar)] border border-[var(--border-subtle)] rounded-lg text-[var(--text-primary)] focus:outline-none focus:border-[var(--accent)]"
                />
                <div className="flex items-center justify-between px-1 pb-2 mb-1.5 border-b border-[var(--bg-surface-hover)]">
                  <span className="text-[11px] text-[var(--text-muted)]">{tx('Effort de réflexion :', 'Reasoning effort:')}</span>
                  <div className="flex gap-1">
                    {(['Faible', 'Moyen', 'Élevé'] as const).map((eff) => (
                      <button
                        key={eff}
                        onClick={() => onChangeEffort(eff)}
                        className={`px-2 py-0.5 rounded text-[11px] ${
                          reasoningEffort === eff
                            ? 'bg-[var(--accent)] text-[var(--accent-fg)]'
                            : 'bg-[var(--bg-surface)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                        }`}
                      >
                        {EFFORT_LABEL[eff]}
                      </button>
                    ))}
                  </div>
                </div>
                <ModelList
                  models={models}
                  selectedModel={selectedModel}
                  filter={modelFilter}
                  onSelect={(id) => {
                    onSelectModel(id);
                    setShowModelMenu(false);
                  }}
                />
              </div>
            )}
          </div>

          {/* Execution Mode Selector */}
          <div className="relative">
            <button
              onClick={() => {
                setShowExecMenu(!showExecMenu);
                setShowModelMenu(false);
                setShowProjectMenu(false);
              }}
              className="flex items-center gap-1 px-2.5 py-1.5 rounded-lg hover:bg-[var(--bg-surface)] border border-transparent hover:border-[var(--border-subtle)] transition-colors text-[var(--text-secondary)]"
            >
              <Zap className="w-3.5 h-3.5 text-[var(--text-secondary)]" />
              <span>{executionMode}</span>
              <ChevronDown className="w-3 h-3" />
            </button>
            {showExecMenu && (
              <div className="absolute bottom-full right-0 mb-1.5 w-40 bg-[var(--bg-elevated)] border border-[var(--border-subtle)] rounded-xl shadow-2xl p-1 z-50">
                {(['Auto', 'Demander', 'Plan'] as const).map((em) => (
                  <button
                    key={em}
                    onClick={() => {
                      onChangeExecutionMode(em);
                      setShowExecMenu(false);
                    }}
                    className={`w-full text-left px-2.5 py-1.5 rounded-lg text-xs hover:bg-[var(--bg-surface-hover)] ${
                      executionMode === em ? 'text-[var(--accent)] font-medium' : 'text-[var(--text-primary)]'
                    }`}
                  >
                    {em}
                  </button>
                ))}
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};

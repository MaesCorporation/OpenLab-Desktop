import React, { useRef, useState } from 'react';
import {
  Plus,
  Mic,
  MicOff,
  AudioLines,
  ArrowUp,
  Square,
  Folder,
  Sparkles,
  ChevronDown,
  X,
  Paperclip,
  Cpu,
  Zap,
} from 'lucide-react';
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
  const [text, setText] = useState('');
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
    name: selectedModel.split(':')[1] || selectedModel || 'Opus 4.5',
    providerName: selectedModel.split(':')[0] || 'Local',
    isLocal: selectedModel.startsWith('ollama:') || selectedModel.startsWith('lmstudio:'),
  };

  const activeProject = projects.find((p) => p.id === selectedProjectId);

  const showSlashMenu = text.startsWith('/') && !text.includes(' ');
  const matchingSkills = showSlashMenu
    ? skills.filter(
        (s) =>
          s.enabled &&
          (s.name.toLowerCase().includes(text.slice(1).toLowerCase()) ||
            s.triggers.some((t) => t.toLowerCase().includes(text.toLowerCase())))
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
      alert('La reconnaissance vocale Web Speech API n’est pas disponible sur ce navigateur.');
      return;
    }
    if (isListening && recognitionRef.current) {
      recognitionRef.current.stop();
      setIsListening(false);
      return;
    }
    const rec = new SpeechRec();
    rec.lang = 'fr-FR';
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
    (m) =>
      m.name.toLowerCase().includes(modelFilter.toLowerCase()) ||
      m.providerName.toLowerCase().includes(modelFilter.toLowerCase())
  );

  return (
    <div className="w-full max-w-3xl mx-auto">
      {/* Main Rounded Input Box */}
      <div className="relative bg-[#262626] border border-[#333333] focus-within:border-[#4a4a4a] rounded-2xl shadow-lg transition-colors">
        {/* Slash Command Skills Popover */}
        {showSlashMenu && matchingSkills.length > 0 && (
          <div className="absolute bottom-full left-0 mb-2 w-80 bg-[#1f1f1f] border border-[#333333] rounded-xl shadow-2xl p-1.5 z-40">
            <div className="px-2.5 py-1 text-[11px] font-medium text-[#71717a] uppercase">
              Skills disponibles
            </div>
            {matchingSkills.map((s) => (
              <button
                key={s.id}
                onClick={() => {
                  setSelectedSkillIds((prev) => (prev.includes(s.id) ? prev : [...prev, s.id]));
                  setText('');
                }}
                className="w-full text-left px-2.5 py-2 rounded-lg hover:bg-[#2a2a2a] flex items-start gap-2"
              >
                <Sparkles className="w-4 h-4 text-[#D97757] shrink-0 mt-0.5" />
                <div className="min-w-0">
                  <div className="text-xs font-medium text-[#ececec]">{s.name}</div>
                  <div className="text-[11px] text-[#a1a1aa] truncate">{s.description}</div>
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
                  className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-xs bg-[#D97757]/15 text-[#D97757] border border-[#D97757]/30"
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
                className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-xs bg-[#1e1e1e] text-[#ececec] border border-[#383838]"
              >
                <Paperclip className="w-3 h-3 text-[#a1a1aa]" />
                <span className="max-w-[140px] truncate">{att.name}</span>
                <button onClick={() => setAttachments((p) => p.filter((x) => x.id !== att.id))}>
                  <X className="w-3 h-3 text-[#71717a] hover:text-white" />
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
          placeholder="Comment puis-je vous aider aujourd'hui ?"
          className="w-full bg-transparent text-[#ececec] placeholder-[#71717a] text-[15px] px-4 pt-3.5 pb-2 resize-none focus:outline-none max-h-52"
        />

        {/* Bottom Action Row inside Box */}
        <div className="flex items-center justify-between px-3 pb-2.5 pt-1">
          <div className="flex items-center gap-1">
            <input
              ref={fileInputRef}
              type="file"
              multiple
              className="hidden"
              onChange={handleFileChange}
            />
            <button
              onClick={() => fileInputRef.current?.click()}
              title="Joindre des fichiers locaux"
              className="p-2 rounded-lg text-[#a1a1aa] hover:text-[#ececec] hover:bg-[#323232] transition-colors"
            >
              <Plus className="w-4 h-4" />
            </button>
          </div>

          <div className="flex items-center gap-1.5">
            <button
              onClick={toggleVoice}
              title="Dictée vocale"
              className={`p-2 rounded-lg transition-colors ${
                isListening
                  ? 'bg-red-500/20 text-red-400 animate-pulse'
                  : 'text-[#a1a1aa] hover:text-[#ececec] hover:bg-[#323232]'
              }`}
            >
              {isListening ? <MicOff className="w-4 h-4" /> : <Mic className="w-4 h-4" />}
            </button>

            <button
              onClick={() => setVoiceMode(!voiceMode)}
              title="Mode vocal interactif"
              className={`p-2 rounded-lg transition-colors ${
                voiceMode
                  ? 'bg-[#D97757]/20 text-[#D97757]'
                  : 'text-[#a1a1aa] hover:text-[#ececec] hover:bg-[#323232]'
              }`}
            >
              <AudioLines className="w-4 h-4" />
            </button>

            {isStreaming ? (
              <button
                onClick={onStop}
                title="Arrêter la génération"
                className="p-2 rounded-xl bg-[#D97757] hover:bg-[#c56647] text-white transition-colors"
              >
                <Square className="w-4 h-4 fill-current" />
              </button>
            ) : (
              <button
                onClick={handleSubmit}
                disabled={!text.trim() && attachments.length === 0}
                title="Envoyer"
                className="p-2 rounded-xl bg-[#D97757] hover:bg-[#c56647] disabled:bg-[#333333] disabled:text-[#666666] text-white transition-colors"
              >
                <ArrowUp className="w-4 h-4" />
              </button>
            )}
          </div>
        </div>
      </div>

      {/* Bottom Controls Bar (Project/Folder, Model/Effort, Auto) */}
      <div className="flex flex-wrap items-center justify-between gap-2 mt-2.5 px-1 text-xs text-[#a1a1aa]">
        <div className="flex items-center gap-2 relative">
          {/* Project Selector */}
          <div className="relative">
            <button
              onClick={() => {
                setShowProjectMenu(!showProjectMenu);
                setShowModelMenu(false);
                setShowExecMenu(false);
              }}
              className="flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg hover:bg-[#262626] border border-transparent hover:border-[#333333] transition-colors"
            >
              <Folder className="w-3.5 h-3.5 text-[#a1a1aa]" />
              <span className="text-[#d4d4d8]">
                {activeProject ? activeProject.name : 'Projet ou dossier'}
              </span>
              <ChevronDown className="w-3 h-3" />
            </button>

            {showProjectMenu && (
              <div className="absolute bottom-full left-0 mb-1.5 w-60 bg-[#1f1f1f] border border-[#333333] rounded-xl shadow-2xl p-1 z-50">
                <button
                  onClick={() => {
                    onSelectProject(null);
                    setShowProjectMenu(false);
                  }}
                  className="w-full text-left px-2.5 py-1.5 rounded-lg hover:bg-[#2a2a2a] text-xs text-[#a1a1aa]"
                >
                  Aucun projet (Global)
                </button>
                {projects.map((p) => (
                  <button
                    key={p.id}
                    onClick={() => {
                      onSelectProject(p.id);
                      setShowProjectMenu(false);
                    }}
                    className={`w-full text-left px-2.5 py-1.5 rounded-lg hover:bg-[#2a2a2a] text-xs flex items-center justify-between ${
                      selectedProjectId === p.id ? 'text-[#D97757] font-medium' : 'text-[#ececec]'
                    }`}
                  >
                    <span className="truncate">{p.name}</span>
                    <span className="text-[10px] text-[#71717a]">{p.documents.length} docs</span>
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
              className="flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg hover:bg-[#262626] border border-transparent hover:border-[#333333] transition-colors"
            >
              <Cpu className="w-3.5 h-3.5 text-[#D97757]" />
              <span className="text-[#ececec] font-medium max-w-[160px] truncate">
                {activeModelObj.name}
              </span>
              <span className="text-[#71717a]">/ {reasoningEffort}</span>
              <ChevronDown className="w-3 h-3" />
            </button>

            {showModelMenu && (
              <div className="absolute bottom-full right-0 mb-1.5 w-80 bg-[#1f1f1f] border border-[#333333] rounded-xl shadow-2xl p-2 z-50">
                <input
                  type="text"
                  value={modelFilter}
                  onChange={(e) => setModelFilter(e.target.value)}
                  placeholder="Filtrer modèles (Ollama, OpenRouter...)"
                  className="w-full px-2.5 py-1.5 mb-2 text-xs bg-[#141414] border border-[#333333] rounded-lg text-[#ececec] focus:outline-none focus:border-[#D97757]"
                />
                <div className="flex items-center justify-between px-1 pb-2 mb-1.5 border-b border-[#2d2d2d]">
                  <span className="text-[11px] text-[#71717a]">Effort de réflexion :</span>
                  <div className="flex gap-1">
                    {(['Faible', 'Moyen', 'Élevé'] as const).map((eff) => (
                      <button
                        key={eff}
                        onClick={() => onChangeEffort(eff)}
                        className={`px-2 py-0.5 rounded text-[11px] ${
                          reasoningEffort === eff
                            ? 'bg-[#D97757] text-white'
                            : 'bg-[#262626] text-[#a1a1aa] hover:text-white'
                        }`}
                      >
                        {eff}
                      </button>
                    ))}
                  </div>
                </div>
                <div className="max-h-60 overflow-y-auto space-y-0.5">
                  {filteredModels.length === 0 ? (
                    <div className="px-2 py-3 text-xs text-[#71717a] text-center">
                      Aucun modèle détecté. Configurez Ollama ou une clé API dans Paramètres.
                    </div>
                  ) : (
                    filteredModels.map((m) => (
                      <button
                        key={m.fullId}
                        onClick={() => {
                          onSelectModel(m.fullId);
                          setShowModelMenu(false);
                        }}
                        className={`w-full text-left px-2.5 py-1.5 rounded-lg hover:bg-[#2a2a2a] flex items-center justify-between gap-2 ${
                          selectedModel === m.fullId ? 'bg-[#262626] text-[#D97757]' : 'text-[#ececec]'
                        }`}
                      >
                        <div className="min-w-0">
                          <div className="text-xs font-medium truncate">{m.name}</div>
                          <div className="text-[10px] text-[#71717a]">{m.providerName}</div>
                        </div>
                        <span
                          className={`text-[10px] px-1.5 py-0.5 rounded shrink-0 ${
                            m.isLocal
                              ? 'bg-emerald-500/15 text-emerald-400'
                              : 'bg-[#2a2a2a] text-[#a1a1aa]'
                          }`}
                        >
                          {m.isLocal ? 'Local' : `$${m.priceIn.toFixed(2)}/M`}
                        </span>
                      </button>
                    ))
                  )}
                </div>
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
              className="flex items-center gap-1 px-2.5 py-1.5 rounded-lg hover:bg-[#262626] border border-transparent hover:border-[#333333] transition-colors text-[#d4d4d8]"
            >
              <Zap className="w-3.5 h-3.5 text-[#a1a1aa]" />
              <span>{executionMode}</span>
              <ChevronDown className="w-3 h-3" />
            </button>
            {showExecMenu && (
              <div className="absolute bottom-full right-0 mb-1.5 w-40 bg-[#1f1f1f] border border-[#333333] rounded-xl shadow-2xl p-1 z-50">
                {(['Auto', 'Demander', 'Plan'] as const).map((em) => (
                  <button
                    key={em}
                    onClick={() => {
                      onChangeExecutionMode(em);
                      setShowExecMenu(false);
                    }}
                    className={`w-full text-left px-2.5 py-1.5 rounded-lg text-xs hover:bg-[#2a2a2a] ${
                      executionMode === em ? 'text-[#D97757] font-medium' : 'text-[#ececec]'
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

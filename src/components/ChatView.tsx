import React, { useEffect, useRef, useState } from 'react';
import ReactMarkdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import {
  Wrench,
  ChevronDown,
  ChevronRight,
  Layers,
  Copy,
  Check,
  Sparkles,
  AlertCircle,
  Loader2,
} from 'lucide-react';
import type { AIModel, Artifact, Attachment, Message, Project, Skill, ToolCallRecord } from '../types';
import { OpenLabLogo } from './OpenLabLogo';
import { Composer } from './Composer';
import { MessageUsageLine } from './MessageUsageLine';
import { ConversationUsageBar } from './ConversationUsageBar';

interface ChatViewProps {
  messages: Message[];
  streamingText: string;
  streamingTools: ToolCallRecord[];
  matchedSkills: string[];
  isStreaming: boolean;
  onStop: () => void;
  onSend: (text: string, attachments: Attachment[], explicitSkillIds: string[]) => void;
  artifacts: Artifact[];
  onOpenArtifact: (artifact: Artifact) => void;
  models: AIModel[];
  selectedModel: string;
  onSelectModel: (id: string) => void;
  reasoningEffort: 'Faible' | 'Moyen' | 'Élevé';
  onChangeEffort: (e: 'Faible' | 'Moyen' | 'Élevé') => void;
  executionMode: 'Auto' | 'Demander' | 'Plan';
  onChangeExecutionMode: (m: 'Auto' | 'Demander' | 'Plan') => void;
  projects: Project[];
  selectedProjectId: string | null;
  onSelectProject: (id: string | null) => void;
  skills: Skill[];
}

const ToolCallCard: React.FC<{ tc: ToolCallRecord }> = ({ tc }) => {
  const [open, setOpen] = useState(false);
  return (
    <div className="my-2 rounded-xl border border-[#333333] bg-[#1e1e1e] overflow-hidden text-xs">
      <button
        onClick={() => setOpen(!open)}
        className="w-full flex items-center justify-between px-3 py-2 hover:bg-[#262626] transition-colors"
      >
        <span className="flex items-center gap-2 text-[#d4d4d8]">
          <Wrench className="w-3.5 h-3.5 text-[#D97757]" />
          <span className="font-mono-code font-medium">{tc.name}</span>
          {tc.isError && <AlertCircle className="w-3.5 h-3.5 text-red-400" />}
        </span>
        {open ? <ChevronDown className="w-3.5 h-3.5 text-[#71717a]" /> : <ChevronRight className="w-3.5 h-3.5 text-[#71717a]" />}
      </button>
      {open && (
        <div className="px-3 pb-2.5 pt-1 border-t border-[#2a2a2a] space-y-2 font-mono-code text-[11px]">
          <div>
            <div className="text-[#71717a] mb-0.5">Arguments :</div>
            <pre className="bg-[#141414] p-2 rounded-lg overflow-x-auto text-[#a1a1aa]">
              {JSON.stringify(tc.args, null, 2)}
            </pre>
          </div>
          {tc.output && (
            <div>
              <div className="text-[#71717a] mb-0.5">Résultat :</div>
              <pre className="bg-[#141414] p-2 rounded-lg overflow-x-auto text-[#ececec] max-h-48">
                {tc.output}
              </pre>
            </div>
          )}
        </div>
      )}
    </div>
  );
};

export const ChatView: React.FC<ChatViewProps> = ({
  messages,
  streamingText,
  streamingTools,
  matchedSkills,
  isStreaming,
  onStop,
  onSend,
  artifacts,
  onOpenArtifact,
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
}) => {
  const bottomRef = useRef<HTMLDivElement>(null);
  const [copiedId, setCopiedId] = useState<string | null>(null);

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages.length, streamingText, streamingTools.length]);

  const copyMessage = (id: string, text: string) => {
    navigator.clipboard.writeText(text);
    setCopiedId(id);
    setTimeout(() => setCopiedId(null), 1500);
  };

  return (
    <div className="flex-1 flex flex-col h-full min-h-0">
      {/* Messages Scroll Area */}
      <div className="flex-1 overflow-y-auto px-4 sm:px-8 py-6">
        <div className="max-w-3xl mx-auto space-y-6">
          <ConversationUsageBar messages={messages} />
          {messages.map((m) => {
            const isUser = m.role === 'user';
            const msgArtifacts = artifacts.filter((a) => a.message_id === m.id);

            return (
              <div key={m.id} className={`flex gap-3.5 ${isUser ? 'justify-end' : 'justify-start'}`}>
                {!isUser && (
                  <div className="mt-1 shrink-0">
                    <OpenLabLogo size={22} />
                  </div>
                )}

                <div className={`min-w-0 ${isUser ? 'max-w-[82%]' : 'flex-1'}`}>
                  {isUser ? (
                    <div className="bg-[#262626] border border-[#333333] text-[#ececec] px-4 py-2.5 rounded-2xl text-[15px] whitespace-pre-wrap">
                      {m.content}
                    </div>
                  ) : (
                    <div className="group">
                      {m.tool_calls && m.tool_calls.length > 0 && (
                        <div className="mb-2">
                          {m.tool_calls.map((tc) => (
                            <ToolCallCard key={tc.id} tc={tc} />
                          ))}
                        </div>
                      )}

                      <div className="prose-chat">
                        <ReactMarkdown remarkPlugins={[remarkGfm]}>{m.content}</ReactMarkdown>
                      </div>

                      {/* Linked Artifacts */}
                      {msgArtifacts.length > 0 && (
                        <div className="mt-3 flex flex-wrap gap-2">
                          {msgArtifacts.map((art) => (
                            <button
                              key={art.id}
                              onClick={() => onOpenArtifact(art)}
                              className="flex items-center gap-2.5 px-3.5 py-2.5 rounded-xl bg-[#262626] hover:bg-[#2f2f2f] border border-[#383838] transition-colors text-left"
                            >
                              <span className="w-8 h-8 rounded-lg bg-[#D97757]/15 text-[#D97757] flex items-center justify-center">
                                <Layers className="w-4 h-4" />
                              </span>
                              <div>
                                <div className="text-xs font-medium text-[#ececec]">{art.title}</div>
                                <div className="text-[11px] text-[#71717a]">
                                  {art.type.toUpperCase()} · v{art.current_version} · Cliquer pour ouvrir
                                </div>
                              </div>
                            </button>
                          ))}
                        </div>
                      )}

                      {/* Footer metadata */}
                      <div className="mt-2 flex items-center gap-3 text-[11px] text-[#71717a] opacity-0 group-hover:opacity-100 transition-opacity">
                        <button
                          onClick={() => copyMessage(m.id, m.content)}
                          className="flex items-center gap-1 hover:text-[#ececec]"
                        >
                          {copiedId === m.id ? <Check className="w-3 h-3 text-emerald-400" /> : <Copy className="w-3 h-3" />}
                          <span>{copiedId === m.id ? 'Copié' : 'Copier'}</span>
                        </button>
                      </div>
                      <div className="mt-1 text-[11px] text-[var(--text-muted)]">
                        <MessageUsageLine message={m} />
                      </div>
                    </div>
                  )}
                </div>
              </div>
            );
          })}

          {/* Streaming Live Turn */}
          {isStreaming && (
            <div className="flex gap-3.5 justify-start">
              <div className="mt-1 shrink-0 animate-pulse">
                <OpenLabLogo size={22} />
              </div>
              <div className="flex-1 min-w-0">
                {matchedSkills.length > 0 && (
                  <div className="flex flex-wrap gap-1.5 mb-2">
                    {matchedSkills.map((sk) => (
                      <span
                        key={sk}
                        className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] bg-[#D97757]/15 text-[#D97757] border border-[#D97757]/30"
                      >
                        <Sparkles className="w-3 h-3" />
                        Skill : {sk}
                      </span>
                    ))}
                  </div>
                )}

                {streamingTools.map((tc) => (
                  <ToolCallCard key={tc.id} tc={tc} />
                ))}

                {streamingText ? (
                  <div className="prose-chat">
                    <ReactMarkdown remarkPlugins={[remarkGfm]}>{streamingText}</ReactMarkdown>
                  </div>
                ) : (
                  <div className="flex items-center gap-2 text-xs text-[#a1a1aa] py-2">
                    <Loader2 className="w-3.5 h-3.5 animate-spin text-[#D97757]" />
                    <span>Réflexion en cours...</span>
                  </div>
                )}
              </div>
            </div>
          )}

          <div ref={bottomRef} />
        </div>
      </div>

      {/* Bottom Sticky Composer */}
      <div className="shrink-0 px-4 sm:px-8 pb-4 pt-2 bg-gradient-to-t from-[#191919] via-[#191919] to-transparent">
        <Composer
          compact
          onSend={onSend}
          isStreaming={isStreaming}
          onStop={onStop}
          models={models}
          selectedModel={selectedModel}
          onSelectModel={onSelectModel}
          reasoningEffort={reasoningEffort}
          onChangeEffort={onChangeEffort}
          executionMode={executionMode}
          onChangeExecutionMode={onChangeExecutionMode}
          projects={projects}
          selectedProjectId={selectedProjectId}
          onSelectProject={onSelectProject}
          skills={skills}
        />
      </div>
    </div>
  );
};

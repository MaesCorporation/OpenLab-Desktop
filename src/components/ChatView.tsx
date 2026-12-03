import { Slot } from '../extensions/registry';
import React, { useEffect, useRef, useState } from 'react';
import { MessageMarkdown } from './MessageMarkdown';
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

import { tx } from '../i18n';
interface ChatViewProps {
  messages: Message[];
  streamingText: string;
  streamingThinking?: string;
  streamingTools: ToolCallRecord[];
  matchedSkills: string[];
  isStreaming: boolean;
  onStop: () => void;
  onSend: (text: string, attachments: Attachment[], explicitSkillIds: string[]) => void;
  artifacts: Artifact[];
  onOpenArtifact: (artifact: Artifact, opts?: { fullscreen?: boolean }) => void;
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
    <div className="my-2 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-elevated)] overflow-hidden text-xs">
      <button
        onClick={() => setOpen(!open)}
        className="w-full flex items-center justify-between px-3 py-2 hover:bg-[var(--bg-surface)] transition-colors"
      >
        <span className="flex items-center gap-2 text-[var(--text-secondary)]">
          <Wrench className="w-3.5 h-3.5 text-[var(--accent)]" />
          <span className="font-mono-code font-medium">{tc.name}</span>
          {tc.isError && <AlertCircle className="w-3.5 h-3.5 text-[var(--danger)]" />}
        </span>
        {open ? <ChevronDown className="w-3.5 h-3.5 text-[var(--text-muted)]" /> : <ChevronRight className="w-3.5 h-3.5 text-[var(--text-muted)]" />}
      </button>
      {open && (
        <div className="px-3 pb-2.5 pt-1 border-t border-[var(--bg-surface-hover)] space-y-2 font-mono-code text-[11px]">
          <div>
            <div className="text-[var(--text-muted)] mb-0.5">{tx('Arguments :', 'Arguments:')}</div>
            <pre className="bg-[var(--bg-sidebar)] p-2 rounded-lg overflow-x-auto text-[var(--text-secondary)]">
              {JSON.stringify(tc.args, null, 2)}
            </pre>
          </div>
          {tc.output && (
            <div>
              <div className="text-[var(--text-muted)] mb-0.5">{tx('Résultat :', 'Result:')}</div>
              <pre className="bg-[var(--bg-sidebar)] p-2 rounded-lg overflow-x-auto text-[var(--text-primary)] max-h-48">
                {tc.output}
              </pre>
            </div>
          )}
        </div>
      )}
    </div>
  );
};

/** The model's reasoning while it streams: the latest lines live, the whole text on demand. */
const ThinkingBlock: React.FC<{ text: string; answering: boolean }> = ({ text, answering }) => {
  const [open, setOpen] = useState(false);
  const words = text.trim().split(/\s+/).length;
  return (
    <div className="mb-2 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-elevated)] text-xs" data-testid="thinking-block">
      <button
        onClick={() => setOpen(!open)}
        aria-expanded={open}
        className="w-full flex items-center gap-2 px-3 py-2 text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
      >
        {!answering && <Loader2 className="w-3.5 h-3.5 animate-spin text-[var(--accent)]" aria-hidden="true" />}
        <span className="font-medium">{answering ? tx('Réflexion terminée', 'Thinking done') : tx('Le modèle réfléchit…', 'The model is thinking…')}</span>
        <span className="text-[var(--text-muted)]">({words} mots)</span>
        {open ? <ChevronDown className="w-3.5 h-3.5 ml-auto" aria-hidden="true" /> : <ChevronRight className="w-3.5 h-3.5 ml-auto" aria-hidden="true" />}
      </button>
      {(open || !answering) && (
        <div
          className={`px-3 pb-2.5 whitespace-pre-wrap text-[var(--text-muted)] leading-relaxed ${open ? 'max-h-80 overflow-y-auto' : 'max-h-24 overflow-hidden flex flex-col justify-end'}`}
        >
          {open ? text : text.slice(-600)}
        </div>
      )}
    </div>
  );
};

export const ChatView: React.FC<ChatViewProps> = ({
  messages,
  streamingText,
  streamingThinking = '',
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
  }, [messages.length, streamingText, streamingTools.length, streamingThinking.length > 0]);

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
                    <div className="bg-[var(--bg-surface)] border border-[var(--border-subtle)] text-[var(--text-primary)] px-4 py-2.5 rounded-2xl text-[15px] whitespace-pre-wrap">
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
                        <MessageMarkdown content={m.content} artifacts={msgArtifacts} onOpenArtifact={onOpenArtifact} />
                      </div>

                      {/* Footer metadata */}
                      <div className="mt-2 flex items-center gap-3 text-[11px] text-[var(--text-muted)] opacity-0 group-hover:opacity-100 transition-opacity">
                        <button
                          onClick={() => copyMessage(m.id, m.content)}
                          className="flex items-center gap-1 hover:text-[var(--text-primary)]"
                        >
                          {copiedId === m.id ? <Check className="w-3 h-3 text-[var(--success)]" /> : <Copy className="w-3 h-3" />}
                          <span>{copiedId === m.id ? tx('Copié', 'Copied') : tx('Copier', 'Copy')}</span>
                        </button>
                      </div>
                      <div className="mt-1 text-[11px] text-[var(--text-muted)]">
                        <MessageUsageLine message={m} />
                        <Slot id="chat.message.footer" as="span" ctx={{ message: m }} />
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
                        className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] bg-[var(--accent)]/15 text-[var(--accent)] border border-[var(--accent)]/30"
                      >
                        <Sparkles className="w-3 h-3" />
                        Skill : {sk}
                      </span>
                    ))}
                  </div>
                )}

                {streamingThinking && <ThinkingBlock text={streamingThinking} answering={Boolean(streamingText)} />}

                {streamingTools.map((tc) => (
                  <ToolCallCard key={tc.id} tc={tc} />
                ))}

                {streamingText ? (
                  <div className="prose-chat">
                    <MessageMarkdown content={streamingText} streaming />
                  </div>
                ) : streamingThinking ? null : (
                  <div className="flex items-center gap-2 text-xs text-[var(--text-secondary)] py-2">
                    <Loader2 className="w-3.5 h-3.5 animate-spin text-[var(--accent)]" />
                    <span>{tx('Réflexion en cours…', 'Thinking…')}</span>
                  </div>
                )}
              </div>
            </div>
          )}

          <div ref={bottomRef} />
        </div>
      </div>

      {/* Bottom Sticky Composer */}
      <div className="shrink-0 px-4 sm:px-8 pb-4 pt-2 bg-gradient-to-t from-[var(--bg-main)] via-[var(--bg-main)] to-transparent">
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

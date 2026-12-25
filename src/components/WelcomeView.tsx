import { getLang, useT } from '../i18n';
import React from 'react';
import { OpenLabLogo } from './OpenLabLogo';
import { Composer } from './Composer';
import type { AIModel, Attachment, Project, Skill } from '../types';

interface WelcomeViewProps {
  /** Instead of the greeting. */
  title?: string;
  nickname: string;
  onSend: (text: string, attachments: Attachment[], explicitSkillIds: string[], eyes?: string) => void;
  isStreaming: boolean;
  models: AIModel[];
  selectedModel: string;
  onSelectModel: (id: string) => void;
  reasoningEffort: string;
  onChangeEffort: (level: string) => void;
  executionMode: 'Auto' | 'Demander' | 'Plan';
  onChangeExecutionMode: (m: 'Auto' | 'Demander' | 'Plan') => void;
  projects: Project[];
  selectedProjectId: string | null;
  onSelectProject: (id: string | null) => void;
  skills: Skill[];
}

function getDynamicGreeting(nickname: string, t: ReturnType<typeof useT>): string {
  const hour = new Date().getHours();
  const who = nickname.trim();
  if (hour >= 22 || hour < 5) return who ? `${t('welcome.night').replace(/\s*\?$/, '')}, ${who}${getLang() === 'fr' ? ' ?' : '?'}` : t('welcome.night');
  const word = hour >= 5 && hour < 12 ? t('welcome.morning') : hour >= 12 && hour < 18 ? t('welcome.afternoon') : t('welcome.evening');
  return who ? `${word}, ${who}` : word;
}

export const WelcomeView: React.FC<WelcomeViewProps> = (props) => {
  const t = useT();
  const greeting = getDynamicGreeting(props.nickname || '', t);

  return (
    <div className="flex-1 flex flex-col items-center justify-center px-6 pb-16 overflow-y-auto">
      <div className="w-full max-w-3xl flex flex-col items-center">
        {/* OpenLab Logo + Editorial Greeting */}
        <div className="flex items-center gap-3.5 mb-8">
          <OpenLabLogo size={36} />
          <h1 className="font-editorial text-[34px] sm:text-[38px] font-normal tracking-tight text-[var(--text-primary)]">
            {props.title || greeting}
          </h1>
        </div>

        {/* Central Composer */}
        <Composer
          onSend={props.onSend}
          isStreaming={props.isStreaming}
          models={props.models}
          selectedModel={props.selectedModel}
          onSelectModel={props.onSelectModel}
          reasoningEffort={props.reasoningEffort}
          onChangeEffort={props.onChangeEffort}
          executionMode={props.executionMode}
          onChangeExecutionMode={props.onChangeExecutionMode}
          projects={props.projects}
          selectedProjectId={props.selectedProjectId}
          onSelectProject={props.onSelectProject}
          skills={props.skills}
        />
      </div>
    </div>
  );
};

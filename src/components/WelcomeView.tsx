import React from 'react';
import { OpenLabLogo } from './OpenLabLogo';
import { Composer } from './Composer';
import type { AIModel, Attachment, Project, Skill } from '../types';

interface WelcomeViewProps {
  nickname: string;
  onSend: (text: string, attachments: Attachment[], explicitSkillIds: string[]) => void;
  isStreaming: boolean;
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

function getDynamicGreeting(nickname: string): string {
  const hour = new Date().getHours();
  const who = nickname.trim();
  if (hour >= 22 || hour < 5) return who ? `Encore debout, ${who} ?` : 'Encore debout ?';
  if (hour >= 5 && hour < 12) return who ? `Bonjour, ${who}` : 'Bonjour';
  if (hour >= 12 && hour < 18) return who ? `Bon après-midi, ${who}` : 'Bon après-midi';
  return who ? `Bonsoir, ${who}` : 'Bonsoir';
}

export const WelcomeView: React.FC<WelcomeViewProps> = (props) => {
  const greeting = getDynamicGreeting(props.nickname || '');

  return (
    <div className="flex-1 flex flex-col items-center justify-center px-6 pb-16 overflow-y-auto">
      <div className="w-full max-w-3xl flex flex-col items-center">
        {/* OpenLab Logo + Editorial Greeting */}
        <div className="flex items-center gap-3.5 mb-8">
          <OpenLabLogo size={36} />
          <h1 className="font-editorial text-[34px] sm:text-[38px] font-normal tracking-tight text-[#ececec]">
            {greeting}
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

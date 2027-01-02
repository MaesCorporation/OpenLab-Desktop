import { getLang, tx, useT } from '../i18n';
import React from 'react';
import { AppWindow, FileText, Globe, PenTool, Presentation } from 'lucide-react';
import { appStore, useAppStore } from '../store/appStore';
import { FolderCard } from './FolderAccess';
import { OpenLabLogo } from './OpenLabLogo';
import { Composer } from './Composer';
import type { AIModel, Attachment, Project, Skill } from '../types';

interface WelcomeViewProps {
  /** The home of Code: what to build, and five ways to start. */
  code?: boolean;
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

const TILES = () =>
  [
    ['app', AppWindow, 'Application', tx('Crée une application qui…', 'Create an application that…')],
    ['site', Globe, tx('Site web', 'Website'), tx('Crée un site web pour…', 'Create a website for…')],
    ['design', PenTool, 'Design', tx('Dessine l’écran de…', 'Design the screen of…')],
    ['slides', Presentation, 'Slides', tx('Prépare une présentation sur…', 'Prepare a presentation about…')],
    ['report', FileText, tx('Rapport', 'Report'), tx('Écris un rapport sur…', 'Write a report about…')],
  ] as const;

export const WelcomeView: React.FC<WelcomeViewProps> = (props) => {
  const t = useT();
  const greeting = props.code ? tx('Que voulez-vous construire ?', 'What do you want to build?') : getDynamicGreeting(props.nickname || '', t);
  const kind = useAppStore((s) => s.kind);
  const tiles = TILES();

  return (
    <div className="flex-1 flex flex-col items-center justify-center px-6 pb-16 overflow-y-auto">
      <div className="w-full max-w-3xl flex flex-col items-center">
        {/* OpenLab Logo + Editorial Greeting */}
        <div className="flex items-center gap-3.5 mb-8">
          <OpenLabLogo size={36} />
          <h1 className="font-editorial text-[34px] sm:text-[38px] font-normal tracking-tight text-[var(--text-primary)]">
            {greeting}
          </h1>
        </div>

        <FolderCard />
        {/* Central Composer */}
        <Composer
          placeholder={props.code ? (tiles.find((x) => x[0] === kind) || tiles[0])[3] : undefined}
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
        {props.code && (
          <div role="group" aria-label={tx('Que construire ?', 'What to build?')} className="mt-6 w-full grid grid-cols-5 gap-3" data-testid="code-tiles">
            {tiles.map(([id, Icon, label]) => (
              <button
                key={id}
                type="button"
                aria-pressed={kind === id}
                data-kind={id}
                onClick={() => {
                  appStore.set({ kind: kind === id ? '' : id });
                  document.querySelector<HTMLTextAreaElement>('textarea')?.focus();
                }}
                className={`min-w-0 py-5 px-1 flex flex-col items-center gap-2.5 rounded-xl border text-[13px] text-[var(--text-primary)] transition-colors ${kind === id ? 'border-[var(--accent)] bg-[var(--accent)]/5' : 'border-[var(--border-subtle)] hover:bg-[var(--bg-elevated)]'}`}
              >
                <Icon className={`w-6 h-6 ${kind === id ? 'text-[var(--accent)]' : 'text-[var(--text-secondary)]'}`} strokeWidth={1.5} aria-hidden="true" />
                <span className="truncate max-w-full">{label}</span>
              </button>
            ))}
          </div>
        )}
      </div>
    </div>
  );
};

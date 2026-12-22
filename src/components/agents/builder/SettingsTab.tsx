// Every setting of the agent in plain words, one subject after the other.
import React, { useEffect, useState } from 'react';
import { MessageSquare, Puzzle } from 'lucide-react';
import type { AgentTrial, AIModel, Project, Skill, SkillAbout, SkillFile } from '../../../types';
import { api } from '../../../services/api';
import { tx } from '../../../i18n';
import { useDialog } from '../../dialog';
import { SkillFacts } from '../../skills/SkillFacts';
import { FileList, originText } from '../../skills/SkillPreview';
import { btn, field, panel } from '../../ui';
import {
  Check,
  ContextFields,
  ControlFields,
  FallbackFields,
  InitiativeChoice,
  Label,
  MissionFields,
  ModelFields,
  ProactivityFields,
  SourceFields,
} from '../AgentFields';
import type { Spec, TabProps } from './shared';
import { Trial } from './SimpleTab';

/** One request with this skill, in the closed box: no network, no key, and what it writes is erased. */
export const SkillTrial: React.FC<{ onTry: (prompt: string) => Promise<AgentTrial> }> = ({ onTry }) => {
  const [prompt, setPrompt] = useState('');
  const [trial, setTrial] = useState<AgentTrial | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const run = async () => {
    setBusy(true);
    setError('');
    setTrial(null);
    try {
      setTrial(await onTry(prompt.trim()));
    } catch (e: any) {
      setError(e.message || String(e));
    } finally {
      setBusy(false);
    }
  };
  return (
    <section className={`${panel} p-3 space-y-2`} data-testid="skill-trial">
      <h3 className="text-[13px] font-medium text-[var(--text-primary)]">{tx('Essayer en bac à sable', 'Try it in the sandbox')}</h3>
      <p className="text-xs text-[var(--text-secondary)]">
        {tx('Sans réseau pour ses scripts, sans vos clés, et rien n’est gardé.', 'No network for its scripts, none of your keys, and nothing is kept.')}
      </p>
      <div className="flex flex-wrap gap-2">
        <input
          value={prompt}
          onChange={(e) => setPrompt(e.target.value)}
          aria-label={tx('Demande pour l’essai', 'Request for the trial')}
          placeholder={tx('Une demande où ce skill sert', 'A request where this skill is useful')}
          className={`${field} flex-1 !w-auto min-w-52`}
        />
        <button type="button" onClick={run} disabled={busy || !prompt.trim()} className={btn.secondary} data-testid="skill-try">
          {busy ? tx('Essai en cours…', 'Trying…') : tx('Essayer', 'Try')}
        </button>
      </div>
      {error && <p className="text-xs text-[var(--danger)]">{error}</p>}
      {trial && <Trial trial={trial} />}
    </section>
  );
};

/** Before a skill from elsewhere is given: where it comes from, what it holds. Never said to be safe. */
export const SkillGate: React.FC<{
  skill: Skill;
  /** Its scripts run without a question: full freedom, or a rule for them. */
  alone: boolean;
  onGive: () => void;
  onClose: () => void;
  onTry?: (id: string, prompt: string) => Promise<AgentTrial>;
}> = ({ skill, alone, onGive, onClose, onTry }) => {
  const dialog = useDialog(true, onClose);
  const [files, setFiles] = useState<SkillFile[] | null>(null);
  const [about, setAbout] = useState<SkillAbout | null>(null);
  const [error, setError] = useState('');
  const e = skill.external!;
  useEffect(() => {
    api
      .skillContent(skill.id)
      .then((r) => setFiles(r.files))
      .catch((x) => setError(x.message));
    api
      .skillText(skill.id)
      .then((r) => setAbout(r.about))
      .catch((x) => setError(x.message));
  }, [skill.id]);
  const level = {
    low: tx('Instructions seulement', 'Instructions only'),
    medium: tx('À lire avant de donner', 'To be read before giving it'),
    high: tx('Contient des scripts', 'Holds scripts'),
  }[e.level];
  return (
    <div className="fixed inset-0 z-50 bg-black/50 flex items-center justify-center p-4" onMouseDown={(x) => x.target === x.currentTarget && onClose()}>
      <div
        ref={dialog}
        tabIndex={-1}
        role="dialog"
        aria-modal="true"
        aria-label={skill.name}
        data-testid="skill-gate"
        className="w-full max-w-xl max-h-[85vh] flex flex-col rounded-[var(--radius-dialog)] border border-[var(--border-subtle)] bg-[var(--bg-elevated)] shadow-lg"
      >
        <header className="px-5 pt-4 pb-3">
          <h2 className="text-base font-semibold text-[var(--text-primary)]">
            {tx(`Donner « ${skill.name} » à cet agent ?`, `Give “${skill.name}” to this agent?`)}
          </h2>
          <p className="text-xs text-[var(--text-secondary)]">
            {originText(e.origin)} · {level}
          </p>
        </header>
        <div className="flex-1 min-h-0 overflow-y-auto px-5 pb-4 space-y-3 text-[13px] text-[var(--text-primary)]">
          <p>{skill.description}</p>
          {e.scripts.length > 0 && (
            <p>
              {alone
                ? tx(
                    `Cet agent lancera seul ses scripts (${e.scripts.join(', ')}), dans le bac à sable : c’est la liberté que vous lui avez donnée.`,
                    `This agent will run its scripts (${e.scripts.join(', ')}) alone, in the sandbox: this is the freedom you gave it.`
                  )
                : tx(
                    `Ses scripts (${e.scripts.join(', ')}) vous demandent votre accord à chaque lancement.`,
                    `Its scripts (${e.scripts.join(', ')}) ask for your consent each time they run.`
                  )}
            </p>
          )}
          {about && <SkillFacts about={about} />}
          {onTry && <SkillTrial onTry={(prompt) => onTry(skill.id, prompt)} />}
          {error && <p className="text-[var(--danger)]">{error}</p>}
          {files && <FileList files={files} openFirst />}
        </div>
        <footer className="px-5 py-3 border-t border-[var(--border-subtle)] flex justify-end gap-2">
          <button type="button" onClick={onClose} className={btn.secondary}>
            {tx('Annuler', 'Cancel')}
          </button>
          <button type="button" onClick={onGive} className={btn.primary} data-testid="skill-gate-give">
            {tx('Donner à cet agent', 'Give to this agent')}
          </button>
        </footer>
      </div>
    </div>
  );
};

/** Does it run the scripts of its skills without asking? */
export const runsAlone = ({ freedom, perms }: Pick<Spec, 'freedom' | 'perms'>) => {
  const rule = perms.skill_exec_;
  return typeof rule === 'object' ? freedom.level !== 'read' : freedom.level === 'free' && !rule;
};

/** Skills of the user's own go through; those from elsewhere are shown first. */
export function useSkillGate(skills: Skill[], spec: Spec, set: TabProps['set'], onTry?: (id: string, prompt: string) => Promise<AgentTrial>) {
  const [asked, setAsked] = useState<Skill | null>(null);
  const change = (patch: Partial<Spec>) => {
    const added = patch.skill_ids?.find((id) => !spec.skill_ids.includes(id));
    const skill = added && skills.find((s) => s.id === added);
    if (skill && skill.external) setAsked(skill);
    else set(patch);
  };
  const gate = asked && (
    <SkillGate
      skill={asked}
      alone={runsAlone(spec)}
      onTry={onTry}
      onClose={() => setAsked(null)}
      onGive={() => (set({ skill_ids: [...spec.skill_ids, asked.id] }), setAsked(null))}
    />
  );
  return { change, gate };
}

const Part: React.FC<{ title: string; id: string; children: React.ReactNode }> = ({ title, id, children }) => (
  <section className={`${panel} p-4`} data-section={id}>
    <h2 className="mb-3 text-sm font-semibold text-[var(--text-primary)]">{title}</h2>
    {children}
  </section>
);

export const SettingsTab: React.FC<
  TabProps & { models: AIModel[]; projects: Project[]; skills: Skill[]; existing: boolean; onOpenChannels: () => void; onOpenSkills: () => void }
> = ({ spec, set, models, projects, skills, existing, onOpenChannels, onOpenSkills }) => {
  const { change, gate } = useSkillGate(skills, spec, set);
  return (
    <div className="grid grid-cols-1 lg:grid-cols-2 gap-5 items-start" data-testid="builder-settings">
      <div className="space-y-5 min-w-0">
        <Part id="mission" title={tx('Nom et mission', 'Name and mission')}>
          <MissionFields draft={spec} set={set} />
        </Part>
        <Part id="brain" title={tx('Modèle', 'Model')}>
          <ModelFields draft={spec} set={set} models={models} />
          <div className="mt-4">
            <FallbackFields draft={spec} set={set} models={models} />
          </div>
        </Part>
        <Part id="work" title={tx('Tâche', 'Task')}>
          <div className="space-y-3">
            {!existing && (
              <Label label={tx('Objectif principal', 'Main goal')}>
                <input data-testid="agent-goal" value={spec.goal} onChange={(e) => set({ goal: e.target.value })} className={field} />
              </Label>
            )}
            <Check
              checked={spec.task.on}
              testId="agent-task-on"
              onChange={(on) => set({ task: { ...spec.task, on, prompt: spec.task.prompt || spec.mission } })}
              label={tx('Il travaille seul, à heure fixe', 'It works by itself, at a set time')}
            />
            {spec.task.on && (
              <>
                <Label label={tx('Consigne', 'Instruction')}>
                  <textarea
                    data-testid="agent-task"
                    rows={3}
                    value={spec.task.prompt}
                    onChange={(e) => set({ task: { ...spec.task, prompt: e.target.value } })}
                    placeholder={tx('Ce qu’il doit faire à chaque fois', 'What it must do each time')}
                    className={field}
                  />
                </Label>
                <Label label={tx('Quand ?', 'When?')} help={tx('Une phrase suffit : « chaque lundi à 9h ».', 'A sentence is enough: “every monday at 9am”.')}>
                  <input
                    data-testid="agent-schedule"
                    value={spec.task.schedule}
                    onChange={(e) => set({ task: { ...spec.task, schedule: e.target.value } })}
                    className={field}
                  />
                </Label>
              </>
            )}
          </div>
        </Part>
        {!existing && (
          <Part id="sources" title={tx('Sources à surveiller', 'Sources to watch')}>
            <SourceFields sources={spec.sources} onChange={(sources) => set({ sources })} />
          </Part>
        )}
        <Part id="rhythm" title={tx('Initiative', 'Initiative')}>
          <InitiativeChoice draft={spec} set={set} />
          <div className="mt-4">
            <ProactivityFields draft={spec} set={set} details />
          </div>
        </Part>
      </div>
      <div className="space-y-5 min-w-0">
        <Part id="limits" title={tx('Outils, approbations et budget', 'Tools, consent and budget')}>
          <ControlFields draft={spec} set={set} />
        </Part>
        <Part id="context" title={tx('Projets, dossiers, skills et mémoire', 'Projects, folders, skills and memory')}>
          <ContextFields draft={spec} set={change} models={models} projects={projects} skills={skills} />
          <button type="button" onClick={onOpenSkills} className={`${btn.ghost} mt-3`}>
            <Puzzle className="w-4 h-4" aria-hidden="true" /> {tx('Trouver d’autres skills', 'Find other skills')}
          </button>
        </Part>
        <Part id="channel" title={tx('Canal', 'Channel')}>
          <p className="text-[13px] text-[var(--text-secondary)]">
            {tx(
              'Il vous écrit dans OpenLab. Pour lui parler depuis votre téléphone, reliez un canal une fois l’agent créé.',
              'It writes to you in OpenLab. To talk to it from your phone, connect a channel once the agent is created.'
            )}
          </p>
          <button type="button" onClick={onOpenChannels} className={`${btn.secondary} mt-3`}>
            <MessageSquare className="w-4 h-4" aria-hidden="true" /> {tx('Voir les canaux', 'See the channels')}
          </button>
        </Part>
      </div>
      {gate}
    </div>
  );
};

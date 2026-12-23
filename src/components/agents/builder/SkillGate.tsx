// A skill is shown before it is given: where it comes from, what it holds, and a trial in the closed box.
import React, { useEffect, useState } from 'react';
import type { AgentTrial, Skill, SkillAbout, SkillFile } from '../../../types';
import { api } from '../../../services/api';
import { tx } from '../../../i18n';
import { useDialog } from '../../dialog';
import { SkillFacts } from '../../skills/SkillFacts';
import { FileList, originText } from '../../skills/SkillPreview';
import { btn, field, panel } from '../../ui';
import { giving, scriptsBy, type Spec, type TabProps } from './shared';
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
  runs: ReturnType<typeof scriptsBy>;
  onGive: () => void;
  onClose: () => void;
  onTry?: (id: string, prompt: string) => Promise<AgentTrial>;
}> = ({ skill, runs, onGive, onClose, onTry }) => {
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
              {runs === 'never' &&
                tx(
                  `Cet agent lira le skill sans lancer ses scripts (${e.scripts.join(', ')}) : ses réglages l’interdisent.`,
                  `This agent will read the skill without running its scripts (${e.scripts.join(', ')}): its settings forbid it.`
                )}
              {runs === 'alone' &&
                tx(
                  `Cet agent lancera seul ses scripts (${e.scripts.join(', ')}), dans le bac à sable : c’est la liberté que vous lui avez donnée.`,
                  `This agent will run its scripts (${e.scripts.join(', ')}) alone, in the sandbox: this is the freedom you gave it.`
                )}
              {runs === 'ask' &&
                tx(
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

/** Skills of the user's own go through; those from elsewhere are shown first. */
export function useSkillGate(skills: Skill[], spec: Spec, set: TabProps['set'], onTry?: (id: string, prompt: string) => Promise<AgentTrial>) {
  const [asked, setAsked] = useState<Skill | null>(null);
  const change = (patch: Partial<Spec>) => {
    const added = patch.skill_ids?.find((id) => !spec.skill_ids.includes(id));
    const skill = added && skills.find((s) => s.id === added);
    if (skill && skill.external) setAsked(skill);
    else set(skill ? { ...patch, ...giving(spec, skill) } : patch);
  };
  const gate = asked && (
    <SkillGate skill={asked} runs={scriptsBy(spec)} onTry={onTry} onClose={() => setAsked(null)} onGive={() => (set(giving(spec, asked)), setAsked(null))} />
  );
  return { change, gate };
}

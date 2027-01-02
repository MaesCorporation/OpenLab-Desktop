// The settings of an agent, by theme. The same fields make the steps of the creation and the edit screen.
import React from 'react';
import { FolderPlus, Plus, X } from 'lucide-react';
import type { AIModel, Agent, AgentOptions, Project, Skill } from '../../types';
import { tx } from '../../i18n';
import { missingModel } from '../../lib/models';
import { useAppStore } from '../../store/appStore';
import { ModelPicker } from '../ModelPicker';
import { ReasoningPicker } from '../ReasoningPicker';
import { MoneyField, RateNote } from '../MoneyField';
import { btn, field } from '../ui';
import { HuggingFaceCard } from '../HuggingFaceCard';
import { LevelChoice, LimitFields, noFreedom } from './Freedom';
import { useToolGroups } from './shared';
import type { SourceDraft } from './templates';

export type AgentDraft = Pick<
  Agent,
  | 'name'
  | 'avatar'
  | 'mission'
  | 'personality'
  | 'model'
  | 'fallback_model'
  | 'locality'
  | 'reasoning'
  | 'project_ids'
  | 'folders'
  | 'tools'
  | 'skill_ids'
  | 'execution_mode'
  | 'shared_memory'
  | 'daily_cap_usd'
  | 'max_searches'
  | 'proactivity'
  | 'template'
  | 'system'
  | 'flow'
  | 'helpers'
  | 'perms'
  | 'freedom'
  | 'tool_notes'
  | 'options'
>;

/** Nothing is set: each one keeps the usual way of OpenLab. The same as cleanOptions({}) on the server. */
export const emptyOptions = (): AgentOptions => ({
  language: '',
  tone: '',
  limits: [],
  format: '',
  variables: [],
  examples: [],
  never: [],
  model_note: '',
  watch: '',
  temperature: null,
  max_tokens: 0,
  seed: null,
  auto: '',
  month_cap_usd: 0,
  alert_pct: 0,
  blocked_sites: [],
  read_only: [],
  confirm: false,
  tool_seconds: 0,
  tries: 1,
  together: false,
  keep_days: 0,
  cite: false,
  zone: '',
  delegations: 0,
  scenarios: [],
});

export const emptyDraft = (): AgentDraft => ({
  name: '',
  avatar: '',
  mission: '',
  personality: '',
  model: '',
  fallback_model: '',
  locality: 'any',
  reasoning: '',
  project_ids: [],
  folders: null,
  // None until a starting point or the user gives some: never everything by default.
  tools: [],
  skill_ids: [],
  execution_mode: 'Auto',
  shared_memory: true,
  daily_cap_usd: 0,
  max_searches: 5,
  proactivity: { enabled: false, level: 'balanced', mode: 'observe', intervalMinutes: 60, from: '08:00', to: '21:00', quiet: { enabled: false, from: '22:00', to: '08:00' } },
  template: '',
  system: '',
  flow: [],
  helpers: [],
  perms: {},
  freedom: noFreedom(),
  tool_notes: '',
  options: emptyOptions(),
});

interface Props {
  draft: AgentDraft;
  set: (patch: Partial<AgentDraft>) => void;
  models: AIModel[];
  projects: Project[];
  skills: Skill[];
}

export const Label: React.FC<{ label: string; help?: string; setting?: string; children: React.ReactNode }> = ({ label, help, setting, children }) => (
  <label className="block space-y-1.5" data-setting={setting}>
    <span className="block text-[13px] font-medium text-[var(--text-primary)]">{label}</span>
    {children}
    {help && <span className="block text-xs text-[var(--text-secondary)]">{help}</span>}
  </label>
);

export const Choice: React.FC<{ legend: string; options: { id: string; label: string; help?: string }[]; value: string; onChange: (id: string) => void }> = ({ legend, options, value, onChange }) => {
  const name = React.useId();
  return (
    <fieldset className="space-y-1.5">
      <legend className="text-[13px] font-medium text-[var(--text-primary)] mb-1.5">{legend}</legend>
      {options.map((o) => (
        <label
          key={o.id}
          className={`flex items-start gap-2.5 px-3 py-2 rounded-[var(--radius-control)] border cursor-pointer ${value === o.id ? 'border-[var(--accent)]' : 'border-[var(--border-subtle)] hover:bg-[var(--bg-surface)]'}`}
        >
          <input type="radio" name={name} checked={value === o.id} onChange={() => onChange(o.id)} className="mt-1 accent-[var(--accent)]" />
          <span className="text-[13px] text-[var(--text-primary)]">
            {o.label}
            {o.help && <span className="block text-xs text-[var(--text-secondary)]">{o.help}</span>}
          </span>
        </label>
      ))}
    </fieldset>
  );
};

const Check: React.FC<{ checked: boolean; onChange: (v: boolean) => void; label: string; help?: string; disabled?: boolean; testId?: string }> = ({ checked, onChange, label, help, disabled, testId }) => (
  <label className={`flex items-start gap-2.5 text-[13px] text-[var(--text-primary)] ${disabled ? 'opacity-60' : 'cursor-pointer'}`}>
    <input type="checkbox" data-testid={testId} checked={checked} disabled={disabled} onChange={(e) => onChange(e.target.checked)} className="mt-1 accent-[var(--accent)]" />
    <span>
      {label}
      {help && <span className="block text-xs text-[var(--text-secondary)]">{help}</span>}
    </span>
  </label>
);
export { Check };

export const MissionFields: React.FC<Pick<Props, 'draft' | 'set'>> = ({ draft, set }) => (
  <div className="space-y-4">
    <div className="grid grid-cols-[1fr_6rem] gap-3">
      <Label setting="name" label={tx('Nom', 'Name')}>
        <input data-testid="agent-name" value={draft.name} maxLength={80} onChange={(e) => set({ name: e.target.value })} placeholder={tx('Nom de l’agent', 'Name of the agent')} className={field} />
      </Label>
      <Label label={tx('Image', 'Picture')}>
        <input value={draft.avatar} maxLength={4} onChange={(e) => set({ avatar: e.target.value })} placeholder="VE" title={tx('Un emoji ou deux lettres', 'One emoji or two letters')} className={`${field} text-center`} />
      </Label>
    </div>
    <Label setting="mission" label={tx('Mission', 'Mission')} help={tx('Ce qu’il fait pour vous, et ce qu’il ne doit pas faire.', 'What it does for you, and what it must not do.')}>
      <textarea
        data-testid="agent-mission"
        rows={4}
        value={draft.mission}
        maxLength={4000}
        onChange={(e) => set({ mission: e.target.value })}
        placeholder={tx('Repérer les offres de développeur à Nantes, et me dire lesquelles valent une candidature.', 'Spot developer jobs in Nantes, and tell me which ones are worth applying to.')}
        className={field}
      />
    </Label>
  </div>
);

/** Which model answers. "On this computer only" holds for the fallback too: nothing moves online in silence. */
export const ModelFields: React.FC<Pick<Props, 'draft' | 'set' | 'models'>> = ({ draft, set, models }) => {
  const providers = useAppStore((s) => s.providerStatus);
  const defaults = useAppStore((s) => s.modelDefaults);
  const local = draft.locality === 'local';
  const isLocal = (id: string) => models.find((m) => m.fullId === id)?.isLocal ?? missingModel(id, providers).isLocal;
  return (
    <div className="space-y-2">
      <ModelPicker testId="agent-model" label={tx('Modèle', 'Model')} models={models} value={draft.model} onChange={(model) => set({ model })} where={draft.locality} empty="default" />
      <ReasoningPicker model={models.find((m) => m.fullId === (draft.model || defaults[draft.locality]))} value={draft.reasoning || ''} onChange={(reasoning) => set({ reasoning })} />
      <Check
        checked={local}
        testId="agent-local-only"
        onChange={(on) =>
          set({
            locality: on ? 'local' : 'any',
            model: on && draft.model && !isLocal(draft.model) ? '' : draft.model,
            fallback_model: on && draft.fallback_model && !isLocal(draft.fallback_model) ? '' : draft.fallback_model,
          })
        }
        label={tx('Sur cet ordinateur seulement', 'On this computer only')}
        help={tx('Rien de ce qu’il lit ne part en ligne. Son modèle et son modèle de secours sont locaux ; si aucun ne répond, il attend et vous le dit.', 'Nothing it reads goes online. Its model and its fallback are local; when none answers, it waits and tells you.')}
      />
    </div>
  );
};

/** The other way round of « on this computer only ». */
export const OnlineOnly: React.FC<Pick<Props, 'draft' | 'set' | 'models'>> = ({ draft, set, models }) =>
  draft.locality === 'local' ? null : (
    <Check
      checked={draft.locality === 'cloud'}
      onChange={(on) => set({ locality: on ? 'cloud' : 'any', ...(on && models.find((m) => m.fullId === draft.model)?.isLocal ? { model: '' } : {}), ...(on && models.find((m) => m.fullId === draft.fallback_model)?.isLocal ? { fallback_model: '' } : {}) })}
      label={tx('En ligne seulement', 'Online only')}
      help={tx('Il n’utilise jamais un modèle de cet ordinateur. Payant selon le modèle.', 'It never uses a model of this computer. Paid, depending on the model.')}
    />
  );

export const SpareFields: React.FC<Pick<Props, 'draft' | 'set' | 'models'>> = ({ draft, set, models }) => (
  <ModelPicker testId="agent-fallback" label={tx('Si ce modèle ne répond pas', 'If this model does not answer')} models={models} value={draft.fallback_model} onChange={(fallback_model) => set({ fallback_model })} where={draft.locality} empty={{ label: tx('Attendre et réessayer', 'Wait and try again') }} />
);

export const FallbackFields: React.FC<Pick<Props, 'draft' | 'set' | 'models'>> = (props) => (
  <div className="space-y-4">
    <SpareFields {...props} />
    <PersonalityField draft={props.draft} set={props.set} />
  </div>
);

export const PersonalityField: React.FC<Pick<Props, 'draft' | 'set'>> = ({ draft, set }) => (
    <Label setting="personality" label={tx('Personnalité', 'Personality')} help={tx('Son ton, sa façon de répondre, ses limites.', 'Its tone, its way of answering, its limits.')}>
      <textarea rows={3} maxLength={4000} value={draft.personality} onChange={(e) => set({ personality: e.target.value })} placeholder={tx('Direct et concis. Dit quand il n’est pas sûr.', 'Direct and brief. Says when it is not sure.')} className={field} />
    </Label>
);

export const BrainFields: React.FC<Pick<Props, 'draft' | 'set' | 'models'>> = (props) => (
  <div className="space-y-4">
    <ModelFields {...props} />
    <FallbackFields {...props} />
  </div>
);

/** Skills that fit: suggested by the starting point, chosen, or that speak of the same thing as the mission. */
function fits(s: Skill, draft: AgentDraft, suggested: string[]) {
  if (suggested.includes(s.id) || draft.skill_ids.includes(s.id)) return true;
  if (s.is_builtin) return false; // those of OpenLab are for software work: only on demand
  const said = `${draft.name} ${draft.mission}`.toLowerCase();
  return [s.name, ...s.triggers].some((w) => w.trim().length > 3 && said.includes(w.trim().toLowerCase().replace(/^\//, '')));
}

export const SkillFields: React.FC<Pick<Props, 'draft' | 'set' | 'skills'> & { suggested: string[] }> = ({ draft, set, skills, suggested }) => {
  const usable = skills.filter((s) => s.enabled);
  if (!usable.length) return null;
  const near = usable.filter((s) => fits(s, draft, suggested));
  const far = usable.filter((s) => !near.includes(s));
  const row = (s: Skill) => (
    <Check key={s.id} checked={draft.skill_ids.includes(s.id)} onChange={(on) => set({ skill_ids: on ? [...draft.skill_ids, s.id] : draft.skill_ids.filter((x) => x !== s.id) })} label={s.name} help={s.description} />
  );
  return (
    <fieldset className="space-y-2" data-testid="agent-skills">
      <legend className="text-[13px] font-medium text-[var(--text-primary)] mb-1.5">Skills</legend>
      {near.length ? near.map(row) : <p className="text-xs text-[var(--text-secondary)]">{tx('Aucun skill n’est lié à cette mission.', 'No skill goes with this mission.')}</p>}
      {far.length > 0 && (
        <details>
          <summary className="py-1 text-xs text-[var(--text-secondary)] cursor-pointer">{tx(`Avancé : ${far.length} autre(s) skill(s)`, `Advanced: ${far.length} other skill(s)`)}</summary>
          <div className="pt-2 space-y-2">{far.map(row)}</div>
        </details>
      )}
    </fieldset>
  );
};

export const ProjectFields: React.FC<Pick<Props, 'draft' | 'set' | 'projects'>> = ({ draft, set, projects }) => {
  const toggle = (list: string[], id: string, on: boolean) => (on ? [...list, id] : list.filter((x) => x !== id));
  return (
    <fieldset className="space-y-2">
      <legend className="text-[13px] font-medium text-[var(--text-primary)] mb-1.5">{tx('Projets qu’il connaît', 'Projects it knows')}</legend>
      {projects.length === 0 && <p className="text-xs text-[var(--text-secondary)]">{tx('Aucun projet. Vous pourrez en rattacher plus tard.', 'No projects. You can attach some later.')}</p>}
      {projects.map((p) => (
        <Check key={p.id} checked={draft.project_ids.includes(p.id)} onChange={(on) => set({ project_ids: toggle(draft.project_ids, p.id, on) })} label={p.name} help={tx(`${p.documents.length} document(s)`, `${p.documents.length} document(s)`)} />
      ))}
    </fieldset>
  );
};

export const FolderFields: React.FC<Pick<Props, 'draft' | 'set'>> = ({ draft, set }) => {
  const bridge = (window as any).electronAPI;
  return (
    <fieldset className="space-y-2">
      <legend className="text-[13px] font-medium text-[var(--text-primary)] mb-1.5">{tx('Dossiers qu’il peut lire', 'Folders it can read')}</legend>
      <Check
        checked={draft.folders === null}
        onChange={(on) => set({ folders: on ? null : [] })}
        label={tx('Les mêmes qu’OpenLab', 'The same as OpenLab')}
        help={tx('Ceux de Plug-ins › Connecteurs › Système de fichiers.', 'Those of Plug-ins › Connectors › File system.')}
      />
      {draft.folders !== null && (
        <div className="pl-6 space-y-1.5">
          {draft.folders.map((f) => (
            <div key={f} className="flex items-center gap-2 text-xs text-[var(--text-primary)]">
              <code className="truncate flex-1">{f}</code>
              <button type="button" aria-label={`${tx('Retirer', 'Remove')} ${f}`} onClick={() => set({ folders: draft.folders!.filter((x) => x !== f) })} className={btn.icon}>
                <X className="w-3.5 h-3.5" aria-hidden="true" />
              </button>
            </div>
          ))}
          {draft.folders.length === 0 && <p className="text-xs text-[var(--text-secondary)]">{tx('Aucun : il ne lit aucun fichier.', 'None: it reads no file.')}</p>}
          {bridge?.selectFolder && (
            <button
              type="button"
              onClick={async () => {
                const f = await bridge.selectFolder();
                if (f && !draft.folders!.includes(f)) set({ folders: [...draft.folders!, f] });
              }}
              className={btn.secondary}
            >
              <FolderPlus className="w-4 h-4" aria-hidden="true" /> {tx('Ajouter un dossier', 'Add a folder')}
            </button>
          )}
        </div>
      )}
    </fieldset>
  );
};

export const MemoryField: React.FC<Pick<Props, 'draft' | 'set'>> = ({ draft, set }) => (
  <Choice
    legend={tx('Mémoire', 'Memory')}
    value={draft.shared_memory ? 'shared' : 'own'}
    onChange={(v) => set({ shared_memory: v === 'shared' })}
    options={[
      { id: 'shared', label: tx('Votre profil, la mémoire commune, et la sienne', 'Your profile, the shared memory, and its own') },
      { id: 'own', label: tx('La sienne seulement', 'Its own only'), help: tx('Il ne sait de vous que ce que vous lui dites.', 'It only knows what you tell it.') },
    ]}
  />
);

export const ContextFields: React.FC<Props & { suggested?: string[] }> = ({ draft, set, projects, skills, suggested = [] }) => (
  <div className="space-y-5">
    <ProjectFields draft={draft} set={set} projects={projects} />
    <FolderFields draft={draft} set={set} />
    <SkillFields draft={draft} set={set} skills={skills} suggested={suggested} />
    <MemoryField draft={draft} set={set} />
  </div>
);

export const LEVEL_NAMES = () =>
  ({
    off: [tx('Aucune', 'None'), tx('Il répond seulement quand vous lui parlez.', 'It only answers when you talk to it.')],
    discreet: [tx('Discret', 'Discreet'), tx('Deux messages par jour au plus, et seulement l’important.', 'Two messages a day at most, and only what matters.')],
    balanced: [tx('Équilibré', 'Balanced'), tx('Cinq messages par jour au plus.', 'Five messages a day at most.')],
    eager: [tx('Hyperactif', 'Hyperactive'), tx('Douze messages par jour au plus, et des vérifications deux fois plus fréquentes.', 'Twelve messages a day at most, and checks twice as often.')],
  }) as const;

/** How much it may speak first, in one line. */
export const InitiativeChoice: React.FC<Pick<Props, 'draft' | 'set'>> = ({ draft, set }) => {
  const p = draft.proactivity;
  const names = LEVEL_NAMES();
  const value = p.enabled ? p.level : 'off';
  return (
    <fieldset data-testid="agent-initiative" data-setting="initiative">
      <legend className="text-[13px] font-medium text-[var(--text-primary)] mb-1.5">{tx('Initiative', 'Initiative')}</legend>
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-1.5">
        {(Object.keys(names) as (keyof typeof names)[]).map((id) => (
          <label
            key={id}
            className={`flex items-center justify-center min-h-8 px-2 rounded-[var(--radius-control)] border text-[13px] cursor-pointer has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-[var(--focus)] ${value === id ? 'border-[var(--accent)] text-[var(--text-primary)] font-medium' : 'border-[var(--border-subtle)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]'}`}
          >
            <input type="radio" name="initiative" value={id} checked={value === id} onChange={() => set({ proactivity: { ...p, enabled: id !== 'off', level: id === 'off' ? p.level : id } })} className="sr-only" />
            {names[id][0]}
          </label>
        ))}
      </div>
      <p className="mt-1.5 text-xs text-[var(--text-secondary)]">{names[value][1]}</p>
    </fieldset>
  );
};

const EVERY = [15, 30, 60, 120, 240, 720, 1440];
const Hours: React.FC<{ legend: string; help?: string; from: string; to: string; onChange: (h: { from?: string; to?: string }) => void }> = ({ legend, help, from, to, onChange }) => (
  <fieldset>
    <legend className="text-[13px] font-medium text-[var(--text-primary)] mb-1.5">{legend}</legend>
    <div className="flex items-center gap-2 text-[13px] text-[var(--text-secondary)]">
      {tx('de', 'from')}
      <input type="time" aria-label={`${legend} : ${tx('début', 'start')}`} value={from} onChange={(e) => onChange({ from: e.target.value })} className={`${field} !w-auto`} />
      {tx('à', 'to')}
      <input type="time" aria-label={`${legend} : ${tx('fin', 'end')}`} value={to} onChange={(e) => onChange({ to: e.target.value })} className={`${field} !w-auto`} />
    </div>
    {help && <p className="mt-1.5 text-xs text-[var(--text-secondary)]">{help}</p>}
  </fieldset>
);

/** When it works without a sound. Counts for all it sends by itself, with or without an initiative. */
export const QuietFields: React.FC<Pick<Props, 'draft' | 'set'>> = ({ draft, set }) => {
  const p = draft.proactivity;
  const change = (patch: Partial<typeof p>) => set({ proactivity: { ...p, ...patch } });
  return (
    <div className="space-y-4" data-setting="quiet">
      <Check
        checked={p.quiet.enabled}
        testId="agent-quiet"
        onChange={(enabled) => change({ quiet: { ...p.quiet, enabled } })}
        label={tx('Heures de silence', 'Quiet hours')}
        help={tx('Il travaille, mais ne sonne pas : ses messages attendent dans sa discussion. Une urgence sonne quand même.', 'It works, but does not ring: its messages wait in its chat. An emergency still rings.')}
      />
      {p.quiet.enabled && (
        <div className="pl-6">
          <Hours legend={tx('Silence', 'Silence')} from={p.quiet.from} to={p.quiet.to} onChange={(h) => change({ quiet: { ...p.quiet, ...h } })} />
        </div>
      )}
    </div>
  );
};

/** @param quiet false when the quiet hours are set apart */
export const ProactivityFields: React.FC<Pick<Props, 'draft' | 'set'> & { details?: boolean; quiet?: boolean }> = ({ draft, set, details = false, quiet = true }) => {
  const p = draft.proactivity;
  const change = (patch: Partial<typeof p>) => set({ proactivity: { ...p, ...patch } });
  return (
    <div className="space-y-4">
      {!details && <InitiativeChoice draft={draft} set={set} />}
      {!p.enabled && details && <p className="text-[13px] text-[var(--text-secondary)]">{tx('Choisissez d’abord un niveau d’initiative ci-dessus.', 'First choose a level of initiative above.')}</p>}
      {p.enabled && (
        <>
          <Label label={tx('Vérifier toutes les', 'Check every')} help={tx('Le modèle n’est interrogé que si quelque chose a changé.', 'The model is only asked when something changed.')}>
            <select data-testid="agent-every" value={p.intervalMinutes} onChange={(e) => change({ intervalMinutes: Number(e.target.value) })} className={`${field} !w-auto`}>
              {[...new Set([...EVERY, p.intervalMinutes])]
                .sort((a, b) => a - b)
                .map((m) => (
                  <option key={m} value={m}>
                    {m < 60 ? `${m} min` : `${Math.round((m / 60) * 10) / 10} h`}
                  </option>
                ))}
            </select>
          </Label>
          <Hours legend={tx('Heures actives', 'Active hours')} help={tx('Il ne vérifie rien en dehors.', 'It checks nothing outside them.')} from={p.from} to={p.to} onChange={(h) => change(h)} />
          {quiet && <QuietFields draft={draft} set={set} />}
          <Choice
            legend={tx('Quand il a une idée de travail utile', 'When it has an idea of useful work')}
            value={p.mode}
            onChange={(v) => change({ mode: v as typeof p.mode })}
            options={[
              { id: 'observe', label: tx('Il me la propose', 'It suggests it to me') },
              { id: 'act', label: tx('Il la lance', 'It starts it'), help: tx('Une action qui change quelque chose attend toujours votre accord.', 'An action that changes something always waits for your consent.') },
            ]}
          />
        </>
      )}
    </div>
  );
};

/** The tools one by one, in plain words. */
export const ToolList: React.FC<Pick<Props, 'draft' | 'set'>> = ({ draft, set }) => {
  const groups = useToolGroups() || [];
  return (
    <div className="space-y-2">
      <HuggingFaceCard running={groups.map((g) => g.id)} agent={{ tools: draft.tools, give: (ids) => draft.tools && set({ tools: [...new Set([...draft.tools, ...ids])] }) }} />
      {groups.map((g) => (
        <Check
          key={g.id}
          checked={draft.tools === null || draft.tools.includes(g.id)}
          disabled={draft.tools === null}
          onChange={(on) => set({ tools: on ? [...(draft.tools || []), g.id] : (draft.tools || []).filter((x) => x !== g.id) })}
          label={g.label}
          help={g.help}
        />
      ))}
      <div className="pt-2 border-t border-[var(--border-subtle)]">
        <Check checked={draft.tools === null} onChange={(on) => set({ tools: on ? null : groups.map((g) => g.id) })} label={tx('Tous, y compris ceux que vous ajouterez', 'All of them, also those you add later')} help={tx('À réserver à un agent de confiance.', 'For an agent you trust.')} />
      </div>
    </div>
  );
};

/** How free it is, and its limits when it acts alone. */
export const FreedomFields: React.FC<Pick<Props, 'draft' | 'set'>> = ({ draft, set }) => (
  <>
    <LevelChoice
      name="agent-freedom"
      value={draft.freedom.level}
      onChange={(level) => set({ freedom: { ...draft.freedom, level }, execution_mode: level === 'read' ? 'Plan' : 'Auto' })}
    />
    {draft.freedom.level === 'ask' && (
      <Check
        checked={draft.execution_mode === 'Demander'}
        onChange={(on) => set({ execution_mode: on ? 'Demander' : 'Auto' })}
        label={tx('Me demander aussi avant de lire', 'Ask me before reading too')}
      />
    )}
    {(draft.freedom.level === 'free' || Object.values(draft.perms).some((r) => typeof r === 'object')) && (
      <LimitFields id="agent-free" value={draft.freedom} onChange={(freedom) => set({ freedom })} />
    )}
  </>
);

export const BudgetField: React.FC<Pick<Props, 'draft' | 'set'>> = ({ draft, set }) => (
  <div>
    <label htmlFor="agent-budget" className="block text-[13px] font-medium text-[var(--text-primary)] mb-1.5">
      {tx('Budget par jour', 'Budget per day')}
    </label>
    <MoneyField id="agent-budget" testId="agent-budget" usd={draft.daily_cap_usd} onChange={(daily_cap_usd) => set({ daily_cap_usd })} />
    <p className="mt-1.5 text-xs text-[var(--text-secondary)]">
      {tx('Vide : pas de limite propre à cet agent. Un modèle local ne coûte rien.', 'Empty: no limit of its own. A local model costs nothing.')} <RateNote />
    </p>
  </div>
);

export const SearchesField: React.FC<Pick<Props, 'draft' | 'set'>> = ({ draft, set }) => (
  <Label
    label={tx('Recherches web par réponse, au plus', 'Web searches for each answer, at most')}
    help={tx('Au-delà, il répond avec ce qu’il a trouvé. Une requête déjà faite n’est pas renvoyée et ne compte pas.', 'Beyond that, it answers with what it found. A query already sent is not sent again and does not count.')}
  >
    <input
      type="number"
      min={1}
      max={20}
      data-testid="agent-max-searches"
      value={draft.max_searches || ''}
      onChange={(e) => set({ max_searches: Math.min(20, Math.floor(Number(e.target.value)) || 0) })}
      onBlur={() => !draft.max_searches && set({ max_searches: 5 })}
      className={`${field} !w-24`}
    />
  </Label>
);

export const ControlFields: React.FC<Pick<Props, 'draft' | 'set'>> = ({ draft, set }) => {
  const known = useToolGroups();
  const groups = known || [];
  const chosen = draft.tools === null ? [] : groups.filter((g) => draft.tools!.includes(g.id));
  return (
    <div className="space-y-5">
      <fieldset className="space-y-2" data-testid="agent-tools">
        <legend className="text-[13px] font-medium text-[var(--text-primary)] mb-1.5">{tx('Outils', 'Tools')}</legend>
        <p className="text-[13px] text-[var(--text-primary)]">
          {draft.tools === null ? tx('Tous ceux d’OpenLab', 'All those of OpenLab') : chosen.length ? chosen.map((g) => g.label).join(', ') : !known && draft.tools.length ? tx('Chargement…', 'Loading…') : tx('Aucun : il répond avec ce qu’il sait et sa mémoire.', 'None: it answers with what it knows and its memory.')}
        </p>
        <details>
          <summary className="py-1 text-xs text-[var(--text-secondary)] cursor-pointer">{tx('Voir et modifier la liste', 'See and change the list')}</summary>
          <div className="pt-2">
            <ToolList draft={draft} set={set} />
          </div>
        </details>
      </fieldset>
      <FreedomFields draft={draft} set={set} />
      <BudgetField draft={draft} set={set} />
      {(draft.tools === null || draft.tools.includes('connector_web_search')) && (
        <details data-testid="agent-advanced">
          <summary className="py-1 text-xs text-[var(--text-secondary)] cursor-pointer">{tx('Avancé', 'Advanced')}</summary>
          <div className="pt-2">
            <SearchesField draft={draft} set={set} />
          </div>
        </details>
      )}
    </div>
  );
};

const SOURCE = () =>
  ({
    rss: [tx('Flux RSS ou Atom', 'RSS or Atom feed'), 'https://…'],
    http: [tx('Page web', 'Web page'), 'https://…'],
    file: [tx('Dossier', 'Folder'), tx('Dossier autorisé dans Plug-ins › Connecteurs', 'Folder allowed in Plug-ins › Connectors')],
    github: [tx('Dépôt GitHub', 'GitHub repository'), tx('propriétaire/nom', 'owner/name')],
  }) as const;
const KEY = { rss: 'url', http: 'url', file: 'path', github: 'repo' } as const;
export const sourceValue = (s: SourceDraft) => (s.config[KEY[s.kind]] || '').trim();

/** What it watches: feeds, pages, folders, repositories. Read at regular intervals, without a model. */
export const SourceFields: React.FC<{ sources: SourceDraft[]; onChange: (s: SourceDraft[]) => void }> = ({ sources, onChange }) => {
  const bridge = (window as any).electronAPI;
  const names = SOURCE();
  const change = (i: number, s: SourceDraft) => onChange(sources.map((x, n) => (n === i ? s : x)));
  return (
    <fieldset className="space-y-2" data-testid="agent-sources">
      <legend className="text-[13px] font-medium text-[var(--text-primary)] mb-1.5">{tx('Sources à surveiller', 'Sources to watch')}</legend>
      {sources.map((s, i) => (
        <div key={i} className="flex flex-wrap items-center gap-2">
          <select value={s.kind} aria-label={tx('Genre de source', 'Kind of source')} onChange={(e) => change(i, { kind: e.target.value as SourceDraft['kind'], config: {} })} className={`${field} !w-auto`}>
            {Object.entries(names).map(([id, [label]]) => (
              <option key={id} value={id}>
                {label}
              </option>
            ))}
          </select>
          <input
            type={KEY[s.kind] === 'url' ? 'url' : 'text'}
            value={s.config[KEY[s.kind]] || ''}
            data-testid="source-value"
            aria-label={names[s.kind][0]}
            placeholder={names[s.kind][1]}
            onChange={(e) => change(i, { ...s, config: { ...s.config, [KEY[s.kind]]: e.target.value } })}
            className={`${field} flex-1 !w-auto min-w-40`}
          />
          {s.kind === 'file' && bridge?.selectFolder && (
            <button
              type="button"
              onClick={async () => {
                const path = await bridge.selectFolder();
                if (path) change(i, { ...s, config: { path } });
              }}
              className={btn.secondary}
            >
              {tx('Choisir', 'Choose')}
            </button>
          )}
          <button type="button" onClick={() => onChange(sources.filter((_, n) => n !== i))} aria-label={`${tx('Retirer', 'Remove')} ${names[s.kind][0]}`} className={btn.icon}>
            <X className="w-4 h-4" aria-hidden="true" />
          </button>
        </div>
      ))}
      {sources.length < 10 && (
        <button type="button" data-testid="add-source" onClick={() => onChange([...sources, { kind: 'rss', config: {} }])} className={btn.secondary}>
          <Plus className="w-4 h-4" aria-hidden="true" /> {tx('Ajouter une source', 'Add a source')}
        </button>
      )}
      <p className="text-xs text-[var(--text-secondary)]">{tx('Flux, page web, dossier ou dépôt GitHub. Avec une initiative, il trie les nouveautés ; sinon, il vous prévient de chacune.', 'Feed, web page, folder or GitHub repository. With an initiative, it sorts what is new; otherwise it tells you about each one.')}</p>
    </fieldset>
  );
};

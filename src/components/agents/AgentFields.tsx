// The settings of an agent, by theme. The same fields make the steps of the creation and the edit screen.
import React, { useState } from 'react';
import { FolderPlus, X } from 'lucide-react';
import type { AIModel, Agent, Project, Skill } from '../../types';
import { tx } from '../../i18n';
import { btn, field } from '../ui';
import { useToolGroups } from './shared';

export type AgentDraft = Pick<
  Agent,
  | 'name'
  | 'avatar'
  | 'mission'
  | 'personality'
  | 'model'
  | 'fallback_model'
  | 'locality'
  | 'project_ids'
  | 'folders'
  | 'tools'
  | 'skill_ids'
  | 'execution_mode'
  | 'shared_memory'
  | 'daily_cap_usd'
  | 'proactivity'
  | 'template'
>;

export const emptyDraft = (): AgentDraft => ({
  name: '',
  avatar: '',
  mission: '',
  personality: '',
  model: '',
  fallback_model: '',
  locality: 'any',
  project_ids: [],
  folders: null,
  tools: null,
  skill_ids: [],
  execution_mode: 'Auto',
  shared_memory: true,
  daily_cap_usd: 0,
  proactivity: { enabled: false, level: 'balanced', mode: 'observe', intervalMinutes: 60, from: '08:00', to: '21:00' },
  template: '',
});

interface Props {
  draft: AgentDraft;
  set: (patch: Partial<AgentDraft>) => void;
  models: AIModel[];
  projects: Project[];
  skills: Skill[];
}

export const Label: React.FC<{ label: string; help?: string; children: React.ReactNode }> = ({ label, help, children }) => (
  <label className="block space-y-1.5">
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

const Check: React.FC<{ checked: boolean; onChange: (v: boolean) => void; label: string; help?: string; disabled?: boolean }> = ({ checked, onChange, label, help, disabled }) => (
  <label className={`flex items-start gap-2.5 text-[13px] text-[var(--text-primary)] ${disabled ? 'opacity-60' : 'cursor-pointer'}`}>
    <input type="checkbox" checked={checked} disabled={disabled} onChange={(e) => onChange(e.target.checked)} className="mt-1 accent-[var(--accent)]" />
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
      <Label label={tx('Nom', 'Name')}>
        <input data-testid="agent-name" value={draft.name} maxLength={80} onChange={(e) => set({ name: e.target.value })} placeholder={tx('Veille emploi', 'Job watch')} className={field} />
      </Label>
      <Label label={tx('Image', 'Picture')}>
        <input value={draft.avatar} maxLength={4} onChange={(e) => set({ avatar: e.target.value })} placeholder="VE" title={tx('Un emoji ou deux lettres', 'One emoji or two letters')} className={`${field} text-center`} />
      </Label>
    </div>
    <Label label={tx('Mission', 'Mission')} help={tx('Ce qu’il fait pour vous, et ce qu’il ne doit pas faire.', 'What it does for you, and what it must not do.')}>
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

export const BrainFields: React.FC<Pick<Props, 'draft' | 'set' | 'models'>> = ({ draft, set, models }) => {
  const fits = (m: AIModel) => draft.locality === 'any' || m.isLocal === (draft.locality === 'local');
  const list = [...models].filter(fits).sort((a, b) => Number(b.isLocal) - Number(a.isLocal) || a.name.localeCompare(b.name));
  const options = (empty: string) => (
    <>
      <option value="">{empty}</option>
      {list.map((m) => (
        <option key={m.fullId} value={m.fullId}>
          {m.name} · {m.isLocal ? 'local' : tx('en ligne', 'online')}
        </option>
      ))}
    </>
  );
  return (
    <div className="space-y-4">
      <Choice
        legend={tx('Où travaille-t-il ?', 'Where does it work?')}
        value={draft.locality}
        onChange={(v) => {
          const locality = v as Agent['locality'];
          const ok = (id: string) => locality === 'any' || models.find((m) => m.fullId === id)?.isLocal === (locality === 'local');
          set({ locality, model: ok(draft.model) ? draft.model : '', fallback_model: ok(draft.fallback_model) ? draft.fallback_model : '' });
        }}
        options={[
          { id: 'local', label: tx('Sur cet ordinateur seulement', 'On this computer only'), help: tx('Rien de ce qu’il lit ne part en ligne.', 'Nothing it reads goes online.') },
          { id: 'any', label: tx('Au mieux', 'Wherever suits'), help: tx('Le modèle que vous choisissez, local ou en ligne.', 'The model you choose, local or online.') },
          { id: 'cloud', label: tx('En ligne seulement', 'Online only'), help: tx('Payant selon le modèle.', 'Paid, depending on the model.') },
        ]}
      />
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
        <Label label={tx('Modèle', 'Model')}>
          <select data-testid="agent-model" value={draft.model} onChange={(e) => set({ model: e.target.value })} className={field}>
            {options(tx('Celui par défaut', 'The default one'))}
          </select>
        </Label>
        <Label label={tx('Si ce modèle ne répond pas', 'If this model does not answer')}>
          <select value={draft.fallback_model} onChange={(e) => set({ fallback_model: e.target.value })} className={field}>
            {options(tx('Attendre et réessayer', 'Wait and try again'))}
          </select>
        </Label>
      </div>
      {list.length === 0 && <p className="text-xs text-[var(--warning)]">{tx('Aucun modèle de ce genre n’est disponible. Ajoutez-en un dans Paramètres › Fournisseurs et modèles.', 'No such model is available. Add one in Settings › Providers and models.')}</p>}
      <Label label={tx('Personnalité', 'Personality')} help={tx('Son ton, sa façon de répondre, ses limites.', 'Its tone, its way of answering, its limits.')}>
        <textarea rows={3} maxLength={4000} value={draft.personality} onChange={(e) => set({ personality: e.target.value })} placeholder={tx('Direct et concis. Dit quand il n’est pas sûr.', 'Direct and brief. Says when it is not sure.')} className={field} />
      </Label>
    </div>
  );
};

export const ContextFields: React.FC<Props> = ({ draft, set, projects, skills }) => {
  const bridge = (window as any).electronAPI;
  const toggle = (list: string[], id: string, on: boolean) => (on ? [...list, id] : list.filter((x) => x !== id));
  return (
    <div className="space-y-5">
      <fieldset className="space-y-2">
        <legend className="text-[13px] font-medium text-[var(--text-primary)] mb-1.5">{tx('Projets qu’il connaît', 'Projects it knows')}</legend>
        {projects.length === 0 && <p className="text-xs text-[var(--text-secondary)]">{tx('Aucun projet. Vous pourrez en rattacher plus tard.', 'No projects. You can attach some later.')}</p>}
        {projects.map((p) => (
          <Check key={p.id} checked={draft.project_ids.includes(p.id)} onChange={(on) => set({ project_ids: toggle(draft.project_ids, p.id, on) })} label={p.name} help={tx(`${p.documents.length} document(s)`, `${p.documents.length} document(s)`)} />
        ))}
      </fieldset>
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
      {skills.some((s) => s.enabled) && (
        <fieldset className="space-y-2">
          <legend className="text-[13px] font-medium text-[var(--text-primary)] mb-1.5">{tx('Skills toujours utilisés', 'Skills always used')}</legend>
          {skills
            .filter((s) => s.enabled)
            .map((s) => (
              <Check key={s.id} checked={draft.skill_ids.includes(s.id)} onChange={(on) => set({ skill_ids: toggle(draft.skill_ids, s.id, on) })} label={s.name} help={s.description} />
            ))}
        </fieldset>
      )}
      <Choice
        legend={tx('Mémoire', 'Memory')}
        value={draft.shared_memory ? 'shared' : 'own'}
        onChange={(v) => set({ shared_memory: v === 'shared' })}
        options={[
          { id: 'shared', label: tx('Votre profil, la mémoire commune, et la sienne', 'Your profile, the shared memory, and its own') },
          { id: 'own', label: tx('La sienne seulement', 'Its own only'), help: tx('Il ne sait de vous que ce que vous lui dites.', 'It only knows what you tell it.') },
        ]}
      />
    </div>
  );
};

export const ProactivityFields: React.FC<Pick<Props, 'draft' | 'set'>> = ({ draft, set }) => {
  const p = draft.proactivity;
  const change = (patch: Partial<typeof p>) => set({ proactivity: { ...p, ...patch } });
  return (
    <div className="space-y-4">
      <Check
        checked={p.enabled}
        onChange={(enabled) => change({ enabled })}
        label={tx('Il peut prendre l’initiative de me parler', 'It may talk to me first')}
        help={tx(
          'Il regarde régulièrement ses objectifs, ses tâches et ses sources. Le modèle n’est interrogé que si quelque chose a changé.',
          'It regularly looks at its goals, tasks and sources. The model is only asked when something changed.'
        )}
      />
      {p.enabled && (
        <>
          <Choice
            legend={tx('À quel point peut-il m’interrompre ?', 'How much may it interrupt me?')}
            value={p.level}
            onChange={(v) => change({ level: v as typeof p.level })}
            options={[
              { id: 'discreet', label: tx('Discret', 'Discreet'), help: tx('Deux messages par jour au plus, et seulement l’important.', 'Two messages a day at most, and only what matters.') },
              { id: 'balanced', label: tx('Équilibré', 'Balanced'), help: tx('Cinq messages par jour au plus.', 'Five messages a day at most.') },
              { id: 'eager', label: tx('Très présent', 'Very present'), help: tx('Douze messages par jour au plus, vérifications deux fois plus fréquentes.', 'Twelve messages a day at most, checks twice as often.') },
            ]}
          />
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <Label label={tx('Vérifier toutes les', 'Check every')}>
              <select value={p.intervalMinutes} onChange={(e) => change({ intervalMinutes: Number(e.target.value) })} className={field}>
                {[15, 30, 60, 120, 240, 720, 1440].map((m) => (
                  <option key={m} value={m}>
                    {m < 60 ? `${m} min` : `${m / 60} h`}
                  </option>
                ))}
              </select>
            </Label>
            <Label label={tx('À partir de', 'From')}>
              <input type="time" value={p.from} onChange={(e) => change({ from: e.target.value })} className={field} />
            </Label>
            <Label label={tx('Jusqu’à', 'Until')}>
              <input type="time" value={p.to} onChange={(e) => change({ to: e.target.value })} className={field} />
            </Label>
          </div>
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

export const ControlFields: React.FC<Pick<Props, 'draft' | 'set'>> = ({ draft, set }) => {
  const groups = useToolGroups();
  const [cap, setCap] = useState(String(draft.daily_cap_usd || ''));
  return (
    <div className="space-y-5">
      <fieldset className="space-y-2">
        <legend className="text-[13px] font-medium text-[var(--text-primary)] mb-1.5">{tx('Outils', 'Tools')}</legend>
        <Check checked={draft.tools === null} onChange={(on) => set({ tools: on ? null : groups.map((g) => g.id) })} label={tx('Tous ceux d’OpenLab', 'All those of OpenLab')} />
        {draft.tools !== null && (
          <div className="pl-6 space-y-2">
            {groups.map((g) => (
              <Check
                key={g.id}
                checked={draft.tools!.includes(g.id)}
                onChange={(on) => set({ tools: on ? [...draft.tools!, g.id] : draft.tools!.filter((x) => x !== g.id) })}
                label={g.label}
                help={g.help}
              />
            ))}
          </div>
        )}
      </fieldset>
      <Choice
        legend={tx('Ce qu’il peut faire', 'What it may do')}
        value={draft.execution_mode}
        onChange={(v) => set({ execution_mode: v as Agent['execution_mode'] })}
        options={[
          { id: 'Auto', label: tx('Lire librement, et agir avec mon accord', 'Read freely, and act with my consent') },
          { id: 'Demander', label: tx('Demander avant chaque outil', 'Ask before every tool') },
          { id: 'Plan', label: tx('Lire seulement', 'Read only') },
        ]}
      />
      <Label label={tx('Budget par jour (USD)', 'Budget per day (USD)')} help={tx('Vide : pas de limite propre à cet agent. Un modèle local ne coûte rien.', 'Empty: no limit of its own. A local model costs nothing.')}>
        <input
          type="number"
          min="0"
          step="0.1"
          value={cap}
          onChange={(e) => {
            setCap(e.target.value);
            set({ daily_cap_usd: Math.max(0, Number(e.target.value) || 0) });
          }}
          className={`${field} max-w-40`}
        />
      </Label>
    </div>
  );
};

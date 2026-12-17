// What a project is: its name, its goal, its state, and what its chats are told.
import React, { useState } from 'react';
import type { AIModel, Project } from '../../types';
import { api } from '../../services/api';
import { tx } from '../../i18n';
import { btn, field } from '../ui';
import { COLORS, Failure, ProjectIcon, STATUS, STATUSES } from './shared';

const FIELDS = ['name', 'goal', 'description', 'status', 'color', 'system_prompt', 'default_model'] as const;
const blank: Partial<Project> = { name: '', goal: '', description: '', status: 'active', color: '', system_prompt: '', default_model: '' };

export const ProjectForm: React.FC<{ project?: Project; models: AIModel[]; onSaved: (list: Project[], id: string) => void; onCancel?: () => void }> = ({ project, models, onSaved, onCancel }) => {
  const from = project || blank;
  const [draft, setDraft] = useState<Partial<Project>>(from);
  const [state, setState] = useState<'' | 'busy' | 'saved'>('');
  const [error, setError] = useState('');
  const set = (patch: Partial<Project>) => {
    setDraft({ ...draft, ...patch });
    setState('');
  };
  const changed = FIELDS.some((k) => (draft[k] || '') !== (from[k] || ''));
  const label = 'block text-[13px] font-medium text-[var(--text-primary)] space-y-1';
  const help = 'block font-normal text-[var(--text-secondary)]';
  return (
    <form
      className="space-y-4"
      data-testid="project-form"
      onSubmit={async (e) => {
        e.preventDefault();
        if (!draft.name?.trim()) return setError(tx('Donnez un nom au projet.', 'Give the project a name.'));
        setState('busy');
        setError('');
        try {
          const res = await api.saveProject({ id: project?.id, ...Object.fromEntries(FIELDS.map((k) => [k, draft[k] || ''])), status: draft.status || 'active' });
          setState('saved');
          onSaved(res.projects, res.project.id);
        } catch (err: any) {
          setState('');
          setError(err.message || String(err));
        }
      }}
    >
      <label className={label}>
        {tx('Nom', 'Name')}
        <input autoFocus={!project} value={draft.name || ''} maxLength={160} onChange={(e) => set({ name: e.target.value })} className={`${field} font-normal`} data-testid="project-name" />
      </label>
      <label className={label}>
        {tx('Objectif', 'Goal')}
        <span className={help}>{tx('Ce que vous voulez obtenir. Les discussions du projet le connaissent.', 'What you want to reach. The chats of the project know it.')}</span>
        <textarea rows={2} value={draft.goal || ''} onChange={(e) => set({ goal: e.target.value })} className={`${field} font-normal`} data-testid="project-goal" />
      </label>
      {project && (
        <label className={label}>
          Description
          <input value={draft.description || ''} onChange={(e) => set({ description: e.target.value })} className={`${field} font-normal`} />
        </label>
      )}
      <label className={label}>
        {tx('Consignes', 'Instructions')}
        <span className={help}>{tx('Facultatif. Données au modèle dans toutes les discussions de ce projet.', 'Optional. Given to the model in every chat of this project.')}</span>
        <textarea rows={project ? 6 : 3} value={draft.system_prompt || ''} onChange={(e) => set({ system_prompt: e.target.value })} className={`${field} font-normal`} />
      </label>
      {project && (
        <label className={label}>
          {tx('État', 'State')}
          <select value={draft.status} onChange={(e) => set({ status: e.target.value as Project['status'] })} className={`${field} font-normal`}>
            {STATUSES.map((s) => (
              <option key={s} value={s}>
                {STATUS[s]}
              </option>
            ))}
          </select>
        </label>
      )}
      {project && (
        <label className={label}>
          {tx('Modèle des nouvelles discussions', 'Model of the new chats')}
          <select value={draft.default_model || ''} onChange={(e) => set({ default_model: e.target.value })} className={`${field} font-normal`}>
            <option value="">{tx('Celui par défaut', 'The default one')}</option>
            {models.map((m) => (
              <option key={m.fullId} value={m.fullId}>
                {m.name} · {m.providerName}
              </option>
            ))}
          </select>
        </label>
      )}
      <fieldset>
        <legend className="text-[13px] font-medium text-[var(--text-primary)] mb-1">{tx('Couleur', 'Colour')}</legend>
        <div className="flex flex-wrap gap-1">
          {Object.entries(COLORS).map(([id, c]) => (
            <label key={id || 'grey'} className={`flex items-center gap-1.5 px-2.5 py-1.5 rounded-[var(--radius-control)] border text-[13px] cursor-pointer has-focus-visible:outline-2 has-focus-visible:outline-[var(--focus)] ${(draft.color || '') === id ? 'border-[var(--border-strong)] bg-[var(--bg-surface)]' : 'border-transparent'}`}>
              <input type="radio" name="project-color" value={id} checked={(draft.color || '') === id} onChange={() => set({ color: id })} className="sr-only" />
              <ProjectIcon color={id} />
              {tx(...c.name)}
            </label>
          ))}
        </div>
      </fieldset>
      <Failure message={error} />
      <div className="flex items-center justify-end gap-2">
        {state === 'saved' && !changed && (
          <span role="status" className="text-[13px] text-[var(--text-secondary)]">
            {tx('Enregistré', 'Saved')}
          </span>
        )}
        {onCancel && (
          <button type="button" onClick={onCancel} className={btn.secondary}>
            {tx('Annuler', 'Cancel')}
          </button>
        )}
        <button type="submit" disabled={state === 'busy' || !changed} className={btn.primary} data-testid="project-save">
          {project ? tx('Enregistrer', 'Save') : tx('Créer le projet', 'Create the project')}
        </button>
      </div>
    </form>
  );
};

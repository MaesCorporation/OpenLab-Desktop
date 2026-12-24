// Studies: a team of experts for one subject, a sourced report at the end. Then the team goes away.
import React, { useCallback, useEffect, useState } from 'react';
import { BookOpen, ChartNoAxesColumn, Library, Plus, Users } from 'lucide-react';
import type { Agent, AIModel, Project, ResearchCatalog, ResearchSummary } from '../../types';
import { api } from '../../services/api';
import { tx } from '../../i18n';
import { fmtDate } from '../proactive/RunCard';
import { btn, EmptyState, Screen } from '../ui';
import { DueMark } from './Due';
import { MySpecialists } from './MySpecialists';
import { MyRecipes } from './MyRecipes';
import { NewStudy } from './NewStudy';
import { SourceLibrary } from './SourceLibrary';
import { duration, money, statusLabel } from './shared';
import { StudyRun } from './StudyRun';

/** The list, whole or for one project. */
export const StudyList: React.FC<{ studies: ResearchSummary[]; projects: Project[]; onOpen: (id: string) => void }> = ({ studies, projects, onOpen }) => (
  <ul className="divide-y divide-[var(--border-subtle)]" data-testid="study-list">
    {studies.map((s) => (
      <li key={s.id}>
        <button
          type="button"
          onClick={() => onOpen(s.id)}
          data-study={s.id}
          className="w-full text-left flex flex-wrap items-center gap-x-4 gap-y-1 px-2 py-3 rounded-[var(--radius-control)] hover:bg-[var(--bg-surface)]"
        >
          <span className="min-w-0 flex-1 basis-72">
            <span className="block text-sm font-medium text-[var(--text-primary)] truncate">{s.title}</span>
            <span className="block text-xs text-[var(--text-secondary)] truncate">
              {s.from_title ? tx(`Fait à partir de « ${s.from_title} »`, `Made from “${s.from_title}”`) : s.team.join(', ')}
            </span>
          </span>
          {s.due && <DueMark />}
          <span className="text-xs text-[var(--text-secondary)]">
            {[projects.find((p) => p.id === s.project_id)?.name, money(s.spent_usd), duration(s.elapsed_ms), fmtDate(s.updated_at)].filter(Boolean).join(' · ')}
          </span>
          <span className="inline-flex items-center gap-1.5 text-xs text-[var(--text-primary)] w-32">
            <span
              className={`w-2 h-2 rounded-full ${s.status === 'running' ? 'bg-[var(--success)]' : s.status === 'done' && !s.undone ? 'bg-[var(--accent)]' : 'bg-[var(--warning)]'}`}
              aria-hidden="true"
            />
            {s.awaiting === 'sheet' ? tx('Fiche à valider', 'Sheet to validate') : statusLabel(s.status, s.undone)}
          </span>
        </button>
      </li>
    ))}
  </ul>
);

export function useStudies() {
  const [studies, setStudies] = useState<ResearchSummary[] | null>(null);
  const load = useCallback(() => {
    api
      .listResearch()
      .then((r) => setStudies(r.studies))
      .catch(() => setStudies([]));
  }, []);
  useEffect(() => {
    load();
    let wait: ReturnType<typeof setTimeout> | undefined;
    const on = () => {
      clearTimeout(wait);
      wait = setTimeout(load, 500);
    };
    window.addEventListener('openlab:research', on);
    return () => {
      clearTimeout(wait);
      window.removeEventListener('openlab:research', on);
    };
  }, [load]);
  return studies;
}

/** What is on the screen: the list (''), a new study ('new', with its project), the specialists the user keeps ('specialists'), the library of sources ('library'), or one study. */
export interface StudyPlace {
  id: string;
  projectId?: string;
  /** A recipe to try in a new study, or a study to make a recipe from. */
  recipeId?: string;
  from?: string;
}

export const StudiesView: React.FC<{
  place: StudyPlace;
  onPlace: (p: StudyPlace) => void;
  agents: Agent[];
  models: AIModel[];
  projects: Project[];
  onTask: (d: { name: string; prompt: string }) => void;
}> = ({ place, onPlace, agents, models, projects, onTask }) => {
  const studies = useStudies();
  const [catalog, setCatalog] = useState<ResearchCatalog | null>(null);
  useEffect(() => {
    api
      .researchRoles()
      .then(setCatalog)
      .catch(() => {});
  }, []);
  if (place.id === 'new' && catalog)
    return (
      <NewStudy
        catalog={catalog}
        onCatalog={setCatalog}
        agents={agents}
        models={models}
        projects={projects}
        projectId={place.projectId}
        recipeId={place.recipeId}
        onCancel={() => onPlace({ id: '' })}
        onStarted={(s) => onPlace({ id: s.id })}
      />
    );
  if (place.id === 'specialists' && catalog)
    return <MySpecialists catalog={catalog} onCatalog={setCatalog} models={models} onBack={() => onPlace({ id: '' })} />;
  if (place.id === 'library') return <SourceLibrary onBack={() => onPlace({ id: '' })} onStudy={(id) => onPlace({ id })} />;
  if (place.id === 'recipes' && catalog)
    return (
      <MyRecipes
        catalog={catalog}
        onCatalog={setCatalog}
        from={place.from}
        onBack={() => onPlace({ id: '' })}
        onTry={(recipeId) => onPlace({ id: 'new', recipeId })}
      />
    );
  if (place.id && !['new', 'specialists', 'recipes', 'library'].includes(place.id))
    return (
      <StudyRun
        key={place.id}
        id={place.id}
        catalog={catalog}
        onCatalog={setCatalog}
        agents={agents}
        models={models}
        projects={projects}
        onBack={() => onPlace({ id: '' })}
        onOpen={(id) => onPlace({ id })}
        onRecipe={(from) => onPlace({ id: 'recipes', from })}
        onTask={onTask}
      />
    );
  const create = (
    <button type="button" onClick={() => onPlace({ id: 'new' })} className={btn.primary} data-testid="new-study-button">
      <Plus className="w-4 h-4" aria-hidden="true" /> {tx('Nouvelle étude', 'New study')}
    </button>
  );
  return (
    <Screen
      title={tx('Études', 'Studies')}
      context={tx(
        'Réunissez des experts pour étudier un sujet. Ils travaillent ensemble et vous rendent un rapport sourcé.',
        'Bring experts together to study a subject. They work together and give you a sourced report.'
      )}
      actions={
        <>
          <button type="button" onClick={() => onPlace({ id: 'specialists' })} className={btn.secondary} data-testid="my-specialists-open">
            <Users className="w-4 h-4" aria-hidden="true" /> {tx('Mes spécialistes', 'My specialists')}
          </button>
          <button type="button" onClick={() => onPlace({ id: 'recipes' })} className={btn.secondary} data-testid="my-recipes-open">
            <BookOpen className="w-4 h-4" aria-hidden="true" /> {tx('Mes recettes', 'My recipes')}
          </button>
          <button type="button" onClick={() => onPlace({ id: 'library' })} className={btn.secondary} data-testid="library-open">
            <Library className="w-4 h-4" aria-hidden="true" /> {tx('Bibliothèque de sources', 'Source library')}
          </button>
          {studies?.length ? create : null}
        </>
      }
      width="max-w-5xl"
      testId="studies"
    >
      {studies &&
        (studies.length ? (
          <StudyList studies={studies} projects={projects} onOpen={(id) => onPlace({ id })} />
        ) : (
          <EmptyState icon={<ChartNoAxesColumn className="w-7 h-7" />} title={tx('Aucune étude pour le moment', 'No study yet')} action={create} />
        ))}
    </Screen>
  );
};

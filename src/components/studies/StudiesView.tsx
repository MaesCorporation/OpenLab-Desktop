// Studies: a team of experts for one subject, a sourced report at the end. Then the team goes away.
import React, { useCallback, useEffect, useState } from 'react';
import type { Agent, AIModel, Project, ResearchCatalog, ResearchSummary } from '../../types';
import { api } from '../../services/api';
import { tx } from '../../i18n';
import { fmtDate } from '../proactive/RunCard';
import { Screen } from '../ui';
import { DueMark } from './Due';
import { back, ENTRIES, type Entry, entryIcon, entryOf } from './entries';
import { MySpecialists } from './MySpecialists';
import { MyRecipes } from './MyRecipes';
import { NewStudy } from './NewStudy';
import { SourceLibrary } from './SourceLibrary';
import { duration, money, statusLabel } from './shared';
import { Start } from './Start';
import { StudyRun } from './StudyRun';

const EntryMark: React.FC<{ results?: string[] }> = ({ results }) => {
  const id = entryOf(results);
  const Icon = entryIcon[id];
  const name = ENTRIES().find((e) => e.id === id)?.name;
  return (
    <span className="inline-flex items-center gap-1.5 w-28 text-xs text-[var(--text-secondary)]" data-entry-of={id}>
      <Icon className="w-4 h-4 shrink-0" aria-hidden="true" /> {name}
    </span>
  );
};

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
          <EntryMark results={s.gives} />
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
  /** What the person wrote on the first screen, and the way in. */
  need?: string;
  entry?: Entry;
  /** The entry was chosen by the person, not by their words. */
  own?: boolean;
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
        start={place.need && place.entry ? { need: place.need, entry: place.entry } : undefined}
        onCancel={() => onPlace(back(place))}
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
  return (
    <Screen
      title={tx('Études', 'Studies')}
      context={tx(
        'Écrivez ce que vous voulez obtenir : OpenLab fait le travail et vous rend un résultat à vérifier.',
        'Write what you want to get: OpenLab does the work and gives you a result to check.'
      )}
      width="max-w-5xl"
      testId="studies"
    >
      <Start need={place.need} entry={place.entry} onGo={(need, entry, own) => onPlace({ id: 'new', need, entry, own })} onPlace={(id) => onPlace({ id })} />
      {studies && studies.length > 0 && (
        <section className="space-y-1 pt-2" aria-label={tx('Vos travaux', 'Your work')}>
          <h2 className="text-sm font-semibold text-[var(--text-primary)]">{tx('Vos travaux', 'Your work')}</h2>
          <StudyList studies={studies} projects={projects} onOpen={(id) => onPlace({ id })} />
        </section>
      )}
    </Screen>
  );
};

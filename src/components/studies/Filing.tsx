// Where a study is kept: its project, chosen at the launch, and what stays when it is deleted.
import React from 'react';
import type { Project, ResearchStudy } from '../../types';
import { tx } from '../../i18n';
import { field, panel } from '../ui';

/** `name`: null as long as the user did not change the proposed one. */
export interface Place {
  kind: 'none' | 'new' | 'existing';
  id: string;
  name: string | null;
}

/** The first sentence of the question, short enough for the sidebar. */
export const proposedName = (question: string) => {
  const first = question
    .trim()
    .split(/[\n?!.]/)[0]
    .replace(/\s+/g, ' ')
    .trim();
  return first.length <= 60 ? first : `${first.slice(0, 60).replace(/\s+\S*$/, '')}…`;
};
/** The name of the project to create: '' when none was asked for. */
export const newName = (p: Place, question: string) => (p.kind === 'new' ? (p.name ?? proposedName(question)).trim() : '');
/** Something is still missing before the launch. */
export const unplaced = (p: Place, question: string) => (p.kind === 'new' && !newName(p, question)) || (p.kind === 'existing' && !p.id);

export const ProjectChoice: React.FC<{ value: Place; onChange: (p: Place) => void; projects: Project[]; question: string }> = ({
  value,
  onChange,
  projects,
  question,
}) => {
  const name = value.name ?? proposedName(question);
  const twin = value.kind === 'new' && projects.find((p) => p.name.trim().toLowerCase() === name.trim().toLowerCase());
  const choices = [
    ['new', tx('Créer un projet', 'Create a project'), tx('Il sera créé au lancement de l’étude.', 'It is created when the study is launched.')],
    [
      'existing',
      tx('Choisir un projet', 'Choose a project'),
      projects.length
        ? tx('L’étude et ses résultats y seront rangés.', 'The study and its results go there.')
        : tx('Aucun projet pour le moment.', 'No project yet.'),
    ],
    ['none', tx('Aucun projet', 'No project'), tx('Tout reste dans la Bibliothèque.', 'Everything stays in the Library.')],
  ] as const;
  return (
    <fieldset className="space-y-1.5" data-testid="study-place">
      <legend className="block text-[13px] font-medium text-[var(--text-primary)]">
        {tx('Où ranger l’étude et ses résultats', 'Where to keep the study and its results')}
      </legend>
      <div className="grid sm:grid-cols-3 gap-2">
        {choices.map(([kind, title, help]) => {
          const off = kind === 'existing' && !projects.length;
          return (
            <label
              key={kind}
              className={`${panel} p-3 text-[13px] ${off ? 'cursor-not-allowed' : 'cursor-pointer'} ${value.kind === kind ? '!border-[var(--accent)]' : ''}`}
            >
              <input
                type="radio"
                name="study-place"
                value={kind}
                disabled={off}
                checked={value.kind === kind}
                onChange={() => onChange({ ...value, kind })}
                className="mr-2 accent-[var(--accent)]"
              />
              <span className="font-medium text-[var(--text-primary)]">{title}</span>
              <span className="block text-xs text-[var(--text-secondary)] mt-0.5">{help}</span>
            </label>
          );
        })}
      </div>
      {value.kind === 'new' && (
        <label className="block space-y-1 max-w-xl text-[13px] text-[var(--text-primary)]">
          <span className="block">{tx('Nom du projet', 'Name of the project')}</span>
          <input
            value={name}
            maxLength={160}
            onChange={(e) => onChange({ ...value, name: e.target.value })}
            className={field}
            data-testid="study-new-project"
          />
        </label>
      )}
      {twin && (
        <p role="status" className="text-xs text-[var(--warning)]">
          {tx(
            'Un projet porte déjà ce nom. Pour y ranger l’étude, prenez « Choisir un projet ».',
            'A project already has this name. To keep the study there, take “Choose a project”.'
          )}
        </p>
      )}
      {value.kind === 'existing' && (
        <select
          value={value.id}
          onChange={(e) => onChange({ ...value, id: e.target.value })}
          aria-label={tx('Projet', 'Project')}
          className={`${field} max-w-xl`}
          data-testid="study-project"
        >
          <option value="">{tx('Choisir…', 'Choose…')}</option>
          {projects.map((p) => (
            <option key={p.id} value={p.id}>
              {p.name}
            </option>
          ))}
        </select>
      )}
    </fieldset>
  );
};

const few = (names: string[]) =>
  names.length > 5 ? `${names.slice(0, 4).join(', ')} ${tx(`et ${names.length - 4} autres`, `and ${names.length - 4} more`)}` : names.join(', ');

/** Said before a study is deleted: what goes, and what stays. */
export const leaving = ({ project_id, application, results: { artifacts, kept, lost } }: Pick<ResearchStudy, 'project_id' | 'results'> & Partial<Pick<ResearchStudy, 'application'>>) => {
  const stays = [...artifacts.map((a) => tx(`« ${a.title} »`, `“${a.title}”`)), ...kept];
  return [
    lost.length
      ? tx(
          `Effacés, sans retour possible : l’étude, son journal, ses sources et ses fichiers non gardés (${few(lost)}).`,
          `Erased, for good: the study, its journal, its sources and its files that were not kept (${few(lost)}).`
        )
      : tx('Effacés, sans retour possible : l’étude, son journal et ses sources.', 'Erased, for good: the study, its journal and its sources.'),
    stays.length > 0 &&
      (project_id
        ? tx(`Restent dans la Bibliothèque et dans leur projet : ${few(stays)}.`, `These stay in the Library and in their project: ${few(stays)}.`)
        : tx(`Restent dans la Bibliothèque : ${few(stays)}.`, `These stay in the Library: ${few(stays)}.`)),
    application &&
      tx(
        `Le dossier de l’application « ${application.title} » reste sur cet ordinateur si vous y avez écrit des données ; sinon il est effacé aussi.`,
        `The folder of the application “${application.title}” stays on this computer if you wrote data in it; otherwise it is erased too.`
      ),
    lost.length > 0 &&
      tx('Pour garder un fichier, annulez, puis choisissez « Garder » à côté de son nom.', 'To keep a file, cancel, then choose “Keep” beside its name.'),
  ]
    .filter(Boolean)
    .join(' ');
};

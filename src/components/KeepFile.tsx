// Keeps a file that was made: in the Library, or attached to a project.
import React, { useState } from 'react';
import { FolderPlus } from 'lucide-react';
import type { KeptFile, Project } from '../types';
import { api } from '../services/api';
import { tx } from '../i18n';
import { btn } from './ui';

const small = `${btn.ghost} text-xs`;

export const KeepFile: React.FC<{
  name: string;
  onKeep: (projectId: string) => Promise<{ file: KeptFile; read: boolean }>;
  onKept: (text: string) => void;
}> = ({ name, onKeep, onKept }) => {
  const [projects, setProjects] = useState<Project[] | null>(null);
  const [error, setError] = useState('');
  const keep = (projectId: string, where: string) =>
    onKeep(projectId)
      .then((r) => {
        setProjects(null);
        onKept(
          projectId && r.read
            ? tx(`Gardé dans ${where}, et lisible par ses conversations.`, `Kept in ${where}, and readable by its chats.`)
            : tx(`Gardé dans ${where}.`, `Kept in ${where}.`)
        );
      })
      .catch((e) => setError(e.message));
  if (!projects)
    return (
      <button
        onClick={() =>
          api
            .listProjects()
            .then((r) => setProjects(r.projects))
            .catch(() => setProjects([]))
        }
        className={small}
        data-testid="sandbox-keep"
        aria-label={tx(`Garder ${name}`, `Keep ${name}`)}
      >
        <FolderPlus className="w-3.5 h-3.5" aria-hidden="true" /> {tx('Garder', 'Keep')}
      </button>
    );
  return (
    <span className="flex flex-wrap items-center gap-1">
      <button onClick={() => keep('', tx('la Bibliothèque', 'the Library'))} className={small} data-testid="sandbox-keep-library">
        {tx('Dans la Bibliothèque', 'In the Library')}
      </button>
      {projects.length > 0 && (
        <select
          aria-label={tx('Garder dans un projet', 'Keep in a project')}
          value=""
          onChange={(e) =>
            keep(
              e.target.value,
              tx(`le projet « ${projects.find((p) => p.id === e.target.value)?.name} »`, `the project “${projects.find((p) => p.id === e.target.value)?.name}”`)
            )
          }
          className="min-h-8 px-2 rounded-[var(--radius-control)] bg-[var(--bg-main)] border border-[var(--border-subtle)] text-xs text-[var(--text-primary)]"
        >
          <option value="">{tx('Dans un projet…', 'In a project…')}</option>
          {projects.map((p) => (
            <option key={p.id} value={p.id}>
              {p.name}
            </option>
          ))}
        </select>
      )}
      {error && (
        <span role="alert" className="text-xs text-[var(--danger)]">
          {error}
        </span>
      )}
    </span>
  );
};

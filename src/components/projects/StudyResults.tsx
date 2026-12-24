// The studies of a project, each with what it gave: its report, its prototypes and its files.
import React, { useEffect, useState } from 'react';
import { Layers } from 'lucide-react';
import type { Artifact, LibraryFile, ResearchSummary } from '../../types';
import { api } from '../../services/api';
import { tx } from '../../i18n';
import { artifactType } from '../../lib/library';
import { FileList } from '../files/FileList';
import { fmtDate } from '../proactive/RunCard';
import { StudyList } from '../studies/StudiesView';
import { row, rowButton } from './shared';

export const StudyResults: React.FC<{
  projectId: string;
  studies: ResearchSummary[];
  /** Those of the project. */
  artifacts: Artifact[];
  version: number;
  onOpenStudy: (id: string) => void;
  onOpenArtifact: (a: Artifact) => void;
}> = ({ projectId, studies, artifacts, version, onOpenStudy, onOpenArtifact }) => {
  const [files, setFiles] = useState<LibraryFile[]>([]);
  const states = studies.map((s) => `${s.id}${s.status}${s.due}`).join();
  useEffect(() => {
    let here = true;
    const load = () =>
      api
        .files({ project: projectId })
        .then((r) => here && setFiles(r.files))
        .catch(() => {});
    void load();
    window.addEventListener('openlab:files', load);
    return () => {
      here = false;
      window.removeEventListener('openlab:files', load);
    };
  }, [projectId, version, states]);
  return (
    <div className="space-y-4">
      {studies.map((s) => {
        const made = artifacts.filter((a) => a.study_id === s.id);
        const own = files.filter((f) => f.origin?.kind === 'study' && f.origin.id === s.id);
        return (
          <div key={s.id} data-testid="study-group">
            <StudyList studies={[s]} projects={[]} onOpen={onOpenStudy} />
            {made.length + own.length > 0 && (
              <div
                role="group"
                aria-label={tx(`Résultats de « ${s.title} »`, `Results of “${s.title}”`)}
                className="ml-3 pl-3 border-l border-[var(--border-subtle)]"
                data-testid="study-results"
              >
                {made.length > 0 && (
                  <ul>
                    {made.map((a) => (
                      <li key={a.id} className={row}>
                        <button type="button" onClick={() => onOpenArtifact(a)} className={rowButton}>
                          <Layers className="w-4 h-4 shrink-0 text-[var(--text-secondary)]" aria-hidden="true" />
                          <span className="flex-1 min-w-0">
                            <span className="block text-sm text-[var(--text-primary)] truncate">{a.title}</span>
                            <span className="block text-xs text-[var(--text-secondary)] truncate">
                              {artifactType(a.type)} · v{a.current_version} · {fmtDate(a.updated_at)}
                            </span>
                          </span>
                        </button>
                      </li>
                    ))}
                  </ul>
                )}
                <FileList files={own} inProject />
              </div>
            )}
          </div>
        );
      })}
    </div>
  );
};

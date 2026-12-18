// A project that comes from a file: shown first, written only when the user agrees.
import React, { useState } from 'react';
import { TriangleAlert } from 'lucide-react';
import type { Project, ProjectPreview } from '../../types';
import { api } from '../../services/api';
import { tx } from '../../i18n';
import { fmtDate } from '../proactive/RunCard';
import { btn, field, panel } from '../ui';
import { Failure } from './shared';

type Part = 'conversations' | 'artifacts' | 'documents' | 'studies';

export const ImportProject: React.FC<{ preview: ProjectPreview; onCancel: () => void; onDone: (projects: Project[], id: string) => void }> = ({ preview: p, onCancel, onDone }) => {
  const [name, setName] = useState(p.project.name);
  const [off, setOff] = useState<Part[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const parts: { id: Part; label: string; items: string[] }[] = [
    { id: 'conversations', label: tx('Discussions', 'Chats'), items: p.conversations.map((c) => `${c.title} (${c.messages} messages)`) },
    { id: 'artifacts', label: tx('Artéfacts', 'Artifacts'), items: p.artifacts.map((a) => `${a.title} (${a.type}, ${a.versions} version${a.versions > 1 ? 's' : ''})`) },
    { id: 'documents', label: 'Documents', items: p.documents.map((d) => tx(`${d.title} (${d.chars.toLocaleString('fr-FR')} caractères)`, `${d.title} (${d.chars.toLocaleString('en-US')} characters)`)) },
    { id: 'studies', label: tx('Études', 'Studies'), items: p.studies.map((s) => (s.frozen ? tx(`${s.title} (${s.answers} réponse${s.answers > 1 ? 's' : ''})`, `${s.title} (${s.answers} answer${s.answers > 1 ? 's' : ''})`) : tx(`${s.title} (pas encore lancée)`, `${s.title} (not run yet)`))) },
  ];
  return (
    <section className={`${panel} p-4 space-y-4`} aria-labelledby="import-project" data-testid="project-preview">
      <div>
        <h2 id="import-project" className="text-base font-semibold text-[var(--text-primary)]">
          {tx('Aperçu avant import', 'Preview before the import')}
        </h2>
        <p className="text-[13px] text-[var(--text-secondary)]">
          {tx(`Exporté le ${fmtDate(p.exported_at)}. Rien n’est encore écrit. L’import crée un nouveau projet et ne touche à aucun autre.`, `Exported on ${fmtDate(p.exported_at)}. Nothing is written yet. The import makes a new project and touches no other.`)}
        </p>
      </div>
      <label className="block text-[13px] font-medium text-[var(--text-primary)] space-y-1">
        {tx('Nom du projet', 'Name of the project')}
        <input value={name} onChange={(e) => setName(e.target.value)} className={`${field} font-normal`} />
      </label>
      {p.project.goal && (
        <p className="text-[13px] text-[var(--text-primary)]">
          <span className="text-[var(--text-secondary)]">{tx('Objectif :', 'Goal:')}</span> {p.project.goal}
        </p>
      )}
      {p.project.system_prompt && (
        <div className="space-y-1">
          <p className="text-[13px] text-[var(--text-primary)]">{tx('Consignes que suivront les discussions de ce projet. Lisez-les si le fichier ne vient pas de vous :', 'Instructions the chats of this project will follow. Read them if the file does not come from you:')}</p>
          <pre tabIndex={0} aria-label={tx('Consignes', 'Instructions')} className={`${panel} max-h-40 overflow-auto p-3 text-xs whitespace-pre-wrap break-words font-mono-code text-[var(--text-primary)]`}>
            {p.project.system_prompt}
          </pre>
        </div>
      )}
      <ul className="space-y-2">
        {parts.map((x) => (
          <li key={x.id}>
            <label className="flex items-center gap-2 min-h-6 text-sm text-[var(--text-primary)]">
              <input type="checkbox" disabled={!x.items.length} checked={x.items.length > 0 && !off.includes(x.id)} onChange={(e) => setOff(e.target.checked ? off.filter((o) => o !== x.id) : [...off, x.id])} className="accent-[var(--accent)]" />
              {x.label} <span className="text-[var(--text-secondary)]">{x.items.length}</span>
            </label>
            {x.items.length > 0 && (
              <ul className="ml-6 max-h-40 overflow-y-auto text-xs text-[var(--text-secondary)]" tabIndex={x.items.length > 8 ? 0 : undefined} aria-label={x.items.length > 8 ? x.label : undefined}>
                {x.items.map((i, n) => (
                  <li key={n} className="truncate">
                    {i}
                  </li>
                ))}
              </ul>
            )}
          </li>
        ))}
      </ul>
      {p.agents.length > 0 && (
        <p className="text-[13px] text-[var(--text-secondary)]">
          {tx(`Agents du projet d’origine, non importés : ${p.agents.join(', ')}. Un agent a sa mémoire et ses autorisations, il se recrée ici.`, `Agents of the original project, not imported: ${p.agents.join(', ')}. An agent has its own memory and rights: it is made again here.`)}
        </p>
      )}
      {p.skipped.length > 0 && (
        <div className="text-[13px] text-[var(--warning)]" data-testid="import-skipped">
          <p className="flex items-center gap-1.5">
            <TriangleAlert className="w-4 h-4 shrink-0" aria-hidden="true" />
            {tx(`${p.skipped.length} élément(s) ignoré(s) :`, `${p.skipped.length} item(s) left out:`)}
          </p>
          <ul className="ml-6">
            {p.skipped.map((s, i) => (
              <li key={i}>
                {s.what} : {s.why}
              </li>
            ))}
          </ul>
        </div>
      )}
      <Failure message={error} />
      <div className="flex justify-end gap-2">
        <button type="button" onClick={onCancel} className={btn.secondary}>
          {tx('Annuler', 'Cancel')}
        </button>
        <button
          type="button"
          data-testid="confirm-import"
          disabled={busy || !name.trim()}
          onClick={async () => {
            setBusy(true);
            setError('');
            try {
              const r = await api.importProject({ token: p.token, name, parts: parts.map((x) => x.id).filter((x) => !off.includes(x)) });
              onDone(r.projects, r.id);
            } catch (e: any) {
              setError(e.message || String(e));
              setBusy(false);
            }
          }}
          className={btn.primary}
        >
          {busy ? tx('Import en cours…', 'Importing…') : tx('Importer ce projet', 'Import this project')}
        </button>
      </div>
    </section>
  );
};

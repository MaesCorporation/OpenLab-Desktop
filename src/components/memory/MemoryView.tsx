// What OpenLab knows: the user's profile, their goals, what to follow, what is remembered, the notes,
// and the Markdown files behind all of it.
import React, { useEffect, useMemo, useState } from 'react';
import { Download, FolderOpen, Search, Upload } from 'lucide-react';
import type { Agent, MemoryData, Project, WorkspaceStatus } from '../../types';
import { api, getCredentials } from '../../services/api';
import { toBase64 } from '../../lib/attachments';
import { tx } from '../../i18n';
import { btn, EmptyState, field, Screen, Tabs } from '../ui';
import { ago } from '../agents/shared';
import { FileEditor } from './FileEditor';
import { FollowUps, Goals, Memories, Proposals } from './sections';

type Tab = 'profile' | 'goals' | 'follow' | 'memories' | 'notes' | 'files';

interface Props {
  projects: Project[];
  agents: Agent[];
  version: number;
  enabled: boolean;
  /** File to open, from the search. */
  openPath?: string;
  onOpenConversation: (id: string) => void;
}

const fold = (s: string) => s.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '');

const save = (data: BlobPart, name: string, type: string) => {
  const url = URL.createObjectURL(new Blob([data], { type }));
  Object.assign(document.createElement('a'), { href: url, download: name }).click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
};

export const MemoryView: React.FC<Props> = ({ projects, agents, version, enabled, openPath, onOpenConversation }) => {
  const onComputer = getCredentials().kind === 'app';
  const [data, setData] = useState<MemoryData | null>(null);
  const [ws, setWs] = useState<WorkspaceStatus | null>(null);
  const [tab, setTab] = useState<Tab>(openPath ? 'files' : onComputer ? 'profile' : 'goals');
  const [file, setFile] = useState(openPath || '');
  const [error, setError] = useState('');
  const [query, setQuery] = useState('');
  const [who, setWho] = useState('*');

  useEffect(() => {
    api
      .memory()
      .then(setData)
      .catch((e) => setError(e.message));
    if (onComputer)
      api
        .workspace()
        .then(setWs)
        .catch(() => setWs(null));
  }, [version, onComputer]);
  useEffect(() => {
    if (!openPath) return;
    setTab('files');
    setFile(openPath);
  }, [openPath]);

  const act = async (p: Promise<MemoryData>) => {
    setError('');
    try {
      setData(await p);
      return true;
    } catch (e: any) {
      setError(e.message || String(e));
      return false;
    }
  };

  const mine = (x: { agent_id?: string }) => who === '*' || (x.agent_id || '') === who;
  const has = (...texts: (string | null | undefined)[]) => !query.trim() || fold(texts.filter(Boolean).join(' ')).includes(fold(query.trim()));
  const notes = useMemo(() => (ws?.files || []).filter((f) => /^memory\/\d{4}-\d\d-\d\d\.md$/.test(f.path)).reverse(), [ws]);
  const [note, setNote] = useState('');

  if (!data) return <Screen title={tx('Mémoire', 'Memory')} testId="goals">{error && <p className="text-sm text-[var(--danger)]">{error}</p>}</Screen>;

  const tabs: { id: Tab; label: string; count?: number }[] = [
    ...(onComputer ? [{ id: 'profile' as const, label: tx('Profil', 'Profile') }] : []),
    { id: 'goals', label: tx('Objectifs', 'Goals'), count: data.goals.filter((g) => g.status === 'active').length },
    { id: 'follow', label: tx('Suivis', 'Follow-ups'), count: data.items.filter((i) => ['open', 'waiting', 'blocked'].includes(i.status)).length },
    { id: 'memories', label: tx('Souvenirs', 'Memories'), count: data.memories.length },
    ...(onComputer ? [{ id: 'notes' as const, label: tx('Notes', 'Notes') }, { id: 'files' as const, label: tx('Fichiers', 'Files') }] : []),
  ];
  const lists = ['goals', 'follow', 'memories'].includes(tab);
  const off = ws && (!ws.enabled || ws.missing);

  return (
    <Screen
      title={tx('Mémoire', 'Memory')}
      testId="goals"
      context={
        enabled
          ? tx('Ce que vos agents savent de vous et de votre travail. Rien n’est retenu sans votre accord.', 'What your agents know about you and your work. Nothing is kept without your consent.')
          : tx('La mémoire est désactivée dans Paramètres › Capacités : les modèles ne voient rien de cette page.', 'Memory is off in Settings › Capabilities: the models see nothing of this page.')
      }
      actions={
        <button onClick={async () => save(JSON.stringify(await api.exportMemory(), null, 2), 'openlab-memoire.json', 'application/json')} className={btn.ghost}>
          <Download className="w-3.5 h-3.5" aria-hidden="true" /> {tx('Exporter', 'Export')}
        </button>
      }
    >
      {error && (
        <p role="alert" className="text-sm text-[var(--danger)]">
          {error}
        </p>
      )}
      <Proposals proposed={data.proposed} act={act} agents={agents} onOpenConversation={onOpenConversation} />
      <Tabs tabs={tabs} value={tab} onChange={setTab} label={tx('Mémoire', 'Memory')} />

      {lists && (
        <div className="flex flex-wrap gap-2">
          <div className="relative flex-1 min-w-48">
            <Search className="w-3.5 h-3.5 absolute left-3 top-1/2 -translate-y-1/2 text-[var(--text-muted)]" aria-hidden="true" />
            <input value={query} onChange={(e) => setQuery(e.target.value)} placeholder={tx('Filtrer…', 'Filter…')} aria-label={tx('Filtrer', 'Filter')} className={`${field} !pl-8`} />
          </div>
          {agents.length > 0 && (
            <select value={who} onChange={(e) => setWho(e.target.value)} aria-label={tx('Agent', 'Agent')} className={`${field} !w-auto`}>
              <option value="*">{tx('Tous les agents', 'All agents')}</option>
              <option value="">{tx('Commun', 'Shared')}</option>
              {agents.map((a) => (
                <option key={a.id} value={a.id}>
                  {a.name}
                </option>
              ))}
            </select>
          )}
        </div>
      )}
      {tab === 'goals' && <Goals goals={data.goals.filter((g) => mine(g) && has(g.title, g.description))} projects={projects} act={act} agents={agents} />}
      {tab === 'follow' && <FollowUps items={data.items.filter((i) => mine(i) && has(i.title, i.details))} goals={data.goals} act={act} agents={agents} />}
      {tab === 'memories' && <Memories memories={data.memories.filter((m) => mine(m) && has(m.content))} projects={projects} act={act} agents={agents} onOpenConversation={onOpenConversation} />}

      {!lists && off && <WorkspaceOff ws={ws} onChange={setWs} onError={setError} />}
      {!lists && !off && ws && (
        <>
          {tab === 'profile' && (
            <FileEditor
              path="USER.md"
              version={version}
              help={tx('Tous vos agents le lisent avant de répondre, sauf ceux qui ont leur propre mémoire. Les lignes sur la santé, l’argent ou les opinions ne partent jamais vers un modèle en ligne.', 'All your agents read it before answering, except those with their own memory. Lines about health, money or opinions never go to an online model.')}
            />
          )}
          {tab === 'notes' &&
            (notes.length === 0 ? (
              <EmptyState title={tx('Aucune note', 'No notes')}>{tx('Vos agents écrivent ici, jour par jour, ce qui leur servira plus tard. Vous pouvez tout lire et corriger.', 'Your agents write here, day by day, what will help them later. You can read and correct everything.')}</EmptyState>
            ) : (
              <div className="space-y-3">
                <select value={note || notes[0].path} onChange={(e) => setNote(e.target.value)} aria-label={tx('Jour', 'Day')} className={`${field} !w-auto`}>
                  {notes.map((f) => (
                    <option key={f.path} value={f.path}>
                      {new Date(`${f.path.slice(7, 17)}T12:00`).toLocaleDateString(tx('fr-FR', 'en-US'), { dateStyle: 'full' })}
                    </option>
                  ))}
                </select>
                <FileEditor key={note || notes[0].path} path={note || notes[0].path} version={version} />
              </div>
            ))}
          {tab === 'files' && <Files ws={ws} file={file} onOpen={setFile} version={version} onChange={setWs} onError={setError} />}
        </>
      )}
    </Screen>
  );
};

/** The folder is not used, or cannot be found. */
const WorkspaceOff: React.FC<{ ws: WorkspaceStatus; onChange: (w: WorkspaceStatus) => void; onError: (e: string) => void }> = ({ ws, onChange, onError }) => {
  const run = (p: Promise<WorkspaceStatus>) => p.then(onChange).catch((e) => onError(e.message));
  return ws.missing ? (
    <EmptyState
      title={tx('Le dossier de mémoire est introuvable', 'The memory folder cannot be found')}
      action={
        <>
          <button
            onClick={async () => {
              const path = await (window as any).electronAPI?.selectFolder?.();
              if (path) run(api.changeWorkspace('move', { path }));
            }}
            className={btn.primary}
          >
            {tx('Indiquer où il est', 'Show where it is')}
          </button>
          <button onClick={() => run(api.changeWorkspace('enable'))} className={btn.secondary}>
            {tx('Le recréer ici', 'Create it again here')}
          </button>
        </>
      }
    >
      <code className="break-all">{ws.path}</code>
      <br />
      {tx('Rien n’est perdu : vos objectifs et vos souvenirs restent dans OpenLab. Votre profil et vos notes sont dans ce dossier.', 'Nothing is lost: your goals and memories are still in OpenLab. Your profile and notes are in that folder.')}
    </EmptyState>
  ) : (
    <EmptyState title={tx('Les fichiers Markdown sont désactivés', 'Markdown files are turned off')} action={<button onClick={() => run(api.changeWorkspace('enable'))} className={btn.primary}>{tx('Les réactiver', 'Turn them on')}</button>}>
      {tx('Les objectifs et les souvenirs sont gardés dans la base d’OpenLab seulement.', 'Goals and memories are only kept in OpenLab’s database.')}
    </EmptyState>
  );
};

const Files: React.FC<{ ws: WorkspaceStatus; file: string; onOpen: (path: string) => void; version: number; onChange: (w: WorkspaceStatus) => void; onError: (e: string) => void }> = ({ ws, file, onOpen, version, onChange, onError }) => {
  const [report, setReport] = useState('');
  const bridge = (window as any).electronAPI;
  const run = async (p: Promise<WorkspaceStatus>) => {
    onError('');
    try {
      onChange(await p);
    } catch (e: any) {
      onError(e.message || String(e));
    }
  };
  const current = ws.files.some((f) => f.path === file) ? file : '';
  return (
    <div className="space-y-4" data-testid="files">
      <div className="flex flex-wrap items-center gap-2 text-xs text-[var(--text-secondary)]">
        <code className="min-w-0 truncate flex-1 basis-64">{ws.path}</code>
        <button onClick={() => api.changeWorkspace('open-folder').catch((e) => onError(e.message))} className={btn.secondary}>
          <FolderOpen className="w-4 h-4" aria-hidden="true" /> {tx('Ouvrir le dossier', 'Open the folder')}
        </button>
        {bridge?.selectFolder && (
          <button
            onClick={async () => {
              const path = await bridge.selectFolder();
              if (path && window.confirm(tx(`Déplacer la mémoire vers ${path} ?`, `Move the memory to ${path}?`))) run(api.changeWorkspace('move', { path }));
            }}
            className={btn.secondary}
          >
            {tx('Déplacer', 'Move')}
          </button>
        )}
        <button
          onClick={async () => {
            try {
              const { name, dataBase64 } = await api.exportWorkspace();
              save(Uint8Array.from(atob(dataBase64), (c) => c.charCodeAt(0)), name, 'application/zip');
            } catch (e: any) {
              onError(e.message);
            }
          }}
          className={btn.secondary}
        >
          <Download className="w-4 h-4" aria-hidden="true" /> .zip
        </button>
        <label className={`${btn.secondary} cursor-pointer focus-within:outline-2 focus-within:outline-[var(--focus)]`}>
          <Upload className="w-4 h-4" aria-hidden="true" /> {tx('Importer', 'Import')}
          <input
            type="file"
            accept=".zip"
            className="sr-only"
            onChange={async (e) => {
              const f = e.target.files?.[0];
              e.target.value = '';
              if (!f) return;
              try {
                const { report: r, ...next } = await api.importWorkspace(await toBase64(f));
                onChange(next);
                setReport(
                  tx(
                    `${r.added.length} fichier(s) ajouté(s), ${r.merged.length} complété(s), ${r.aside.length} mis à côté de l’existant, ${r.refused.length} refusé(s).`,
                    `${r.added.length} file(s) added, ${r.merged.length} completed, ${r.aside.length} put next to the existing one, ${r.refused.length} refused.`
                  )
                );
              } catch (err: any) {
                onError(err.message);
              }
            }}
          />
        </label>
      </div>
      {report && (
        <p role="status" className="text-[13px] text-[var(--text-primary)]">
          {report}
        </p>
      )}
      <div className="grid grid-cols-1 md:grid-cols-[15rem_1fr] gap-4">
        <ul className="md:max-h-[60vh] overflow-y-auto space-y-px">
          {ws.files.map((f) => (
            <li key={f.path}>
              <button
                onClick={() => onOpen(f.path)}
                aria-current={current === f.path ? 'true' : undefined}
                className={`w-full text-left px-2.5 py-1.5 rounded-[var(--radius-control)] text-[13px] ${current === f.path ? 'bg-[var(--bg-surface)] text-[var(--text-primary)]' : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-surface)]'}`}
              >
                <span className="block truncate">{f.path}</span>
                <span className={`block text-[11px] ${f.problem ? 'text-[var(--warning)]' : 'text-[var(--text-muted)]'}`}>{f.problem || ago(f.updatedAt)}</span>
              </button>
            </li>
          ))}
        </ul>
        {current ? (
          <FileEditor key={current} path={current} version={version} rows={20} />
        ) : (
          <p className="text-[13px] text-[var(--text-secondary)]">
            {tx('Ces fichiers sont à vous : ouvrez-les ici ou dans n’importe quel éditeur de texte. OpenLab les relit avant chaque réponse. Ils ne sont pas chiffrés : n’y mettez ni mot de passe ni clé.', 'These files are yours: open them here or in any text editor. OpenLab reads them again before each answer. They are not encrypted: never put a password or a key in them.')}
          </p>
        )}
      </div>
      <button onClick={() => window.confirm(tx('Ne garder la mémoire que dans la base d’OpenLab ? Les fichiers restent où ils sont.', 'Keep the memory in OpenLab’s database only? The files stay where they are.')) && run(api.changeWorkspace('disable'))} className={btn.ghost}>
        {tx('Ne plus utiliser de fichiers', 'Stop using files')}
      </button>
    </div>
  );
};

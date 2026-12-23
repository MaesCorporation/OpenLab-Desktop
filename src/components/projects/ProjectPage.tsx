// One project: what it is for at the top, then everything it gathers, as plain lists.
import React, { useEffect, useState } from 'react';
import { ArrowLeft, Clock, Download, Layers, MessageSquare, Plus, Trash2, X } from 'lucide-react';
import type { Artifact, Project, ProjectDetail, ProjectEvent } from '../../types';
import { api, getCredentials } from '../../services/api';
import { tx, txMap } from '../../i18n';
import { AgentAvatar } from '../agents/shared';
import { Sure } from '../dialog';
import { fmtDate } from '../proactive/RunCard';
import { btn, EmptyState, field, panel, Tabs } from '../ui';
import { useStudies } from '../studies/StudiesView';
import { Documents } from './Documents';
import { ProjectForm } from './ProjectForm';
import type { ProjectsViewProps } from './ProjectsView';
import { Studies } from './Studies';
import { StudyResults } from './StudyResults';
import { Attach, download, Failure, ProjectIcon, row, rowButton, STATUS, STATUSES } from './shared';

type Part = 'chats' | 'agents' | 'artifacts' | 'documents' | 'studies' | 'activity' | 'settings';
const TYPE: Record<string, string> = { html: 'HTML', react: 'React', svg: 'SVG', mermaid: 'Mermaid' };
const STARTS: Record<string, string> = {
  html: '<!DOCTYPE html>\n<html lang="fr">\n<head><meta charset="utf-8"><title>Page</title></head>\n<body>\n  <main>\n    <h1>Titre</h1>\n    <p>Votre texte.</p>\n  </main>\n</body>\n</html>',
  mermaid: 'flowchart LR\n  A[Question] --> B[Protocole]\n  B --> C[Verdict]',
  svg: '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 200 100">\n  <rect x="10" y="10" width="180" height="80" rx="8" fill="none" stroke="currentColor"/>\n</svg>',
  react: 'export default function App() {\n  return <main className="p-6"><h1 className="text-xl">Titre</h1></main>;\n}',
};

const EVENT = txMap({
  created: ['Projet créé', 'Project created'],
  changed: ['Réglages modifiés', 'Settings changed'],
  status: ['État changé', 'State changed'],
  imported: ['Projet importé', 'Project imported'],
  exported: ['Projet exporté', 'Project exported'],
  conversation_added: ['Discussion ajoutée', 'Chat added'],
  conversations_imported: ['Discussions importées', 'Chats imported'],
  conversation_removed: ['Discussion retirée', 'Chat taken out'],
  conversation_deleted: ['Discussion supprimée', 'Chat deleted'],
  artifact_added: ['Artéfact ajouté', 'Artifact added'],
  artifact_updated: ['Artéfact modifié', 'Artifact changed'],
  artifact_removed: ['Artéfact retiré', 'Artifact taken out'],
  artifact_deleted: ['Artéfact supprimé', 'Artifact deleted'],
  agent_added: ['Agent rattaché', 'Agent added'],
  agent_removed: ['Agent détaché', 'Agent taken out'],
  document_added: ['Document ajouté', 'Document added'],
  document_changed: ['Note modifiée', 'Note changed'],
  document_removed: ['Document retiré', 'Document removed'],
  document_shared: ['Document donné aux modèles', 'Document given to the models'],
  document_kept: ['Document gardé hors des modèles', 'Document kept away from the models'],
  study_created: ['Étude créée', 'Study created'],
  study_started: ['Étude lancée', 'Study started'],
  study_stopped: ['Étude arrêtée', 'Study stopped'],
  study_done: ['Étude terminée', 'Study finished'],
  study_deleted: ['Étude supprimée', 'Study deleted'],
  team_study_added: ['Étude rangée ici', 'Study kept here'],
  team_study_removed: ['Étude retirée', 'Study taken out'],
  team_study_deleted: ['Étude supprimée, ses résultats gardés restent', 'Study deleted, its kept results stay'],
  decision: ['Décision', 'Decision'],
  run: ['Travail d’un agent', 'Work of an agent'],
});
const RUN = txMap({
  succeeded: ['terminé', 'done'],
  failed: ['échoué', 'failed'],
  interrupted: ['interrompu', 'interrupted'],
  cancelled: ['annulé', 'cancelled'],
  queued: ['en attente', 'waiting'],
  running: ['en cours', 'running'],
  waiting_approval: ['attend votre accord', 'waits for your consent'],
});

/** The end of a line: takes something out of the project. Nothing is erased, so nothing is asked. */
const TakeOut: React.FC<{ name: string; onClick: () => void }> = ({ name, onClick }) => (
  <button type="button" onClick={onClick} title={tx('Retirer du projet', 'Take out of the project')} aria-label={`${tx('Retirer du projet', 'Take out of the project')} : ${name}`} className={btn.icon}>
    <X className="w-4 h-4" aria-hidden="true" />
  </button>
);

const NewArtifact: React.FC<{ projectId: string; onCreated: (a: Artifact) => void }> = ({ projectId, onCreated }) => {
  const [open, setOpen] = useState(false);
  const [title, setTitle] = useState('');
  const [type, setType] = useState('html');
  const [error, setError] = useState('');
  if (!open)
    return (
      <button type="button" onClick={() => setOpen(true)} className={btn.secondary} data-testid="new-artifact">
        <Plus className="w-4 h-4" aria-hidden="true" /> {tx('Nouvel artéfact', 'New artifact')}
      </button>
    );
  return (
    <form
      className={`${panel} basis-full w-full p-3 flex flex-wrap items-center gap-2`}
      onSubmit={async (e) => {
        e.preventDefault();
        try {
          onCreated((await api.addProjectArtifact(projectId, { title, type, content: STARTS[type] })).artifact);
          setOpen(false);
          setTitle('');
        } catch (err: any) {
          setError(err.message || String(err));
        }
      }}
    >
      <input autoFocus value={title} onChange={(e) => setTitle(e.target.value)} placeholder={tx('Titre', 'Title')} aria-label={tx('Titre de l’artéfact', 'Title of the artifact')} className={`${field} !w-auto flex-1 min-w-48`} />
      <select value={type} onChange={(e) => setType(e.target.value)} aria-label="Type" className={`${field} !w-auto`}>
        {Object.entries(TYPE).map(([id, name]) => (
          <option key={id} value={id}>
            {name}
          </option>
        ))}
      </select>
      <button type="button" onClick={() => setOpen(false)} className={btn.secondary}>
        {tx('Annuler', 'Cancel')}
      </button>
      <button type="submit" disabled={!title.trim()} className={btn.primary}>
        {tx('Créer', 'Create')}
      </button>
      <Failure message={error} />
    </form>
  );
};

const Journal: React.FC<{ events: ProjectEvent[]; projectId: string; onChange: (d: ProjectDetail) => void }> = ({ events, projectId, onChange }) => {
  const [said, setSaid] = useState('');
  const [error, setError] = useState('');
  return (
    <div className="space-y-4">
      <form
        className="space-y-2"
        onSubmit={async (e) => {
          e.preventDefault();
          setError('');
          try {
            onChange(await api.addDecision(projectId, said));
            setSaid('');
          } catch (err: any) {
            setError(err.message || String(err));
          }
        }}
      >
        <div className="flex flex-wrap items-center gap-2">
          <input value={said} onChange={(e) => setSaid(e.target.value)} placeholder={tx('Noter une décision…', 'Write down a decision…')} aria-label={tx('Décision', 'Decision')} className={`${field} !w-auto flex-1 min-w-56`} data-testid="decision" />
          <button type="submit" disabled={!said.trim()} className={btn.secondary}>
            {tx('Noter', 'Write down')}
          </button>
        </div>
        <Failure message={error} />
      </form>
      <ol data-testid="project-journal">
        {events.map((l, i) => {
          const detail = l.event === 'run' ? [l.agent, RUN[l.detail] || l.detail].filter(Boolean).join(', ') : l.event === 'status' ? STATUS[l.detail as keyof typeof STATUS] : l.event === 'decision' ? (l.detail === l.subject ? '' : l.detail) : l.detail;
          return (
            <li key={`${l.at}-${i}`} className="py-2 border-b border-[var(--border-subtle)] last:border-0 text-[13px]">
              <div className="flex flex-wrap items-baseline gap-x-2">
                <span className="text-[var(--text-secondary)]">{EVENT[l.event] || l.event}</span>
                <span className="flex-1 basis-48 min-w-0 text-[var(--text-primary)] break-words">{l.subject}</span>
                <span className="shrink-0 text-xs text-[var(--text-secondary)]">{fmtDate(l.at)}</span>
              </div>
              {detail && <p className="text-xs text-[var(--text-secondary)] whitespace-pre-line break-words">{detail}</p>}
            </li>
          );
        })}
      </ol>
    </div>
  );
};

export const ProjectPage: React.FC<ProjectsViewProps & { project: Project; onBack: () => void }> = ({
  project: p,
  onBack,
  models,
  agents,
  conversations,
  artifacts,
  tasks,
  version,
  onRefresh,
  onStartChat,
  onOpenConversation,
  onOpenArtifact,
  onOpenTasks,
  onOpenStudy,
}) => {
  const [part, setPart] = useState<Part>('chats');
  const [data, setData] = useState<ProjectDetail | null>(null);
  const teamStudies = (useStudies() || []).filter((s) => s.project_id === p.id);
  const [error, setError] = useState('');
  const desktop = getCredentials().kind === 'app';

  // Something moved in a project: read again. The lists on the screen stay until the new ones are there.
  useEffect(() => {
    let here = true;
    api
      .project(p.id)
      .then((d) => here && setData(d))
      .catch((e) => here && setError(e.message || String(e)));
    return () => {
      here = false;
    };
  }, [p.id, version]);

  const attempt = (fn: () => Promise<ProjectDetail>) => async () => {
    setError('');
    try {
      setData(await fn());
    } catch (e: any) {
      setError(e.message || String(e));
    }
  };
  const put = async (kind: 'conversation' | 'artifact' | 'agent', ref: string) => setData(await api.attachToProject(p.id, { kind, ref }));
  const out = (kind: 'conversation' | 'artifact' | 'agent', ref: string) => attempt(() => api.attachToProject(p.id, { kind, ref, on: false }));

  const mine = agents.filter((a) => a.status !== 'archived' && a.project_ids?.includes(p.id));
  const planned = tasks.filter((t) => t.project_id === p.id);
  const chats = data?.conversations || [];
  const arts = data?.artifacts || [];
  const bar = 'flex flex-wrap items-center gap-2';

  return (
    <div className="flex-1 min-w-0 overflow-y-auto px-5 sm:px-8 py-6" data-testid="projects">
      <article className="max-w-4xl mx-auto space-y-5" data-testid="project-detail">
        <header className="space-y-3">
          <button onClick={onBack} className={`${btn.ghost} -ml-2`}>
            <ArrowLeft className="w-4 h-4" aria-hidden="true" /> {tx('Tous les projets', 'All projects')}
          </button>
          <div className="flex flex-wrap items-start gap-3">
            <div className="flex-1 basis-64 min-w-0">
              <h1 className="flex items-center gap-2 text-xl font-semibold tracking-tight text-[var(--text-primary)]">
                <ProjectIcon color={p.color} className="w-5 h-5" />
                <span className="min-w-0 break-words">{p.name}</span>
              </h1>
              {(p.goal || p.description) && <p className="mt-1 text-[13px] text-[var(--text-secondary)] max-w-2xl whitespace-pre-line">{p.goal || p.description}</p>}
            </div>
            <div className={bar}>
              <select
                value={p.status}
                aria-label={tx('État du projet', 'State of the project')}
                onChange={async (e) => {
                  try {
                    onRefresh((await api.saveProject({ id: p.id, name: p.name, status: e.target.value })).projects);
                  } catch (err: any) {
                    setError(err.message || String(err));
                  }
                }}
                className={`${field} !w-auto !py-1.5 !text-[13px]`}
              >
                {STATUSES.map((s) => (
                  <option key={s} value={s}>
                    {STATUS[s]}
                  </option>
                ))}
              </select>
              <button onClick={() => onStartChat(p.id)} className={btn.primary} data-testid="project-chat">
                <MessageSquare className="w-4 h-4" aria-hidden="true" /> {tx('Nouvelle discussion', 'New chat')}
              </button>
            </div>
          </div>
        </header>
        <Tabs<Part>
          label={p.name}
          value={part}
          onChange={setPart}
          tabs={[
            { id: 'chats', label: tx('Discussions', 'Chats'), count: chats.length },
            { id: 'agents', label: 'Agents', count: mine.length },
            { id: 'artifacts', label: tx('Artéfacts', 'Artifacts'), count: arts.length },
            { id: 'documents', label: 'Documents', count: p.documents.length },
            { id: 'studies', label: tx('Études', 'Studies'), count: (data?.studies.length || 0) + teamStudies.length },
            { id: 'activity', label: tx('Activité', 'Activity') },
            { id: 'settings', label: tx('Réglages', 'Settings') },
          ]}
        />
        <Failure message={error} />

        {part === 'chats' && (
          <div className="space-y-3">
            <div className={bar}>
              <Attach
                label={tx('Ajouter une discussion existante', 'Add an existing chat')}
                empty={tx('Aucune autre discussion.', 'No other chat.')}
                testId="attach-chat"
                candidates={conversations.filter((c) => !c.agent_id && c.project_id !== p.id).map((c) => ({ id: c.id, label: c.title || 'Discussion', hint: fmtDate(c.updated_at) }))}
                onPick={(id) => put('conversation', id)}
              />
            </div>
            {data && chats.length === 0 ? (
              <EmptyState icon={<MessageSquare className="w-7 h-7" />} title={tx('Aucune discussion dans ce projet', 'No chat in this project')}>
                {tx('Une nouvelle discussion connaît l’objectif, les consignes et les documents du projet.', 'A new chat knows the goal, the instructions and the documents of the project.')}
              </EmptyState>
            ) : (
              <ul data-testid="project-chats">
                {chats.map((c) => (
                  <li key={c.id} className={row}>
                    <button onClick={() => onOpenConversation(c.id)} className={rowButton}>
                      <span className="flex-1 min-w-0 text-sm text-[var(--text-primary)] truncate">{c.title}</span>
                      <span className="shrink-0 text-xs text-[var(--text-secondary)]">{fmtDate(c.updated_at)}</span>
                    </button>
                    <TakeOut name={c.title} onClick={out('conversation', c.id)} />
                  </li>
                ))}
              </ul>
            )}
          </div>
        )}

        {part === 'agents' && (
          <div className="space-y-3">
            {desktop && (
              <div className={bar}>
                <Attach
                  label={tx('Rattacher un agent', 'Add an agent')}
                  empty={tx('Aucun autre agent.', 'No other agent.')}
                  testId="attach-agent"
                  candidates={agents.filter((a) => a.status !== 'archived' && !a.project_ids?.includes(p.id)).map((a) => ({ id: a.id, label: a.name, icon: <AgentAvatar agent={a} size={20} dot={false} /> }))}
                  onPick={(id) => put('agent', id)}
                />
              </div>
            )}
            {mine.length === 0 ? (
              <EmptyState title={tx('Aucun agent dans ce projet', 'No agent in this project')}>
                {tx('Un agent rattaché lit les documents du projet. Il reste dans vos discussions récentes.', 'An agent of the project reads its documents. It stays in your recent chats.')}
              </EmptyState>
            ) : (
              <ul data-testid="project-agents">
                {mine.map((a) => (
                  <li key={a.id} className={row}>
                    <button onClick={() => onOpenConversation(a.conversation_id)} className={rowButton}>
                      <AgentAvatar agent={a} size={28} />
                      <span className="min-w-0">
                        <span className="block text-sm text-[var(--text-primary)] truncate">{a.name}</span>
                        {a.mission && <span className="block text-xs text-[var(--text-secondary)] truncate">{a.mission}</span>}
                      </span>
                    </button>
                    {desktop && <TakeOut name={a.name} onClick={out('agent', a.id)} />}
                  </li>
                ))}
              </ul>
            )}
            {planned.length > 0 && (
              <section className="pt-2">
                <h2 className="px-2 text-sm font-medium text-[var(--text-primary)]">{tx('Tâches planifiées', 'Scheduled tasks')}</h2>
                <ul>
                  {planned.map((t) => (
                    <li key={t.id} className={row}>
                      <button onClick={onOpenTasks} className={rowButton}>
                        <Clock className="w-4 h-4 shrink-0 text-[var(--text-secondary)]" aria-hidden="true" />
                        <span className="flex-1 min-w-0 text-sm text-[var(--text-primary)] truncate">{t.name}</span>
                        <span className="shrink-0 text-xs text-[var(--text-secondary)]">{t.enabled ? `${tx('prochaine :', 'next:')} ${fmtDate(t.next_run_at)}` : tx('en pause', 'paused')}</span>
                      </button>
                    </li>
                  ))}
                </ul>
              </section>
            )}
          </div>
        )}

        {part === 'artifacts' && (
          <div className="space-y-3">
            <div className={bar}>
              <NewArtifact projectId={p.id} onCreated={onOpenArtifact} />
              <Attach
                label={tx('Ajouter un artéfact existant', 'Add an existing artifact')}
                empty={tx('Aucun autre artéfact.', 'No other artifact.')}
                testId="attach-artifact"
                candidates={artifacts.filter((a) => a.project_id !== p.id).map((a) => ({ id: a.id, label: a.title, hint: TYPE[a.type] }))}
                onPick={(id) => put('artifact', id)}
              />
            </div>
            {data && arts.length === 0 ? (
              <EmptyState icon={<Layers className="w-7 h-7" />} title={tx('Aucun artéfact dans ce projet', 'No artifact in this project')}>
                {tx('Ceux que créent les discussions du projet arrivent ici, et restent même si la discussion est supprimée.', 'Those made in the chats of the project come here, and stay even if the chat is deleted.')}
              </EmptyState>
            ) : (
              <ul data-testid="project-artifacts">
                {arts.map((a) => (
                  <li key={a.id} className={row}>
                    <button onClick={() => onOpenArtifact(a)} className={rowButton}>
                      <Layers className="w-4 h-4 shrink-0 text-[var(--text-secondary)]" aria-hidden="true" />
                      <span className="flex-1 min-w-0">
                        <span className="block text-sm text-[var(--text-primary)] truncate">{a.title}</span>
                        <span className="block text-xs text-[var(--text-secondary)] truncate">
                          {TYPE[a.type]} · v{a.current_version} · {fmtDate(a.updated_at)}
                          {a.study_title
                            ? tx(` · étude « ${a.study_title} »`, ` · study “${a.study_title}”`)
                            : !a.conversation_id && a.origin_title
                              ? a.message_id?.startsWith('study:')
                                ? tx(` · étude supprimée : « ${a.origin_title} »`, ` · deleted study: “${a.origin_title}”`)
                                : tx(` · discussion supprimée : « ${a.origin_title} »`, ` · deleted chat: “${a.origin_title}”`)
                              : ''}
                        </span>
                      </span>
                    </button>
                    <button type="button" onClick={() => onStartChat(p.id, tx(`À propos de « ${a.title} » : `, `About “${a.title}”: `))} className={btn.ghost} data-testid="cite-artifact">
                      {tx('En discuter', 'Discuss it')}
                    </button>
                    <TakeOut name={a.title} onClick={out('artifact', a.id)} />
                  </li>
                ))}
              </ul>
            )}
          </div>
        )}

        {part === 'documents' && <Documents project={p} onRefresh={onRefresh} onStartChat={(text) => onStartChat(p.id, text)} />}
        {part === 'studies' && (
          <section className="space-y-3 pb-6" data-testid="project-team-studies">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 className="text-sm font-medium text-[var(--text-primary)]">{tx('Études en équipe', 'Team studies')}</h2>
              <button type="button" onClick={() => onOpenStudy({ id: 'new', projectId: p.id })} className={btn.primary} data-testid="project-new-study">
                <Plus className="w-4 h-4" aria-hidden="true" /> {tx('Nouvelle étude', 'New study')}
              </button>
            </div>
            {teamStudies.length ? <StudyResults projectId={p.id} studies={teamStudies} artifacts={arts} version={version} onOpenStudy={(id) => onOpenStudy({ id })} onOpenArtifact={onOpenArtifact} /> : <p className="text-[13px] text-[var(--text-secondary)]">{tx('Aucune étude dans ce projet. Elle utilisera ses documents, et son rapport restera ici.', 'No study in this project. It will use its documents, and its report will stay here.')}</p>}
            <h2 className="text-sm font-medium text-[var(--text-primary)] pt-4">{tx('Comparer des modèles', 'Compare models')}</h2>
          </section>
        )}
        {part === 'studies' && <Studies projectId={p.id} studies={data?.studies || []} models={models} hasDocuments={p.documents.some((d) => d.in_context)} version={version} />}
        {part === 'activity' && data && <Journal events={data.journal} projectId={p.id} onChange={setData} />}

        {part === 'settings' && (
          <div className="space-y-8">
            <ProjectForm key={p.updated_at} project={p} models={models} onSaved={(list) => onRefresh(list)} />
            {desktop && (
              <section className="space-y-2">
                <h2 className="text-sm font-medium text-[var(--text-primary)]">{tx('Exporter', 'Export')}</h2>
                <p className="text-[13px] text-[var(--text-secondary)]">
                  {tx(
                    'Un seul fichier avec les discussions, les artéfacts, les documents et les études. Les clés, les mots de passe repérés, les chemins de cet ordinateur et les résultats des outils n’y sont pas. Relisez-le avant de le partager.',
                    'A single file with the chats, the artifacts, the documents and the studies. Keys, passwords that were spotted, paths of this computer and results of the tools are left out. Read it before you share it.'
                  )}
                </p>
                <button
                  onClick={async () => {
                    try {
                      const { filename, data: file } = await api.exportProject(p.id);
                      download(filename, JSON.stringify(file, null, 1));
                    } catch (e: any) {
                      setError(e.message || String(e));
                    }
                  }}
                  className={btn.secondary}
                  data-testid="export-project"
                >
                  <Download className="w-4 h-4" aria-hidden="true" /> {tx('Exporter le projet', 'Export the project')}
                </button>
              </section>
            )}
            <section className="space-y-2">
              <h2 className="text-sm font-medium text-[var(--text-primary)]">{tx('Supprimer', 'Delete')}</h2>
              <Sure
                label={tx('Supprimer le projet', 'Delete the project')}
                ariaLabel={`${tx('Supprimer', 'Delete')} ${p.name}`}
                icon={<Trash2 className="w-4 h-4" aria-hidden="true" />}
                consequence={tx(
                  'Ses documents indexés, ses notes, ses études et son journal sont effacés, sans retour possible. Vos discussions, vos artéfacts, vos agents, vos tâches et vos fichiers d’origine restent.',
                  'Its indexed documents, notes, studies and journal are erased, for good. Your chats, artifacts, agents, tasks and original files stay.'
                )}
                onConfirm={async () => {
                  const { projects } = await api.deleteProject(p.id);
                  onBack();
                  onRefresh(projects);
                }}
              />
            </section>
          </div>
        )}
      </article>
    </div>
  );
};

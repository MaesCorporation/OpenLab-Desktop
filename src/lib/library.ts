// One list for everything made or received: artifacts, files and results of tasks, with where each one comes from.
import type { AgentRun, Artifact, Conversation, LibraryFile } from '../types';
import { tx } from '../i18n';
import { typeName } from './sandbox';

export type Category = 'all' | 'artifacts' | 'files' | 'images' | 'documents' | 'tasks' | 'favorites';
export const categories = (): [Category, string][] => [
  ['all', tx('Tout', 'All')],
  ['artifacts', tx('Artefacts', 'Artifacts')],
  ['files', tx('Fichiers', 'Files')],
  ['images', tx('Images', 'Pictures')],
  ['documents', tx('Documents', 'Documents')],
  ['tasks', tx('Résultats de tâches', 'Task results')],
  ['favorites', tx('Favoris', 'Favourites')],
];

export interface Item {
  key: string;
  kind: 'artifact' | 'file' | 'task';
  title: string;
  /** What it is, on its card: « Page web », « PDF », « Résultat de tâche ». */
  type: string;
  at: string;
  agentId: string;
  projectId: string;
  studyId: string;
  /** Words of a study's title or of a chat that is gone. */
  from: string;
  artifact?: Artifact;
  file?: LibraryFile;
  run?: AgentRun;
}
export const artifactType = (t: Artifact['type']) =>
  ({ html: tx('Page web', 'Web page'), react: tx('Application React', 'React app'), svg: tx('Dessin SVG', 'SVG drawing'), mermaid: tx('Diagramme', 'Diagram') })[t] || t;

const DOCUMENTS = ['document', 'pdf', 'table', 'slides'];

export function itemsOf(p: { artifacts: Artifact[]; files: LibraryFile[]; runs: AgentRun[]; conversations: Conversation[] }): Item[] {
  const chat = new Map(p.conversations.map((c) => [c.id, c]));
  const items: Item[] = [
    ...p.artifacts.map((a): Item => {
      const c = chat.get(a.conversation_id);
      return { key: `artifact:${a.id}`, kind: 'artifact', title: a.title, type: artifactType(a.type), at: a.updated_at, agentId: c?.agent_id || '', projectId: a.project_id || c?.project_id || '', studyId: a.study_id || '', from: a.study_title || c?.title || a.origin_title || '', artifact: a };
    }),
    ...p.files.map((f): Item => {
      const o = f.origin;
      return { key: `file:${f.id}`, kind: 'file', title: f.name, type: typeName(f.name), at: f.created_at, agentId: o?.agent_id || '', projectId: o?.project_id || '', studyId: o?.kind === 'study' ? o.id : '', from: o?.title || '', file: f };
    }),
    ...p.runs.map((r): Item => {
      const c = chat.get(r.conversation_id);
      return { key: `task:${r.id}`, kind: 'task', title: r.title, type: tx('Résultat de tâche', 'Task result'), at: r.finished_at || r.created_at || '', agentId: r.agent_id || c?.agent_id || '', projectId: c?.project_id || '', studyId: '', from: '', run: r };
    }),
  ];
  return items;
}

export const inCategory = (i: Item, c: Category, favorites: Set<string>) =>
  c === 'all' ||
  (c === 'favorites' && favorites.has(i.key)) ||
  (c === 'artifacts' && i.kind === 'artifact') ||
  (c === 'files' && i.kind === 'file') ||
  (c === 'images' && (i.file?.family === 'image' || i.artifact?.type === 'svg')) ||
  (c === 'documents' && DOCUMENTS.includes(i.file?.family || '')) ||
  (c === 'tasks' && i.kind === 'task');

export interface Folder {
  kind: 'all' | 'project' | 'agent' | 'study';
  id: string;
}
export const inFolder = (i: Item, f: Folder) => f.kind === 'all' || (f.kind === 'project' && i.projectId === f.id) || (f.kind === 'agent' && i.agentId === f.id) || (f.kind === 'study' && i.studyId === f.id);

/** Every word asked for, in its title, its text or where it comes from. */
export const holds = (i: Item, query: string) => {
  const words = query.trim().toLowerCase().split(/\s+/).filter(Boolean);
  const text = `${i.title} ${i.type} ${i.from} ${i.artifact?.versions?.at(-1)?.content || ''} ${i.run?.output_text || ''}`.toLowerCase();
  return words.every((w) => text.includes(w));
};

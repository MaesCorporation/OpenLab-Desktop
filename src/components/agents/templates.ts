// What each starting point fills in. Choosing one sets everything at once, so that the name, the mission, the
// tools, the skills and the initiative always go together. The model is the user's, and is never changed.
import type { Agent, EventSource } from '../../types';
import { tx } from '../../i18n';
import { asTemplate, catalog } from './catalog';

export interface SourceDraft {
  kind: EventSource['kind'];
  config: EventSource['config'];
}
export interface TaskDraft {
  on: boolean;
  name: string;
  prompt: string;
  schedule: string;
}
export interface Template {
  id: string;
  label: string;
  name: string;
  avatar: string;
  mission: string;
  personality: string;
  goal: string;
  task: TaskDraft;
  sources: SourceDraft[];
  /** Groups of tools, as in useToolGroups(). Only what the mission needs. */
  tools: string[];
  skills: string[];
  proactivity: Partial<Agent['proactivity']>;
}

const WEB = ['connector_web_search', 'connector_http_fetch'];
const FILES = 'connector_fs_';

const none = { personality: '', goal: '', sources: [] as SourceDraft[], skills: [] as string[], proactivity: { enabled: false } };
const noTask = (): TaskDraft => ({ on: false, name: '', prompt: '', schedule: tx('tous les jours à 9h', 'every day at 9am') });

export const templates = (): Template[] => [
  { ...none, id: 'blank', label: tx('Page blanche', 'Blank page'), name: '', avatar: '', mission: '', task: noTask(), tools: [] },
  { ...asTemplate(catalog()[0]), label: catalog()[0].name },
  {
    ...none,
    id: 'project',
    label: tx('Agent de projet', 'Project agent'),
    name: tx('Agent de projet', 'Project agent'),
    avatar: '📁',
    mission: tx('Connaître ce projet mieux que moi : ses documents, ses décisions et ses prochaines étapes.', 'Know this project better than I do: its documents, decisions and next steps.'),
    personality: tx('Organisé. Rappelle les décisions déjà prises.', 'Organised. Recalls the decisions already made.'),
    goal: tx('Faire avancer le projet', 'Move the project forward'),
    task: noTask(),
    tools: [FILES],
    proactivity: { enabled: true, level: 'discreet', mode: 'observe', intervalMinutes: 240 },
  },
];

/** A name that is the one of another starting point: the rest has to follow. */
export const templateNamed = (name: string) => templates().find((t) => t.name && t.name.toLowerCase() === name.trim().toLowerCase());

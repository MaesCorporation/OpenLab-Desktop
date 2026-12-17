// What each starting point fills in. Choosing one sets everything at once, so that the name, the mission, the
// tools, the skills and the initiative always go together. The model is the user's, and is never changed.
import type { Agent, EventSource } from '../../types';
import { tx } from '../../i18n';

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
  {
    ...none,
    id: 'main',
    label: tx('Assistant principal', 'Main assistant'),
    name: tx('Assistant principal', 'Main assistant'),
    avatar: '✦',
    mission: tx('M’aider au quotidien : répondre à mes questions, suivre mes objectifs et mes relances, me rappeler ce qui compte.', 'Help me every day: answer my questions, follow my goals and reminders, tell me what matters.'),
    personality: tx('Clair, calme et concis. Dit quand il n’est pas sûr.', 'Clear, calm and brief. Says when it is not sure.'),
    task: noTask(),
    tools: WEB,
    proactivity: { enabled: true, level: 'balanced', mode: 'observe', intervalMinutes: 60 },
  },
  {
    ...none,
    id: 'jobs',
    label: tx('Veille emploi', 'Job watch'),
    name: tx('Veille emploi', 'Job watch'),
    avatar: '💼',
    mission: tx('Repérer les offres qui correspondent à mon profil et à mes critères, écarter les autres, et me dire en une phrase pourquoi chacune vaut la peine. Ne jamais postuler à ma place.', 'Spot the jobs that match my profile and criteria, leave out the others, and tell me in one sentence why each is worth it. Never apply for me.'),
    personality: tx('Direct et concis. N’exagère jamais l’intérêt d’une offre.', 'Direct and brief. Never oversells a job.'),
    goal: tx('Trouver un nouveau poste', 'Find a new job'),
    task: {
      on: true,
      name: tx('Offres du matin', 'Morning jobs'),
      prompt: tx('Cherche les nouvelles offres qui correspondent à mon profil et à mes critères. Garde les cinq meilleures, avec le lien et la raison.', 'Search for new jobs that match my profile and criteria. Keep the five best, with the link and the reason.'),
      schedule: tx('du lundi au vendredi à 8h30', 'every weekday at 8:30'),
    },
    tools: WEB,
    proactivity: { enabled: true, level: 'discreet', mode: 'observe', intervalMinutes: 120 },
  },
  {
    ...none,
    id: 'ai-news',
    label: tx('Veille IA', 'AI watch'),
    name: tx('Veille IA', 'AI watch'),
    avatar: '🔭',
    mission: tx('Suivre ce qui change en intelligence artificielle et n’en garder que ce qui est utile à mon travail. Toujours donner la source.', 'Follow what changes in artificial intelligence and keep only what is useful to my work. Always give the source.'),
    personality: tx('Précis et sobre. Sépare les faits des annonces commerciales.', 'Precise and sober. Keeps facts apart from marketing.'),
    goal: tx('Rester à jour en IA', 'Stay up to date in AI'),
    task: {
      on: true,
      name: tx('Résumé de la semaine', 'Weekly summary'),
      prompt: tx('Résume les annonces importantes en IA de la semaine, en cinq points au plus, avec leurs sources.', 'Sum up the important AI announcements of the week, in five points at most, with their sources.'),
      schedule: tx('chaque vendredi à 17h', 'every friday at 5pm'),
    },
    tools: WEB,
    proactivity: { enabled: true, level: 'discreet', mode: 'observe', intervalMinutes: 240 },
  },
  {
    ...none,
    id: 'research',
    label: tx('Recherche documentaire', 'Document research'),
    name: tx('Recherche documentaire', 'Document research'),
    avatar: '📚',
    mission: tx('Chercher dans mes documents et sur le web, comparer les sources et me donner une réponse argumentée. Séparer ce qui est établi de ce qui est supposé.', 'Search my documents and the web, compare the sources and give me a reasoned answer. Keep what is established apart from what is assumed.'),
    personality: tx('Rigoureux. Cite ses sources et signale les contradictions.', 'Rigorous. Quotes its sources and points out contradictions.'),
    task: noTask(),
    tools: [...WEB, FILES],
  },
  {
    ...none,
    id: 'openlab-dev',
    label: tx('Développement OpenLab', 'OpenLab development'),
    name: tx('Développement OpenLab', 'OpenLab development'),
    avatar: '🛠',
    mission: tx('Suivre le dépôt OpenLab : versions, issues et vérifications en échec. Préparer les réponses et les correctifs, sans rien publier lui-même.', 'Follow the OpenLab repository: releases, issues and failed checks. Prepare answers and fixes, without publishing anything itself.'),
    personality: tx('Technique et factuel. Donne le fichier et la ligne.', 'Technical and factual. Gives the file and the line.'),
    goal: tx('Garder OpenLab en bonne santé', 'Keep OpenLab healthy'),
    task: noTask(),
    sources: [{ kind: 'github', config: { repo: 'MaesCorporation/OpenLab-Desktop', what: ['releases', 'issues', 'checks'] } }],
    tools: [...WEB, FILES],
    skills: ['skill-code-reviewer', 'skill-architect'],
    proactivity: { enabled: true, level: 'balanced', mode: 'observe', intervalMinutes: 60 },
  },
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

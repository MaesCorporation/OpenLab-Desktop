// Creation of an agent in five steps at most. Everything has a default: only a name is required.
import React, { useEffect, useRef, useState } from 'react';
import { X } from 'lucide-react';
import type { AIModel, Project, Skill } from '../../types';
import { api } from '../../services/api';
import { tx } from '../../i18n';
import { btn, field } from '../ui';
import { useDialog } from '../dialog';
import { BrainFields, Check, ContextFields, ControlFields, emptyDraft, Label, MissionFields, ProactivityFields, type AgentDraft } from './AgentFields';

interface Template {
  id: string;
  name: string;
  avatar: string;
  mission: string;
  personality?: string;
  goal?: string;
  task?: { name: string; prompt: string; schedule: string };
}

const templates = (): Template[] => [
  { id: 'blank', name: '', avatar: '', mission: '' },
  {
    id: 'main',
    name: tx('Assistant principal', 'Main assistant'),
    avatar: '✦',
    mission: tx('M’aider au quotidien : répondre à mes questions, suivre mes objectifs et mes relances, me rappeler ce qui compte.', 'Help me every day: answer my questions, follow my goals and reminders, tell me what matters.'),
    personality: tx('Clair, calme et concis. Dit quand il n’est pas sûr.', 'Clear, calm and brief. Says when it is not sure.'),
  },
  {
    id: 'jobs',
    name: tx('Veille emploi', 'Job watch'),
    avatar: '💼',
    mission: tx('Repérer les offres qui correspondent à mon profil et à mes critères, écarter les autres, et me dire en une phrase pourquoi chacune vaut la peine. Ne jamais postuler à ma place.', 'Spot the jobs that match my profile and criteria, leave out the others, and tell me in one sentence why each is worth it. Never apply for me.'),
    goal: tx('Trouver un nouveau poste', 'Find a new job'),
    task: { name: tx('Offres du matin', 'Morning jobs'), prompt: tx('Cherche les nouvelles offres qui correspondent à mon profil et à mes critères. Garde les cinq meilleures, avec le lien et la raison.', 'Search for new jobs that match my profile and criteria. Keep the five best, with the link and the reason.'), schedule: tx('du lundi au vendredi à 8h30', 'every weekday at 8:30') },
  },
  {
    id: 'ai-news',
    name: tx('Veille IA', 'AI watch'),
    avatar: '🔭',
    mission: tx('Suivre ce qui change en intelligence artificielle et n’en garder que ce qui est utile à mon travail. Toujours donner la source.', 'Follow what changes in artificial intelligence and keep only what is useful to my work. Always give the source.'),
    task: { name: tx('Résumé de la semaine', 'Weekly summary'), prompt: tx('Résume les annonces importantes en IA de la semaine, en cinq points au plus, avec leurs sources.', 'Sum up the important AI announcements of the week, in five points at most, with their sources.'), schedule: tx('chaque vendredi à 17h', 'every friday at 5pm') },
  },
  {
    id: 'research',
    name: tx('Recherche documentaire', 'Document research'),
    avatar: '📚',
    mission: tx('Chercher dans mes documents et sur le web, comparer les sources et me donner une réponse argumentée. Séparer ce qui est établi de ce qui est supposé.', 'Search my documents and the web, compare the sources and give me a reasoned answer. Keep what is established apart from what is assumed.'),
  },
  {
    id: 'openlab-dev',
    name: tx('Développement OpenLab', 'OpenLab development'),
    avatar: '🛠',
    mission: tx('Suivre le dépôt OpenLab : versions, issues et vérifications en échec. Préparer les réponses et les correctifs, sans rien publier lui-même.', 'Follow the OpenLab repository: releases, issues and failed checks. Prepare answers and fixes, without publishing anything itself.'),
  },
  {
    id: 'project',
    name: tx('Agent de projet', 'Project agent'),
    avatar: '',
    mission: tx('Connaître ce projet mieux que moi : ses documents, ses décisions et ses prochaines étapes.', 'Know this project better than I do: its documents, decisions and next steps.'),
  },
];

interface Props {
  models: AIModel[];
  projects: Project[];
  skills: Skill[];
  onClose: () => void;
  /** The new agent, and its conversation. */
  onCreated: (conversationId: string) => void;
}

export const AgentWizard: React.FC<Props> = ({ models, projects, skills, onClose, onCreated }) => {
  const [step, setStep] = useState(0);
  const [draft, setDraft] = useState<AgentDraft>(emptyDraft);
  const [goal, setGoal] = useState('');
  const [task, setTask] = useState<{ on: boolean; name: string; prompt: string; schedule: string }>({ on: false, name: '', prompt: '', schedule: tx('tous les jours à 9h', 'every day at 9am') });
  const [feed, setFeed] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const body = useRef<HTMLDivElement>(null);
  const set = (patch: Partial<AgentDraft>) => setDraft((d) => ({ ...d, ...patch }));

  const steps = [tx('Mission', 'Mission'), tx('Cerveau', 'Brain'), tx('Contexte', 'Context'), tx('Proactivité', 'Initiative'), tx('Contrôle', 'Control')];
  const last = step === steps.length - 1;

  const dialog = useDialog(true, onClose);
  useEffect(() => {
    body.current?.scrollTo(0, 0);
    body.current?.querySelector<HTMLElement>('input, textarea, select')?.focus();
  }, [step]);

  const start = (t: Template) => {
    set({ template: t.id === 'blank' ? '' : t.id, name: t.name, avatar: t.avatar, mission: t.mission, personality: t.personality || '' });
    setGoal(t.goal || '');
    setTask((x) => (t.task ? { on: true, ...t.task } : { ...x, on: false, name: '', prompt: '' }));
  };

  const next = () => {
    setError('');
    if (step === 0 && !draft.name.trim()) return setError(tx('Donnez-lui un nom.', 'Give it a name.'));
    setStep(step + 1);
  };
  const create = async () => {
    setBusy(true);
    setError('');
    try {
      let planned;
      if (task.on && task.prompt.trim()) {
        const timezone = Intl.DateTimeFormat().resolvedOptions().timeZone;
        const p = await api.previewSchedule(task.schedule, timezone);
        if (!p.ok) {
          setStep(3);
          throw new Error(p.error || tx('Planification non comprise : utilisez une phrase simple.', 'Schedule not understood: use a simple sentence.'));
        }
        planned = { name: task.name.trim() || draft.name, prompt: task.prompt, cron_expr: p.cron, timezone };
      }
      const made = await api.saveAgent({
        ...draft,
        ...(goal.trim() ? { goal: { title: goal.trim() } } : {}),
        ...(planned ? { task: planned } : {}),
        ...(feed.trim() ? { source: { kind: 'rss', config: { url: feed.trim() }, action: draft.proactivity.enabled ? 'inbox' : 'notify' } } : {}),
      });
      onCreated(made.agent.conversation_id);
    } catch (e: any) {
      setError(e.message || String(e));
      setBusy(false);
    }
  };

  const model = models.find((m) => m.fullId === draft.model);
  const summary: [string, string][] = [
    [tx('Nom', 'Name'), draft.name],
    [tx('Modèle', 'Model'), `${model?.name || tx('par défaut', 'default')}${draft.locality === 'local' ? tx(', sur cet ordinateur seulement', ', on this computer only') : ''}`],
    [tx('Objectif', 'Goal'), goal],
    [tx('Tâche', 'Task'), task.on && task.prompt ? `${task.name || draft.name} · ${task.schedule}` : ''],
    [tx('Source surveillée', 'Watched source'), feed],
    [tx('Initiative', 'Initiative'), draft.proactivity.enabled ? tx(`vérifie de ${draft.proactivity.from} à ${draft.proactivity.to}`, `checks from ${draft.proactivity.from} to ${draft.proactivity.to}`) : tx('répond seulement quand vous lui parlez', 'only answers when you talk to it')],
  ];

  return (
    <div className="fixed inset-0 z-50 bg-black/50 flex items-center justify-center p-4" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div
        ref={dialog}
        tabIndex={-1}
        role="dialog"
        aria-modal="true"
        aria-label={tx('Nouvel agent', 'New agent')}
        data-testid="agent-wizard"
        className="w-full max-w-2xl max-h-[88vh] flex flex-col rounded-[var(--radius-dialog)] border border-[var(--border-subtle)] bg-[var(--bg-elevated)] shadow-lg"
      >
        <header className="shrink-0 px-5 pt-4 pb-3 flex items-start gap-3">
          <div className="flex-1 min-w-0">
            <h2 className="text-base font-semibold text-[var(--text-primary)]">{tx('Nouvel agent', 'New agent')}</h2>
            <ol className="mt-1.5 flex flex-wrap gap-x-3 gap-y-1 text-xs">
              {steps.map((s, i) => (
                <li key={s}>
                  <button
                    type="button"
                    disabled={i > step && !draft.name.trim()}
                    onClick={() => setStep(i)}
                    aria-current={i === step ? 'step' : undefined}
                    className={`py-1 ${i === step ? 'text-[var(--text-primary)] font-medium underline underline-offset-4' : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)] disabled:hover:text-[var(--text-secondary)]'}`}
                  >
                    {i + 1}. {s}
                  </button>
                </li>
              ))}
            </ol>
          </div>
          <button onClick={onClose} aria-label={tx('Fermer', 'Close')} className={btn.icon}>
            <X className="w-4 h-4" aria-hidden="true" />
          </button>
        </header>

        <div ref={body} className="flex-1 min-h-0 overflow-y-auto px-5 py-3">
          {step === 0 && (
            <div className="space-y-5">
              <div className="flex flex-wrap gap-1.5" role="group" aria-label={tx('Partir d’un modèle', 'Start from a template')}>
                {templates().map((t) => (
                  <button
                    key={t.id}
                    type="button"
                    data-template={t.id}
                    onClick={() => start(t)}
                    aria-pressed={(draft.template || 'blank') === t.id}
                    className={`px-2.5 py-1.5 rounded-[var(--radius-control)] border text-xs ${
                      (draft.template || 'blank') === t.id ? 'border-[var(--accent)] text-[var(--text-primary)]' : 'border-[var(--border-subtle)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                    }`}
                  >
                    {t.id === 'blank' ? tx('Page blanche', 'Blank page') : t.name}
                  </button>
                ))}
              </div>
              <MissionFields draft={draft} set={set} />
              <Label label={tx('Objectif principal (facultatif)', 'Main goal (optional)')}>
                <input data-testid="agent-goal" value={goal} onChange={(e) => setGoal(e.target.value)} className={field} />
              </Label>
            </div>
          )}
          {step === 1 && <BrainFields draft={draft} set={set} models={models} />}
          {step === 2 && <ContextFields draft={draft} set={set} models={models} projects={projects} skills={skills} />}
          {step === 3 && (
            <div className="space-y-5">
              <fieldset className="space-y-3">
                <legend className="text-[13px] font-medium text-[var(--text-primary)] mb-1.5">{tx('Travail régulier (facultatif)', 'Regular work (optional)')}</legend>
                <Check checked={task.on} onChange={(on) => setTask({ ...task, on })} label={tx('Lui donner une tâche planifiée', 'Give it a scheduled task')} />
                {task.on && (
                  <div className="pl-6 space-y-3">
                    <textarea data-testid="agent-task" rows={3} value={task.prompt} onChange={(e) => setTask({ ...task, prompt: e.target.value })} aria-label={tx('Consigne', 'Instruction')} placeholder={tx('Ce qu’il doit faire à chaque fois', 'What it must do each time')} className={field} />
                    <input value={task.schedule} onChange={(e) => setTask({ ...task, schedule: e.target.value })} aria-label={tx('Quand ?', 'When?')} placeholder={tx('chaque lundi à 8h30', 'every monday at 8:30')} className={field} />
                  </div>
                )}
                <Label label={tx('Flux à surveiller (RSS ou Atom)', 'Feed to watch (RSS or Atom)')} help={tx('Il vous prévient des nouveautés. D’autres sources s’ajoutent ensuite dans sa fiche.', 'It tells you what is new. Other sources can be added later in its page.')}>
                  <input type="url" data-testid="agent-feed" value={feed} onChange={(e) => setFeed(e.target.value)} placeholder="https://…" className={field} />
                </Label>
              </fieldset>
              <ProactivityFields draft={draft} set={set} />
            </div>
          )}
          {step === 4 && (
            <div className="space-y-5">
              <ControlFields draft={draft} set={set} />
              <dl className="text-[13px] border-t border-[var(--border-subtle)] pt-3 space-y-1" data-testid="agent-summary">
                {summary
                  .filter(([, v]) => v)
                  .map(([k, v]) => (
                    <div key={k} className="flex gap-3">
                      <dt className="w-36 shrink-0 text-[var(--text-secondary)]">{k}</dt>
                      <dd className="min-w-0 break-words text-[var(--text-primary)]">{v}</dd>
                    </div>
                  ))}
              </dl>
              <p className="text-xs text-[var(--text-secondary)]">{tx('Telegram et les autres messageries se relient ensuite dans Agents › Canaux.', 'Telegram and the other messaging applications are linked afterwards in Agents › Channels.')}</p>
            </div>
          )}
        </div>

        <footer className="shrink-0 px-5 py-3 border-t border-[var(--border-subtle)] flex items-center gap-2">
          {error && (
            <p role="alert" className="flex-1 text-xs text-[var(--danger)]">
              {error}
            </p>
          )}
          <span className="ml-auto" />
          {step > 0 && (
            <button onClick={() => setStep(step - 1)} className={btn.ghost}>
              {tx('Retour', 'Back')}
            </button>
          )}
          {!last && (
            <button onClick={next} className={step > 0 ? btn.secondary : btn.primary}>
              {tx('Continuer', 'Continue')}
            </button>
          )}
          {step > 0 && (
            <button onClick={create} disabled={busy || !draft.name.trim()} data-testid="agent-create" className={btn.primary}>
              {tx('Créer l’agent', 'Create the agent')}
            </button>
          )}
        </footer>
      </div>
    </div>
  );
};

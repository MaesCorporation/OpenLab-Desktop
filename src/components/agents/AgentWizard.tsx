// Creation of an agent on one page: a starting point, a name, a mission, a model, an initiative. That is enough.
// "Personalise" opens the rest on the same page, and never stands in the way of the button that creates it.
import React, { useRef, useState } from 'react';
import { ChevronDown, X } from 'lucide-react';
import type { AIModel, Project, Skill } from '../../types';
import { tx } from '../../i18n';
import { api } from '../../services/api';
import { useAppStore } from '../../store/appStore';
import { useDialog } from '../dialog';
import { btn, field } from '../ui';
import { Check, ContextFields, ControlFields, emptyDraft, FallbackFields, InitiativeChoice, Label, MissionFields, ModelFields, ProactivityFields, SourceFields, sourceValue, type AgentDraft } from './AgentFields';
import { AgentWarnings } from './AgentWarnings';
import { useToolGroups } from './shared';
import { templateNamed, templates, type SourceDraft, type TaskDraft, type Template } from './templates';

interface Props {
  models: AIModel[];
  projects: Project[];
  skills: Skill[];
  onClose: () => void;
  /** The new agent, and its conversation. */
  onCreated: (conversationId: string) => void;
}

const Section: React.FC<{ title: string; now: string; id: string; children: React.ReactNode }> = ({ title, now, id, children }) => (
  <details data-section={id} className="border-b border-[var(--border-subtle)] last:border-0 group">
    <summary className="flex items-center gap-3 py-2.5 cursor-pointer list-none [&::-webkit-details-marker]:hidden">
      <span className="text-[13px] font-medium text-[var(--text-primary)] shrink-0">{title}</span>
      <span className="flex-1 min-w-0 text-right text-xs text-[var(--text-secondary)] truncate">{now}</span>
      <ChevronDown className="w-4 h-4 shrink-0 text-[var(--text-secondary)] group-open:rotate-180" aria-hidden="true" />
    </summary>
    <div className="pb-4 pt-1">{children}</div>
  </details>
);

export const AgentWizard: React.FC<Props> = ({ models, projects, skills, onClose, onCreated }) => {
  const [draft, setDraft] = useState<AgentDraft>(emptyDraft);
  const [from, setFrom] = useState<Template>(() => templates()[0]);
  const [goal, setGoal] = useState('');
  const [task, setTask] = useState<TaskDraft>(from.task);
  const [sources, setSources] = useState<SourceDraft[]>([]);
  const [more, setMore] = useState(false);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const defaults = useAppStore((s) => s.modelDefaults);
  const providers = useAppStore((s) => s.providerStatus);
  const groups = useToolGroups();
  const dialog = useDialog(true, onClose);
  const nameRef = useRef<HTMLDivElement>(null);

  /** Everything the starting point says, at once. Only the choice of the model stays. */
  const start = (t: Template) => {
    const fresh = emptyDraft();
    setFrom(t);
    setDraft((d) => ({
      ...fresh,
      model: d.model,
      fallback_model: d.fallback_model,
      locality: d.locality,
      project_ids: d.project_ids,
      template: t.id === 'blank' ? '' : t.id,
      name: t.name,
      avatar: t.avatar,
      mission: t.mission,
      personality: t.personality,
      tools: t.tools,
      skill_ids: t.skills.filter((id) => skills.some((s) => s.id === id && s.enabled)),
      proactivity: { ...fresh.proactivity, ...t.proactivity },
    }));
    setGoal(t.goal);
    setTask(t.task);
    setSources(t.sources);
    setError('');
  };

  const set = (patch: Partial<AgentDraft>) => {
    // Typing the name of another starting point, with the mission untouched, means that one.
    const other = patch.name !== undefined && draft.mission === from.mission && templateNamed(patch.name);
    if (other && other.id !== from.id) return start(other);
    setDraft((d) => ({ ...d, ...patch }));
  };

  const create = async () => {
    setError('');
    if (!draft.name.trim()) {
      nameRef.current?.querySelector('input')?.focus();
      return setError(tx('Donnez-lui un nom.', 'Give it a name.'));
    }
    if (!draft.model && !defaults[draft.locality]) return setError(draft.locality === 'local' ? tx('Choisissez un modèle local.', 'Choose a local model.') : tx('Choisissez un modèle.', 'Choose a model.'));
    // Its server answers and does not have it: the agent could never speak. A stopped server is only a wait.
    const id = draft.model || defaults[draft.locality];
    const gone = !models.some((m) => m.fullId === id) && providers.find((x) => x.id === id.split(':')[0])?.status === 'online';
    if (gone) return setError(tx(`Le modèle « ${id.split(':').slice(1).join(':')} » n’est pas installé : choisissez-en un autre.`, `The model “${id.split(':').slice(1).join(':')}” is not installed: choose another one.`));
    setBusy(true);
    try {
      let planned;
      if (task.on && task.prompt.trim()) {
        const timezone = Intl.DateTimeFormat().resolvedOptions().timeZone;
        const p = await api.previewSchedule(task.schedule, timezone);
        if (!p.ok) {
          setMore(true);
          throw new Error(p.error || tx('Planification non comprise : utilisez une phrase simple.', 'Schedule not understood: use a simple sentence.'));
        }
        planned = { name: task.name.trim() || draft.name, prompt: task.prompt, cron_expr: p.cron, timezone };
      }
      // With an initiative, the agent sorts what is new. Without one, each news is told.
      const action = draft.proactivity.enabled ? 'inbox' : 'notify';
      const made = await api.saveAgent({
        ...draft,
        ...(goal.trim() ? { goal: { title: goal.trim() } } : {}),
        ...(planned ? { task: planned } : {}),
        sources: sources.filter(sourceValue).map((s) => ({ ...s, action })),
      });
      onCreated(made.agent.conversation_id);
    } catch (e: any) {
      setError(e.message || String(e));
      setBusy(false);
    }
  };

  const p = draft.proactivity;
  const toolNames = draft.tools === null ? tx('tous', 'all') : !groups && draft.tools.length ? tx('chargement…', 'loading…') : (groups || []).filter((g) => draft.tools!.includes(g.id)).map((g) => g.label.toLowerCase()).join(', ');
  const watched = sources.filter(sourceValue);
  const summary: [string, string][] = [
    [tx('Objectif', 'Goal'), goal],
    [tx('Tâche', 'Task'), task.on && task.prompt ? `${task.name || draft.name} · ${task.schedule}` : ''],
    [tx('Surveille', 'Watches'), watched.map(sourceValue).join(', ')],
    [tx('Outils', 'Tools'), toolNames || tx('aucun', 'none')],
    ['Skills', skills.filter((s) => draft.skill_ids.includes(s.id)).map((s) => s.name).join(', ')],
  ];
  const shown = summary.filter(([, v]) => v);

  return (
    <div className="fixed inset-0 z-50 bg-black/50 flex items-center justify-center p-4" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div
        ref={dialog}
        tabIndex={-1}
        role="dialog"
        aria-modal="true"
        aria-label={tx('Nouvel agent', 'New agent')}
        data-testid="agent-wizard"
        className="w-full max-w-2xl max-h-[90vh] flex flex-col rounded-[var(--radius-dialog)] border border-[var(--border-subtle)] bg-[var(--bg-elevated)] shadow-lg"
      >
        <header className="shrink-0 px-5 pt-4 pb-3 flex items-center gap-3">
          <h2 className="flex-1 text-base font-semibold text-[var(--text-primary)]">{tx('Nouvel agent', 'New agent')}</h2>
          <button onClick={onClose} aria-label={tx('Fermer', 'Close')} className={btn.icon}>
            <X className="w-4 h-4" aria-hidden="true" />
          </button>
        </header>

        <div className="flex-1 min-h-0 overflow-y-auto px-5 pb-4 space-y-5">
          <div className="flex flex-wrap gap-1.5" role="group" aria-label={tx('Partir d’un modèle', 'Start from a template')}>
            {templates().map((t) => (
              <button
                key={t.id}
                type="button"
                data-template={t.id}
                onClick={() => start(t)}
                aria-pressed={from.id === t.id}
                className={`px-2.5 py-1.5 rounded-[var(--radius-control)] border text-xs ${from.id === t.id ? 'border-[var(--accent)] text-[var(--text-primary)] font-medium' : 'border-[var(--border-subtle)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]'}`}
              >
                {t.label}
              </button>
            ))}
          </div>

          <div ref={nameRef} data-autofocus tabIndex={-1} className="outline-none">
            <MissionFields draft={draft} set={set} />
          </div>
          <ModelFields draft={draft} set={set} models={models} />
          <InitiativeChoice draft={draft} set={set} />

          <dl className="text-[13px] space-y-0.5" data-testid="agent-summary">
            {shown.map(([k, v]) => (
              <div key={k} className="flex gap-3">
                <dt className="w-20 shrink-0 text-[var(--text-secondary)]">{k}</dt>
                <dd className="min-w-0 break-words text-[var(--text-primary)]">{v}</dd>
              </div>
            ))}
          </dl>

          <div>
            <button type="button" onClick={() => setMore(!more)} aria-expanded={more} data-testid="agent-more" className={btn.secondary}>
              {more ? tx('Masquer les détails', 'Hide the details') : tx('Personnaliser', 'Personalise')}
              <ChevronDown className={`w-4 h-4 ${more ? 'rotate-180' : ''}`} aria-hidden="true" />
            </button>
            {more && (
              <div className="mt-3 border-t border-[var(--border-subtle)]" data-testid="agent-details">
                <Section id="work" title={tx('Objectif et tâche planifiée', 'Goal and scheduled task')} now={task.on ? task.schedule : goal || tx('aucun', 'none')}>
                  <div className="space-y-4">
                    <Label label={tx('Objectif principal', 'Main goal')}>
                      <input data-testid="agent-goal" value={goal} onChange={(e) => setGoal(e.target.value)} className={field} />
                    </Label>
                    <Check checked={task.on} onChange={(on) => setTask({ ...task, on })} label={tx('Lui donner une tâche planifiée', 'Give it a scheduled task')} />
                    {task.on && (
                      <div className="pl-6 space-y-3">
                        <textarea data-testid="agent-task" rows={3} value={task.prompt} onChange={(e) => setTask({ ...task, prompt: e.target.value })} aria-label={tx('Consigne', 'Instruction')} placeholder={tx('Ce qu’il doit faire à chaque fois', 'What it must do each time')} className={field} />
                        <input value={task.schedule} onChange={(e) => setTask({ ...task, schedule: e.target.value })} aria-label={tx('Quand ?', 'When?')} placeholder={tx('chaque lundi à 8h30', 'every monday at 8:30')} className={field} />
                      </div>
                    )}
                  </div>
                </Section>
                <Section id="sources" title={tx('Sources à surveiller', 'Sources to watch')} now={watched.length ? String(watched.length) : tx('aucune', 'none')}>
                  <SourceFields sources={sources} onChange={setSources} />
                </Section>
                <Section id="rhythm" title={tx('Rythme et silence', 'Rhythm and silence')} now={p.enabled ? `${p.from} – ${p.to}${p.quiet.enabled ? tx(`, silence ${p.quiet.from} – ${p.quiet.to}`, `, quiet ${p.quiet.from} – ${p.quiet.to}`) : ''}` : tx('sans initiative', 'no initiative')}>
                  <ProactivityFields draft={draft} set={set} details />
                </Section>
                <Section id="limits" title={tx('Outils, droits et budget', 'Tools, rights and budget')} now={toolNames || tx('aucun outil', 'no tool')}>
                  <ControlFields draft={draft} set={set} />
                </Section>
                <Section id="context" title={tx('Projets, dossiers, skills et mémoire', 'Projects, folders, skills and memory')} now={projects.filter((x) => draft.project_ids.includes(x.id)).map((x) => x.name).join(', ')}>
                  <ContextFields draft={draft} set={set} models={models} projects={projects} skills={skills} suggested={from.skills} />
                </Section>
                <Section id="brain" title={tx('Modèle de secours et personnalité', 'Fallback model and personality')} now={draft.fallback_model.split(':').slice(1).join(':')}>
                  <FallbackFields draft={draft} set={set} models={models} />
                </Section>
              </div>
            )}
          </div>
        </div>

        {/* Always in sight: this agent would not be ready. */}
        <div className="shrink-0 px-5 empty:hidden">
          <AgentWarnings agent={draft} />
        </div>
        <footer className="shrink-0 mt-2 px-5 py-3 border-t border-[var(--border-subtle)] flex items-center gap-3">
          <p role={error ? 'alert' : undefined} className={`flex-1 text-xs ${error ? 'text-[var(--danger)]' : 'text-[var(--text-secondary)]'}`}>
            {error || tx('Tout se change ensuite dans sa fiche.', 'Everything can be changed later in its page.')}
          </p>
          <button onClick={create} disabled={busy} data-testid="agent-create" className={btn.primary}>
            {tx('Créer l’agent', 'Create the agent')}
          </button>
        </footer>
      </div>
    </div>
  );
};

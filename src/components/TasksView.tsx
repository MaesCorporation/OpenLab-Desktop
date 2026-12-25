import React, { useEffect, useMemo, useState } from 'react';
import { Clock, Pause, Plus, Play, Trash2, Pencil, History, Loader2, CheckCircle2, RotateCcw, XCircle } from 'lucide-react';
import type { Agent, AgentRun, AIModel, AppSettings, Project, ResearchSummary, ScheduledTask, Skill, UpcomingRun } from '../types';
import { api } from '../services/api';
import { fmtDate, RunCard } from './proactive/RunCard';

import { tx } from '../i18n';
import { MoneyField } from './MoneyField';
import { FOLLOW_MINUTES, FollowLimits } from './studies/Follow';
import { Sure } from './dialog';
import { btn, EmptyState, field, panel } from './ui';

interface TasksViewProps {
  tasks: ScheduledTask[];
  projects: Project[];
  models: AIModel[];
  skills: Skill[];
  proactivity?: AppSettings['proactivity'];
  /** OpenLab has a password: say that tasks go on while it is locked. */
  locks: boolean;
  onRefresh: (tasks: ScheduledTask[]) => void;
  onOpenConversation?: (id: string) => void;
  agents?: Agent[];
  /** In the page of an agent: only its tasks, without the header of the screen. */
  embedded?: boolean;
  agentId?: string;
  /** A task prepared elsewhere (the conclusion of a study): shown in the form, saved by the user only. */
  draft?: { name: string; prompt: string } | null;
  onDraft?: () => void;
}

type Draft = Partial<ScheduledTask> & { schedule?: string };

const systemTz = (() => {
  try {
    return Intl.DateTimeFormat().resolvedOptions().timeZone;
  } catch {
    return 'UTC';
  }
})();
export const zones: string[] = (() => {
  try {
    return (Intl as any).supportedValuesOf('timeZone');
  } catch {
    return [systemTz, 'UTC'];
  }
})();

export const TasksView: React.FC<TasksViewProps> = ({ tasks, projects, models, skills, proactivity, locks, onRefresh, onOpenConversation, draft, onDraft, agents = [], embedded = false, agentId = '' }) => {
  const [editing, setEditing] = useState<Draft | null>(null);
  const [preview, setPreview] = useState<{ ok: boolean; cron: string; label: string; nextRuns?: string[]; error?: string } | null>(null);
  const [error, setError] = useState('');
  const [runningId, setRunningId] = useState<string | null>(null);
  const [layout, setLayout] = useState<'list' | 'week'>('list');
  const [historyFor, setHistoryFor] = useState<string | null>(null);
  const [runs, setRuns] = useState<AgentRun[]>([]);

  useEffect(() => {
    if (!draft) return;
    setEditing({ schedule: tx('chaque lundi à 9h', 'every monday at 9am'), enabled: true, timezone: systemTz, agent_id: agentId, ...draft });
    onDraft?.();
  }, [draft]);

  // The studies that can be followed, asked for when the form opens.
  const [studies, setStudies] = useState<ResearchSummary[]>([]);
  const formOpen = Boolean(editing);
  useEffect(() => {
    if (!formOpen || embedded) return;
    api
      .listResearch()
      .then((r) => setStudies(r.studies.filter((s) => !s.from_id && (s.status === 'done' || s.status === 'stopped'))))
      .catch(() => setStudies([]));
  }, [formOpen, embedded]);
  const following = editing?.study_id !== undefined;

  // Live preview of the schedule (natural language or cron).
  useEffect(() => {
    if (!editing?.schedule?.trim()) {
      setPreview(null);
      return;
    }
    const t = setTimeout(() => {
      api
        .previewSchedule(editing.schedule!, editing.timezone || systemTz)
        .then(setPreview)
        .catch((e) => setPreview({ ok: false, cron: '', label: '', error: e.message }));
    }, 250);
    return () => clearTimeout(t);
  }, [editing?.schedule, editing?.timezone]);

  useEffect(() => {
    if (!historyFor) return;
    api
      .listTaskRuns(historyFor)
      .then((r) => setRuns(r.runs))
      .catch(() => setRuns([]));
  }, [historyFor, tasks]);

  // "New task" in the command palette.
  useEffect(() => {
    const open = (e: Event) => {
      const { ready: _ready, ...from } = (e as CustomEvent).detail || {};
      // Sent again by the app once this screen is there.
      if ((e as CustomEvent).detail && !_ready) return;
      setEditing({ name: '', prompt: '', schedule: tx('tous les jours à 9h', 'every day at 9am'), enabled: true, timezone: systemTz, agent_id: agentId, ...from });
    };
    window.addEventListener('openlab:new-task', open);
    return () => window.removeEventListener('openlab:new-task', open);
  }, [agentId]);

  const sortedModels = useMemo(() => [...models].sort((a, b) => Number(b.isLocal) - Number(a.isLocal) || a.name.localeCompare(b.name)), [models]);

  const paused = Boolean(proactivity?.paused || proactivity?.tasksPaused);

  const save = async () => {
    if (!editing) return;
    setError('');
    if (following && !editing.study_id) return setError(tx('Choisissez l’étude à suivre.', 'Choose the study to follow.'));
    if (!editing.name?.trim() || !editing.prompt?.trim()) return setError(tx('Nom et consigne requis.', 'Name and instruction required.'));
    if (!preview?.ok) return setError(preview?.error || tx('Planification non comprise : utilisez une phrase simple ou une expression cron.', 'Schedule not understood: use a simple sentence or a cron expression.'));
    try {
      const { schedule, ...task } = editing;
      const res = await api.saveTask({ ...task, cron_expr: preview.cron, timezone: editing.timezone || systemTz, catch_up: Boolean(editing.catch_up) });
      onRefresh(res.tasks);
      setEditing(null);
    } catch (e: any) {
      setError(e.message || String(e));
    }
  };

  return (
    <div className={embedded ? '' : 'space-y-5'}>
      <div className="space-y-4">
        <div className={`flex flex-wrap items-center gap-3 ${embedded ? 'justify-end' : 'justify-between'}`}>
          <div className={embedded ? 'hidden' : 'flex-1 basis-60'}>
            <p className="text-[13px] text-[var(--text-secondary)]">
              {tx(
                'Vos consignes récurrentes, exécutées localement. OpenLab doit rester ouvert (ou réduit dans la zone de notification).',
                'Your recurring instructions, run locally. OpenLab must stay open (or minimized to the notification area).'
              )}
              {locks && ' ' + tx('Elles continuent quand OpenLab est verrouillé.', 'They go on while OpenLab is locked.')}
            </p>
          </div>
          {!embedded && tasks.length > 0 && (
            <div role="group" aria-label={tx('Présentation', 'Layout')} className="flex gap-0.5">
              {(['list', 'week'] as const).map((l) => (
                <button key={l} onClick={() => setLayout(l)} aria-pressed={layout === l} className={`${btn.ghost} ${layout === l ? 'bg-[var(--bg-surface-hover)] !text-[var(--text-primary)]' : ''}`}>
                  {l === 'list' ? tx('Liste', 'List') : tx('Semaine', 'Week')}
                </button>
              ))}
            </div>
          )}
          {!embedded && <button
            onClick={() => api.setPaused({ tasksPaused: !paused, ...(proactivity?.paused ? { paused: false } : {}) }).catch((e) => setError(e.message))}
            aria-pressed={paused}
            data-testid="pause-tasks"
            className={btn.secondary}
          >
            {paused ? <Play className="w-4 h-4" aria-hidden="true" /> : <Pause className="w-4 h-4" aria-hidden="true" />}
            {paused ? tx('Reprendre les tâches', 'Resume tasks') : tx('Tout mettre en pause', 'Pause all')}
          </button>}
          <button
            onClick={() => setEditing({ name: '', prompt: '', schedule: tx('tous les jours à 9h', 'every day at 9am'), enabled: true, timezone: systemTz, agent_id: agentId })}
            className={btn.primary}
          >
            <Plus className="w-4 h-4" aria-hidden="true" /> {tx('Nouvelle tâche', 'New task')}
          </button>
        </div>

        {error && !editing && (
          <p role="alert" className="text-sm text-[var(--danger)]">
            {error}
          </p>
        )}
        {paused && (
          <p role="status" className="px-4 py-3 rounded-[var(--radius-control)] border border-[var(--warning)] text-sm text-[var(--warning)]">
            {tx('En pause : aucune tâche planifiée ne démarre.', 'Paused: no scheduled task starts.')}
          </p>
        )}

        {editing && (
          <div className={`${panel} p-4 space-y-3`}>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <label className="space-y-1 text-xs text-[var(--text-secondary)]">
                {tx('Nom', 'Name')}
                <input value={editing.name || ''} onChange={(e) => setEditing({ ...editing, name: e.target.value })} className={field} />
              </label>
              <label className="space-y-1 text-xs text-[var(--text-secondary)]">
                {tx('Quand ?', 'When?')}
                <input
                  value={editing.schedule || ''}
                  onChange={(e) => setEditing({ ...editing, schedule: e.target.value })}
                  placeholder={tx('tous les jours à 10h', 'every day at 10am')}
                  className={field}
                />
              </label>
              {!embedded && agents.length > 0 && (
                <label className="space-y-1 text-xs text-[var(--text-secondary)]">
                  Agent
                  <select value={editing.agent_id || ''} onChange={(e) => setEditing({ ...editing, agent_id: e.target.value })} className={field}>
                    <option value="">{tx('Aucun', 'None')}</option>
                    {agents.map((a) => (
                      <option key={a.id} value={a.id}>
                        {a.name}
                      </option>
                    ))}
                  </select>
                </label>
              )}
            </div>
            <div className="text-xs" aria-live="polite">
              {preview?.ok ? (
                <div className="text-[var(--text-secondary)]">
                  <span className="text-[var(--text-primary)]">{preview.label || tx('Compris.', 'Understood.')}</span>
                  <div className="text-[var(--text-muted)] mt-1">
                    {tx('Prochaines exécutions :', 'Next runs:')} {preview.nextRuns?.map((r) => fmtDate(r)).join(' · ')}
                  </div>
                </div>
              ) : preview ? (
                <span className="text-[var(--warning)]">{preview.error || tx('Planification non comprise.', 'Schedule not understood.')}</span>
              ) : null}
            </div>
            {!embedded && (studies.length > 0 || following) && (
              <label className="space-y-1 text-xs text-[var(--text-secondary)] block">
                {tx('Ce que fait la tâche', 'What the task does')}
                <select
                  value={following ? 'study' : 'prompt'}
                  onChange={(e) =>
                    setEditing(
                      e.target.value === 'study'
                        ? { ...editing, study_id: '', study_minutes: FOLLOW_MINUTES, catch_up: true }
                        : { ...editing, study_id: undefined, study_minutes: undefined, prompt: '' }
                    )
                  }
                  className={field}
                  data-testid="task-kind"
                >
                  <option value="prompt">{tx('Envoyer une consigne', 'Send an instruction')}</option>
                  <option value="study">{tx('Suivre une étude', 'Follow a study')}</option>
                </select>
              </label>
            )}
            {following ? (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <label className="space-y-1 text-xs text-[var(--text-secondary)] block sm:col-span-2">
                  {tx('Étude suivie', 'Followed study')}
                  <select
                    value={editing.study_id || ''}
                    onChange={(e) => {
                      const name = `${tx('Suivre', 'Follow')} : ${studies.find((s) => s.id === e.target.value)?.title || ''}`.slice(0, 120);
                      setEditing({ ...editing, study_id: e.target.value, prompt: name, name: editing.name || name });
                    }}
                    className={field}
                    data-testid="task-study"
                  >
                    <option value="">{tx('Choisir', 'Choose')}</option>
                    {studies.map((s) => (
                      <option key={s.id} value={s.id}>
                        {s.title}
                      </option>
                    ))}
                  </select>
                </label>
                <FollowLimits
                  minutes={editing.study_minutes ?? FOLLOW_MINUTES}
                  usd={editing.max_cost_usd || 0}
                  onChange={(patch) => setEditing({ ...editing, ...patch })}
                />
              </div>
            ) : (
              <label className="space-y-1 text-xs text-[var(--text-muted)] block">
                {tx('Consigne envoyée au modèle', 'Instruction sent to the model')}
                <textarea value={editing.prompt || ''} onChange={(e) => setEditing({ ...editing, prompt: e.target.value })} rows={4} className={field} />
              </label>
            )}
            <details data-testid="task-advanced">
              <summary className="min-h-6 text-xs font-medium text-[var(--text-secondary)] cursor-pointer">{tx('Options avancées', 'Advanced options')}</summary>
              <div className="mt-2 grid grid-cols-1 sm:grid-cols-2 gap-3">
              <label className="space-y-1 text-xs text-[var(--text-secondary)]">
                {tx('Fuseau horaire', 'Time zone')}
                <select value={editing.timezone || systemTz} onChange={(e) => setEditing({ ...editing, timezone: e.target.value })} className={field}>
                  {zones.map((z) => (
                    <option key={z} value={z}>
                      {z}
                    </option>
                  ))}
                </select>
              </label>
              {!following && (
              <>
              <label className="space-y-1 text-xs text-[var(--text-secondary)]">
                {tx('Modèle', 'Model')}
                <select value={editing.model || ''} onChange={(e) => setEditing({ ...editing, model: e.target.value })} className={field}>
                  <option value="">{tx('Modèle par défaut', 'Default model')}</option>
                  {sortedModels.map((m) => (
                    <option key={m.fullId} value={m.fullId}>
                      {m.name} · {m.providerName}
                    </option>
                  ))}
                </select>
              </label>
              <label className="space-y-1 text-xs text-[var(--text-secondary)]">
                {tx('Projet (instructions et documents)', 'Project (instructions and documents)')}
                <select value={editing.project_id || ''} onChange={(e) => setEditing({ ...editing, project_id: e.target.value || null })} className={field}>
                  <option value="">{tx('Aucun', 'None')}</option>
                  {projects.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.name}
                    </option>
                  ))}
                </select>
              </label>
              <label className="space-y-1 text-xs text-[var(--text-secondary)]">
                {tx('Skill à utiliser', 'Skill to use')}
                <select value={editing.skill_ids?.[0] || ''} onChange={(e) => setEditing({ ...editing, skill_ids: e.target.value ? [e.target.value] : [] })} className={field}>
                  <option value="">{tx('Selon la consigne', 'Depends on the instruction')}</option>
                  {skills
                    .filter((s) => s.enabled && !s.missing?.length)
                    .map((s) => (
                      <option key={s.id} value={s.id}>
                        {s.name}
                      </option>
                    ))}
                </select>
              </label>
              <label className="space-y-1 text-xs text-[var(--text-secondary)]">
                {tx('Ce que la tâche peut faire', 'What the task may do')}
                <select
                  value={editing.execution_mode === 'Plan' ? 'Plan' : 'Auto'}
                  onChange={(e) => setEditing({ ...editing, execution_mode: e.target.value as 'Auto' | 'Plan' })}
                  className={field}
                >
                  <option value="Auto">{tx('Lire, et agir avec votre accord', 'Read, and act with your consent')}</option>
                  <option value="Plan">{tx('Lire seulement', 'Read only')}</option>
                </select>
              </label>
              <label className="space-y-1 text-xs text-[var(--text-secondary)]">
                {tx('Durée maximale', 'Time limit')}
                <select value={editing.timeout_ms || 600_000} onChange={(e) => setEditing({ ...editing, timeout_ms: Number(e.target.value) })} className={field}>
                  {[2, 10, 30, 60].map((m) => (
                    <option key={m} value={m * 60_000}>
                      {m} min
                    </option>
                  ))}
                </select>
              </label>
              <label className="space-y-1 text-xs text-[var(--text-secondary)]">
                {tx('Coût maximal par exécution (vide : aucun)', 'Cost limit per run (empty: none)')}
                <span className="block">
                  <MoneyField usd={editing.max_cost_usd || 0} onChange={(max_cost_usd) => setEditing({ ...editing, max_cost_usd })} />
                </span>
              </label>
              </>
              )}
              <label className="space-y-1 text-xs text-[var(--text-secondary)]">
                {tx('Me prévenir', 'Notify me')}
                <select
                  value={editing.notify_policy || 'changes'}
                  onChange={(e) => setEditing({ ...editing, notify_policy: e.target.value as ScheduledTask['notify_policy'] })}
                  className={field}
                >
                  <option value="changes">{tx('S’il y a du nouveau, ou une erreur', 'If something is new, or on error')}</option>
                  <option value="always">{tx('À chaque fois', 'Every time')}</option>
                  <option value="errors">{tx('En cas d’erreur seulement', 'On error only')}</option>
                  <option value="never">{tx('Jamais (résultats dans Activité)', 'Never (results in Activity)')}</option>
                </select>
              </label>
              <label className="flex items-center gap-2 text-xs text-[var(--text-secondary)] cursor-pointer self-end pb-2">
                <input
                  type="checkbox"
                  checked={Boolean(editing.catch_up)}
                  onChange={(e) => setEditing({ ...editing, catch_up: e.target.checked })}
                  className="accent-[var(--accent)]"
                />
                {tx('Rattraper une exécution manquée au démarrage', 'Catch up on a missed run at startup')}
              </label>
                          </div>
            </details>
            <p className="text-[11px] text-[var(--text-muted)]">
              {tx(
                'Une action qui change quelque chose attend votre accord dans Activité, puis la tâche reprend. Les plug-ins et les outils du mode Code ne sont pas disponibles dans une tâche.',
                'An action that changes something waits for your consent in Activity, then the task goes on. Plug-ins and Code mode tools are not available in a task.'
              )}
            </p>
            {error && (
              <p role="alert" className="text-xs text-[var(--danger)]">
                {error}
              </p>
            )}
            <div className="flex justify-end gap-2">
              <button onClick={() => setEditing(null)} className={btn.secondary}>
                {tx('Annuler', 'Cancel')}
              </button>
              <button onClick={save} className={btn.primary}>
                {tx('Enregistrer', 'Save')}
              </button>
            </div>
          </div>
        )}

        {tasks.length === 0 && !editing ? (
          <EmptyState icon={<Clock className="w-7 h-7" />} title={tx('Aucune tâche planifiée', 'No scheduled tasks')}>
            {tx('Une tâche donne une consigne au modèle à heure fixe : un résumé chaque matin, une vérification chaque lundi.', 'A task gives the model an instruction at set times: a summary every morning, a check every Monday.')}
          </EmptyState>
        ) : layout === 'week' && !embedded ? (
          <Week tasks={tasks} agents={agents} paused={paused} />
        ) : (
          <ul>
            {tasks.map((t) => (
              <li key={t.id} className="py-3 border-b border-[var(--border-subtle)] last:border-0 space-y-2">
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div className="flex-1 basis-64 min-w-0">
                    <div className="flex items-center gap-2">
                      <span className="text-sm font-medium text-[var(--text-primary)] truncate">{t.name}</span>
                      {!t.enabled && <span className="text-[11px] text-[var(--text-secondary)]">{tx('en pause', 'paused')}</span>}
                      {t.last_status === 'success' && <CheckCircle2 className="w-3.5 h-3.5 text-[var(--success)]" aria-label={tx('Dernière exécution réussie', 'Last run succeeded')} />}
                      {t.last_status === 'error' && <XCircle className="w-3.5 h-3.5 text-[var(--danger)]" aria-label={tx('Dernière exécution en erreur', 'Last run failed')} />}
                    </div>
                    <div className="text-xs text-[var(--text-secondary)] mt-0.5">
                      {!embedded && t.agent_id && `${agents.find((a) => a.id === t.agent_id)?.name || ''} · `}
                      {t.catch_up ? tx('rattrapage · ', 'catch-up · ') : ''}
                      {tx('prochaine :', 'next:')} {t.enabled ? fmtDate(t.next_run_at) : '—'} · {tx('dernière :', 'last:')}{' '}
                      {fmtDate(t.last_run_at)}
                    </div>
                  </div>
                  <div className="flex flex-wrap items-center gap-1">
                    <button
                      onClick={async () => {
                        setRunningId(t.id);
                        try {
                          const res = await api.runTaskNow(t.id);
                          setError(res.error || '');
                          onRefresh(res.tasks);
                          setHistoryFor(t.id);
                        } finally {
                          setRunningId(null);
                        }
                      }}
                      disabled={runningId === t.id || t.last_status === 'running'}
                      aria-label={tx(`Exécuter ${t.name} maintenant`, `Run ${t.name} now`)}
                      className={btn.icon}
                    >
                      {runningId === t.id || t.last_status === 'running' ? <Loader2 className="w-4 h-4 animate-spin" /> : <Play className="w-4 h-4" />}
                    </button>
                    <button
                      onClick={async () => {
                        try {
                          onRefresh((await api.saveTask({ ...t, enabled: !t.enabled })).tasks);
                        } catch (e: any) {
                          setError(e.message || String(e));
                        }
                      }}
                      aria-pressed={!t.enabled}
                      aria-label={t.enabled ? tx(`Mettre ${t.name} en pause`, `Pause ${t.name}`) : tx(`Reprendre ${t.name}`, `Resume ${t.name}`)}
                      title={t.enabled ? tx('Mettre en pause', 'Pause') : tx('Reprendre', 'Resume')}
                      className={btn.icon}
                    >
                      {t.enabled ? <Pause className="w-4 h-4" /> : <RotateCcw className="w-4 h-4" />}
                    </button>
                    <button
                      onClick={() => setHistoryFor(historyFor === t.id ? null : t.id)}
                      aria-label={tx(`Historique de ${t.name}`, `${t.name} history`)}
                      aria-expanded={historyFor === t.id}
                      className={btn.icon}
                    >
                      <History className="w-4 h-4" />
                    </button>
                    <button
                      onClick={() => setEditing({ ...t, schedule: t.cron_expr })}
                      aria-label={`${tx('Modifier', 'Edit')} ${t.name}`}
                      className={btn.icon}
                    >
                      <Pencil className="w-4 h-4" />
                    </button>
                    <Sure
                      label={tx('Supprimer', 'Delete')}
                      ariaLabel={`${tx('Supprimer', 'Delete')} ${t.name}`}
                      iconOnly
                      icon={<Trash2 className="w-4 h-4" aria-hidden="true" />}
                      confirm={tx('Supprimer la tâche', 'Delete the task')}
                      consequence={tx('La tâche et son historique sont effacés, sans retour possible. Pour l’arrêter un moment, mettez-la en pause.', 'The task and its history are erased, for good. To stop it for a while, pause it.')}
                      onConfirm={async () => onRefresh((await api.deleteTask(t.id)).tasks)}
                    />
                  </div>
                </div>
                <p className="text-xs text-[var(--text-secondary)] line-clamp-2">{t.prompt}</p>
                {historyFor === t.id && (
                  <ul className="mt-2 space-y-1.5 border-t border-[var(--border-subtle)] pt-2">
                    {runs.length === 0 && <li className="text-[11px] text-[var(--text-muted)]">{tx('Aucune exécution pour l’instant.', 'No runs yet.')}</li>}
                    {runs.map((r) => (
                      <RunCard key={r.id} run={r} onOpenConversation={onOpenConversation} />
                    ))}
                  </ul>
                )}
              </li>
            ))}
          </ul>
        )}
      </div>
    </div>
  );
};

/** The coming seven days. */
const Week: React.FC<{ tasks: ScheduledTask[]; agents: Agent[]; paused: boolean }> = ({ tasks, agents, paused }) => {
  const [runs, setRuns] = useState<UpcomingRun[] | null>(null);
  useEffect(() => {
    api
      .upcomingTasks()
      .then((r) => setRuns(r.days))
      .catch(() => setRuns([]));
  }, [tasks]);
  if (!runs) return <p className="text-[13px] text-[var(--text-secondary)]">{tx('Chargement…', 'Loading…')}</p>;
  if (!runs.length) return <EmptyState title={tx('Rien de prévu dans les sept jours', 'Nothing planned in the next seven days')}>{tx('Les tâches en pause n’apparaissent pas ici.', 'Paused tasks do not show up here.')}</EmptyState>;
  const lang = tx('fr-FR', 'en-US');
  const days = [...new Set(runs.map((r) => new Date(r.at).toDateString()))];
  return (
    <div className="space-y-4" data-testid="tasks-week">
      {days.map((d) => (
        <section key={d} aria-label={new Date(d).toLocaleDateString(lang, { weekday: 'long', day: 'numeric', month: 'long' })}>
          <h2 className="text-[13px] font-medium text-[var(--text-primary)] first-letter:uppercase pb-1 border-b border-[var(--border-subtle)]">
            {new Date(d).toLocaleDateString(lang, { weekday: 'long', day: 'numeric', month: 'long' })}
          </h2>
          <ul>
            {runs
              .filter((r) => new Date(r.at).toDateString() === d)
              .map((r) => (
                <li key={r.taskId} className={`flex items-baseline gap-4 py-1.5 text-sm ${paused ? 'text-[var(--text-muted)]' : 'text-[var(--text-primary)]'}`}>
                  <time dateTime={r.at} className="w-14 shrink-0 tabular-nums text-[var(--text-secondary)]">
                    {new Date(r.at).toLocaleTimeString(lang, { hour: '2-digit', minute: '2-digit' })}
                  </time>
                  <span className="min-w-0">
                    {r.name}
                    <span className="text-xs text-[var(--text-secondary)]">
                      {r.times > 1 && ` · ${tx(`${r.times} fois ce jour-là`, `${r.times} times that day`)}`}
                      {r.agent_id && ` · ${agents.find((a) => a.id === r.agent_id)?.name || ''}`}
                    </span>
                  </span>
                </li>
              ))}
          </ul>
        </section>
      ))}
    </div>
  );
};

import React, { useEffect, useMemo, useState } from 'react';
import { Clock, Pause, Plus, Play, Trash2, Pencil, History, Loader2, CheckCircle2, XCircle } from 'lucide-react';
import type { AgentRun, AIModel, AppSettings, Project, ScheduledTask, Skill } from '../types';
import { api } from '../services/api';
import { fmtDate, RunCard } from './proactive/RunCard';

import { tx } from '../i18n';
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
}

type Draft = Partial<ScheduledTask> & { schedule?: string };

const field = 'w-full px-3 py-2 rounded-xl bg-[var(--bg-main)] border border-[var(--border-subtle)] text-sm text-[var(--text-primary)]';
const systemTz = (() => {
  try {
    return Intl.DateTimeFormat().resolvedOptions().timeZone;
  } catch {
    return 'UTC';
  }
})();
const zones: string[] = (() => {
  try {
    return (Intl as any).supportedValuesOf('timeZone');
  } catch {
    return [systemTz, 'UTC'];
  }
})();

export const TasksView: React.FC<TasksViewProps> = ({ tasks, projects, models, skills, proactivity, locks, onRefresh, onOpenConversation }) => {
  const [editing, setEditing] = useState<Draft | null>(null);
  const [preview, setPreview] = useState<{ ok: boolean; cron: string; label: string; nextRuns?: string[]; error?: string } | null>(null);
  const [error, setError] = useState('');
  const [runningId, setRunningId] = useState<string | null>(null);
  const [historyFor, setHistoryFor] = useState<string | null>(null);
  const [runs, setRuns] = useState<AgentRun[]>([]);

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

  const sortedModels = useMemo(() => [...models].sort((a, b) => Number(b.isLocal) - Number(a.isLocal) || a.name.localeCompare(b.name)), [models]);

  const paused = Boolean(proactivity?.paused || proactivity?.tasksPaused);

  const save = async () => {
    if (!editing) return;
    setError('');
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
    <div className="flex-1 overflow-y-auto p-6 sm:p-10">
      <div className="max-w-5xl mx-auto space-y-6">
        <div className="flex items-center justify-between gap-4">
          <div>
            <h1 className="font-editorial text-3xl text-[var(--text-primary)]">{tx('Tâches planifiées', 'Scheduled tasks')}</h1>
            <p className="text-sm text-[var(--text-secondary)] mt-1">
              {tx(
                'Vos consignes récurrentes, exécutées localement. OpenLab doit rester ouvert (ou réduit dans la zone de notification).',
                'Your recurring instructions, run locally. OpenLab must stay open (or minimized to the notification area).'
              )}
              {locks && ' ' + tx('Elles continuent quand OpenLab est verrouillé.', 'They go on while OpenLab is locked.')}
            </p>
          </div>
          <button
            onClick={() => api.setPaused({ tasksPaused: !paused, ...(proactivity?.paused ? { paused: false } : {}) }).catch((e) => setError(e.message))}
            aria-pressed={paused}
            data-testid="pause-tasks"
            className="ml-auto flex items-center gap-2 px-3 py-2 rounded-xl border border-[var(--border-subtle)] text-sm text-[var(--text-primary)] hover:bg-[var(--bg-surface)] shrink-0"
          >
            {paused ? <Play className="w-4 h-4" aria-hidden="true" /> : <Pause className="w-4 h-4" aria-hidden="true" />}
            {paused ? tx('Reprendre les tâches', 'Resume tasks') : tx('Mettre en pause', 'Pause')}
          </button>
          <button
            onClick={() => setEditing({ name: '', prompt: '', schedule: tx('tous les jours à 9h', 'every day at 9am'), enabled: true, timezone: systemTz })}
            className="flex items-center gap-2 px-4 py-2 rounded-xl bg-[var(--accent)] hover:bg-[var(--accent-hover)] text-[var(--accent-fg)] text-sm font-medium shrink-0"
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
          <p role="status" className="px-4 py-3 rounded-xl border border-amber-500/40 bg-amber-500/10 text-sm text-[var(--warning)]">
            {tx('En pause : aucune tâche planifiée ne démarre.', 'Paused: no scheduled task starts.')}
          </p>
        )}

        {editing && (
          <div className="p-5 rounded-2xl bg-[var(--bg-surface)] border border-[var(--border-subtle)] space-y-3">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <label className="space-y-1 text-xs text-[var(--text-muted)]">
                {tx('Nom', 'Name')}
                <input value={editing.name || ''} onChange={(e) => setEditing({ ...editing, name: e.target.value })} className={field} />
              </label>
              <label className="space-y-1 text-xs text-[var(--text-muted)]">
                {tx('Quand ? (phrase ou cron)', 'When? (sentence or cron)')}
                <input
                  value={editing.schedule || ''}
                  onChange={(e) => setEditing({ ...editing, schedule: e.target.value })}
                  placeholder={tx('chaque lundi à 8h30 · toutes les 15 minutes · 0 9 * * 1-5', 'every monday at 8:30 · every 15 minutes · 0 9 * * 1-5')}
                  className={field}
                />
              </label>
              <label className="space-y-1 text-xs text-[var(--text-muted)]">
                {tx('Fuseau horaire', 'Time zone')}
                <select value={editing.timezone || systemTz} onChange={(e) => setEditing({ ...editing, timezone: e.target.value })} className={field}>
                  {zones.map((z) => (
                    <option key={z} value={z}>
                      {z}
                    </option>
                  ))}
                </select>
              </label>
              <label className="space-y-1 text-xs text-[var(--text-muted)]">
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
              <label className="space-y-1 text-xs text-[var(--text-muted)]">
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
              <label className="space-y-1 text-xs text-[var(--text-muted)]">
                {tx('Skill à utiliser', 'Skill to use')}
                <select value={editing.skill_ids?.[0] || ''} onChange={(e) => setEditing({ ...editing, skill_ids: e.target.value ? [e.target.value] : [] })} className={field}>
                  <option value="">{tx('Selon la consigne', 'Depends on the instruction')}</option>
                  {skills
                    .filter((s) => s.enabled)
                    .map((s) => (
                      <option key={s.id} value={s.id}>
                        {s.name}
                      </option>
                    ))}
                </select>
              </label>
              <label className="space-y-1 text-xs text-[var(--text-muted)]">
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
              <label className="space-y-1 text-xs text-[var(--text-muted)]">
                {tx('Durée maximale', 'Time limit')}
                <select value={editing.timeout_ms || 600_000} onChange={(e) => setEditing({ ...editing, timeout_ms: Number(e.target.value) })} className={field}>
                  {[2, 10, 30, 60].map((m) => (
                    <option key={m} value={m * 60_000}>
                      {m} min
                    </option>
                  ))}
                </select>
              </label>
              <label className="space-y-1 text-xs text-[var(--text-muted)]">
                {tx('Coût maximal par exécution (USD, 0 : aucun)', 'Cost limit per run (USD, 0: none)')}
                <input
                  type="number"
                  min="0"
                  step="0.05"
                  value={editing.max_cost_usd || 0}
                  onChange={(e) => setEditing({ ...editing, max_cost_usd: Number(e.target.value) })}
                  className={field}
                />
              </label>
              <label className="space-y-1 text-xs text-[var(--text-muted)]">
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
            <div className="text-xs" aria-live="polite">
              {preview?.ok ? (
                <div className="text-[var(--text-secondary)]">
                  <span className="font-mono-code text-[var(--text-primary)]">{preview.cron}</span>
                  {preview.label && ` — ${preview.label}`}
                  <div className="text-[var(--text-muted)] mt-1">
                    {tx('Prochaines exécutions :', 'Next runs:')} {preview.nextRuns?.map((r) => fmtDate(r)).join(' · ')}
                  </div>
                </div>
              ) : preview ? (
                <span className="text-[var(--warning)]">{preview.error || tx('Planification non comprise.', 'Schedule not understood.')}</span>
              ) : null}
            </div>
            <label className="space-y-1 text-xs text-[var(--text-muted)] block">
              {tx('Consigne envoyée au modèle', 'Instruction sent to the model')}
              <textarea value={editing.prompt || ''} onChange={(e) => setEditing({ ...editing, prompt: e.target.value })} rows={4} className={field} />
            </label>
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
              <button onClick={() => setEditing(null)} className="px-4 py-2 rounded-xl text-sm text-[var(--text-secondary)]">
                {tx('Annuler', 'Cancel')}
              </button>
              <button onClick={save} className="px-4 py-2 rounded-xl bg-[var(--accent)] text-[var(--accent-fg)] text-sm font-medium">
                {tx('Enregistrer', 'Save')}
              </button>
            </div>
          </div>
        )}

        {tasks.length === 0 && !editing ? (
          <div className="p-12 rounded-2xl bg-[var(--bg-surface)] border border-[var(--border-subtle)] text-center">
            <Clock className="w-10 h-10 text-[var(--accent)] mx-auto mb-3 opacity-80" aria-hidden="true" />
            <p className="text-sm text-[var(--text-primary)]">{tx('Aucune tâche planifiée.', 'No scheduled tasks.')}</p>
          </div>
        ) : (
          <ul className="space-y-3">
            {tasks.map((t) => (
              <li key={t.id} className="p-4 rounded-2xl bg-[var(--bg-surface)] border border-[var(--border-subtle)] space-y-2">
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    <div className="flex items-center gap-2">
                      <span className="text-sm font-medium text-[var(--text-primary)] truncate">{t.name}</span>
                      {!t.enabled && <span className="text-[10px] px-1.5 rounded bg-[var(--bg-main)] text-[var(--text-muted)]">{tx('désactivée', 'disabled')}</span>}
                      {t.last_status === 'success' && <CheckCircle2 className="w-3.5 h-3.5 text-[var(--success)]" aria-label={tx('Dernière exécution réussie', 'Last run succeeded')} />}
                      {t.last_status === 'error' && <XCircle className="w-3.5 h-3.5 text-[var(--danger)]" aria-label={tx('Dernière exécution en erreur', 'Last run failed')} />}
                    </div>
                    <div className="text-[11px] text-[var(--text-muted)] mt-0.5">
                      <span className="font-mono-code">{t.cron_expr}</span> · {t.timezone || systemTz}
                      {t.catch_up ? tx(' · rattrapage', ' · catch-up') : ''} · {tx('prochaine :', 'next:')} {fmtDate(t.next_run_at)} · {tx('dernière :', 'last:')}{' '}
                      {fmtDate(t.last_run_at)}
                    </div>
                  </div>
                  <div className="flex items-center gap-1 shrink-0">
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
                      className="p-2 rounded-lg hover:bg-[var(--bg-surface-hover)] text-[var(--text-secondary)]"
                    >
                      {runningId === t.id || t.last_status === 'running' ? <Loader2 className="w-4 h-4 animate-spin" /> : <Play className="w-4 h-4" />}
                    </button>
                    <button
                      onClick={() => setHistoryFor(historyFor === t.id ? null : t.id)}
                      aria-label={tx(`Historique de ${t.name}`, `${t.name} history`)}
                      aria-expanded={historyFor === t.id}
                      className="p-2 rounded-lg hover:bg-[var(--bg-surface-hover)] text-[var(--text-secondary)]"
                    >
                      <History className="w-4 h-4" />
                    </button>
                    <button
                      onClick={() => setEditing({ ...t, schedule: t.cron_expr })}
                      aria-label={`${tx('Modifier', 'Edit')} ${t.name}`}
                      className="p-2 rounded-lg hover:bg-[var(--bg-surface-hover)] text-[var(--text-secondary)]"
                    >
                      <Pencil className="w-4 h-4" />
                    </button>
                    <button
                      onClick={async () => {
                        if (!window.confirm(tx(`Supprimer la tâche « ${t.name} » et son historique ?`, `Delete the task “${t.name}” and its history?`))) return;
                        onRefresh((await api.deleteTask(t.id)).tasks);
                      }}
                      aria-label={`${tx('Supprimer', 'Delete')} ${t.name}`}
                      className="p-2 rounded-lg hover:bg-[var(--bg-surface-hover)] text-[var(--text-secondary)] hover:text-[var(--danger)]"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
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

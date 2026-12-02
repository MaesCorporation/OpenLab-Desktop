import React, { useEffect, useMemo, useState } from 'react';
import { Clock, Plus, Play, Trash2, Pencil, History, Loader2, CheckCircle2, XCircle } from 'lucide-react';
import type { AIModel, Project, ScheduledTask } from '../types';
import { api } from '../services/api';
import { useAppStore } from '../store/appStore';
import { formatMoney } from '../lib/format';

interface TasksViewProps {
  tasks: ScheduledTask[];
  projects: Project[];
  models: AIModel[];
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

const fmtDate = (iso?: string | null) => (iso ? new Date(iso).toLocaleString('fr-FR', { dateStyle: 'medium', timeStyle: 'short' }) : '—');

export const TasksView: React.FC<TasksViewProps> = ({ tasks, projects, models, onRefresh, onOpenConversation }) => {
  const display = useAppStore((s) => s.usageDisplay);
  const [editing, setEditing] = useState<Draft | null>(null);
  const [preview, setPreview] = useState<{ ok: boolean; cron: string; label: string; nextRuns?: string[]; error?: string } | null>(null);
  const [error, setError] = useState('');
  const [runningId, setRunningId] = useState<string | null>(null);
  const [historyFor, setHistoryFor] = useState<string | null>(null);
  const [runs, setRuns] = useState<any[]>([]);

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

  const save = async () => {
    if (!editing) return;
    setError('');
    if (!editing.name?.trim() || !editing.prompt?.trim()) return setError('Nom et consigne requis.');
    if (!preview?.ok) return setError(preview?.error || 'Planification non comprise : utilisez une phrase simple ou une expression cron.');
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
            <h1 className="font-editorial text-3xl text-[var(--text-primary)]">Tâches planifiées</h1>
            <p className="text-sm text-[var(--text-secondary)] mt-1">
              Vos consignes récurrentes, exécutées localement. OpenLab doit rester ouvert (ou réduit dans la zone de notification).
            </p>
          </div>
          <button
            onClick={() => setEditing({ name: '', prompt: '', schedule: 'tous les jours à 9h', enabled: true, timezone: systemTz })}
            className="flex items-center gap-2 px-4 py-2 rounded-xl bg-[var(--accent)] hover:bg-[var(--accent-hover)] text-[var(--accent-fg)] text-sm font-medium shrink-0"
          >
            <Plus className="w-4 h-4" aria-hidden="true" /> Nouvelle tâche
          </button>
        </div>

        {editing && (
          <div className="p-5 rounded-2xl bg-[var(--bg-surface)] border border-[var(--border-subtle)] space-y-3">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <label className="space-y-1 text-xs text-[var(--text-muted)]">
                Nom
                <input value={editing.name || ''} onChange={(e) => setEditing({ ...editing, name: e.target.value })} className={field} />
              </label>
              <label className="space-y-1 text-xs text-[var(--text-muted)]">
                Quand ? (phrase ou cron)
                <input
                  value={editing.schedule || ''}
                  onChange={(e) => setEditing({ ...editing, schedule: e.target.value })}
                  placeholder="chaque lundi à 8h30 · toutes les 15 minutes · 0 9 * * 1-5"
                  className={field}
                />
              </label>
              <label className="space-y-1 text-xs text-[var(--text-muted)]">
                Fuseau horaire
                <select value={editing.timezone || systemTz} onChange={(e) => setEditing({ ...editing, timezone: e.target.value })} className={field}>
                  {zones.map((z) => (
                    <option key={z} value={z}>
                      {z}
                    </option>
                  ))}
                </select>
              </label>
              <label className="space-y-1 text-xs text-[var(--text-muted)]">
                Modèle
                <select value={editing.model || ''} onChange={(e) => setEditing({ ...editing, model: e.target.value })} className={field}>
                  <option value="">Modèle par défaut</option>
                  {sortedModels.map((m) => (
                    <option key={m.fullId} value={m.fullId}>
                      {m.name} · {m.providerName}
                    </option>
                  ))}
                </select>
              </label>
              <label className="space-y-1 text-xs text-[var(--text-muted)]">
                Projet (instructions et documents)
                <select value={editing.project_id || ''} onChange={(e) => setEditing({ ...editing, project_id: e.target.value || null })} className={field}>
                  <option value="">Aucun</option>
                  {projects.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.name}
                    </option>
                  ))}
                </select>
              </label>
              <label className="flex items-center gap-2 text-xs text-[var(--text-secondary)] cursor-pointer self-end pb-2">
                <input
                  type="checkbox"
                  checked={Boolean(editing.catch_up)}
                  onChange={(e) => setEditing({ ...editing, catch_up: e.target.checked })}
                  className="accent-[var(--accent)]"
                />
                Rattraper une exécution manquée au démarrage
              </label>
            </div>
            <div className="text-xs" aria-live="polite">
              {preview?.ok ? (
                <div className="text-[var(--text-secondary)]">
                  <span className="font-mono-code text-[var(--text-primary)]">{preview.cron}</span>
                  {preview.label && ` — ${preview.label}`}
                  <div className="text-[var(--text-muted)] mt-1">Prochaines exécutions : {preview.nextRuns?.map((r) => fmtDate(r)).join(' · ')}</div>
                </div>
              ) : preview ? (
                <span className="text-[var(--warning)]">{preview.error || 'Planification non comprise.'}</span>
              ) : null}
            </div>
            <label className="space-y-1 text-xs text-[var(--text-muted)] block">
              Consigne envoyée au modèle
              <textarea value={editing.prompt || ''} onChange={(e) => setEditing({ ...editing, prompt: e.target.value })} rows={4} className={field} />
            </label>
            <p className="text-[11px] text-[var(--text-muted)]">
              Sans vous pour approuver, les outils à effet de bord sont refusés, sauf ceux que vous avez « toujours autorisés ».
            </p>
            {error && (
              <p role="alert" className="text-xs text-[var(--danger)]">
                {error}
              </p>
            )}
            <div className="flex justify-end gap-2">
              <button onClick={() => setEditing(null)} className="px-4 py-2 rounded-xl text-sm text-[var(--text-secondary)]">
                Annuler
              </button>
              <button onClick={save} className="px-4 py-2 rounded-xl bg-[var(--accent)] text-[var(--accent-fg)] text-sm font-medium">
                Enregistrer
              </button>
            </div>
          </div>
        )}

        {tasks.length === 0 && !editing ? (
          <div className="p-12 rounded-2xl bg-[var(--bg-surface)] border border-[var(--border-subtle)] text-center">
            <Clock className="w-10 h-10 text-[var(--accent)] mx-auto mb-3 opacity-80" aria-hidden="true" />
            <p className="text-sm text-[var(--text-primary)]">Aucune tâche planifiée.</p>
          </div>
        ) : (
          <ul className="space-y-3">
            {tasks.map((t) => (
              <li key={t.id} className="p-4 rounded-2xl bg-[var(--bg-surface)] border border-[var(--border-subtle)] space-y-2">
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    <div className="flex items-center gap-2">
                      <span className="text-sm font-medium text-[var(--text-primary)] truncate">{t.name}</span>
                      {!t.enabled && <span className="text-[10px] px-1.5 rounded bg-[var(--bg-main)] text-[var(--text-muted)]">désactivée</span>}
                      {t.last_status === 'success' && <CheckCircle2 className="w-3.5 h-3.5 text-[var(--success)]" aria-label="Dernière exécution réussie" />}
                      {t.last_status === 'error' && <XCircle className="w-3.5 h-3.5 text-[var(--danger)]" aria-label="Dernière exécution en erreur" />}
                    </div>
                    <div className="text-[11px] text-[var(--text-muted)] mt-0.5">
                      <span className="font-mono-code">{t.cron_expr}</span> · {t.timezone || systemTz}
                      {t.catch_up ? ' · rattrapage' : ''} · prochaine : {fmtDate(t.next_run_at)} · dernière : {fmtDate(t.last_run_at)}
                    </div>
                  </div>
                  <div className="flex items-center gap-1 shrink-0">
                    <button
                      onClick={async () => {
                        setRunningId(t.id);
                        try {
                          const res = await api.runTaskNow(t.id);
                          onRefresh(res.tasks);
                        } finally {
                          setRunningId(null);
                        }
                      }}
                      disabled={runningId === t.id}
                      aria-label={`Exécuter ${t.name} maintenant`}
                      className="p-2 rounded-lg hover:bg-[var(--bg-surface-hover)] text-[var(--text-secondary)]"
                    >
                      {runningId === t.id ? <Loader2 className="w-4 h-4 animate-spin" /> : <Play className="w-4 h-4" />}
                    </button>
                    <button
                      onClick={() => setHistoryFor(historyFor === t.id ? null : t.id)}
                      aria-label={`Historique de ${t.name}`}
                      aria-expanded={historyFor === t.id}
                      className="p-2 rounded-lg hover:bg-[var(--bg-surface-hover)] text-[var(--text-secondary)]"
                    >
                      <History className="w-4 h-4" />
                    </button>
                    <button
                      onClick={() => setEditing({ ...t, schedule: t.cron_expr })}
                      aria-label={`Modifier ${t.name}`}
                      className="p-2 rounded-lg hover:bg-[var(--bg-surface-hover)] text-[var(--text-secondary)]"
                    >
                      <Pencil className="w-4 h-4" />
                    </button>
                    <button
                      onClick={async () => {
                        if (!window.confirm(`Supprimer la tâche « ${t.name} » et son historique ?`)) return;
                        onRefresh((await api.deleteTask(t.id)).tasks);
                      }}
                      aria-label={`Supprimer ${t.name}`}
                      className="p-2 rounded-lg hover:bg-[var(--bg-surface-hover)] text-[var(--text-secondary)] hover:text-[var(--danger)]"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  </div>
                </div>
                <p className="text-xs text-[var(--text-secondary)] line-clamp-2">{t.prompt}</p>
                {historyFor === t.id && (
                  <ul className="mt-2 space-y-1.5 border-t border-[var(--border-subtle)] pt-2">
                    {runs.length === 0 && <li className="text-[11px] text-[var(--text-muted)]">Aucune exécution pour l’instant.</li>}
                    {runs.map((r) => (
                      <li key={r.id} className="p-2 rounded-lg bg-[var(--bg-main)] text-[11px]">
                        <div className="flex flex-wrap items-center gap-2 text-[var(--text-muted)]">
                          <span className={r.status === 'success' ? 'text-[var(--success)]' : r.status === 'error' ? 'text-[var(--danger)]' : ''}>{r.status}</span>
                          <span>{fmtDate(r.started_at)}</span>
                          <span>{{ manual: 'manuel', schedule: 'planifié', 'catch-up': 'rattrapage' }[r.trigger as string] || r.trigger}</span>
                          {r.cost_usd !== null && <span>{formatMoney(r.cost_usd, display)}</span>}
                          {r.conversation_id && onOpenConversation && (
                            <button onClick={() => onOpenConversation(r.conversation_id)} className="text-[var(--accent)] hover:underline">
                              ouvrir la conversation
                            </button>
                          )}
                        </div>
                        <p className="text-[var(--text-secondary)] whitespace-pre-wrap line-clamp-4 mt-1">{r.output}</p>
                      </li>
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

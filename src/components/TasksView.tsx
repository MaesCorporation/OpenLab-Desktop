import React, { useState } from 'react';
import { Clock, Plus, Play, Trash2 } from 'lucide-react';
import type { AIModel, Project, ScheduledTask } from '../types';
import { api } from '../services/api';

interface TasksViewProps {
  tasks: ScheduledTask[];
  projects: Project[];
  models: AIModel[];
  onRefresh: (tasks: ScheduledTask[]) => void;
}

export const TasksView: React.FC<TasksViewProps> = ({ tasks, projects, models, onRefresh }) => {
  const [editing, setEditing] = useState<Partial<ScheduledTask> | null>(null);

  const handleSave = async () => {
    if (!editing?.name?.trim() || !editing?.prompt?.trim()) return;
    const res = await api.saveTask(editing);
    onRefresh(res.tasks);
    setEditing(null);
  };

  return (
    <div className="flex-1 overflow-y-auto p-6 sm:p-10">
      <div className="max-w-5xl mx-auto space-y-6">
        <div className="flex items-center justify-between">
          <div>
            <h1 className="font-editorial text-3xl text-[#ececec]">Tâches planifiées</h1>
            <p className="text-sm text-[#a1a1aa] mt-1">
              Planificateur cron local pour exécuter vos prompts récurrents (veille, synthèses, audits).
            </p>
          </div>
          <button
            onClick={() => setEditing({ name: '', prompt: '', cron_expr: '0 9 * * *', enabled: true })}
            className="flex items-center gap-2 px-4 py-2 rounded-xl bg-[#D97757] hover:bg-[#c56647] text-white text-sm font-medium"
          >
            <Plus className="w-4 h-4" /> Nouvelle tâche
          </button>
        </div>

        {editing && (
          <div className="p-5 rounded-2xl bg-[#262626] border border-[#333333] space-y-4">
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
              <div>
                <label className="block text-xs text-[#a1a1aa] mb-1">Nom de la tâche</label>
                <input
                  value={editing.name || ''}
                  onChange={(e) => setEditing({ ...editing, name: e.target.value })}
                  className="w-full px-3 py-2 rounded-xl bg-[#191919] border border-[#333333] text-sm text-[#ececec]"
                  placeholder="Ex: Veille IA quotidienne"
                />
              </div>
              <div>
                <label className="block text-xs text-[#a1a1aa] mb-1">Expression Cron</label>
                <input
                  value={editing.cron_expr || ''}
                  onChange={(e) => setEditing({ ...editing, cron_expr: e.target.value })}
                  className="w-full px-3 py-2 rounded-xl bg-[#191919] border border-[#333333] text-sm font-mono-code text-[#ececec]"
                  placeholder="0 9 * * * ou */30 * * * *"
                />
              </div>
              <div>
                <label className="block text-xs text-[#a1a1aa] mb-1">Modèle</label>
                <select
                  value={editing.model || ''}
                  onChange={(e) => setEditing({ ...editing, model: e.target.value })}
                  className="w-full px-3 py-2 rounded-xl bg-[#191919] border border-[#333333] text-sm text-[#ececec]"
                >
                  <option value="">Modèle par défaut</option>
                  {models.map((m) => (
                    <option key={m.fullId} value={m.fullId}>
                      {m.name}
                    </option>
                  ))}
                </select>
              </div>
            </div>
            <div>
              <label className="block text-xs text-[#a1a1aa] mb-1">Prompt à exécuter</label>
              <textarea
                rows={3}
                value={editing.prompt || ''}
                onChange={(e) => setEditing({ ...editing, prompt: e.target.value })}
                className="w-full px-3 py-2 rounded-xl bg-[#191919] border border-[#333333] text-sm text-[#ececec]"
              />
            </div>
            <div className="flex justify-end gap-2">
              <button onClick={() => setEditing(null)} className="px-4 py-2 rounded-xl bg-[#191919] text-sm text-[#a1a1aa]">
                Annuler
              </button>
              <button onClick={handleSave} className="px-4 py-2 rounded-xl bg-[#D97757] text-sm text-white font-medium">
                Enregistrer
              </button>
            </div>
          </div>
        )}

        <div className="space-y-3">
          {tasks.length === 0 ? (
            <div className="p-10 rounded-2xl bg-[#262626] border border-[#333333] text-center text-sm text-[#71717a]">
              Aucune tâche planifiée. Créez votre premier cron local.
            </div>
          ) : (
            tasks.map((t) => (
              <div key={t.id} className="p-4 rounded-2xl bg-[#262626] border border-[#333333] flex items-center justify-between gap-4">
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-2">
                    <Clock className="w-4 h-4 text-[#D97757]" />
                    <span className="text-sm font-medium text-[#ececec]">{t.name}</span>
                    <span className="text-[11px] font-mono-code px-2 py-0.5 rounded bg-[#191919] text-[#a1a1aa]">
                      {t.cron_expr}
                    </span>
                    <span
                      className={`text-[10px] px-2 py-0.5 rounded-full ${
                        t.last_status === 'success'
                          ? 'bg-emerald-500/15 text-emerald-400'
                          : t.last_status === 'error'
                          ? 'bg-red-500/15 text-red-400'
                          : 'bg-[#191919] text-[#71717a]'
                      }`}
                    >
                      {t.last_status}
                    </span>
                  </div>
                  <p className="text-xs text-[#a1a1aa] mt-1 truncate">{t.prompt}</p>
                </div>

                <div className="flex items-center gap-2">
                  <button
                    onClick={async () => {
                      const res = await api.runTaskNow(t.id);
                      onRefresh(res.tasks);
                    }}
                    className="flex items-center gap-1 px-3 py-1.5 rounded-lg bg-[#191919] hover:bg-[#333333] text-xs text-[#ececec]"
                  >
                    <Play className="w-3.5 h-3.5 text-[#D97757]" /> Exécuter
                  </button>
                  <button
                    onClick={async () => {
                      const res = await api.deleteTask(t.id);
                      onRefresh(res.tasks);
                    }}
                    className="p-1.5 rounded-lg hover:bg-[#333333] text-[#71717a] hover:text-red-400"
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                </div>
              </div>
            ))
          )}
        </div>
      </div>
    </div>
  );
};

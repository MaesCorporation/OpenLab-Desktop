import React, { useEffect, useState } from 'react';
import { Check, Download, Lock, Pause, Pencil, Play, Plus, Trash2, X } from 'lucide-react';
import type { Goal, Memory, MemoryData, Project, TrackedItem } from '../../types';
import { api } from '../../services/api';
import { tx, txMap } from '../../i18n';
import { fmtDate } from './RunCard';

const field = 'w-full px-3 py-2 rounded-xl bg-[var(--bg-main)] border border-[var(--border-subtle)] text-sm text-[var(--text-primary)]';
const card = 'p-4 rounded-2xl bg-[var(--bg-surface)] border border-[var(--border-subtle)]';
const icon = 'p-1.5 rounded-lg text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-surface-hover)]';
const primary = 'px-4 py-2 rounded-xl bg-[var(--accent)] text-[var(--accent-fg)] text-sm font-medium';

const GOAL = txMap({ active: ['en cours', 'in progress'], paused: ['en pause', 'paused'], completed: ['atteint', 'reached'], abandoned: ['abandonné', 'dropped'] });
const ITEM = txMap({ open: ['à faire', 'to do'], waiting: ['en attente', 'waiting'], blocked: ['bloqué', 'blocked'], done: ['fait', 'done'], cancelled: ['annulé', 'cancelled'] });
const KIND = txMap({
  fact: ['fait', 'fact'],
  preference: ['préférence', 'preference'],
  decision: ['décision', 'decision'],
  constraint: ['contrainte', 'constraint'],
  relationship: ['relation', 'relationship'],
  lesson: ['leçon', 'lesson'],
});
const SOURCE = txMap({ user: ['écrit par vous', 'written by you'], conversation: ['tiré d’une conversation', 'from a chat'] });

/** ISO date → value of a datetime-local field, in local time. */
const toLocal = (iso?: string | null) => (iso ? new Date(Date.parse(iso) - new Date(iso).getTimezoneOffset() * 60_000).toISOString().slice(0, 16) : '');
const fromLocal = (v: string) => (v ? new Date(v).toISOString() : null);

/** What OpenLab follows and remembers. Everything here can be corrected or deleted. */
export const GoalsView: React.FC<{ projects: Project[]; version: number; enabled: boolean; onOpenConversation: (id: string) => void }> = ({ projects, version, enabled, onOpenConversation }) => {
  const [data, setData] = useState<MemoryData | null>(null);
  const [goal, setGoal] = useState<Partial<Goal> | null>(null);
  const [item, setItem] = useState<Partial<TrackedItem> | null>(null);
  const [error, setError] = useState('');

  useEffect(() => {
    api
      .memory()
      .then(setData)
      .catch((e) => setError(e.message));
  }, [version]);

  const act = async (p: Promise<MemoryData>) => {
    setError('');
    try {
      setData(await p);
      return true;
    } catch (e: any) {
      setError(e.message || String(e));
      return false;
    }
  };
  const download = async () => {
    const url = URL.createObjectURL(new Blob([JSON.stringify(await api.exportMemory(), null, 2)], { type: 'application/json' }));
    Object.assign(document.createElement('a'), { href: url, download: 'openlab-memoire.json' }).click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  };

  if (!data) return <div className="flex-1 p-10 text-sm text-[var(--danger)]">{error}</div>;
  const openItems = data.items.filter((i) => ['open', 'waiting', 'blocked'].includes(i.status));
  const closedItems = data.items.length - openItems.length;

  return (
    <div className="flex-1 overflow-y-auto p-6 sm:p-10" data-testid="goals">
      <div className="max-w-4xl mx-auto space-y-8">
        <div className="flex items-start justify-between gap-4">
          <div>
            <h1 className="font-editorial text-3xl text-[var(--text-primary)]">{tx('Objectifs et mémoire', 'Goals and memory')}</h1>
            <p className="text-sm text-[var(--text-secondary)] mt-1">
              {enabled
                ? tx('Ce que le modèle sait de vous et de vos projets en cours. Rien n’est retenu sans votre accord.', 'What the model knows about you and your work in progress. Nothing is kept without your consent.')
                : tx('La mémoire est désactivée dans Paramètres › Capacités : le modèle ne voit rien de cette page.', 'Memory is off in Settings › Capabilities: the model sees nothing of this page.')}
            </p>
          </div>
          <button onClick={download} className="flex items-center gap-1.5 text-xs text-[var(--text-secondary)] hover:text-[var(--text-primary)] shrink-0">
            <Download className="w-3.5 h-3.5" aria-hidden="true" /> {tx('Exporter', 'Export')}
          </button>
        </div>
        {error && (
          <p role="alert" className="text-sm text-[var(--danger)]">
            {error}
          </p>
        )}

        {data.proposed.length > 0 && (
          <section className="space-y-2" data-testid="proposed">
            <h2 className="text-sm font-medium text-[var(--text-primary)]">{tx('À retenir ?', 'Remember this?')}</h2>
            {data.proposed.map((m) => (
              <div key={m.id} className="p-3 rounded-xl border border-[var(--accent)]/50 bg-[var(--bg-surface)] flex items-center gap-3">
                <span className="flex-1 min-w-0 text-sm text-[var(--text-primary)]">
                  {m.content}
                  <span className="block text-[11px] text-[var(--text-muted)]">
                    {KIND[m.kind]}
                    {m.supersedes_id && ` · ${tx('remplace une mémoire existante', 'replaces an existing memory')}`}
                    {m.source_id && (
                      <button onClick={() => onOpenConversation(m.source_id)} className="ml-2 text-[var(--accent)] hover:underline">
                        {tx('voir la conversation', 'see the chat')}
                      </button>
                    )}
                  </span>
                </span>
                <button onClick={() => act(api.changeMemory(`memories/${m.id}/accept`))} className="flex items-center gap-1 px-3 py-1.5 rounded-lg bg-[var(--accent)] text-[var(--accent-fg)] text-xs">
                  <Check className="w-3.5 h-3.5" aria-hidden="true" /> {tx('Retenir', 'Keep')}
                </button>
                <button onClick={() => act(api.deleteMemory(`memories/${m.id}`))} className="px-3 py-1.5 rounded-lg border border-[var(--border-subtle)] text-xs text-[var(--text-primary)]">
                  {tx('Non', 'No')}
                </button>
              </div>
            ))}
          </section>
        )}

        <section className="space-y-3">
          <div className="flex items-center justify-between">
            <h2 className="text-sm font-medium text-[var(--text-primary)]">{tx('Objectifs', 'Goals')}</h2>
            <button onClick={() => setGoal({ title: '', description: '' })} className="flex items-center gap-1 text-xs text-[var(--accent)]">
              <Plus className="w-3.5 h-3.5" aria-hidden="true" /> {tx('Nouvel objectif', 'New goal')}
            </button>
          </div>
          {goal && (
            <form
              className={`${card} space-y-2`}
              onSubmit={async (e) => {
                e.preventDefault();
                if (await act(api.changeMemory('goals', goal))) setGoal(null);
              }}
            >
              <input autoFocus value={goal.title || ''} onChange={(e) => setGoal({ ...goal, title: e.target.value })} placeholder={tx('Titre', 'Title')} aria-label={tx('Titre', 'Title')} className={field} />
              <textarea
                rows={2}
                value={goal.description || ''}
                onChange={(e) => setGoal({ ...goal, description: e.target.value })}
                placeholder={tx('À quoi saurez-vous qu’il est atteint ?', 'How will you know it is reached?')}
                aria-label={tx('Description', 'Description')}
                className={field}
              />
              <select value={goal.project_id || ''} onChange={(e) => setGoal({ ...goal, project_id: e.target.value || null })} aria-label={tx('Projet', 'Project')} className={field}>
                <option value="">{tx('Aucun projet', 'No project')}</option>
                {projects.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name}
                  </option>
                ))}
              </select>
              <FormButtons onCancel={() => setGoal(null)} />
            </form>
          )}
          {data.goals.length === 0 && !goal && <p className="text-sm text-[var(--text-secondary)]">{tx('Aucun objectif.', 'No goals.')}</p>}
          <ul className="space-y-2">
            {data.goals.map((g) => (
              <li key={g.id} className={`${card} flex items-start gap-3`}>
                <div className="flex-1 min-w-0">
                  <span className="text-sm text-[var(--text-primary)]">{g.title}</span>
                  <span className="ml-2 text-[11px] text-[var(--text-muted)]">{GOAL[g.status]}</span>
                  {g.description && <p className="text-xs text-[var(--text-secondary)] mt-0.5 whitespace-pre-wrap">{g.description}</p>}
                </div>
                {['active', 'paused'].includes(g.status) && (
                  <>
                    <button
                      className={icon}
                      aria-label={`${g.status === 'active' ? tx('Mettre en pause', 'Pause') : tx('Reprendre', 'Resume')} : ${g.title}`}
                      onClick={() => act(api.changeMemory('goals', { id: g.id, status: g.status === 'active' ? 'paused' : 'active' }))}
                    >
                      {g.status === 'active' ? <Pause className="w-4 h-4" /> : <Play className="w-4 h-4" />}
                    </button>
                    <button className={icon} aria-label={`${tx('Atteint', 'Reached')} : ${g.title}`} onClick={() => act(api.changeMemory('goals', { id: g.id, status: 'completed' }))}>
                      <Check className="w-4 h-4" />
                    </button>
                  </>
                )}
                <button className={icon} aria-label={`${tx('Modifier', 'Edit')} : ${g.title}`} onClick={() => setGoal(g)}>
                  <Pencil className="w-4 h-4" />
                </button>
                <button
                  className={icon}
                  aria-label={`${tx('Supprimer', 'Delete')} : ${g.title}`}
                  onClick={() => window.confirm(tx(`Supprimer « ${g.title} » ? Ses suivis restent.`, `Delete “${g.title}”? Its follow-ups stay.`)) && act(api.deleteMemory(`goals/${g.id}`))}
                >
                  <Trash2 className="w-4 h-4" />
                </button>
              </li>
            ))}
          </ul>
        </section>

        <section className="space-y-3">
          <div className="flex items-center justify-between">
            <h2 className="text-sm font-medium text-[var(--text-primary)]">{tx('Suivis et relances', 'Follow-ups and reminders')}</h2>
            <button onClick={() => setItem({ title: '', kind: 'follow_up', action: 'notify' })} className="flex items-center gap-1 text-xs text-[var(--accent)]">
              <Plus className="w-3.5 h-3.5" aria-hidden="true" /> {tx('Nouveau suivi', 'New follow-up')}
            </button>
          </div>
          {item && (
            <form
              className={`${card} space-y-2`}
              data-testid="item-form"
              onSubmit={async (e) => {
                e.preventDefault();
                const { id, title, details, goal_id, next_check_at, due_at, action, prompt, status } = item;
                if (await act(api.changeMemory('items', { id, title, details, goal_id, next_check_at, due_at, action, prompt, status }))) setItem(null);
              }}
            >
              <input autoFocus value={item.title || ''} onChange={(e) => setItem({ ...item, title: e.target.value })} placeholder={tx('Quoi ?', 'What?')} aria-label={tx('Titre', 'Title')} className={field} />
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2 text-xs text-[var(--text-muted)]">
                <label className="space-y-1">
                  {tx('Me le rappeler le', 'Remind me on')}
                  <input type="datetime-local" value={toLocal(item.next_check_at)} onChange={(e) => setItem({ ...item, next_check_at: fromLocal(e.target.value) })} className={field} />
                </label>
                <label className="space-y-1">
                  {tx('Échéance', 'Deadline')}
                  <input type="datetime-local" value={toLocal(item.due_at)} onChange={(e) => setItem({ ...item, due_at: fromLocal(e.target.value) })} className={field} />
                </label>
                <label className="space-y-1">
                  {tx('Objectif', 'Goal')}
                  <select value={item.goal_id || ''} onChange={(e) => setItem({ ...item, goal_id: e.target.value || null })} className={field}>
                    <option value="">{tx('Aucun', 'None')}</option>
                    {data.goals.map((g) => (
                      <option key={g.id} value={g.id}>
                        {g.title}
                      </option>
                    ))}
                  </select>
                </label>
              </div>
              <label className="flex items-center gap-2 text-xs text-[var(--text-secondary)]">
                <input type="checkbox" checked={item.action === 'run'} onChange={(e) => setItem({ ...item, action: e.target.checked ? 'run' : 'notify' })} className="accent-[var(--accent)]" />
                {tx('À cette date, donner une consigne au modèle au lieu de me le rappeler', 'On that date, give the model an instruction instead of reminding me')}
              </label>
              <textarea
                rows={2}
                value={(item.action === 'run' ? item.prompt : item.details) || ''}
                onChange={(e) => setItem({ ...item, [item.action === 'run' ? 'prompt' : 'details']: e.target.value })}
                aria-label={item.action === 'run' ? tx('Consigne', 'Instruction') : tx('Notes', 'Notes')}
                placeholder={item.action === 'run' ? tx('Consigne envoyée au modèle', 'Instruction sent to the model') : tx('Notes', 'Notes')}
                className={field}
              />
              <FormButtons onCancel={() => setItem(null)} />
            </form>
          )}
          {openItems.length === 0 && !item && <p className="text-sm text-[var(--text-secondary)]">{tx('Rien à suivre.', 'Nothing to follow.')}</p>}
          <ul className="space-y-2">
            {openItems.map((i) => (
              <li key={i.id} className={`${card} flex items-start gap-3`} data-testid="tracked-item">
                <div className="flex-1 min-w-0 text-xs text-[var(--text-secondary)]">
                  <span className="text-sm text-[var(--text-primary)]">{i.title}</span>
                  <span className="ml-2 text-[11px] text-[var(--text-muted)]">{ITEM[i.status]}</span>
                  <div className="text-[11px] text-[var(--text-muted)]">
                    {[
                      i.next_check_at && tx(`relance le ${fmtDate(i.next_check_at)}`, `reminder on ${fmtDate(i.next_check_at)}`),
                      i.due_at && tx(`échéance le ${fmtDate(i.due_at)}`, `due on ${fmtDate(i.due_at)}`),
                      i.goal_title && `${i.goal_title}${i.goal_status === 'paused' ? tx(' (en pause)', ' (paused)') : ''}`,
                      i.action === 'run' && tx('lance une consigne', 'runs an instruction'),
                    ]
                      .filter(Boolean)
                      .join(' · ')}
                  </div>
                  {i.details && <p className="mt-0.5 whitespace-pre-wrap">{i.details}</p>}
                </div>
                <button className={icon} aria-label={`${tx('Fait', 'Done')} : ${i.title}`} onClick={() => act(api.changeMemory('items', { id: i.id, status: 'done' }))}>
                  <Check className="w-4 h-4" />
                </button>
                <button className={icon} aria-label={`${tx('Modifier', 'Edit')} : ${i.title}`} onClick={() => setItem(i)}>
                  <Pencil className="w-4 h-4" />
                </button>
                <button className={icon} aria-label={`${tx('Supprimer', 'Delete')} : ${i.title}`} onClick={() => act(api.deleteMemory(`items/${i.id}`))}>
                  <Trash2 className="w-4 h-4" />
                </button>
              </li>
            ))}
          </ul>
          {closedItems > 0 && <p className="text-[11px] text-[var(--text-muted)]">{tx(`${closedItems} suivi(s) terminé(s), dans l’export.`, `${closedItems} finished follow-up(s), in the export.`)}</p>}
        </section>

        <Memories memories={data.memories} act={act} onOpenConversation={onOpenConversation} />
      </div>
    </div>
  );
};

const FormButtons: React.FC<{ onCancel: () => void }> = ({ onCancel }) => (
  <div className="flex justify-end gap-2">
    <button type="button" onClick={onCancel} className="px-4 py-2 rounded-xl text-sm text-[var(--text-secondary)]">
      {tx('Annuler', 'Cancel')}
    </button>
    <button type="submit" className={primary}>
      {tx('Enregistrer', 'Save')}
    </button>
  </div>
);

const Memories: React.FC<{ memories: Memory[]; act: (p: Promise<MemoryData>) => Promise<boolean>; onOpenConversation: (id: string) => void }> = ({ memories, act, onOpenConversation }) => {
  const [draft, setDraft] = useState<{ content: string; kind: string; supersedes_id?: string } | null>(null);
  return (
    <section className="space-y-3">
      <div className="flex items-center justify-between">
        <h2 className="text-sm font-medium text-[var(--text-primary)]">{tx('Ce qui est retenu', 'What is remembered')}</h2>
        <button onClick={() => setDraft({ content: '', kind: 'fact' })} className="flex items-center gap-1 text-xs text-[var(--accent)]">
          <Plus className="w-3.5 h-3.5" aria-hidden="true" /> {tx('Ajouter', 'Add')}
        </button>
      </div>
      {draft && (
        <form
          className={`${card} space-y-2`}
          data-testid="memory-form"
          onSubmit={async (e) => {
            e.preventDefault();
            if (await act(api.changeMemory('memories', draft))) setDraft(null);
          }}
        >
          <textarea autoFocus rows={2} value={draft.content} onChange={(e) => setDraft({ ...draft, content: e.target.value })} aria-label={tx('À retenir', 'To remember')} placeholder={tx('Une phrase complète', 'One full sentence')} className={field} />
          <select value={draft.kind} onChange={(e) => setDraft({ ...draft, kind: e.target.value })} aria-label={tx('Genre', 'Kind')} className={field}>
            {['fact', 'preference', 'decision', 'constraint', 'relationship', 'lesson'].map((k) => (
              <option key={k} value={k}>
                {KIND[k]}
              </option>
            ))}
          </select>
          <FormButtons onCancel={() => setDraft(null)} />
        </form>
      )}
      {memories.length === 0 && !draft && <p className="text-sm text-[var(--text-secondary)]">{tx('Rien pour l’instant.', 'Nothing yet.')}</p>}
      <ul className="space-y-2">
        {memories.map((m) => (
          <li key={m.id} className={`${card} flex items-start gap-3`} data-testid="memory">
            <div className="flex-1 min-w-0">
              <p className="text-sm text-[var(--text-primary)]">{m.content}</p>
              <div className="text-[11px] text-[var(--text-muted)]">
                {KIND[m.kind]} · {SOURCE[m.source_type] || m.source_type} · {fmtDate(m.created_at)}
                {m.source_id && (
                  <button onClick={() => onOpenConversation(m.source_id)} className="ml-2 text-[var(--accent)] hover:underline">
                    {tx('voir la conversation', 'see the chat')}
                  </button>
                )}
              </div>
            </div>
            <button
              className={`${icon} ${m.sensitive ? 'text-[var(--warning)]' : ''}`}
              aria-pressed={m.sensitive}
              title={tx('Sensible : jamais envoyé à un modèle en ligne', 'Sensitive: never sent to an online model')}
              aria-label={`${tx('Sensible : jamais envoyé à un modèle en ligne', 'Sensitive: never sent to an online model')} : ${m.content.slice(0, 60)}`}
              onClick={() => act(api.changeMemory(`memories/${m.id}/sensitive`, { sensitive: !m.sensitive }))}
            >
              <Lock className="w-4 h-4" />
            </button>
            <button className={icon} aria-label={`${tx('Corriger', 'Correct')} : ${m.content.slice(0, 60)}`} onClick={() => setDraft({ content: m.content, kind: m.kind, supersedes_id: m.id })}>
              <Pencil className="w-4 h-4" />
            </button>
            <button className={icon} aria-label={`${tx('Oublier', 'Forget')} : ${m.content.slice(0, 60)}`} onClick={() => act(api.deleteMemory(`memories/${m.id}`))}>
              <X className="w-4 h-4" />
            </button>
          </li>
        ))}
      </ul>
    </section>
  );
};

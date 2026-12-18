// Goals, follow-ups and memories: the same lists in Memory and in the page of an agent.
import React, { useState } from 'react';
import { Check, Clock, Lock, Pause, Pencil, Play, Plus, Trash2, X } from 'lucide-react';
import type { Agent, Goal, Memory, MemoryData, Project, TrackedItem } from '../../types';
import { api } from '../../services/api';
import { tx, txMap } from '../../i18n';
import { btn, EmptyState, field } from '../ui';
import { fmtDate } from '../proactive/RunCard';

/** Runs a change, shows its error, and keeps the new lists. @returns true when it worked */
export type Act = (p: Promise<MemoryData>) => Promise<boolean>;

const row = 'py-2.5 flex items-start gap-2 border-b border-[var(--border-subtle)] last:border-0';
const form = 'p-3 rounded-[var(--radius-panel)] border border-[var(--border-subtle)] space-y-2';

const GOAL = txMap({ active: ['en cours', 'in progress'], paused: ['en pause', 'paused'], completed: ['atteint', 'reached'], abandoned: ['abandonné', 'dropped'] });
const ITEM = txMap({ open: ['à faire', 'to do'], waiting: ['en attente', 'waiting'], blocked: ['bloqué', 'blocked'], done: ['fait', 'done'], cancelled: ['annulé', 'cancelled'] });
export const KIND = txMap({
  fact: ['fait', 'fact'],
  preference: ['préférence', 'preference'],
  decision: ['décision', 'decision'],
  constraint: ['contrainte', 'constraint'],
  relationship: ['relation', 'relationship'],
  lesson: ['leçon', 'lesson'],
});
const SOURCE = txMap({
  user: ['écrit par vous', 'written by you'],
  conversation: ['tiré d’une conversation', 'from a chat'],
  file: ['écrit dans le fichier', 'written in the file'],
  import: ['venu d’un import', 'from an import'],
  conflict: ['autre version d’une ligne modifiée dans le fichier', 'other version of a line changed in the file'],
});

/** ISO date → value of a datetime-local field, in local time. */
const toLocal = (iso?: string | null) => (iso ? new Date(Date.parse(iso) - new Date(iso).getTimezoneOffset() * 60_000).toISOString().slice(0, 16) : '');
const fromLocal = (v: string) => (v ? new Date(v).toISOString() : null);
const inDays = (n: number) => {
  const d = new Date();
  d.setDate(d.getDate() + n);
  d.setHours(9, 0, 0, 0);
  return d.toISOString();
};

const Head: React.FC<{ title: string; action: string; onAdd: () => void }> = ({ title, action, onAdd }) => (
  <div className="flex items-center justify-between gap-3">
    <h2 className="text-sm font-medium text-[var(--text-primary)]">{title}</h2>
    <button onClick={onAdd} className={btn.ghost}>
      <Plus className="w-3.5 h-3.5" aria-hidden="true" /> {action}
    </button>
  </div>
);

const FormButtons: React.FC<{ onCancel: () => void }> = ({ onCancel }) => (
  <div className="flex justify-end gap-2">
    <button type="button" onClick={onCancel} className={btn.ghost}>
      {tx('Annuler', 'Cancel')}
    </button>
    <button type="submit" className={btn.primary}>
      {tx('Enregistrer', 'Save')}
    </button>
  </div>
);

const AgentSelect: React.FC<{ agents: Agent[]; value?: string; onChange: (id: string) => void }> = ({ agents, value, onChange }) =>
  agents.length === 0 ? null : (
    <select value={value || ''} onChange={(e) => onChange(e.target.value)} aria-label={tx('Agent', 'Agent')} className={field}>
      <option value="">{tx('Commun à tous les agents', 'Shared by all agents')}</option>
      {agents.map((a) => (
        <option key={a.id} value={a.id}>
          {a.name}
        </option>
      ))}
    </select>
  );

interface Common {
  act: Act;
  agents: Agent[];
  /** Page of one agent: what is added belongs to it. */
  agentId?: string;
}
const ofAgent = (agents: Agent[], id?: string) => (id ? agents.find((a) => a.id === id)?.name : '');

/** Suggestions of the agents, waiting for a yes, a correction or a no. */
export const Proposals: React.FC<{ proposed: Memory[]; act: Act; agents: Agent[]; onOpenConversation?: (id: string) => void }> = ({ proposed, act, agents, onOpenConversation }) => {
  const [edit, setEdit] = useState<{ id: string; content: string } | null>(null);
  if (!proposed.length) return null;
  return (
    <section className="space-y-2" data-testid="proposed">
      <h2 className="text-sm font-medium text-[var(--text-primary)]">{tx('À retenir ?', 'Remember this?')}</h2>
      {proposed.map((m) => (
        <div key={m.id} className="p-3 rounded-[var(--radius-panel)] border border-[var(--border-strong)] space-y-2">
          {edit?.id === m.id ? (
            <textarea autoFocus rows={2} value={edit.content} onChange={(e) => setEdit({ id: m.id, content: e.target.value })} aria-label={tx('À retenir', 'To remember')} className={field} />
          ) : (
            <p className="text-sm text-[var(--text-primary)]">{m.content}</p>
          )}
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-xs text-[var(--text-secondary)] mr-auto">
              {[ofAgent(agents, m.agent_id), KIND[m.kind], m.source_type === 'conflict' && SOURCE.conflict, m.supersedes_id && m.source_type !== 'conflict' && tx('remplace un souvenir existant', 'replaces an existing memory')].filter(Boolean).join(' · ')}
              {m.source_id && onOpenConversation && (
                <button onClick={() => onOpenConversation(m.source_id)} className="ml-2 underline underline-offset-2">
                  {tx('voir la conversation', 'see the chat')}
                </button>
              )}
            </span>
            <button onClick={() => act(api.deleteMemory(`memories/${m.id}`))} className={btn.ghost}>
              {tx('Non', 'No')}
            </button>
            {edit?.id !== m.id && (
              <button onClick={() => setEdit({ id: m.id, content: m.content })} className={btn.secondary}>
                {tx('Modifier', 'Edit')}
              </button>
            )}
            <button
              onClick={async () => {
                if (edit?.id === m.id && edit.content.trim() !== m.content) {
                  // The corrected sentence is kept, and the suggestion goes.
                  const ok = await act(api.changeMemory('memories', { content: edit.content, kind: m.kind, agent_id: m.agent_id, ...(m.supersedes_id ? { supersedes_id: m.supersedes_id } : {}) }));
                  if (ok) await act(api.deleteMemory(`memories/${m.id}`));
                } else await act(api.changeMemory(`memories/${m.id}/accept`));
                setEdit(null);
              }}
              className={btn.primary}
            >
              <Check className="w-3.5 h-3.5" aria-hidden="true" /> {tx('Retenir', 'Keep')}
            </button>
          </div>
        </div>
      ))}
    </section>
  );
};

export const Goals: React.FC<Common & { goals: Goal[]; projects: Project[] }> = ({ goals, projects, act, agents, agentId }) => {
  const [goal, setGoal] = useState<Partial<Goal> | null>(null);
  const add = () => setGoal({ title: '', description: '', agent_id: agentId });
  return (
    <section className="space-y-2">
      <Head title={tx('Objectifs', 'Goals')} action={tx('Nouvel objectif', 'New goal')} onAdd={add} />
      {goal && (
        <form
          className={form}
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
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
            {!agentId && <AgentSelect agents={agents} value={goal.agent_id} onChange={(agent_id) => setGoal({ ...goal, agent_id })} />}
            <select value={goal.project_id || ''} onChange={(e) => setGoal({ ...goal, project_id: e.target.value || null })} aria-label={tx('Projet', 'Project')} className={field}>
              <option value="">{tx('Aucun projet', 'No project')}</option>
              {projects.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name}
                </option>
              ))}
            </select>
          </div>
          <FormButtons onCancel={() => setGoal(null)} />
        </form>
      )}
      {goals.length === 0 && !goal && (
        <EmptyState title={tx('Aucun objectif', 'No goals')} action={<button onClick={add} className={btn.secondary}>{tx('En ajouter un', 'Add one')}</button>}>
          {tx('Un objectif oriente les réponses, et l’agent signale quand il n’avance plus.', 'A goal guides the answers, and the agent tells you when it stalls.')}
        </EmptyState>
      )}
      <ul>
        {goals.map((g) => (
          <li key={g.id} className={row} data-testid="goal">
            <div className="flex-1 min-w-0">
              <span className={`text-sm ${['completed', 'abandoned'].includes(g.status) ? 'text-[var(--text-secondary)] line-through' : 'text-[var(--text-primary)]'}`}>{g.title}</span>
              <span className="ml-2 text-xs text-[var(--text-secondary)]">{[GOAL[g.status], !agentId && ofAgent(agents, g.agent_id), projects.find((p) => p.id === g.project_id)?.name].filter(Boolean).join(' · ')}</span>
              {g.description && <p className="text-[13px] text-[var(--text-secondary)] mt-0.5 whitespace-pre-wrap">{g.description}</p>}
            </div>
            {['active', 'paused'].includes(g.status) && (
              <>
                <button
                  className={btn.icon}
                  title={g.status === 'active' ? tx('Mettre en pause', 'Pause') : tx('Reprendre', 'Resume')}
                  aria-label={`${g.status === 'active' ? tx('Mettre en pause', 'Pause') : tx('Reprendre', 'Resume')} : ${g.title}`}
                  onClick={() => act(api.changeMemory('goals', { id: g.id, status: g.status === 'active' ? 'paused' : 'active' }))}
                >
                  {g.status === 'active' ? <Pause className="w-4 h-4" aria-hidden="true" /> : <Play className="w-4 h-4" aria-hidden="true" />}
                </button>
                <button className={btn.icon} title={tx('Atteint', 'Reached')} aria-label={`${tx('Atteint', 'Reached')} : ${g.title}`} onClick={() => act(api.changeMemory('goals', { id: g.id, status: 'completed' }))}>
                  <Check className="w-4 h-4" aria-hidden="true" />
                </button>
              </>
            )}
            <button className={btn.icon} title={tx('Modifier', 'Edit')} aria-label={`${tx('Modifier', 'Edit')} : ${g.title}`} onClick={() => setGoal(g)}>
              <Pencil className="w-4 h-4" aria-hidden="true" />
            </button>
            <button
              className={btn.icon}
              title={tx('Supprimer', 'Delete')}
              aria-label={`${tx('Supprimer', 'Delete')} : ${g.title}`}
              onClick={() => window.confirm(tx(`Supprimer « ${g.title} » ? Ses suivis restent.`, `Delete “${g.title}”? Its follow-ups stay.`)) && act(api.deleteMemory(`goals/${g.id}`))}
            >
              <Trash2 className="w-4 h-4" aria-hidden="true" />
            </button>
          </li>
        ))}
      </ul>
    </section>
  );
};

export const FollowUps: React.FC<Common & { items: TrackedItem[]; goals: Goal[] }> = ({ items, goals, act, agents, agentId }) => {
  const [item, setItem] = useState<Partial<TrackedItem> | null>(null);
  const [later, setLater] = useState<string | null>(null);
  const open = items.filter((i) => ['open', 'waiting', 'blocked'].includes(i.status));
  const closed = items.length - open.length;
  const add = () => setItem({ title: '', kind: 'follow_up', action: 'notify', agent_id: agentId });
  return (
    <section className="space-y-2">
      <Head title={tx('Suivis et relances', 'Follow-ups and reminders')} action={tx('Nouveau suivi', 'New follow-up')} onAdd={add} />
      {item && (
        <form
          className={form}
          data-testid="item-form"
          onSubmit={async (e) => {
            e.preventDefault();
            const { id, title, details, goal_id, next_check_at, due_at, action, prompt, status, agent_id } = item;
            if (await act(api.changeMemory('items', { id, title, details, goal_id, next_check_at, due_at, action, prompt, status, agent_id }))) setItem(null);
          }}
        >
          <input autoFocus value={item.title || ''} onChange={(e) => setItem({ ...item, title: e.target.value })} placeholder={tx('Quoi ?', 'What?')} aria-label={tx('Titre', 'Title')} className={field} />
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-2 text-xs text-[var(--text-secondary)]">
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
                {goals.map((g) => (
                  <option key={g.id} value={g.id}>
                    {g.title}
                  </option>
                ))}
              </select>
            </label>
          </div>
          {!agentId && <AgentSelect agents={agents} value={item.agent_id} onChange={(agent_id) => setItem({ ...item, agent_id })} />}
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
      {open.length === 0 && !item && (
        <EmptyState title={tx('Rien à suivre', 'Nothing to follow')} action={<button onClick={add} className={btn.secondary}>{tx('Ajouter une relance', 'Add a reminder')}</button>}>
          {tx('Un engagement, une réponse attendue, une échéance : OpenLab vous le rappelle.', 'A commitment, an awaited answer, a deadline: OpenLab reminds you.')}
        </EmptyState>
      )}
      <ul>
        {open.map((i) => (
          <li key={i.id} className={row} data-testid="tracked-item">
            <div className="flex-1 min-w-0">
              <span className="text-sm text-[var(--text-primary)]">{i.title}</span>
              <span className="ml-2 text-xs text-[var(--text-secondary)]">{[ITEM[i.status], !agentId && ofAgent(agents, i.agent_id)].filter(Boolean).join(' · ')}</span>
              <div className="text-xs text-[var(--text-secondary)]">
                {[
                  i.next_check_at && tx(`relance le ${fmtDate(i.next_check_at)}`, `reminder on ${fmtDate(i.next_check_at)}`),
                  i.due_at && tx(`échéance le ${fmtDate(i.due_at)}`, `due on ${fmtDate(i.due_at)}`),
                  i.goal_title && `${i.goal_title}${i.goal_status === 'paused' ? tx(' (en pause)', ' (paused)') : ''}`,
                  i.action === 'run' && tx('lance une consigne', 'runs an instruction'),
                ]
                  .filter(Boolean)
                  .join(' · ')}
              </div>
              {i.details && <p className="mt-0.5 text-[13px] text-[var(--text-secondary)] whitespace-pre-wrap">{i.details}</p>}
              {later === i.id && (
                <div className="mt-1.5 flex flex-wrap gap-1.5">
                  {(
                    [
                      [1, tx('Demain', 'Tomorrow')],
                      [3, tx('Dans 3 jours', 'In 3 days')],
                      [7, tx('Dans une semaine', 'In a week')],
                    ] as const
                  ).map(([n, label]) => (
                    <button
                      key={n}
                      onClick={async () => {
                        await act(api.changeMemory('items', { id: i.id, next_check_at: inDays(n) }));
                        setLater(null);
                      }}
                      className={btn.secondary}
                    >
                      {label}
                    </button>
                  ))}
                </div>
              )}
            </div>
            <button className={btn.icon} title={tx('Reporter', 'Postpone')} aria-label={`${tx('Reporter', 'Postpone')} : ${i.title}`} aria-expanded={later === i.id} onClick={() => setLater(later === i.id ? null : i.id)}>
              <Clock className="w-4 h-4" aria-hidden="true" />
            </button>
            <button className={btn.icon} title={tx('Fait', 'Done')} aria-label={`${tx('Fait', 'Done')} : ${i.title}`} onClick={() => act(api.changeMemory('items', { id: i.id, status: 'done' }))}>
              <Check className="w-4 h-4" aria-hidden="true" />
            </button>
            <button className={btn.icon} title={tx('Modifier', 'Edit')} aria-label={`${tx('Modifier', 'Edit')} : ${i.title}`} onClick={() => setItem(i)}>
              <Pencil className="w-4 h-4" aria-hidden="true" />
            </button>
            <button className={btn.icon} title={tx('Supprimer', 'Delete')} aria-label={`${tx('Supprimer', 'Delete')} : ${i.title}`} onClick={() => act(api.deleteMemory(`items/${i.id}`))}>
              <Trash2 className="w-4 h-4" aria-hidden="true" />
            </button>
          </li>
        ))}
      </ul>
      {closed > 0 && <p className="text-xs text-[var(--text-secondary)]">{tx(`${closed} suivi(s) terminé(s), dans l’export.`, `${closed} finished follow-up(s), in the export.`)}</p>}
    </section>
  );
};

export const Memories: React.FC<Common & { memories: Memory[]; projects: Project[]; onOpenConversation?: (id: string) => void }> = ({ memories, projects, act, agents, agentId, onOpenConversation }) => {
  const [draft, setDraft] = useState<{ content: string; kind: string; supersedes_id?: string; agent_id?: string } | null>(null);
  const add = () => setDraft({ content: '', kind: 'fact', agent_id: agentId });
  return (
    <section className="space-y-2">
      <Head title={tx('Ce qui est retenu', 'What is remembered')} action={tx('Ajouter', 'Add')} onAdd={add} />
      {draft && (
        <form
          className={form}
          data-testid="memory-form"
          onSubmit={async (e) => {
            e.preventDefault();
            if (await act(api.changeMemory('memories', draft))) setDraft(null);
          }}
        >
          <textarea autoFocus rows={2} value={draft.content} onChange={(e) => setDraft({ ...draft, content: e.target.value })} aria-label={tx('À retenir', 'To remember')} placeholder={tx('Une phrase complète', 'One full sentence')} className={field} />
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
            <select value={draft.kind} onChange={(e) => setDraft({ ...draft, kind: e.target.value })} aria-label={tx('Genre', 'Kind')} className={field}>
              {['fact', 'preference', 'decision', 'constraint', 'relationship', 'lesson'].map((k) => (
                <option key={k} value={k}>
                  {KIND[k]}
                </option>
              ))}
            </select>
            {!agentId && !draft.supersedes_id && <AgentSelect agents={agents} value={draft.agent_id} onChange={(agent_id) => setDraft({ ...draft, agent_id })} />}
          </div>
          <FormButtons onCancel={() => setDraft(null)} />
        </form>
      )}
      {memories.length === 0 && !draft && (
        <EmptyState title={tx('Rien pour l’instant', 'Nothing yet')} action={<button onClick={add} className={btn.secondary}>{tx('Écrire un premier souvenir', 'Write a first memory')}</button>}>
          {tx('Les agents proposent, vous décidez. Rien n’est retenu sans votre accord.', 'The agents suggest, you decide. Nothing is kept without your consent.')}
        </EmptyState>
      )}
      <ul>
        {memories.map((m) => {
          const short = m.content.slice(0, 60);
          const secret = tx('Sensible : jamais envoyé à un modèle en ligne', 'Sensitive: never sent to an online model');
          return (
            <li key={m.id} className={row} data-testid="memory">
              <div className="flex-1 min-w-0">
                <p className="text-sm text-[var(--text-primary)]">{m.content}</p>
                <div className="text-xs text-[var(--text-secondary)]">
                  {[KIND[m.kind], !agentId && ofAgent(agents, m.agent_id), projects.find((p) => p.id === m.project_id)?.name, SOURCE[m.source_type] || m.source_type, fmtDate(m.created_at)].filter(Boolean).join(' · ')}
                  {m.source_id && onOpenConversation && (
                    <button onClick={() => onOpenConversation(m.source_id)} className="ml-2 underline underline-offset-2">
                      {tx('voir la conversation', 'see the chat')}
                    </button>
                  )}
                </div>
              </div>
              <button className={`${btn.icon} ${m.sensitive ? '!text-[var(--warning)]' : ''}`} aria-pressed={m.sensitive} title={secret} aria-label={`${secret} : ${short}`} onClick={() => act(api.changeMemory(`memories/${m.id}/sensitive`, { sensitive: !m.sensitive }))}>
                <Lock className="w-4 h-4" aria-hidden="true" />
              </button>
              <button className={btn.icon} title={tx('Corriger', 'Correct')} aria-label={`${tx('Corriger', 'Correct')} : ${short}`} onClick={() => setDraft({ content: m.content, kind: m.kind, supersedes_id: m.id })}>
                <Pencil className="w-4 h-4" aria-hidden="true" />
              </button>
              <button className={btn.icon} title={tx('Oublier', 'Forget')} aria-label={`${tx('Oublier', 'Forget')} : ${short}`} onClick={() => act(api.deleteMemory(`memories/${m.id}`))}>
                <X className="w-4 h-4" aria-hidden="true" />
              </button>
            </li>
          );
        })}
      </ul>
    </section>
  );
};

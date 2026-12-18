// The catalogue: agents ready to use. A sheet says everything before anything is created, then one click adds it.
import React, { useMemo, useState } from 'react';
import { ArrowLeft, Check, Plus, Search } from 'lucide-react';
import type { Agent, AIModel } from '../../types';
import { api } from '../../services/api';
import { tx } from '../../i18n';
import { formatMoney } from '../../lib/format';
import { useAppStore } from '../../store/appStore';
import { btn, field } from '../ui';
import { asTemplate, catalog, GUARDS, instructionsOf, monthlyCost, type CatalogEntry } from './catalog';
import { AgentAvatar, useToolGroups } from './shared';

/** Creates the agent of an entry. @returns its conversation */
export async function addFromCatalog(
  e: CatalogEntry,
  over: Partial<Pick<Agent, 'name' | 'personality' | 'proactivity'>> & { task?: boolean; model?: string } = {}
): Promise<{ agent: Agent; conversationId: string }> {
  const t = asTemplate(e);
  let task;
  if (t.task.on && over.task !== false) {
    const timezone = Intl.DateTimeFormat().resolvedOptions().timeZone;
    const p = await api.previewSchedule(t.task.schedule, timezone);
    if (p.ok) task = { name: t.task.name, prompt: t.task.prompt, cron_expr: p.cron, timezone };
  }
  const made = await api.saveAgent({
    name: over.name?.trim() || t.name,
    avatar: t.avatar,
    mission: t.mission,
    personality: over.personality ?? t.personality,
    model: over.model || '',
    tools: t.tools,
    template: t.id,
    proactivity: { ...t.proactivity, ...over.proactivity } as Agent['proactivity'],
    ...(task ? { task } : {}),
  } as any);
  return { agent: made.agent, conversationId: made.agent.conversation_id };
}

const face = (e: CatalogEntry) => ({ name: e.name, avatar: e.avatar, status: 'active' as const });

const Sheet: React.FC<{
  e: CatalogEntry;
  models: AIModel[];
  mine?: Agent;
  onBack: () => void;
  onAdded: (conversationId: string, first: string) => void;
  onOpen: (conversationId: string) => void;
}> = ({ e, models, mine, onBack, onAdded, onOpen }) => {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [task, setTask] = useState(true);
  const display = useAppStore((s) => s.usageDisplay);
  const byDefault = useAppStore((s) => s.modelDefaults.any);
  const groups = useToolGroups();
  const model = models.find((m) => m.fullId === byDefault);
  const cost = monthlyCost(e, model);
  const nevers = e.guards.map((g) =>
    GUARDS()
      [g].never.replace(/\.$/, '')
      .replace(/^./, (c) => c.toLowerCase())
  );
  const tools = e.tools.map((t) => groups?.find((g) => g.id === t)?.label || t);
  const rows: [string, React.ReactNode][] = [
    [tx('Ce qu’il fait', 'What it does'), e.what],
    [tx('Ce qu’il lui faut', 'What it needs'), e.asks],
    [tx('Ce qu’il ne fait pas encore', 'What it cannot do yet'), e.limit],
    [
      tx('Jamais sans votre accord', 'Never without your consent'),
      [
        tx('Envoyer, publier, acheter, réserver ou supprimer.', 'Send, publish, buy, book or delete.'),
        nevers.length && `${tx('Et jamais, même si vous le demandez :', 'And never, even if you ask:')} ${nevers.join(' ; ')}.`,
      ]
        .filter(Boolean)
        .join(' '),
    ],
    [
      tx('Ses outils', 'Its tools'),
      `${tools.length ? `${tools.join(', ')}.` : tx('Aucun : il travaille avec ce que vous lui donnez.', 'None: it works with what you give it.')} ${e.id === 'assistant' ? tx('Il couvre tous les domaines.', 'It covers every domain.') : tx('Rien d’autre : ses outils s’arrêtent à son domaine.', 'Nothing else: its tools stop at its domain.')}`,
    ],
    [
      tx('Initiative', 'Initiative'),
      e.level === 'off'
        ? tx('Aucune. Il répond quand vous lui parlez.', 'None. It answers when you talk to it.')
        : tx(
            `${e.level === 'discreet' ? 'Discrète, deux messages par jour au plus' : 'Équilibrée, cinq messages par jour au plus'}. Silence de 21 h 30 à 8 h. Réglable.`,
            `${e.level === 'discreet' ? 'Discreet, two messages a day at most' : 'Balanced, five messages a day at most'}. Silent from 9:30pm to 8am. Can be changed.`
          ),
    ],
    [
      tx('Coût', 'Cost'),
      !model
        ? tx('Gratuit avec un modèle local.', 'Free with a local model.')
        : model.isLocal
          ? tx(`Gratuit avec votre modèle actuel (${model.name}, sur cet ordinateur).`, `Free with your current model (${model.name}, on this computer).`)
          : cost === null
            ? tx(`Prix de ${model.name} inconnu. Gratuit avec un modèle local.`, `Price of ${model.name} unknown. Free with a local model.`)
            : tx(
                `Environ ${formatMoney(cost, display)} par mois avec ${model.name}, pour un usage ordinaire (${e.use[2]} fois). Gratuit avec un modèle local.`,
                `About ${formatMoney(cost, display)} a month with ${model.name}, for an ordinary use (${e.use[2]} times). Free with a local model.`
              ),
    ],
  ];
  return (
    <article className="space-y-5 max-w-3xl" data-testid="catalog-sheet">
      <button onClick={onBack} className={`${btn.ghost} -ml-2`}>
        <ArrowLeft className="w-4 h-4" aria-hidden="true" /> {tx('Tout le catalogue', 'The whole catalogue')}
      </button>
      <header className="flex items-center gap-3">
        <AgentAvatar agent={face(e)} size={44} dot={false} />
        <h2 className="flex-1 text-lg font-semibold text-[var(--text-primary)]">{e.name}</h2>
      </header>
      <section aria-labelledby="catalog-can">
        <h3 id="catalog-can" className="text-sm font-medium text-[var(--text-primary)]">
          {tx('Ce qu’il sait faire', 'What it knows how to do')}
        </h3>
        <ul className="mt-2 space-y-2" data-testid="catalog-capabilities">
          {e.capabilities.map((c) => (
            <li key={c.id} className="text-sm text-[var(--text-primary)]">
              <span className="font-medium">{c.name}.</span> {c.what}
              <span className="block text-xs text-[var(--text-secondary)]">
                {tx('Par exemple :', 'For example:')} {c.first.startsWith('«') ? c.first : `« ${c.first} »`}
              </span>
            </li>
          ))}
        </ul>
      </section>
      <dl className="space-y-3">
        {rows
          .filter(([, v]) => v)
          .map(([k, v]) => (
            <div key={k} className="sm:grid sm:grid-cols-[13rem_1fr] gap-3">
              <dt className="text-[13px] text-[var(--text-secondary)]">{k}</dt>
              <dd className="text-sm text-[var(--text-primary)]">{v}</dd>
            </div>
          ))}
      </dl>
      <details>
        <summary className="min-h-6 text-[13px] font-medium text-[var(--text-primary)] cursor-pointer">
          {tx('Lire ses consignes', 'Read its instructions')}
        </summary>
        <pre
          tabIndex={0}
          aria-label={tx('Consignes', 'Instructions')}
          className="mt-2 p-3 max-h-64 overflow-auto rounded-[var(--radius-panel)] border border-[var(--border-subtle)] text-xs whitespace-pre-wrap break-words font-sans text-[var(--text-primary)]"
        >
          {[instructionsOf(e), e.personality].join('\n\n')}
        </pre>
      </details>
      {e.task && (
        <label className="flex items-start gap-2 min-h-6 text-[13px] text-[var(--text-primary)] cursor-pointer">
          <input type="checkbox" checked={task} onChange={(x) => setTask(x.target.checked)} className="mt-0.5 accent-[var(--accent)]" />
          <span>
            {tx('Ajouter sa tâche régulière :', 'Add its regular task:')} {e.task.name}, {e.task.schedule}
          </span>
        </label>
      )}
      {error && (
        <p role="alert" className="text-[13px] text-[var(--danger)]">
          {error}
        </p>
      )}
      <div className="flex flex-wrap items-center gap-2">
        <button
          data-testid="catalog-add"
          disabled={busy}
          onClick={async () => {
            setBusy(true);
            setError('');
            try {
              onAdded((await addFromCatalog(e, { task })).conversationId, e.first);
            } catch (err: any) {
              setError(err.message || String(err));
              setBusy(false);
            }
          }}
          className={mine ? btn.secondary : btn.primary}
        >
          <Plus className="w-4 h-4" aria-hidden="true" /> {mine ? tx('En ajouter un autre', 'Add another one') : tx('Ajouter cet agent', 'Add this agent')}
        </button>
        {mine && (
          <button onClick={() => onOpen(mine.conversation_id)} className={btn.primary}>
            {tx('Lui parler', 'Talk to it')}
          </button>
        )}
      </div>
      <p className="text-xs text-[var(--text-secondary)]">
        {tx(
          'Nom, mission, modèle et initiative se changent ensuite dans ses réglages. Il se retire avec « Archiver ».',
          'Its name, mission, model and initiative can be changed later in its settings. “Archive” takes it away.'
        )}
      </p>
    </article>
  );
};

export const Catalog: React.FC<{
  agents: Agent[];
  models: AIModel[];
  onAdded: (conversationId: string, first: string) => void;
  onOpen: (conversationId: string) => void;
}> = ({ agents, models, onAdded, onOpen }) => {
  const [open, setOpen] = useState<string | null>(null);
  const [query, setQuery] = useState('');
  const all = useMemo(() => catalog(), []);
  const mine = (e: CatalogEntry) => agents.find((a) => a.status !== 'archived' && a.template === asTemplate(e).id);
  const chosen = all.find((e) => e.id === open);
  if (chosen) return <Sheet key={chosen.id} e={chosen} models={models} mine={mine(chosen)} onBack={() => setOpen(null)} onAdded={onAdded} onOpen={onOpen} />;
  const q = query.trim().toLowerCase();
  const shown = all.filter((e) => !q || [e.name, e.what, ...e.capabilities.flatMap((c) => [c.name, c.what])].join(' ').toLowerCase().includes(q));
  return (
    <div className="space-y-6" data-testid="catalog">
      <div className="relative max-w-md">
        <Search className="w-3.5 h-3.5 absolute left-3 top-1/2 -translate-y-1/2 text-[var(--text-muted)]" aria-hidden="true" />
        <input
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder={tx('De quoi avez-vous besoin ?', 'What do you need?')}
          aria-label={tx('Chercher dans le catalogue', 'Search the catalogue')}
          className={`${field} !pl-8`}
        />
      </div>
      {shown.length === 0 && (
        <p className="text-[13px] text-[var(--text-secondary)]">
          {tx('Rien ne correspond. Un nouvel agent peut se créer à partir d’une page blanche.', 'Nothing matches. A new agent can be made from a blank page.')}
        </p>
      )}
      <ul>
        {shown.map((e) => (
          <li key={e.id} className="border-b border-[var(--border-subtle)] last:border-0">
            <button
              onClick={() => setOpen(e.id)}
              data-testid="catalog-entry"
              data-entry={e.id}
              className="w-full flex items-center gap-3 px-2 py-2.5 text-left rounded-[var(--radius-control)] hover:bg-[var(--bg-surface)]"
            >
              <AgentAvatar agent={face(e)} size={32} dot={false} />
              <span className="flex-1 min-w-0">
                <span className="block text-sm font-medium text-[var(--text-primary)]">{e.name}</span>
                <span className="block text-xs text-[var(--text-secondary)]">{e.what}</span>
              </span>
              {mine(e) && (
                <span className="shrink-0 inline-flex items-center gap-1 text-xs text-[var(--text-secondary)]">
                  <Check className="w-3.5 h-3.5 text-[var(--success)]" aria-hidden="true" /> {tx('Ajouté', 'Added')}
                </span>
              )}
            </button>
          </li>
        ))}
      </ul>
    </div>
  );
};

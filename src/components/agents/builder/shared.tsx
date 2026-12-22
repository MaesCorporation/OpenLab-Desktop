// One agent, seen at four levels: what the builder holds, and what it says about it in plain words.
import React from 'react';
import { BellRing, CircleHelp, Eye, Globe, ShieldCheck, Zap, type LucideIcon } from 'lucide-react';
import type { AgentBlock, AgentDetail, BlockKind } from '../../../types';
import { tx } from '../../../i18n';
import { panel } from '../../ui';
import { emptyDraft, type AgentDraft } from '../AgentFields';
import type { SourceDraft, TaskDraft, Template } from '../templates';

export interface Spec extends AgentDraft {
  goal: string;
  task: TaskDraft & { id?: string };
  sources: SourceDraft[];
  /** One memory for each line, given when it is created. */
  memories: string;
}
export type Level = 'simple' | 'settings' | 'blocks' | 'advanced';
export interface TabProps {
  spec: Spec;
  set: (patch: Partial<Spec>) => void;
}

export const noTask = (): TaskDraft => ({ on: false, name: '', prompt: '', schedule: tx('tous les jours à 8h', 'every day at 8am') });
export const emptySpec = (): Spec => ({ ...emptyDraft(), goal: '', task: noTask(), sources: [], memories: '' });

export const fromTemplate = (t: Template): Partial<Spec> => ({
  name: t.name,
  avatar: t.avatar,
  mission: t.mission,
  personality: t.personality,
  goal: t.goal,
  task: t.task,
  sources: t.sources,
  tools: t.tools,
  proactivity: { ...emptyDraft().proactivity, ...t.proactivity },
  template: t.id === 'blank' ? '' : t.id,
});

/** An agent that exists: its settings, and its first task. */
export function fromAgent(d: AgentDetail): Spec {
  const known = Object.keys(emptyDraft()) as (keyof AgentDraft)[];
  const t = d.tasks[0];
  return {
    ...emptySpec(),
    ...(Object.fromEntries(known.map((k) => [k, d.agent[k]])) as unknown as AgentDraft),
    task: t ? { id: t.id, on: Boolean(t.enabled), name: t.name, prompt: t.prompt, schedule: t.cron_expr } : noTask(),
  };
}

export const KIND_ICON: Record<BlockKind, LucideIcon> = { read: Eye, search: Globe, decide: CircleHelp, ask: ShieldCheck, act: Zap, tell: BellRing };
export const KINDS: BlockKind[] = ['read', 'search', 'decide', 'ask', 'act', 'tell'];
export const kindLabel = (k: BlockKind) =>
  ({
    read: tx('Lire', 'Read'),
    search: tx('Chercher', 'Search'),
    decide: tx('Décider', 'Decide'),
    ask: tx('Demander accord', 'Ask for consent'),
    act: tx('Agir', 'Act'),
    tell: tx('Prévenir', 'Tell'),
  })[k];
export const kindHelp = (k: BlockKind) =>
  ({
    read: tx('Ouvre vos fichiers ou une page, sans rien changer.', 'Opens your files or a page, without changing anything.'),
    search: tx('Cherche sur le web.', 'Searches the web.'),
    decide: tx('Répond par oui ou non. Non : le travail s’arrête là.', 'Answers yes or no. No: the work stops there.'),
    ask: tx('S’arrête et attend votre réponse.', 'Stops and waits for your answer.'),
    act: tx('Se sert de tous ses outils. Envoyer ou supprimer vous est demandé.', 'Uses all its tools. Sending or deleting is asked of you.'),
    tell: tx('Vous écrit le résultat.', 'Writes you the result.'),
  })[k];
export const kindExample = (k: BlockKind) =>
  ({
    read: tx('Lire les nouveaux documents du dossier', 'Read the new documents of the folder'),
    search: tx('Chercher les prix du jour', 'Search for today’s prices'),
    decide: tx('Le prix a-t-il baissé depuis la dernière fois ?', 'Has the price gone down since last time?'),
    ask: tx('Voulez-vous que j’envoie ce message ?', 'Do you want me to send this message?'),
    act: tx('Enregistrer le résumé dans le dossier', 'Save the summary in the folder'),
    tell: tx('Me dire le nouveau prix, avec l’adresse', 'Tell me the new price, with the address'),
  })[k];

export const newBlock = (kind: BlockKind): AgentBlock => ({
  id: Math.random().toString(36).slice(2, 10),
  kind,
  text: '',
  model: '',
  temperature: null,
  helper: '',
  together: false,
});

const has = (s: Spec, id: string) => s.tools === null || s.tools.some((t) => t === id || (id.endsWith('_') && t.startsWith(id)));

/** Worked out from its settings, never written by a model. */
export function abilities(s: Spec): { can: string[]; cannot: [string, string][] } {
  const read = s.execution_mode === 'Plan';
  const can = [
    has(s, 'connector_web_search') && tx('Chercher sur le web', 'Search the web'),
    has(s, 'connector_http_fetch') && tx('Lire des pages web', 'Read web pages'),
    has(s, 'connector_fs_') && tx('Lire vos fichiers, dans les dossiers autorisés', 'Read your files, in the allowed folders'),
    has(s, 'sandbox_') && tx('Calculer et créer des fichiers dans une boîte fermée', 'Compute and make files in a closed box'),
    has(s, 'browser_') && tx('Naviguer dans le navigateur d’OpenLab', 'Browse in OpenLab’s browser'),
    (s.tools === null || s.tools.some((t) => t.startsWith('mcp__'))) && tx('Se servir de vos serveurs MCP', 'Use your MCP servers'),
    s.task.on && tx('Travailler seul à l’heure prévue', 'Work by itself at the set time'),
    s.sources.length > 0 && tx('Surveiller vos sources', 'Watch your sources'),
    tx('Retenir ce qui compte pour vous', 'Remember what matters to you'),
    tx('Vous prévenir', 'Tell you'),
  ].filter(Boolean) as string[];
  const cannot: [string, string][] = [
    read
      ? [tx('Envoyer, modifier ou supprimer', 'Send, change or delete'), tx('Il lit seulement.', 'It only reads.')]
      : [
          tx('Envoyer, publier ou supprimer sans votre accord', 'Send, publish or delete without your consent'),
          tx('Chaque action vous est demandée.', 'Each action is asked of you.'),
        ],
    [tx('Payer', 'Pay'), tx('OpenLab ne paie jamais à votre place.', 'OpenLab never pays for you.')],
  ];
  if (!has(s, 'connector_fs_')) cannot.push([tx('Lire vos fichiers', 'Read your files'), tx('Aucun dossier ne lui est donné.', 'No folder is given to it.')]);
  if (s.locality === 'local')
    cannot.push([
      tx('Envoyer votre demande à un modèle en ligne', 'Send your request to an online model'),
      tx('Son modèle reste sur cet ordinateur.', 'Its model stays on this computer.'),
    ]);
  return { can, cannot };
}

export const Card: React.FC<{
  icon: LucideIcon;
  title: string;
  help: string;
  action?: React.ReactNode;
  foot?: React.ReactNode;
  testId?: string;
  className?: string;
  children: React.ReactNode;
}> = ({ icon: Icon, title, help, action, foot, testId, className = '', children }) => (
  <section className={`${panel} flex flex-col min-w-0 ${className}`} data-testid={testId}>
    <header className="flex flex-wrap items-start gap-3 px-4 pt-3.5 pb-3">
      <span className="w-8 h-8 shrink-0 rounded-[var(--radius-control)] bg-[var(--bg-surface)] flex items-center justify-center text-[var(--text-primary)]">
        <Icon className="w-4 h-4" aria-hidden="true" />
      </span>
      <div className="flex-1 min-w-40">
        <h2 className="text-sm font-semibold text-[var(--text-primary)]">{title}</h2>
        <p className="text-xs text-[var(--text-secondary)]">{help}</p>
      </div>
      {action}
    </header>
    <div className="flex-1 min-h-0 border-t border-[var(--border-subtle)]">{children}</div>
    {foot && (
      <footer className="flex flex-wrap items-center gap-2 px-4 py-2.5 border-t border-[var(--border-subtle)] text-xs text-[var(--text-secondary)]">
        {foot}
      </footer>
    )}
  </section>
);

export const Switch: React.FC<{ on: boolean; onChange: (on: boolean) => void; label: string; testId?: string }> = ({ on, onChange, label, testId }) => (
  <button
    type="button"
    role="switch"
    aria-checked={on}
    aria-label={label}
    data-testid={testId}
    onClick={() => onChange(!on)}
    className={`relative w-9 h-6 shrink-0 rounded-full border ${on ? 'bg-[var(--accent)] border-[var(--accent)]' : 'bg-[var(--bg-surface)] border-[var(--border-strong)]'}`}
  >
    <span
      className={`absolute top-1/2 -translate-y-1/2 w-4 h-4 rounded-full ${on ? 'right-0.5 bg-[var(--accent-fg)]' : 'left-0.5 bg-[var(--text-secondary)]'}`}
    />
  </button>
);

export function download(name: string, content: string) {
  const url = URL.createObjectURL(new Blob([content], { type: 'application/json' }));
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

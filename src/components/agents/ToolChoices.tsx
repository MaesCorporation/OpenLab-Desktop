// What an agent may use, one tool at a time and in three words: forbidden, ask me, always. The level of freedom gives the
// usual answer; a choice made here is for this agent only and is taken back in one click.
import React, { useState } from 'react';
import { Code2, FolderOpen, Globe, Plug, Search } from 'lucide-react';
import type { FreedomLevel } from '../../types';
import { tx } from '../../i18n';
import { presetOf, READERS, readsOnly, toolWord, withTool, type Holder, type ToolWord } from '../../lib/toolWords';
import type { AgentDraft } from './AgentFields';
import { Block, BlockList } from './builder/blocks';
import { RuleReach } from './Freedom';
import { useToolGroups, type ToolGroup } from './shared';

interface Props {
  draft: Holder;
  set: (patch: Partial<AgentDraft>) => void;
}

/** What each group of tools is for. The last one takes those that are not named. */
export const TOOL_KINDS = () => [
  {
    id: 'tools-read',
    icon: Search,
    title: tx('Lire et chercher', 'Read and search'),
    help: tx('Chercher sur le web, lire une base.', 'Search the web, read a database.'),
    ids: READERS,
  },
  {
    id: 'tools-web',
    icon: Globe,
    title: tx('Agir sur le web', 'Act on the web'),
    help: tx('Ouvrir des sites, remplir, envoyer.', 'Open sites, fill in, send.'),
    ids: ['connector_http_fetch', 'browser_'],
  },
  {
    id: 'tools-files',
    icon: FolderOpen,
    title: tx('Fichiers', 'Files'),
    help: tx('Vos dossiers autorisés seulement.', 'Your allowed folders only.'),
    ids: ['connector_fs_'],
  },
  {
    id: 'tools-code',
    icon: Code2,
    title: tx('Code et commandes', 'Code and commands'),
    help: tx('Calculer, fabriquer des fichiers, lancer un programme.', 'Compute, make files, run a program.'),
    ids: ['sandbox_', 'connector_shell_exec', 'skill_exec_'],
  },
  {
    id: 'tools-links',
    icon: Plug,
    title: tx('Messageries et connecteurs', 'Channels and connectors'),
    help: tx('Vos messageries et vos serveurs MCP : des services reliés à OpenLab.', 'Your channels and your MCP servers: services linked to OpenLab.'),
    ids: null,
  },
];
export type ToolKind = ReturnType<typeof TOOL_KINDS>[number];

export const PRESETS = () => [
  {
    id: 'read' as const,
    title: tx('Lecture seule', 'Read only'),
    help: tx('Il lit et cherche. Il ne change et n’envoie rien.', 'It reads and searches. It changes and sends nothing.'),
  },
  {
    id: 'ask' as const,
    title: tx('Équilibré', 'Balanced'),
    help: tx('Il lit librement, et vous demande avant d’agir.', 'It reads freely, and asks you before acting.'),
  },
  {
    id: 'free' as const,
    title: tx('Confiance', 'Trust'),
    help: tx(
      'Il agit seul, dans les limites de la section Liberté. Le paiement suit toujours son plafond.',
      'It acts alone, within the limits of the Freedom section. A payment always follows its cap.'
    ),
  },
];
/** The last choices made by hand for each agent: a preset never loses them. */
const kept = new Map<string, Pick<Holder, 'perms' | 'freedom' | 'execution_mode' | 'tools'>>();

export const ToolPresets: React.FC<Props & { agentId: string }> = ({ draft, set, agentId }) => {
  const now = presetOf(draft);
  const mine = kept.get(agentId);
  const name = React.useId();
  const take = (level: FreedomLevel) => {
    if (now === 'custom') kept.set(agentId, { perms: draft.perms, freedom: draft.freedom, execution_mode: draft.execution_mode, tools: draft.tools });
    set({ perms: {}, freedom: { ...draft.freedom, level }, execution_mode: level === 'read' ? 'Plan' : 'Auto' });
  };
  return (
    <fieldset data-testid="tool-presets">
      <legend className="mb-1.5 text-[13px] font-medium text-[var(--text-primary)]">{tx('Réglage rapide', 'Quick setting')}</legend>
      <div className="segments">
        {PRESETS().map((p) => (
          <label key={p.id} data-on={now === p.id} data-preset={p.id}>
            <input type="radio" name={name} checked={now === p.id} onChange={() => take(p.id)} className="sr-only" />
            {p.title}
          </label>
        ))}
        <label data-on={now === 'custom'} data-preset="custom" aria-disabled={now !== 'custom' && !mine}>
          <input
            type="radio"
            name={name}
            checked={now === 'custom'}
            disabled={now !== 'custom' && !mine}
            onChange={() => mine && set({ perms: mine.perms, freedom: { ...draft.freedom, level: mine.freedom.level }, execution_mode: mine.execution_mode })}
            className="sr-only"
          />
          {tx('Personnalisé', 'Custom')}
        </label>
      </div>
      <p className="mt-1.5 text-xs text-[var(--text-secondary)]">
        {now === 'custom'
          ? tx('Vos choix, outil par outil. Un réglage rapide ne les efface pas : « Personnalisé » les remet.', 'Your choices, tool by tool. A quick setting does not erase them: “Custom” puts them back.')
          : PRESETS().find((p) => p.id === now)!.help}
      </p>
    </fieldset>
  );
};

/** What it does alone, what it will ask, what is forbidden: read in one look. */
export const ToolSummary: React.FC<{ draft: Holder; groups: ToolGroup[] }> = ({ draft, groups }) => {
  const of = (w: ToolWord) => groups.filter((g) => toolWord(draft, g.id) === w).map((g) => g.short || g.label);
  const read = draft.freedom.level === 'read';
  const lines: [string, string, string[]][] = [
    ['always', tx('Il fait seul', 'It does alone'), of('always')],
    ['ask', read ? tx('Il lit seulement', 'It only reads') : tx('Il vous demande', 'It asks you'), of('ask')],
    ['no', tx('Interdit', 'Forbidden'), of('no')],
  ];
  return (
    <dl className="grid gap-x-6 gap-y-3 sm:grid-cols-3" data-testid="tool-summary">
      {lines.map(([id, title, list]) => (
        <div key={id} data-word={id} className="min-w-0">
          <dt className="flex items-center gap-1.5 text-xs font-medium text-[var(--text-primary)]">
            <span
              className={`w-2 h-2 rounded-full ${id === 'always' ? 'bg-[var(--success)]' : id === 'ask' ? 'bg-[var(--warning)]' : 'bg-[var(--danger)]'}`}
              aria-hidden="true"
            />
            {title}
          </dt>
          <dd className="mt-0.5 text-xs text-[var(--text-secondary)]">{list.join(', ') || tx('rien', 'nothing')}</dd>
        </div>
      ))}
    </dl>
  );
};

/** One tool: its name, what it does, and three words. */
export const ToolChoice: React.FC<Props & { group: ToolGroup; known: string[]; label?: string; help?: string }> = ({ draft, set, group: g, known, label = g.label, help = g.help }) => {
  const name = React.useId();
  const word = toolWord(draft, g.id);
  const rule = draft.perms[g.id];
  const reading = readsOnly(draft, g.id);
  const words: [ToolWord, string][] = [
    ['no', tx('Interdit', 'Forbidden')],
    ['ask', reading ? tx('Lire seulement', 'Read only') : tx('Demander', 'Ask')],
    ['always', tx('Toujours', 'Always')],
  ];
  return (
    <li className="py-3 space-y-2" data-tool={g.id} data-word={word} data-setting={`tool:${g.id}`}>
      <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
        <span className="flex-1 min-w-52">
          <span className="block text-[13px] text-[var(--text-primary)]">{label}</span>
          <span className="block text-xs text-[var(--text-secondary)]">{help}</span>
        </span>
        <fieldset className="segments">
          <legend className="sr-only">{`${tx('Permission', 'Permission')} : ${label}`}</legend>
          {words.map(([w, text]) => {
            const off = w === 'always' && draft.freedom.level === 'read' && !READERS.includes(g.id);
            return (
              <label
                key={w}
                data-on={word === w}
                data-choice={w}
                aria-disabled={off}
                title={off ? tx('Son niveau de liberté est « Lire seulement ».', 'Its level of freedom is “Read only”.') : w === 'always' ? tx('Toujours, pour cet agent seulement', 'Always, for this agent only') : undefined}
              >
                <input type="radio" name={name} value={w} checked={word === w} disabled={off} onChange={() => set(withTool(draft, g.id, w, known))} className="sr-only" />
                {text}
              </label>
            );
          })}
        </fieldset>
      </div>
      {typeof rule === 'object' && word === 'always' && (
        <RuleReach
          value={rule}
          onChange={(r) => {
            const { [g.id]: _, ...rest } = draft.perms;
            set({ perms: r ? { ...rest, [g.id]: r } : rest });
          }}
          label={label}
          files={g.id === 'connector_fs_'}
        />
      )}
    </li>
  );
};

/** The groups of tools that OpenLab has now, sorted by what they are for. */
export function useToolKinds() {
  const groups = useToolGroups() || [];
  const named = TOOL_KINDS().flatMap((k) => k.ids || []);
  return {
    groups,
    kinds: TOOL_KINDS().map((k) => ({ ...k, list: groups.filter((g) => (k.ids ? k.ids.includes(g.id) : !named.includes(g.id))) })),
  };
}
/** What the tools of a kind may do, in a few words, for its closed block. */
export function kindValue(draft: Holder, list: ToolGroup[]) {
  const n = (w: ToolWord) => list.filter((g) => toolWord(draft, g.id) === w).length;
  const read = draft.freedom.level === 'read';
  return (
    [
      n('always') && tx(`${n('always')} toujours`, `${n('always')} always`),
      n('ask') && (read ? tx(`${n('ask')} en lecture`, `${n('ask')} reading`) : tx(`${n('ask')} à demander`, `${n('ask')} to ask`)),
      n('no') && tx(`${n('no')} interdit${n('no') > 1 ? 's' : ''}`, `${n('no')} forbidden`),
    ]
      .filter(Boolean)
      .join(' · ') || tx('aucun', 'none')
  );
}

/** The same tools in one piece, for a place that is a block itself: one group open at a time. */
export const ToolControls: React.FC<Props & { agentId: string }> = ({ draft, set, agentId }) => {
  const { groups, kinds } = useToolKinds();
  const [open, setOpen] = useState('tools-read');
  const known = groups.map((g) => g.id);
  return (
    <div className="space-y-4" data-testid="tool-controls">
      <ToolSummary draft={draft} groups={groups} />
      <ToolPresets draft={draft} set={set} agentId={agentId} />
      <BlockList open={open} onOpen={setOpen}>
        {kinds
          .filter((k) => k.list.length)
          .map((k) => (
            <Block key={k.id} id={k.id} icon={k.icon} title={k.title} value={kindValue(draft, k.list)}>
              <ul className="-my-3 divide-y divide-[var(--border-subtle)]" aria-label={k.title}>
                {k.list.map((g) => (
                  <ToolChoice key={g.id} group={g} draft={draft} set={set} known={known} />
                ))}
              </ul>
            </Block>
          ))}
      </BlockList>
      <label className="flex items-start gap-2.5 text-[13px] text-[var(--text-primary)] cursor-pointer">
        <input type="checkbox" checked={draft.tools === null} onChange={(e) => set({ tools: e.target.checked ? null : known })} className="mt-1 accent-[var(--accent)]" />
        <span>
          {tx('Tous les outils, y compris ceux que vous ajouterez', 'All the tools, also those you add later')}
          <span className="block text-xs text-[var(--text-secondary)]">{tx('À réserver à un agent de confiance.', 'For an agent you trust.')}</span>
        </span>
      </label>
    </div>
  );
};

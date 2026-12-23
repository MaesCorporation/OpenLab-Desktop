// The path of the agent on the left, what is chosen on the right: the agent itself, its trigger, or a block. Nothing to code.
import React, { useRef, useState } from 'react';
import {
  ArrowDown,
  ArrowRight,
  ArrowUp,
  Bot,
  BellRing,
  Brain,
  CalendarClock,
  Check as Tick,
  ChevronDown,
  Cpu,
  CheckCircle2,
  Loader2,
  MessageSquare,
  Play,
  Plus,
  Puzzle,
  Radar,
  ShieldCheck,
  Target,
  Trash2,
  Users,
  Wallet,
  Wrench,
  X,
  XCircle,
  type LucideIcon,
} from 'lucide-react';
import type { Agent, AgentBlock, AgentTrial, AIModel, BlockKind, Project, Skill } from '../../../types';
import { tx } from '../../../i18n';
import { useAppStore } from '../../../store/appStore';
import { ModelPicker } from '../../ModelPicker';
import { money } from '../../studies/shared';
import { btn, field, panel } from '../../ui';
import {
  BudgetField,
  Check,
  FolderFields,
  FreedomFields,
  InitiativeChoice,
  Label,
  LEVEL_NAMES,
  MemoryField,
  MissionFields,
  ModelFields,
  PersonalityField,
  ProactivityFields,
  ProjectFields,
  SearchesField,
  SkillFields,
  SourceFields,
  SpareFields,
} from '../AgentFields';
import { levelText } from '../Freedom';
import { ToolControls } from '../ToolChoices';
import { useToolGroups } from '../shared';
import { Summary } from './advanced/AdvancedPage';
import { IfNo } from './advanced/Helpers';
import { Group, note } from './advanced/ui';
import { BlockList } from './blocks';
import { useSkillGate } from './SkillGate';
import { abilities, hasTool, KIND_ICON, kindExample, kindHelp, kindLabel, KINDS, newBlock, type Place, type Spec, type TabProps } from './shared';
import { Trial } from './SimpleTab';

const triggerText = (spec: Spec) =>
  [
    spec.task.on && spec.task.schedule,
    spec.sources.length > 0 && tx('quand une source change', 'when a source changes'),
    tx('quand vous lui écrivez', 'when you write to it'),
  ]
    .filter(Boolean)
    .join(tx(', ou ', ', or '))
    .replace(/^./, (c) => c.toUpperCase());

const reads = (b?: AgentBlock) => b?.kind === 'read' || b?.kind === 'search';

/** A path that still holds after a change of order: no return to a block that now comes later, nothing together with nothing. */
export const tidy = (flow: AgentBlock[]) =>
  flow.map((b, i) => ({
    ...b,
    together: b.together && reads(b) && reads(flow[i - 1]),
    ...(b.back && !flow.slice(0, i).some((x) => x.id === b.back) ? { back: '', times: 0 } : {}),
  }));

/** The tools a block that reads can need. */
const READS = ['connector_fs_', 'connector_http_fetch'];

const MANY = 4;
const SEEN = 'openlab.medium-preview';
const Abilities: React.FC<{ spec: Spec }> = ({ spec }) => {
  const [all, setAll] = useState(false);
  const [open, setOpen] = useState(() => localStorage.getItem(SEEN) !== 'closed');
  const { can, cannot } = abilities(spec);
  const more = Math.max(can.length, cannot.length) > MANY;
  const cut = <T,>(l: T[]) => (all ? l : l.slice(0, MANY));
  return (
    <section className={panel} data-testid="medium-preview">
      <button
        type="button"
        aria-expanded={open}
        onClick={() => {
          localStorage.setItem(SEEN, open ? 'closed' : 'open');
          setOpen(!open);
        }}
        className="w-full flex flex-wrap items-center gap-x-4 gap-y-1 px-4 py-3 text-left"
      >
        <span className="flex-1 min-w-48 text-[13px] font-semibold text-[var(--text-primary)]">{tx('Ce qu’il pourra faire, et ne pourra pas', 'What it will be able to do, and will not')}</span>
        {!open && <span className={note}>{tx(`${can.length} choses permises · ${cannot.length} interdites`, `${can.length} things allowed · ${cannot.length} forbidden`)}</span>}
        <ChevronDown className={`w-4 h-4 shrink-0 text-[var(--text-secondary)] ${open ? 'rotate-180' : ''}`} aria-hidden="true" />
      </button>
      {open && (
      <div className="px-4 pb-3.5">
      <div className="grid sm:grid-cols-2 gap-x-8 gap-y-4">
        <div>
          <h2 className="text-[13px] font-semibold text-[var(--text-primary)]">{tx('Pourra', 'Will be able to')}</h2>
          <ul className="mt-1.5 space-y-1.5">
            {cut(can).map((c) => (
              <li key={c} className="flex items-start gap-2 text-[13px] text-[var(--text-primary)]">
                <CheckCircle2 className="w-4 h-4 mt-0.5 shrink-0 text-[var(--success)]" aria-hidden="true" /> {c}
              </li>
            ))}
          </ul>
        </div>
        <div>
          <h2 className="text-[13px] font-semibold text-[var(--text-primary)]">{tx('Ne pourra pas', 'Will not be able to')}</h2>
          <ul className="mt-1.5 space-y-1.5">
            {cut(cannot).map(([c, why]) => (
              <li key={c} className="flex items-start gap-2 text-[13px] text-[var(--text-primary)]" title={why}>
                <XCircle className="w-4 h-4 mt-0.5 shrink-0 text-[var(--danger)]" aria-hidden="true" /> {c}
              </li>
            ))}
          </ul>
        </div>
      </div>
      {more && (
        <button type="button" onClick={() => setAll(!all)} aria-expanded={all} className={`${btn.ghost} mt-2 -ml-2 text-xs`}>
          {all ? tx('Voir moins', 'Show less') : tx('Tout voir', 'Show all')}
        </button>
      )}
      </div>
      )}
    </section>
  );
};

const Node: React.FC<{
  icon: LucideIcon;
  title: string;
  text: string;
  meta?: string;
  warn?: string;
  on: boolean;
  onPick: () => void;
  testId: string;
  kind?: string;
  children?: React.ReactNode;
}> = ({ icon: Icon, title, text, meta, warn, on, onPick, testId, kind, children }) => (
  <div
    data-testid={testId}
    data-kind={kind}
    className={`flex items-start rounded-[var(--radius-panel)] border ${on ? 'border-[var(--accent)] bg-[color-mix(in_oklab,var(--accent)_8%,transparent)]' : 'border-[var(--border-subtle)] bg-[var(--bg-elevated)] hover:border-[var(--border-strong)]'}`}
  >
    <button type="button" onClick={onPick} aria-pressed={on} className="flex-1 min-w-0 flex items-start gap-3 p-3 text-left">
      <Icon className="w-5 h-5 mt-0.5 shrink-0 text-[var(--accent)]" aria-hidden="true" />
      <span className="flex-1 min-w-0">
        <span className="block text-[13px] font-semibold text-[var(--text-primary)]">{title}</span>
        <span className="block text-[13px] text-[var(--text-secondary)] break-words line-clamp-3">{text}</span>
        {meta && <span className={`mt-1 block break-words ${note}`}>{meta}</span>}
        {warn && <span className="mt-1 block text-xs text-[var(--warning)]">{warn}</span>}
      </span>
    </button>
    {children}
  </div>
);

const Line: React.FC<{ together?: boolean }> = ({ together }) => (
  <div className="flex items-center justify-center h-5 text-[11px] text-[var(--text-secondary)]" aria-hidden={!together}>
    {together ? <span>{tx('en même temps', 'at the same time')}</span> : <span className="w-px h-full bg-[var(--border-strong)]" />}
  </div>
);

export const MediumTab: React.FC<
  TabProps & {
    agent?: Agent;
    models: AIModel[];
    projects: Project[];
    skills: Skill[];
    existing: boolean;
    dirty: boolean;
    place: Place;
    onPlace: (p: Place) => void;
    trial: AgentTrial | null;
    testing: boolean;
    busy: boolean;
    said: React.ReactNode;
    onTest: () => void;
    onStop: () => void;
    onForget: () => void;
    onActivate: () => void;
    onOpenChannels: () => void;
    onOpenSkills: () => void;
  }
> = (p) => {
  const { spec, set, agent, models, projects, skills, existing, place, onPlace, trial, testing, busy } = p;
  const { flow } = spec;
  const defaults = useAppStore((s) => s.modelDefaults);
  const groups = useToolGroups() || [];
  const { change: give, gate } = useSkillGate(skills, spec, set);
  const [adding, setAdding] = useState(false);
  /** Just added: its sentence is waited for. */
  const [fresh, setFresh] = useState('');
  const side = useRef<HTMLElement>(null);
  const main = spec.model || defaults[spec.locality];
  const nameOf = (id: string) => models.find((m) => m.fullId === id)?.name || id.split(':').slice(1).join(':');
  const block = flow.find((b) => b.id === place.id);
  const at = block ? flow.indexOf(block) : -1;
  const chosen = block ? block.id : place.id === 'trigger' ? 'trigger' : 'agent';

  // The right side is brought under the eyes when the path is long, or above it on a narrow window.
  const pick = (id: string, part?: string) => {
    onPlace({ id, part });
    const top = side.current?.getBoundingClientRect().top ?? 0;
    if (top < 0 || top > window.innerHeight - 160) side.current?.scrollIntoView({ block: 'start' });
  };
  const change = (id: string, patch: Partial<AgentBlock>) => set({ flow: flow.map((b) => (b.id === id ? { ...b, ...patch } : b)) });
  const move = (i: number, by: number) => {
    const next = [...flow];
    [next[i], next[i + by]] = [next[i + by], next[i]];
    set({ flow: tidy(next) });
  };
  const remove = (id: string) => (set({ flow: tidy(flow.filter((x) => x.id !== id)) }), onPlace({ id: 'agent' }));
  const add = (kind: BlockKind) => {
    const b = newBlock(kind);
    // The message to the user stays last.
    const last = flow.at(-1)?.kind === 'tell' && kind !== 'tell' ? flow.length - 1 : flow.length;
    set({ flow: tidy([...flow.slice(0, last), b, ...flow.slice(last)]) });
    setFresh(b.id);
    setAdding(false);
    pick(b.id);
  };
  const plan = (on: boolean) => set({ task: { ...spec.task, on, prompt: spec.task.prompt || spec.mission } });

  const level = levelText(spec.freedom.level)[0];
  const budget =
    [
      spec.options.month_cap_usd > 0 && tx(`${money(spec.options.month_cap_usd)} par mois`, `${money(spec.options.month_cap_usd)} a month`),
      spec.daily_cap_usd > 0 && tx(`${money(spec.daily_cap_usd)} par jour`, `${money(spec.daily_cap_usd)} a day`),
    ]
      .filter(Boolean)
      .join(' · ') || tx('sans limite propre', 'no limit of its own');
  const tools =
    spec.tools === null
      ? tx('tous', 'all')
      : groups
          .filter((g) => spec.tools!.includes(g.id))
          .map((g) => g.label)
          .join(', ') || tx('aucun', 'none');

  /** What a block takes from the settings: it follows them. */
  const metaOf = (b: AgentBlock): [string, string?] => {
    const helper = spec.helpers.find((h) => h.id === b.helper);
    const by = [helper?.name, nameOf(b.model || helper?.model || main)].filter(Boolean).join(' · ');
    if (b.kind === 'ask') return [tx('Attend votre réponse, sans modèle', 'Waits for your answer, without a model')];
    if (b.kind === 'read')
      return [
        by,
        READS.some((t) => hasTool(spec, t)) || spec.project_ids.length
          ? undefined
          : tx('Aucun fichier, projet ou page ne lui est donné.', 'No file, project or page is given to it.'),
      ];
    if (b.kind === 'search')
      return [
        by,
        hasTool(spec, 'connector_web_search') ? undefined : tx('La recherche web n’est pas donnée à cet agent.', 'Web search is not given to this agent.'),
      ];
    if (b.kind === 'act')
      return [
        `${by} · ${level.toLowerCase()}`,
        spec.freedom.level === 'read' ? tx('Il lit seulement : ce bloc ne changera rien.', 'It only reads: this block will change nothing.') : undefined,
      ];
    if (b.kind === 'decide') {
      const back = flow.findIndex((x) => x.id === b.back);
      return [
        `${by} · ${back < 0 ? tx('si non : s’arrête', 'if no: stops') : tx(`si non : revient au bloc ${back + 1}, ${(b.times || 1) > 1 ? `${b.times} fois` : 'une fois'} au plus`, `if no: goes back to block ${back + 1}, ${(b.times || 1) > 1 ? `${b.times} times` : 'once'} at most`)}`,
      ];
    }
    return [by];
  };

  const channel = (
    <>
      <p className="text-[13px] text-[var(--text-secondary)]">
        {tx(
          'Il vous écrit dans OpenLab. Pour lui parler depuis votre téléphone, reliez un canal une fois l’agent créé.',
          'It writes to you in OpenLab. To talk to it from your phone, connect a channel once the agent is created.'
        )}
      </p>
      <button type="button" onClick={p.onOpenChannels} className={btn.secondary}>
        <MessageSquare className="w-4 h-4" aria-hidden="true" /> {tx('Voir les canaux', 'See the channels')}
      </button>
    </>
  );
  const task = (
    <>
      <Check checked={spec.task.on} testId="agent-task-on" onChange={plan} label={tx('Il travaille seul, à heure fixe', 'It works by itself, at a set time')} />
      {spec.task.on && (
        <>
          <Label label={tx('Quand ?', 'When?')} help={tx('Une phrase suffit : « chaque lundi à 9h ».', 'A sentence is enough: “every monday at 9am”.')}>
            <input
              data-testid="agent-schedule"
              value={spec.task.schedule}
              onChange={(e) => set({ task: { ...spec.task, schedule: e.target.value } })}
              className={field}
            />
          </Label>
          <Label label={tx('Consigne', 'Instruction')}>
            <textarea
              data-testid="agent-task"
              rows={3}
              value={spec.task.prompt}
              onChange={(e) => set({ task: { ...spec.task, prompt: e.target.value } })}
              placeholder={tx('Ce qu’il doit faire à chaque fois', 'What it must do each time')}
              className={field}
            />
          </Label>
        </>
      )}
    </>
  );
  const initiative = (
    <>
      <InitiativeChoice draft={spec} set={set} />
      <ProactivityFields draft={spec} set={set} details />
    </>
  );
  const context = (
    <>
      <ProjectFields draft={spec} set={set} projects={projects} />
      <FolderFields draft={spec} set={set} />
    </>
  );
  const forAll = (id: string, icon: LucideIcon, title: string, value: string, children: React.ReactNode) => (
    <Group id={id} icon={icon} title={title} value={value} help={tx('Vaut pour tout l’agent.', 'For the whole agent.')}>
      {children}
    </Group>
  );
  /** One block open at a time on the right; what is chosen on the left opens its main one. */
  const open = place.part ?? { agent: 'mission', trigger: 'task' }[chosen] ?? 'what';
  const lists = <T,>(l: T[], name: (x: T) => string) => l.map(name).join(', ');
  const readable = [
    ...groups.filter((g) => READS.includes(g.id) && hasTool(spec, g.id)).map((g) => g.short || g.label),
    spec.project_ids.length > 0 && tx(`${spec.project_ids.length} projet(s)`, `${spec.project_ids.length} project(s)`),
  ].filter(Boolean) as string[];

  const Icon = block ? KIND_ICON[block.kind] : chosen === 'trigger' ? CalendarClock : Bot;
  const title = block ? `${at + 1}. ${kindLabel(block.kind)}` : chosen === 'trigger' ? tx('Déclencheur', 'Trigger') : tx('L’agent', 'The agent');
  const help = block
    ? block.kind === 'decide' && block.back
      ? tx('Répond par oui ou non. Non : le travail revient en arrière.', 'Answers yes or no. No: the work goes back.')
      : kindHelp(block.kind)
    : chosen === 'trigger'
      ? tx('Quand il se met au travail.', 'When it starts to work.')
      : tx('Ce qui vaut pour tous ses blocs.', 'What holds for all its blocks.');

  return (
    <div className="space-y-4" data-testid="builder-medium">
      <Summary spec={spec} agent={agent} models={models} dirty={p.dirty} />
      <Abilities spec={spec} />
      <div className="grid grid-cols-1 lg:grid-cols-[minmax(0,21rem)_minmax(0,1fr)] gap-4 items-start">
        <section aria-label={tx('Le chemin de l’agent', 'The path of the agent')} data-testid="medium-path">
          <ol>
            <li>
              <Node
                icon={Bot}
                testId="node-agent"
                title={tx('L’agent', 'The agent')}
                text={spec.name || tx('Donnez-lui un nom.', 'Give it a name.')}
                meta={`${nameOf(main) || tx('modèle à choisir', 'model to choose')} · ${level.toLowerCase()}`}
                on={chosen === 'agent'}
                onPick={() => pick('agent')}
              />
            </li>
            <li>
              <Line />
              <Node
                icon={CalendarClock}
                testId="block-trigger"
                title={tx('Déclencheur', 'Trigger')}
                text={triggerText(spec)}
                on={chosen === 'trigger'}
                onPick={() => pick('trigger')}
              />
            </li>
            {flow.map((b, i) => {
              const [meta, warn] = metaOf(b);
              const name = `${i + 1} ${kindLabel(b.kind)}`;
              return (
                <li key={b.id}>
                  <Line together={b.together} />
                  <Node
                    icon={KIND_ICON[b.kind]}
                    testId="block"
                    kind={b.kind}
                    title={`${i + 1}. ${kindLabel(b.kind)}`}
                    text={b.text || tx('Écrivez ce que fait ce bloc.', 'Write what this block does.')}
                    meta={meta}
                    warn={warn}
                    on={chosen === b.id}
                    onPick={() => pick(b.id)}
                  >
                    {chosen === b.id && (
                      <span className="flex flex-col p-1.5">
                        <button
                          type="button"
                          disabled={i === 0}
                          onClick={() => move(i, -1)}
                          aria-label={`${tx('Monter', 'Move up')} ${name}`}
                          className={btn.icon}
                          data-testid="block-up"
                        >
                          <ArrowUp className="w-4 h-4" aria-hidden="true" />
                        </button>
                        <button
                          type="button"
                          disabled={i === flow.length - 1}
                          onClick={() => move(i, 1)}
                          aria-label={`${tx('Descendre', 'Move down')} ${name}`}
                          className={btn.icon}
                          data-testid="block-down"
                        >
                          <ArrowDown className="w-4 h-4" aria-hidden="true" />
                        </button>
                      </span>
                    )}
                  </Node>
                </li>
              );
            })}
          </ol>
          {!flow.length && (
            <p className={`mt-3 ${note}`}>
              {tx(
                'Sans bloc, il suit seulement sa mission. Ajoutez un bloc pour décider de l’ordre.',
                'Without a block, it only follows its mission. Add a block to decide the order.'
              )}
            </p>
          )}
          <button
            type="button"
            onClick={() => setAdding(!adding)}
            aria-expanded={adding}
            disabled={flow.length >= 12}
            className={`${btn.secondary} w-full mt-3`}
            data-testid="block-add"
          >
            <Plus className="w-4 h-4" aria-hidden="true" /> {tx('Ajouter un bloc', 'Add a block')}
          </button>
          {adding && (
            <ul className={`${panel} mt-2 p-1.5`} data-testid="block-kinds">
              {KINDS.map((k) => {
                const Kind = KIND_ICON[k];
                return (
                  <li key={k}>
                    <button type="button" data-add={k} onClick={() => add(k)} className={`${btn.ghost} w-full !justify-start text-left`}>
                      <Kind className="w-4 h-4 shrink-0 text-[var(--accent)]" aria-hidden="true" />
                      <span className="flex-1">
                        <span className="block text-[var(--text-primary)]">{kindLabel(k)}</span>
                        <span className="block text-xs font-normal">{kindHelp(k)}</span>
                      </span>
                    </button>
                  </li>
                );
              })}
            </ul>
          )}
          <p className={`mt-3 ${note}`}>
            {tx(
              'Quand il travaille seul, OpenLab fait les blocs un par un, dans cet ordre. Dans une discussion, ils lui servent de guide.',
              'When it works by itself, OpenLab runs the blocks one by one, in this order. In a conversation, they guide it.'
            )}
          </p>
        </section>

        <section ref={side} className={`${panel} min-w-0 scroll-mt-4`} data-testid="medium-side" data-of={block ? block.kind : chosen} aria-label={title}>
          <header className="flex items-start gap-3 px-5 py-4 border-b border-[var(--border-subtle)]">
            <span className="w-8 h-8 shrink-0 rounded-[var(--radius-control)] bg-[var(--bg-surface)] flex items-center justify-center text-[var(--text-primary)]">
              <Icon className="w-4 h-4" aria-hidden="true" />
            </span>
            <div className="flex-1 min-w-0">
              <h2 className="text-sm font-semibold text-[var(--text-primary)]">{title}</h2>
              <p className={note}>{help}</p>
            </div>
            {block && (
              <button type="button" onClick={() => remove(block.id)} className={btn.ghost} data-testid="block-remove">
                <Trash2 className="w-4 h-4" aria-hidden="true" /> {tx('Retirer', 'Remove')}
              </button>
            )}
          </header>
          <div className="p-3.5" key={chosen} data-testid={chosen === 'agent' ? 'medium-agent' : undefined}>
           <BlockList open={open} onOpen={(part) => onPlace({ id: chosen, part })}>
            {block ? (
              <>
                <Group id="what" icon={Target} title={tx('Ce qu’il fait', 'What it does')} value={block.text || tx('à écrire', 'to be written')} warn={!block.text.trim()}>
                  <textarea
                    rows={2}
                    autoFocus={fresh === block.id}
                    value={block.text}
                    maxLength={600}
                    aria-label={tx('Ce que fait ce bloc', 'What this block does')}
                    placeholder={kindExample(block.kind)}
                    onChange={(e) => change(block.id, { text: e.target.value.replace(/\n/g, ' ') })}
                    className={field}
                    data-testid="block-text"
                  />
                  {block.kind === 'decide' && <IfNo flow={flow} b={block} onChange={(patch) => change(block.id, patch)} />}
                  {reads(block) && reads(flow[at - 1]) && (
                    <Check
                      checked={block.together}
                      onChange={(together) => change(block.id, { together })}
                      label={tx('En même temps que le bloc d’avant', 'At the same time as the block before')}
                    />
                  )}
                </Group>
                {block.kind !== 'ask' && (
                  <Group
                    id="who"
                    icon={Users}
                    title={tx('Qui le fait', 'Who does it')}
                    help={tx('L’agent ou un sous-agent, et avec quel modèle.', 'The agent or a sub-agent, and with which model.')}
                    value={[spec.helpers.find((h) => h.id === block.helper)?.name || tx('l’agent', 'the agent'), nameOf(block.model || main)].filter(Boolean).join(' · ')}
                  >
                    {spec.helpers.some((h) => h.on) && (
                      <select
                        value={block.helper}
                        aria-label={tx('Qui le fait ?', 'Who does it?')}
                        onChange={(e) => change(block.id, { helper: e.target.value })}
                        className={field}
                      >
                        <option value="">{tx('L’agent lui-même', 'The agent itself')}</option>
                        {spec.helpers
                          .filter((h) => h.on)
                          .map((h) => (
                            <option key={h.id} value={h.id}>
                              {h.name}
                            </option>
                          ))}
                      </select>
                    )}
                    <ModelPicker
                      testId="block-model"
                      label={tx('Modèle de ce bloc', 'Model of this block')}
                      models={models}
                      value={block.model}
                      onChange={(model) => change(block.id, { model })}
                      where={spec.locality}
                      empty={{ label: tx(`Celui de l’agent : ${nameOf(main)}`, `That of the agent: ${nameOf(main)}`) }}
                    />
                  </Group>
                )}
                {block.kind === 'read' &&
                  forAll(
                    'context',
                    Bot,
                    tx('Ce qu’il peut lire', 'What it can read'),
                    lists(readable, (x) => x) || tx('rien', 'nothing'),
                    <>
                      {groups
                        .filter((g) => READS.includes(g.id))
                        .map((g) => (
                          <Check
                            key={g.id}
                            checked={hasTool(spec, g.id)}
                            disabled={spec.tools === null}
                            testId={`block-${g.id}`}
                            onChange={(on) => set({ tools: on ? [...(spec.tools || []), g.id] : (spec.tools || []).filter((t) => t !== g.id) })}
                            label={g.label}
                          />
                        ))}
                      {context}
                    </>
                  )}
                {block.kind === 'search' &&
                  forAll(
                    'search',
                    KIND_ICON.search,
                    tx('Recherche web', 'Web search'),
                    hasTool(spec, 'connector_web_search') ? tx(`permise, ${spec.max_searches} au plus`, `allowed, ${spec.max_searches} at most`) : tx('pas donnée', 'not given'),
                    <>
                      <Check
                        checked={hasTool(spec, 'connector_web_search')}
                        disabled={spec.tools === null}
                        testId="block-web"
                        onChange={(on) =>
                          set({ tools: on ? [...(spec.tools || []), 'connector_web_search'] : (spec.tools || []).filter((t) => t !== 'connector_web_search') })
                        }
                        label={tx('Il peut chercher sur le web', 'It may search the web')}
                      />
                      {hasTool(spec, 'connector_web_search') && <SearchesField draft={spec} set={set} />}
                    </>
                  )}
                {(block.kind === 'act' || block.kind === 'ask') &&
                  forAll('freedom', ShieldCheck, tx('Liberté et approbations', 'Freedom and consent'), level, <FreedomFields draft={spec} set={set} />)}
                {block.kind === 'act' && forAll('tools', Wrench, tx('Outils', 'Tools'), tools, <ToolControls draft={spec} set={set} agentId={agent?.id || 'new'} />)}
                {block.kind === 'tell' && forAll('channel', MessageSquare, tx('Canal', 'Channel'), 'OpenLab', channel)}
              </>
            ) : chosen === 'trigger' ? (
              <>
                <Group id="task" icon={CalendarClock} title={tx('Tâche', 'Task')} help={tx('Ce qu’il fait seul, à heure fixe.', 'What it does by itself, at a set time.')} value={spec.task.on ? spec.task.schedule : tx('aucune', 'none')}>
                  {task}
                </Group>
                {!existing && (
                  <Group id="events" icon={Radar} title={tx('Événements', 'Events')} help={tx('Une page, un flux ou un dossier qui change.', 'A page, a feed or a folder that changes.')} value={spec.sources.length || tx('aucun', 'none')}>
                    <SourceFields sources={spec.sources} onChange={(sources) => set({ sources })} />
                  </Group>
                )}
                <Group id="by-itself" icon={BellRing} title={tx('De lui-même', 'By itself')} help={tx('S’il vous écrit le premier.', 'Whether it writes to you first.')} value={LEVEL_NAMES()[spec.proactivity.enabled ? spec.proactivity.level : 'off'][0]}>
                  {initiative}
                </Group>
              </>
            ) : (
              <>
                <Group title={tx('Nom et mission', 'Name and mission')} id="mission" testId="part-mission" icon={Target} value={spec.name}>
                  <MissionFields draft={spec} set={set} />
                  {!existing && (
                    <Label label={tx('Objectif principal', 'Main goal')}>
                      <input data-testid="agent-goal" value={spec.goal} onChange={(e) => set({ goal: e.target.value })} className={field} />
                    </Label>
                  )}
                  <PersonalityField draft={spec} set={set} />
                </Group>
                <Group
                  title={tx('Modèle local ou API', 'Local or API model')}
                  id="model"
                  testId="part-model"
                  icon={Cpu}
                  value={nameOf(main) || tx('à choisir', 'to choose')}
                >
                  <ModelFields draft={spec} set={set} models={models} />
                  <SpareFields draft={spec} set={set} models={models} />
                </Group>
                <Group title={tx('Liberté et approbations', 'Freedom and consent')} id="freedom" testId="part-freedom" icon={ShieldCheck} value={level}>
                  <FreedomFields draft={spec} set={set} />
                </Group>
                <Group
                  title={money(1).includes('€') ? tx('Budget en euros', 'Budget in euros') : 'Budget'}
                  id="budget"
                  testId="part-budget"
                  icon={Wallet}
                  value={budget}
                >
                  <BudgetField draft={spec} set={set} />
                </Group>
                <Group title={tx('Outils', 'Tools')} id="tools" testId="part-tools" icon={Wrench} value={tools}>
                  <ToolControls draft={spec} set={set} agentId={agent?.id || 'new'} />
                  {hasTool(spec, 'connector_web_search') && <SearchesField draft={spec} set={set} />}
                </Group>
                <Group
                  title="Skills"
                  id="skills"
                  testId="part-skills"
                  icon={Puzzle}
                  value={
                    skills
                      .filter((s) => spec.skill_ids.includes(s.id))
                      .map((s) => s.name)
                      .join(', ') || tx('aucun', 'none')
                  }
                >
                  <SkillFields draft={spec} set={give} skills={skills} suggested={[]} />
                  <button type="button" onClick={p.onOpenSkills} className={btn.ghost}>
                    <Puzzle className="w-4 h-4" aria-hidden="true" /> {tx('Trouver d’autres skills', 'Find other skills')}
                  </button>
                </Group>
                <Group
                  title={tx('Mémoire, projets et dossiers', 'Memory, projects and folders')}
                  id="memory"
                  testId="part-memory"
                  icon={Brain}
                  value={spec.shared_memory ? tx('mémoire partagée', 'shared memory') : tx('la sienne seulement', 'its own only')}
                >
                  <MemoryField draft={spec} set={set} />
                  {context}
                </Group>
                <Group
                  title={tx('Tâche et initiative', 'Task and initiative')}
                  id="task"
                  testId="part-task"
                  icon={CalendarClock}
                  value={spec.task.on ? spec.task.schedule : tx('aucune', 'none')}
                >
                  {task}
                  {initiative}
                </Group>
                <Group title={tx('Canal', 'Channel')} id="channel" testId="part-channel" icon={MessageSquare} value="OpenLab">
                  {channel}
                </Group>
              </>
            )}
           </BlockList>
          </div>
        </section>
      </div>

      <div
        className="sticky -bottom-6 z-10 -mx-1 px-4 py-3 rounded-t-[var(--radius-panel)] border border-[var(--border-subtle)] bg-[var(--bg-elevated)] space-y-3"
        data-testid="medium-bar"
      >
        {trial && (
          <div className="flex items-start gap-2 max-h-[40vh] overflow-y-auto">
            <div className="flex-1 min-w-0">
              <Trial trial={trial} />
            </div>
            <button type="button" onClick={p.onForget} aria-label={tx('Fermer l’essai', 'Close the trial')} className={btn.icon}>
              <X className="w-4 h-4" aria-hidden="true" />
            </button>
          </div>
        )}
        <div className="flex flex-wrap items-center gap-2">
          <div className="flex-1 min-w-48 text-xs text-[var(--text-secondary)]">
            {p.said ||
              tx(
                'L’essai lit et cherche pour de vrai, mais n’envoie, ne modifie et ne supprime rien.',
                'The trial reads and searches for real, but sends, changes and deletes nothing.'
              )}
          </div>
          {testing ? (
            <button type="button" onClick={p.onStop} className={btn.secondary} data-testid="builder-stop">
              <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" /> {tx('Arrêter', 'Stop')}
            </button>
          ) : (
            <button type="button" onClick={p.onTest} disabled={busy} className={btn.secondary} data-testid="builder-test">
              <Play className="w-4 h-4" aria-hidden="true" /> {trial ? tx('Tester encore', 'Test again') : tx('Tester', 'Test')}
            </button>
          )}
          <button type="button" onClick={p.onActivate} disabled={busy} className={btn.primary} data-testid="builder-activate">
            {existing ? (
              <>
                <Tick className="w-4 h-4" aria-hidden="true" /> {tx('Enregistrer', 'Save')}
              </>
            ) : (
              <>
                {tx('Activer', 'Activate')} <ArrowRight className="w-4 h-4" aria-hidden="true" />
              </>
            )}
          </button>
        </div>
      </div>
      {gate}
    </div>
  );
};

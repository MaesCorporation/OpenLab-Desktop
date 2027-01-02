// The Advanced page: the sections on the left, one of them open on the right. A search leads to any setting, wherever it is.
import React, { useEffect, useRef, useState } from 'react';
import {
  BookOpen,
  ChevronRight,
  ChevronsUpDown,
  Clock,
  Cpu,
  FlaskConical,
  GitBranch,
  History,
  LineChart,
  Puzzle,
  Search,
  ShieldCheck,
  Target,
  Wrench,
  type LucideIcon,
} from 'lucide-react';
import { tx } from '../../../../i18n';
import { useAppStore } from '../../../../store/appStore';
import { money } from '../helpers';
import { btn, panel } from '../../../ui';
import { levelText } from '../../Freedom';
import { AGENT_STATE, AgentAvatar } from '../../shared';
import { Card, type Spec } from '../shared';
import { Brain } from './Brain';
import { FilesProvider, sectionOf, useFiles, type Hold } from './files';
import { entries, find, sections, type Entry, type SectionId } from './find';
import { Helpers } from './Helpers';
import { Limits } from './Limits';
import { Memory } from './Memory';
import { Mission } from './Mission';
import { Quality } from './Quality';
import { Skills } from './Skills';
import { Tools } from './Tools';
import { Tracking } from './Tracking';
import type { SectionProps } from './types';
import { note, Section } from './ui';
import { Versions } from './Versions';
import { When } from './When';

const ICON: Record<SectionId, LucideIcon> = {
  mission: Target,
  model: Cpu,
  freedom: ShieldCheck,
  tools: Wrench,
  skills: Puzzle,
  memory: BookOpen,
  when: Clock,
  helpers: GitBranch,
  quality: FlaskConical,
  tracking: LineChart,
  versions: History,
};

/** What it is, in one look: nothing to press here. */
export const Summary: React.FC<Pick<SectionProps, 'spec' | 'agent' | 'models' | 'dirty'>> = ({ spec, agent, models, dirty }) => {
  const defaults = useAppStore((s) => s.modelDefaults);
  const id = spec.model || defaults[spec.locality];
  const model = models.find((m) => m.fullId === id);
  const auto =
    !spec.model &&
    spec.options.auto &&
    { cost: tx('le moins cher', 'the cheapest'), speed: tx('le plus rapide', 'the fastest'), quality: tx('le meilleur', 'the best') }[spec.options.auto];
  const caps = [
    spec.options.month_cap_usd > 0 && tx(`${money(spec.options.month_cap_usd)} par mois`, `${money(spec.options.month_cap_usd)} a month`),
    spec.daily_cap_usd > 0 && tx(`${money(spec.daily_cap_usd)} par jour`, `${money(spec.daily_cap_usd)} a day`),
  ].filter(Boolean);
  const facts: [string, string, string][] = [
    [
      'model',
      tx('Modèle', 'Model'),
      auto ? tx(`Automatique : ${auto}`, `Automatic: ${auto}`) : model ? model.name : id.split(':').slice(1).join(':') || tx('à choisir', 'to choose'),
    ],
    ['freedom', tx('Liberté', 'Freedom'), levelText(spec.freedom.level)[0].replace(/ (et|and) .*/, '')],
    ['budget', tx('Budget', 'Budget'), caps.join(' · ') || tx('sans limite propre', 'no limit of its own')],
    [
      'state',
      tx('État', 'State'),
      `${agent ? AGENT_STATE[agent.status] : tx('pas encore créé', 'not created yet')}${dirty ? ` · ${tx('à enregistrer', 'to be saved')}` : ''}`,
    ],
  ];
  return (
    <section
      className={`${panel} flex flex-wrap items-center gap-x-6 gap-y-3 px-4 py-3.5`}
      data-testid="adv-summary"
      aria-label={tx('Résumé de l’agent', 'Summary of the agent')}
    >
      <div className="flex items-center gap-3 flex-1 basis-64 min-w-0">
        <AgentAvatar agent={{ name: spec.name || 'A', avatar: spec.avatar, status: agent?.status || 'active' }} size={36} dot={false} />
        <div className="min-w-0">
          <h2 className="text-sm font-semibold text-[var(--text-primary)] truncate">{spec.name || tx('Sans nom', 'Unnamed')}</h2>
          <p className={`truncate ${note}`}>{spec.mission.split('\n')[0] || tx('Aucune mission pour l’instant', 'No mission yet')}</p>
        </div>
      </div>
      <dl className="flex flex-wrap gap-x-6 gap-y-2">
        {facts.map(([key, name, value]) => (
          <div key={key} data-fact={key} className="min-w-0">
            <dt className={note}>{name}</dt>
            <dd className="max-w-60 truncate text-[13px] text-[var(--text-primary)]" title={value}>
              {value}
            </dd>
          </div>
        ))}
      </dl>
    </section>
  );
};

const SearchBox: React.FC<{ made: boolean; onGo: (e: Entry) => void }> = ({ made, onGo }) => {
  const [query, setQuery] = useState('');
  const [at, setAt] = useState(0);
  const [open, setOpen] = useState(false);
  const found = find(
    query,
    entries().filter((e) => made || !e.made)
  );
  const names = Object.fromEntries(sections().map((s) => [s.id, s.title]));
  const choose = (e: Entry) => (setOpen(false), setQuery(''), onGo(e));
  const shown = open && query.trim().length > 0;
  return (
    <div className="relative" onBlur={(e) => !e.currentTarget.contains(e.relatedTarget) && setOpen(false)}>
      <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-[var(--text-secondary)] pointer-events-none" aria-hidden="true" />
      <input
        type="search"
        role="combobox"
        aria-expanded={shown}
        aria-controls="adv-found"
        aria-activedescendant={shown && found[at] ? `adv-found-${at}` : undefined}
        aria-label={tx('Chercher un réglage', 'Search a setting')}
        data-testid="adv-search"
        value={query}
        placeholder={tx('Chercher un réglage : plafond, température, MCP, mémoire…', 'Search a setting: cap, temperature, MCP, memory…')}
        onFocus={() => setOpen(true)}
        onChange={(e) => (setQuery(e.target.value), setAt(0), setOpen(true))}
        onKeyDown={(e) => {
          if (e.key === 'Escape') return setOpen(false);
          const step = { ArrowDown: 1, ArrowUp: -1 }[e.key];
          if (step) setAt(Math.max(0, Math.min(found.length - 1, at + step)));
          else if (e.key === 'Enter' && found[at]) choose(found[at]);
          else return;
          e.preventDefault();
        }}
        className="w-full pl-9 pr-3 py-2 rounded-[var(--radius-control)] bg-[var(--bg-main)] border border-[var(--border-subtle)] text-[13px] text-[var(--text-primary)] placeholder-[var(--text-muted)]"
      />
      {shown && (
        <ul
          id="adv-found"
          role="listbox"
          data-testid="adv-found"
          aria-label={tx('Réglages trouvés', 'Settings found')}
          className="absolute z-20 inset-x-0 mt-1 p-1 rounded-[var(--radius-panel)] border border-[var(--border-subtle)] bg-[var(--bg-elevated)] shadow-lg"
        >
          {found.map((e, i) => (
            <li
              key={`${e.section}-${e.id}`}
              id={`adv-found-${i}`}
              role="option"
              aria-selected={i === at}
              data-entry={e.id}
              onMouseEnter={() => setAt(i)}
              // Before the field loses the focus, which closes the list.
              onMouseDown={(x) => (x.preventDefault(), choose(e))}
              onClick={() => choose(e)}
              className={`flex items-baseline gap-3 px-3 py-2 rounded-[var(--radius-control)] cursor-pointer text-[13px] text-[var(--text-primary)] ${i === at ? 'bg-[var(--bg-surface)]' : ''}`}
            >
              <span className="flex-1 min-w-0 truncate">{e.label}</span>
              <span className={note}>{names[e.section]}</span>
            </li>
          ))}
          {!found.length && <li className={`px-3 py-2 ${note}`}>{tx('Aucun réglage de ce nom.', 'No setting of that name.')}</li>}
        </ul>
      )}
    </div>
  );
};

export const AdvancedPage: React.FC<
  SectionProps & {
    /** The fields at this very moment, for what comes back later. */
    now: React.RefObject<Spec>;
    follow: (patch: Partial<Spec>) => void;
    hold: Hold;
    /** Reads the words of a file still being typed. */
    flush: () => Promise<unknown>;
    /** Where to open: the section of a file changed on both sides, for instance. */
    first?: SectionId;
    onImported: (draftId: string) => void;
  }
> = ({ now, follow, hold, flush, first, onImported, ...props }) => {
  const { spec, set, agentId, stamp } = props;
  const [section, setSection] = useState<SectionId>(first || 'mission');
  const [goal, setGoal] = useState<{ id: string } | null>(null);
  const body = useRef<HTMLDivElement>(null);
  const files = useFiles({ spec, now, set, follow, hold, agentId, stamp });
  const conflicts = files.state?.conflicts || [];
  const inConflict = new Set(conflicts.map((c) => sectionOf(c.key)));
  const all = sections();
  const current = all.find((s) => s.id === section)!;
  useEffect(() => {
    if (first) setSection(first);
  }, [first]);

  /** The words being typed in a file are read before its section closes. */
  const open = async (id: SectionId) => {
    await flush();
    setSection(id);
  };
  useEffect(() => {
    if (!goal) return;
    let tries = 0;
    let off: ReturnType<typeof setTimeout>;
    const grown = new ResizeObserver(() => body.current?.querySelector('[data-found]')?.scrollIntoView({ block: 'center' }));
    // Some parts come from the server a moment later.
    const look = () => {
      const el = body.current?.querySelector<HTMLElement>(`[data-setting="${CSS.escape(goal.id)}"]`);
      if (!el) return void (tries++ < 20 ? (off = setTimeout(look, 100)) : setGoal(null));
      let folded = false;
      for (let d: HTMLElement | null = el; d && d !== body.current; d = d.parentElement) {
        if (d instanceof HTMLDetailsElement) d.open = true;
        const fold: HTMLElement | null | false = d.matches('[data-group]') && d.querySelector<HTMLElement>('[data-fold][aria-expanded=false]');
        if (fold) {
          fold.click();
          folded = true;
        }
      }
      // Drawn open first: what is folded can neither be scrolled to nor take the focus.
      if (folded && tries++ < 20) return void (off = setTimeout(look, 50));
      el.dataset.found = '';
      el.scrollIntoView({ block: 'center' });
      // A list that comes a moment later would push it out of sight.
      grown.observe(body.current!);
      const control = el.matches('details')
        ? el.querySelector<HTMLElement>('summary')
        : el.querySelector<HTMLElement>('input:not([type=hidden]), select, textarea, button:not([data-fold]), summary');
      control?.focus({ preventScroll: true });
      off = setTimeout(() => (grown.disconnect(), delete el.dataset.found, setGoal(null)), 2500);
    };
    look();
    return () => {
      clearTimeout(off);
      grown.disconnect();
      body.current?.querySelectorAll<HTMLElement>('[data-found]').forEach((e) => delete e.dataset.found);
    };
  }, [goal, section]);

  /** Everything unfolded, or folded when it already is. */
  const foldAll = () => {
    const all = [...(body.current?.querySelectorAll<HTMLElement>('[data-fold]') || [])];
    const closed = all.filter((f) => f.getAttribute('aria-expanded') === 'false');
    for (const f of closed.length ? closed : all) f.click();
  };

  const View = {
    mission: Mission,
    model: Brain,
    freedom: Limits,
    tools: Tools,
    skills: Skills,
    memory: Memory,
    when: When,
    helpers: Helpers,
    quality: Quality,
    tracking: Tracking,
  }[section as Exclude<SectionId, 'versions'>] as React.FC<SectionProps> | undefined;

  return (
    <FilesProvider value={files}>
      <div className="space-y-4" data-testid="builder-advanced">
        <Summary {...props} />
        <SearchBox made={Boolean(agentId)} onGo={(e) => void open(e.section).then(() => setGoal({ id: e.id }))} />
        {conflicts.length > 0 && !inConflict.has(section as any) && (
          <p role="alert" data-testid="conflict-notice" className="flex flex-wrap items-center gap-x-2 text-[13px] text-[var(--text-primary)]">
            {tx('Un fichier a changé des deux côtés.', 'A file changed on both sides.')}
            <button type="button" onClick={() => void open(sectionOf(conflicts[0].key) as SectionId)} className="underline">
              {tx('Voir les deux versions', 'See both versions')}
            </button>
          </p>
        )}
        <div className="grid grid-cols-1 md:grid-cols-[16.5rem_1fr] gap-4 items-start">
          <nav aria-label={tx('Sections', 'Sections')} data-testid="adv-sections" className={`${panel} p-1.5 md:sticky md:top-0`}>
            <ul>
              {all.map((s) => {
                const Icon = ICON[s.id];
                const on = s.id === section;
                return (
                  <li key={s.id}>
                    <button
                      type="button"
                      data-section={s.id}
                      aria-current={on ? 'true' : undefined}
                      onClick={() => void open(s.id)}
                      className={`relative w-full flex items-center gap-3 px-3 py-2 text-left rounded-[var(--radius-control)] ${
                        on
                          ? 'bg-[color-mix(in_oklab,var(--accent)_8%,transparent)] before:absolute before:left-0 before:inset-y-1.5 before:w-0.5 before:rounded-full before:bg-[var(--accent)]'
                          : 'hover:bg-[var(--bg-surface)]'
                      }`}
                    >
                      <Icon className={`w-4 h-4 shrink-0 ${on ? 'text-[var(--accent)]' : 'text-[var(--text-secondary)]'}`} aria-hidden="true" />
                      <span className="flex-1 min-w-0">
                        <span className="block text-[13px] font-medium text-[var(--text-primary)]">{s.title}</span>
                        <span className={`block ${note}`}>{s.help}</span>
                      </span>
                      {inConflict.has(s.id as any) ? (
                        <span
                          className="w-2 h-2 rounded-full bg-[var(--warning)]"
                          role="img"
                          aria-label={tx('deux versions à départager', 'two versions to settle')}
                        />
                      ) : (
                        <ChevronRight className="w-4 h-4 shrink-0 text-[var(--text-muted)]" aria-hidden="true" />
                      )}
                    </button>
                  </li>
                );
              })}
            </ul>
          </nav>
          <Card
            icon={ICON[section]}
            title={current.title}
            help={current.help}
            testId={`adv-${section}`}
            action={
              <button type="button" onClick={foldAll} className={btn.ghost} data-testid="adv-fold-all">
                <ChevronsUpDown className="w-4 h-4" aria-hidden="true" /> {tx('Tout déplier ou replier', 'Unfold or fold all')}
              </button>
            }
          >
            <div ref={body} data-groups className="p-5" key={section}>
              <Section.Provider value={section}>{View ? <View {...props} /> : <Versions {...props} onImported={onImported} />}</Section.Provider>
            </div>
          </Card>
        </div>
      </div>
    </FilesProvider>
  );
};

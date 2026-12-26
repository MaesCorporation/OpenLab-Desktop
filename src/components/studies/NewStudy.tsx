// A new study, in two screens: the subject with the results to receive, then the launch. The team, the sources and the limits
// have a sensible default, and stay one click away.
import React, { useEffect, useState } from 'react';
import { ArrowLeft, ArrowRight, ChevronDown, Loader2, Paperclip, Play, Plus, Trash2, Workflow, X } from 'lucide-react';
import type {
  ModelProbe,
  AgentLack,
  Agent,
  AIModel,
  Project,
  ResearchBaseBrief,
  ResearchCatalog,
  ResearchDraftMember,
  ResearchLevel,
  ResearchQuestion,
  ResearchStudy,
} from '../../types';
import { api } from '../../services/api';
import { tx } from '../../i18n';
import { useAppStore } from '../../store/appStore';
import { toDocument } from '../../lib/attachments';
import { MoneyField } from '../MoneyField';
import { ModelPicker } from '../ModelPicker';
import { ReasoningPicker } from '../ReasoningPicker';
import { btn, field, panel, Screen } from '../ui';
import { LevelChoice, levelText, noFreedom } from '../agents/Freedom';
import { adjustable, levelLabel } from '../../lib/reasoning';
import { AddSpecialist } from './AddSpecialist';
import { Advice, type Answers, preciseOf, Questions, useAdvice } from './Advice';
import { ENTRIES, type Entry, MAKES, onlyCoder, pathFor, resultsFor, spareModel, weakest } from './entries';
import { WhoLine, WhoPanel, type Worker } from './WhoWorks';
import { ExtraLines, TeamExtras, useExtras } from './Extras';
import { newName, type Place, ProjectChoice, unplaced } from './Filing';
import { outlineReady, REPORT, TickList, useTicks, Wanted } from './Recipe';
import { about, BASE, costText, estimate, EXPERT_ICON, Face, VERY_LONG } from './shared';
import { FileLogo } from '../FileLogo';

const SOFT_LIMIT = 5;
type StudyDocument = { name: string; dataBase64?: string; content?: string };
/** Files for a study, one by one: a photo or a video is described by a model that sees, a sound is written down. */
export async function filesToDocuments(
  files: FileList | null,
  model: string,
  onStep: (text: string) => void
): Promise<{ documents: StudyDocument[]; refused: string[] }> {
  const documents: StudyDocument[] = [];
  const refused: string[] = [];
  for (const f of [...(files || [])].slice(0, 10)) {
    onStep(f.name);
    try {
      documents.push(await toDocument(f, model, (step) => onStep(`${f.name} : ${step}`)));
    } catch (e: any) {
      refused.push(`${f.name} : ${e?.message || e}`);
    }
  }
  onStep('');
  return { documents, refused };
}

/** One member in a compact card: who, what for, and what is set. Pressed, its settings open under the team. */
const MemberCard: React.FC<{
  id: string;
  role?: string;
  testId?: string;
  open: boolean;
  onOpen: (id: string) => void;
  face: React.ReactNode;
  name: string;
  does: string;
  facts: string[];
  onRemove?: () => void;
  /** Its skill and its server, under it. */
  children?: React.ReactNode;
}> = ({ id, role, testId, open, onOpen, face, name, does, facts, onRemove, children }) => (
  <li
    className={`${panel} relative flex flex-col bg-[var(--bg-main)] ${open ? '!border-[var(--accent)]' : 'hover:border-[var(--border-strong)]'}`}
    data-member={role}
    data-testid={testId}
  >
    <button
      type="button"
      onClick={() => onOpen(open ? '' : id)}
      aria-expanded={open}
      className="flex-1 min-w-0 flex items-start gap-2.5 p-3 text-left"
      data-testid="member-open"
    >
      {face}
      <span className="min-w-0 flex-1">
        <span className={`block text-[13px] font-medium text-[var(--text-primary)] ${onRemove ? 'pr-7' : ''}`}>{name}</span>
        <span className="block text-xs text-[var(--text-secondary)] line-clamp-2">{does}</span>
        <span className="mt-1.5 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-[var(--text-primary)]">
          {facts.filter(Boolean).map((f) => (
            <span key={f} className="min-w-0 break-words">
              {f}
            </span>
          ))}
          <span className="ml-auto inline-flex items-center gap-1 text-[var(--accent)]">
            {tx('Régler', 'Set')} <ChevronDown className={`w-3.5 h-3.5 ${open ? 'rotate-180' : ''}`} aria-hidden="true" />
          </span>
        </span>
      </span>
    </button>
    {onRemove && (
      <button
        type="button"
        onClick={onRemove}
        aria-label={tx(`Retirer ${name}`, `Remove ${name}`)}
        title={tx('Retirer', 'Remove')}
        className={`${btn.icon} absolute right-1.5 top-1.5`}
      >
        <X className="w-3.5 h-3.5" aria-hidden="true" />
      </button>
    )}
    {children}
  </li>
);

/** What has a sensible default: said in one line, opened in one click. */
const Fold: React.FC<{ id: string; title: string; value: string; open: boolean; onOpen: (id: string) => void; children: React.ReactNode }> = ({
  id,
  title,
  value,
  open,
  onOpen,
  children,
}) => (
  <section className={panel} aria-label={title}>
    <button
      type="button"
      onClick={() => onOpen(open ? '' : id)}
      aria-expanded={open}
      className="w-full min-h-10 flex items-center gap-2 px-4 py-2 text-left text-[13px]"
      data-testid={`open-${id}`}
    >
      <ChevronDown className={`w-4 h-4 shrink-0 text-[var(--text-secondary)] ${open ? '' : '-rotate-90'}`} aria-hidden="true" />
      <span className="shrink-0 font-medium text-[var(--text-primary)]">{title}</span>
      <span className="min-w-0 truncate text-[var(--text-secondary)]">{value}</span>
    </button>
    {open && <div className="px-4 pb-4 pt-1">{children}</div>}
  </section>
);

/** Everything already has a good value: it is there for whoever looks for it. */
const Optional: React.FC<{ on: boolean; children: React.ReactNode }> = ({ on, children }) =>
  on ? (
    <details className={`${panel} px-4 py-3`} data-testid="study-options">
      <summary className="min-h-6 leading-6 cursor-pointer text-[13px] text-[var(--text-primary)]">Options</summary>
      <div className="space-y-4 pt-3">{children}</div>
    </details>
  ) : (
    <>{children}</>
  );

export const NewStudy: React.FC<{
  catalog: ResearchCatalog;
  onCatalog: (c: ResearchCatalog) => void;
  agents: Agent[];
  models: AIModel[];
  projects: Project[];
  projectId?: string;
  /** A recipe to try: chosen from the start. */
  recipeId?: string;
  /** Written on the first screen: only what must be decided is shown, the rest is under “Options”. */
  start?: { need: string; entry: Entry };
  onCancel: () => void;
  onStarted: (s: ResearchStudy) => void;
}> = ({ catalog, onCatalog, agents, models, projects, projectId = '', recipeId = '', start, onCancel, onStarted }) => {
  const defaults = useAppStore((s) => s.modelDefaults);
  const [step, setStep] = useState(start ? 1 : 0);
  const [question, setQuestion] = useState(start?.need || '');
  const [documents, setDocuments] = useState<StudyDocument[]>([]);
  const [reading, setReading] = useState('');
  const [refused, setRefused] = useState<string[]>([]);
  const [place, setPlace] = useState<Place>({ kind: projectId ? 'existing' : start?.entry === 'project' ? 'new' : 'none', id: projectId, name: null });
  const project = place.kind === 'existing' ? place.id : '';
  /** `recipe`: who came with the kind of result, and goes with it. */
  const [team, setTeam] = useState<(ResearchDraftMember & { id: string; recipe?: boolean; added?: boolean })[]>([]);
  const [model, setModel] = useState('');
  /** For the searches and the reading of the sources; empty: one model does everything. */
  const [light, setLight] = useState('');
  /** Who checks, when the person chose it: it then joins the team. Otherwise the model that writes reads its work again. */
  const [judge, setJudge] = useState('');
  const [who, setWho] = useState(false);
  /** The questions were left aside; a second series was asked for. */
  const [skipped, setSkipped] = useState(false);
  const [second, setSecond] = useState<ResearchQuestion[] | null>(null);
  /** Who leads, when the person chose. Otherwise a model proposes and the code decides. */
  const [leads, setOrchestrator] = useState<'' | 'rules' | 'model' | 'hybrid'>('');
  /** Offered, and not wanted. */
  const [declined, setDeclined] = useState<string[]>([]);
  const [probes, setProbes] = useState<Record<string, ModelProbe>>({});
  const [lead, setLead] = useState('');
  // No limit of its own: a study goes to its end, unless the user wants to hold its time or its cost.
  const [cap, setCap] = useState(0);
  const [minutes, setMinutes] = useState(0);
  const [level, setLevel] = useState<ResearchLevel>('balanced');
  const [freedom, setFreedom] = useState(noFreedom);
  const [web, setWeb] = useState(true);
  const [useProject, setUseProject] = useState(true);
  /** Where the study may search besides the web: what OpenLab suggests for this question, then what the user changed. */
  const [bases, setBases] = useState<{ proposed: ResearchBaseBrief[]; others: ResearchBaseBrief[] }>({ proposed: [], others: [] });
  const [picked, setPicked] = useState<Record<string, boolean>>({});
  const [baseFault, setBaseFault] = useState('');
  const [adding, setAdding] = useState(false);
  /** The place an agent of the user is chosen for. */
  const [seat, setSeat] = useState<'' | 'writer' | 'developer'>('');
  const [lacks, setLacks] = useState<AgentLack[]>([]);
  /** Whose settings are open: one at a time. */
  const [tuned, setTuned] = useState('');
  const [teamName, setTeamName] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  /** Specialists proposed for the subject, unless the user prefers to choose alone. */
  const advice = useAdvice();
  const [answers, setAnswers] = useState<Answers>({});
  const questions = skipped ? [] : [...(advice.state?.questions || []), ...(second || [])];
  const withId = (m: ResearchDraftMember) => ({ ...m, id: crypto.randomUUID() });
  /** What it must give. */
  const ticks = useTicks(
    recipeId,
    start
      ? (guessed) =>
          resultsFor(
            start.entry,
            guessed,
            start.need,
            (catalog.recipes || []).map((r) => r.id)
          )
      : undefined
  );
  const recipes = catalog.recipes || [];
  const reported = ticks.ids.includes(REPORT);
  const shape = reported ? recipes.find((r) => r.id === ticks.form.id) : undefined;
  const others = ticks.ids.filter((id) => id !== REPORT);
  /** The recipe the study itself follows: the form of its report, or its only result. The others are made after it. */
  const recipe = reported ? shape : others.length === 1 ? recipes.find((r) => r.id === others[0]) : undefined;
  const after = recipe && !reported ? [] : others.map((id) => recipes.find((r) => r.id === id)).filter((r) => r !== undefined);
  /** The most demanding of the results decides how far the search goes. */
  const wantedLevel = (['deep', 'balanced', 'quick'] as const).find((l) =>
    ticks.ids.some((id) => (id === REPORT ? shape?.level || 'balanced' : recipes.find((r) => r.id === id)?.level) === l)
  );
  const [fold, setFold] = useState('');
  useEffect(() => {
    if (wantedLevel) setLevel(wantedLevel);
  }, [wantedLevel]);
  useEffect(() => {
    if (question.trim().length < 8) return;
    const wait = setTimeout(() => void ticks.ask(question), 500);
    return () => clearTimeout(wait);
  }, [question]);
  useEffect(() => {
    setTeam((l) => {
      const kept = l.filter((m) => !m.recipe);
      const more = catalog.experts.filter((x) => recipe?.specialists.includes(x.role) && !kept.some((m) => m.role === x.role));
      // A recipe of the user may name specialists of their own.
      const own = (catalog.mine || [])
        .filter((x) => recipe?.mine?.includes(x.id) && !kept.some((m) => m.spec_id === x.id))
        .map(({ id, name, does, mission, gives, words, method, checks, limits, sources, refs }) => ({
          role: 'custom',
          spec_id: id,
          name,
          does,
          mission,
          gives,
          words,
          method,
          checks,
          limits,
          sources,
          refs,
        }));
      const added = [...more, ...own].map((m) => ({ ...withId(m), recipe: true }));
      return added.length || kept.length < l.length ? [...kept, ...added] : l;
    });
  }, [recipe?.id]);
  const [propose, setPropose] = useState(() => localStorage.getItem('openlab.study.propose') !== 'no');

  // The default model may have been deleted, or its server turned off: another one takes its place.
  const spare = !model && !models.some((m) => m.fullId === defaults.any) ? spareModel(models) : '';
  /** Is there at least one that could answer? */
  const ready = models.some((m) => m.isLocal || m.hasKey);
  const main = model || spare || defaults.any || '';
  const used = models.find((m) => m.fullId === main);
  const nameOf = (id: string) => models.find((m) => m.fullId === id)?.name || id.split(':').slice(1).join(':') || tx('modèle à choisir', 'model to choose');
  // Enough for most subjects: the report is read again with its sources at the end, whoever is in the team.
  useEffect(() => {
    if (team.length || !catalog.base.length) return;
    const base = catalog.base.filter((r) => ['researcher', 'writer'].includes(r.role)).map(withId);
    setTeam((l) => (l.some((m) => !m.recipe) ? l : [...base, ...l]));
  }, [catalog]);
  const absent = catalog.base.filter((r) => !team.some((m) => m.role === r.role));
  /** Two more pairs of eyes on an application: who writes its examples, and who looks for what breaks it. */
  const making = ticks.ids.includes('application-complete');
  const SQUAD = ['checker', 'critic'];
  const squad = SQUAD.every((r) => team.some((m) => m.role === r));
  const setSquad = (on: boolean) =>
    setTeam((l) =>
      on
        ? [...l, ...catalog.base.filter((r) => SQUAD.includes(r.role) && !l.some((m) => m.role === r.role)).map(withId)]
        : l.filter((m) => !SQUAD.includes(m.role))
    );
  const small = absent.length > 0 && team.every((m) => BASE.includes(m.role));
  const modelOf = (m: ResearchDraftMember) => m.model || (m.role === 'researcher' ? light : '');
  const setChecks = (id: string) => {
    setJudge(id);
    setTeam((l) => {
      const rest = l.filter((m) => m.role !== 'checker');
      const checker = catalog.base.find((x) => x.role === 'checker');
      // For an application, it writes the examples too: a member of the team. Elsewhere it only judges the report (use.judge).
      return id && checker && making ? [...rest, { ...withId(checker), model: id }] : rest;
    });
  };
  const cardOf = (role: string) => [...catalog.base, ...catalog.experts].find((x) => x.role === role);
  /** An agent of the user in the place of who writes or codes; without it, the usual one. */
  const putAgent = (role: 'writer' | 'developer', a?: ResearchDraftMember) =>
    setTeam((l) => {
      const card = cardOf(role);
      const had = l.find((m) => m.role === role);
      const now = a
        ? { ...withId({ role, name: a.name, does: card?.does || '', mission: '', agent_id: a.agent_id, model: a.model || '' }) }
        : role === 'writer' && card
          ? withId(card)
          : null;
      if (!had) return now ? [...l, now] : l;
      return l.flatMap((m): typeof l => (m === had ? (now ? [now] : []) : [m]));
    });
  const builds = ticks.ids.some((id) => MAKES.includes(id));
  useEffect(
    () =>
      void api.modelProbes().then(
        (r) => setProbes(r.models),
        () => {}
      ),
    []
  );
  /** What a model of this team missed in its short trials: said, never decided. */
  const probeNote = (id: string) => {
    const p = probes[id];
    if (!p || p.state === 'tested') return [];
    const missed = [
      !p.json && tx('format strict', 'strict format'),
      !p.tools && tx('outils', 'tools'),
      !p.follows && tx('consignes précises', 'precise instructions'),
      !p.sums && tx('calcul simple', 'simple sum'),
    ].filter(Boolean);
    return [
      {
        name: tx('Ce modèle', 'This model'),
        reason: tx(
          `a raté un petit essai le ${new Date(p.at).toLocaleDateString('fr-FR')} : ${missed.join(', ')}`,
          `missed a short trial on ${new Date(p.at).toLocaleDateString('en-GB')}: ${missed.join(', ')}`
        ),
        fix: tx('Un autre modèle fera sans doute mieux ici.', 'Another model will probably do better here.'),
      },
    ];
  };
  const workers: Worker[] = [
    ...(builds && !team.some((m) => m.role === 'developer')
      ? [
          {
            id: 'developer',
            name: cardOf('developer')?.name || tx('Développeur', 'Developer'),
            does: cardOf('developer')?.does || '',
            model: '',
            onModel: (v: string) => {
              const card = cardOf('developer');
              if (v && card) setTeam((l) => [...l, { ...withId(card), model: v, added: true }]);
            },
            onAgent: () => setSeat('developer'),
          },
        ]
      : []),
    ...team
      .filter((m) => m.role !== 'checker')
      .map((m) => ({
        ...(m.role === 'writer' || (m.role === 'developer' && builds) ? { onAgent: () => setSeat(m.role as 'writer' | 'developer') } : {}),
        ...(m.agent_id && ['writer', 'developer'].includes(m.role)
          ? { place: cardOf(m.role)?.name || '', onBack: () => putAgent(m.role as 'writer' | 'developer') }
          : {}),
        lacks: [
          ...probeNote(m.model || main),
          ...(m.agent_id ? lacks.find((x) => x.agent_id === m.agent_id)?.items || [] : []),
          ...(['writer', 'developer'].includes(m.role) && weakest(m.model || main, [...team.map((x) => modelOf(x) || main), judge].filter(Boolean), models)
            ? [
                {
                  name: tx('Son modèle', 'Its model'),
                  reason: tx('c’est le plus petit de l’équipe, pour le travail le plus difficile', 'it is the smallest of the team, for the hardest work'),
                  fix: tx('Donnez-lui votre meilleur modèle.', 'Give it your best model.'),
                },
              ]
            : []),
        ],
        id: m.id,
        name: m.name,
        does: m.does || '',
        model: m.role === 'researcher' ? light : m.model || '',
        onModel: (v: string) => (m.role === 'researcher' ? setLight(v) : setTeam((l) => l.map((x) => (x.id === m.id ? { ...x, model: v } : x)))),
        ...(m.added ? { onRemove: () => setTeam((l) => l.filter((x) => x.id !== m.id)) } : {}),
      })),
    {
      id: 'checker',
      name: catalog.base.find((x) => x.role === 'checker')?.name || tx('Juge', 'Judge'),
      does: catalog.base.find((x) => x.role === 'checker')?.does || '',
      model: judge,
      onModel: setChecks,
    },
  ];
  // Something is built, and one agent of the user alone says that it codes: it is suggested first.
  const coder = builds && !team.some((m) => m.agent_id && m.role === 'developer') ? agents.find((a) => a.id === onlyCoder(agents)) : undefined;
  // From the engine: the ones its recipe names, then those the model thought of for this very subject.
  const suggested = [
    ...(coder
      ? [
          {
            kind: 'existing' as const,
            why: tx(
              'Votre agent sait coder : il peut écrire cette application avec son modèle et ses consignes.',
              'Your agent can code: it can write this application with its model and its instructions.'
            ),
            miss: '',
            member: {
              role: 'developer',
              name: coder.name,
              does: coder.mission.split('\n')[0],
              mission: '',
              agent_id: coder.id,
              model: coder.model,
            } as ResearchDraftMember,
          },
        ]
      : []),
    ...[recipe, ...after]
      .flatMap((x) => x?.suggests || [])
      .flatMap((x) => {
        const card = catalog.experts.find((y) => y.role === x.role);
        return card ? [{ kind: 'existing' as const, why: x.why, miss: '', member: card }] : [];
      }),
    ...(advice.state?.proposals || []),
  ]
    .filter((p) => !declined.includes(p.member.name))
    .filter((p, i, all) => !team.some((m) => m.name === p.member.name) && all.findIndex((x) => x.member.name === p.member.name) === i)
    .slice(0, 3);
  useEffect(() => {
    if (step !== 1) return;
    let here = true;
    api
      .chooseResearchBases(
        question,
        team.map((m) => ({ sources: m.sources }))
      )
      .then((r) => here && (setBases(r), setBaseFault('')))
      .catch((e: any) => here && (setBases({ proposed: [], others: [] }), setBaseFault(e.message || String(e))));
    return () => void (here = false);
  }, [step, team.flatMap((m) => m.sources || []).join()]);
  const extras = useExtras(question, step === 1 ? [...team, ...(advice.state?.proposals || []).map((p) => p.member)] : []);
  const guests = team.filter((m) => m.agent_id);
  const guestKey = guests.map((m) => `${m.agent_id}:${m.model}`).join() + web + freedom.level + (recipe?.id || '') + model;
  useEffect(() => {
    if (step !== 1 || !guests.length) return setLacks([]);
    let here = true;
    const later = setTimeout(
      () =>
        void api
          .lackingAgents({ team: guests, question, model: main, use: { web }, freedom, recipe: recipe?.id || '' })
          .then((r) => here && setLacks(r.agents))
          .catch(() => here && setLacks([])),
      300
    );
    return () => {
      here = false;
      clearTimeout(later);
    };
  }, [step, guestKey]);
  const isPicked = (b: ResearchBaseBrief) => picked[b.id] ?? (bases.proposed.includes(b) || Boolean(recipe?.sources?.includes(b.id)));
  const asked = [...bases.proposed, ...bases.others].filter(isPicked);

  const experts = team.filter((m) => !BASE.includes(m.role));
  // A model proposes, the code checks and decides (server/research/route.mjs), unless the person chose otherwise.
  const orchestrator = leads || 'hybrid';
  /** The online models of this team: where what they read goes. */
  const away = [...new Set([...team.map((m) => modelOf(m) || main), judge, orchestrator === 'rules' ? '' : lead || main])]
    .map((id) => models.find((m) => m.fullId === id))
    .filter((m) => m && !m.isLocal)
    .map((m) => `${m!.name} (${m!.providerName})`);
  const work = { pace: catalog.pace, tokens: catalog.tokens, question, documents: documents.length + (project && useProject ? 2 : 0) };
  const plain = team.map((m) => ({ role: m.role, model: modelOf(m) }));
  // Without a checker, the last reading is one more call for the model that writes: it counts as one of a critic.
  if (team.length && !team.some((m) => m.role === 'checker')) plain.push({ role: 'critic', model: team.find((m) => m.role === 'writer')?.model || '' });
  // Each part of a long report is searched, written and checked apart.
  if (shape?.outline)
    for (let i = 0; i < 3 * (ticks.form.outline?.length || 8); i++) plain.push({ role: 'critic', model: team.find((m) => m.role === 'writer')?.model || '' });
  const base = estimate(plain, level, models, main, work);
  // Each result: what it really took here with this model, or nothing is said of it.
  const made = reported ? after : others.map((id) => recipes.find((r) => r.id === id)).filter((r) => r !== undefined);
  const writer = team.find((m) => m.role === 'writer')?.model || main;
  const timeOf = (id: string) => catalog.timed?.[`${id}|${writer}`];
  const untimed = made.filter((r) => !timeOf(r.id)).map((r) => r.name);
  const e = { ...base, minutes: base.minutes + Math.round(made.reduce((n, r) => n + (timeOf(r.id) || 0), 0) / 60) };
  // Very long: what would really shorten it, in one click each. The study can also be launched as it is.
  const long = e.timed && e.minutes > VERY_LONG;
  const fewer = long ? team.filter((m) => ['researcher', 'checker', 'writer'].includes(m.role) || experts.slice(0, 2).includes(m)) : team;
  const lighter = estimate(fewer, level, models, main, work).minutes;
  const faster = long
    ? models
        .filter((m) => m.isLocal && m.fullId !== main && m.fit?.verdict === 'fits' && m.fit.speed === 'fast')
        .map((m) => ({
          m,
          ...estimate(
            team.map((x) => ({ role: x.role, model: m.fullId })),
            level,
            models,
            m.fullId,
            work
          ),
        }))
        .filter((x) => x.timed && x.minutes <= e.minutes / 2)
        // The largest of those that go fast enough: a tiny one would write a poor report.
        .sort((a, b) => (b.m.sizeBytes || 0) - (a.m.sizeBytes || 0))[0]
    : undefined;
  const warnings = [
    light &&
      light !== main &&
      used?.isLocal &&
      models.find((m) => m.fullId === light)?.isLocal &&
      tx(
        'Deux modèles de cet ordinateur se relaient en mémoire : l’étude peut être plus lente qu’avec un seul.',
        'Two models of this computer take turns in memory: the study can be slower than with one.'
      ),
    experts.length > SOFT_LIMIT &&
      tx(
        `${experts.length} agents : l’étude sera plus lente et plus coûteuse, sans être forcément meilleure.`,
        `${experts.length} agents: the study will be slower and costlier, not always better.`
      ),
    minutes > 0 &&
      e.timed &&
      e.minutes > minutes &&
      tx(
        `Durée estimée : ${about(e.minutes)}, plus que votre maximum de ${minutes} min. Laissez la durée vide pour aller jusqu’au bout ; sinon, l’étude passera au rapport avant d’avoir tout fait, et vous pourrez la continuer ensuite.`,
        `Estimated time: ${about(e.minutes)}, over your maximum of ${minutes} min. Leave the time empty to go to the end; otherwise the study will move to the report before doing everything, and you can go on with it later.`
      ),
    cap > 0 &&
      e.priced &&
      e.usd > cap &&
      tx('Le coût estimé dépasse votre budget : l’étude s’arrêtera au budget.', 'The estimated cost is over your budget: the study will stop at the budget.'),
    !used && tx('Aucun modèle par défaut : choisissez le modèle de l’équipe.', 'No default model: choose the model of the team.'),
  ].filter(Boolean) as string[];

  const STEPS = [tx('Votre sujet', 'Your subject'), tx('Lancer', 'Launch')];
  const examples = [
    tx('Comment les commerces de proximité utilisent-ils les réseaux sociaux dans ma région ?', 'How do local shops use social networks in my region?'),
    tx('Vaut-il mieux louer ou acheter une voiture électrique pour une famille ?', 'Is it better to lease or buy an electric car for a family?'),
    tx('Quelles sont les démarches et les aides pour rénover un logement ancien ?', 'What are the steps and grants to renovate an old home?'),
  ];
  const launch = async () => {
    setBusy(true);
    setError('');
    try {
      // Once, and only if something was answered: an answer may open a point that matters.
      if (start && !skipped && !second && questions.some((x) => answers[x.q]?.length)) {
        const more = await api
          .askMoreResearch({ question, model: main, answered: preciseOf(questions, answers).filter((x) => !x.assumed) })
          .catch(() => ({ questions: [] }));
        setSecond(more.questions);
        if (more.questions.length) return setBusy(false);
      }
      const { study } = await api.createResearch({
        question,
        project_id: project,
        new_project: newName(place, question),
        documents,
        team: team.map(({ id: _i, recipe: _r, added: _j, ...m }) => ({ ...m, model: modelOf(m) || model || spare })),
        results: ticks.choices(recipes),
        orchestrator,
        orchestrator_model: lead || model || spare,
        level,
        freedom,
        cap_usd: cap,
        max_minutes: minutes,
        about_minutes: e.timed ? e.minutes : 0,
        use: {
          web,
          project: useProject,
          light,
          check: true,
          // One writer for the whole report, whoever is in the team: it reads their notes (write.mjs).
          solo: true,
          // The one who leads gives the missions, and nobody is made to talk again.
          ...(orchestrator === 'model' ? { plan_only: true } : {}),
          ...(judge && !team.some((m) => m.role === 'checker') ? { judge } : {}),
          ...(start ? { readers: true } : {}),
          ...(start?.entry === 'project' ? { path: pathFor(question) } : {}),
          bases: asked.map((b) => b.id),
          precise: preciseOf([...(advice.state?.questions || []), ...(second || [])], skipped ? {} : answers),
        },
      });
      onStarted(study);
    } catch (err: any) {
      setError(err.message || String(err));
      setBusy(false);
    }
  };
  const prepare = () => {
    void ticks.ask(question);
    // Without a model, the answer says so, and the basic team stays.
    if (propose)
      void advice.ask(
        question,
        documents.map((d) => d.name),
        main,
        start ? [] : [...after, recipe].flatMap((r) => r?.ask || []).map((a) => a.text),
        !start
          ? ''
          : start.entry === 'atelier'
            ? tx(
                'Une application web gratuite, pour un seul ordinateur, construite par OpenLab. Le format, le budget et la technique sont fixés.',
                'A free web application, for a single computer, built by OpenLab. The format, the budget and the technique are set.'
              )
            : tx('Un document écrit avec ses sources, en Word et en PDF.', 'A written document with its sources, in Word and PDF.')
      );
    else advice.forget();
  };
  const next = () => {
    if (step === 0) prepare();
    setStep(step + 1);
  };
  useEffect(() => {
    if (start) prepare();
  }, []);
  const label = 'block text-[13px] font-medium text-[var(--text-primary)]';
  const change = (id: string, patch: Partial<ResearchDraftMember>) => setTeam((l) => l.map((m) => (m.id === id ? { ...m, ...patch } : m)));

  return (
    <Screen
      title={start ? ENTRIES().find((x) => x.id === start.entry)?.name || '' : tx('Nouvelle étude', 'New study')}
      context={
        start && step === 1
          ? question
          : tx(
              'Écrivez votre idée ou votre question et cochez ce que vous voulez recevoir. Une équipe cherche, vérifie, puis le prépare.',
              'Write your idea or your question and tick what you want to receive. A team searches, checks, then prepares it.'
            )
      }
      width={who ? 'max-w-5xl xl:max-w-none lg:pr-[25rem]' : 'max-w-5xl'}
      testId="new-study"
    >
      {(!start || step === 0) && (
        <ol className="flex flex-wrap gap-x-6 gap-y-1 text-[13px]">
          {STEPS.map((s, i) => (
            <li
              key={s}
              aria-current={i === step ? 'step' : undefined}
              className={i === step ? 'font-medium text-[var(--text-primary)] border-b-2 border-[var(--accent)] pb-1' : 'text-[var(--text-secondary)] pb-1'}
            >
              {i + 1}. {s}
            </li>
          ))}
        </ol>
      )}

      {step === 0 && (
        <div className="space-y-4" data-testid="step-subject">
          <div className="space-y-1.5">
            <label htmlFor="st-q" className={label}>
              {tx('Que voulez-vous étudier ?', 'What do you want to study?')}
            </label>
            <textarea
              id="st-q"
              rows={4}
              maxLength={4000}
              value={question}
              onChange={(ev) => setQuestion(ev.target.value)}
              placeholder={tx('Écrivez votre question en une phrase, comme à un ami.', 'Write your question in one sentence, as to a friend.')}
              className={field}
            />
            <div className="flex flex-wrap gap-1.5">
              {examples.map((x) => (
                <button
                  key={x}
                  type="button"
                  onClick={() => setQuestion(x)}
                  className="text-left px-2 py-1 min-h-6 rounded-md border border-[var(--border-subtle)] text-xs text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
                >
                  {x}
                </button>
              ))}
            </div>
          </div>
          {recipes.length > 0 && <TickList recipes={recipes} ticks={ticks} />}
          <div className="space-y-1.5">
            <span className={label}>{tx('Vos documents (facultatif)', 'Your documents (optional)')}</span>
            <label className={`${btn.secondary} cursor-pointer w-fit`}>
              <Paperclip className="w-4 h-4" aria-hidden="true" /> {tx('Ajouter des documents', 'Add documents')}
              <input
                type="file"
                multiple
                className="sr-only"
                data-testid="study-files"
                onChange={async (ev) => {
                  const out = await filesToDocuments(ev.target.files, model || defaults?.any || '', setReading);
                  setDocuments((all) => [...all, ...out.documents].slice(0, 10));
                  setRefused(out.refused);
                }}
              />
            </label>
            {(reading || refused.length > 0) && (
              <p
                role="status"
                className={`text-xs whitespace-pre-line ${reading ? 'text-[var(--text-secondary)]' : 'text-[var(--danger)]'}`}
                data-testid="study-reading"
              >
                {reading ? tx(`Lecture : ${reading}`, `Reading: ${reading}`) : refused.join('\n')}
              </p>
            )}
            <ul className="space-y-1">
              {documents.map((d, i) => (
                <li key={`${d.name}${i}`} className="flex items-center gap-2 text-[13px] text-[var(--text-primary)]">
                  <FileLogo name={d.name} small /> {d.name}
                  <button
                    type="button"
                    onClick={() => setDocuments(documents.filter((_d, k) => k !== i))}
                    aria-label={tx(`Retirer ${d.name}`, `Remove ${d.name}`)}
                    className={btn.icon}
                  >
                    <X className="w-3.5 h-3.5" aria-hidden="true" />
                  </button>
                </li>
              ))}
            </ul>
          </div>
          <label className="flex items-start gap-2 min-h-6 text-[13px] text-[var(--text-primary)]">
            <input
              type="checkbox"
              checked={propose}
              data-testid="study-propose"
              onChange={(ev) => (setPropose(ev.target.checked), localStorage.setItem('openlab.study.propose', ev.target.checked ? 'yes' : 'no'))}
              className="mt-0.5 accent-[var(--accent)]"
            />
            <span>
              {tx('Me proposer des agents pour ce sujet, et me demander ce qui manque', 'Suggest agents for this subject, and ask me what is missing')}
              <span className="block text-xs text-[var(--text-secondary)]">
                {used
                  ? tx(
                      `Un appel à ${used.name}${used.isLocal ? ', sur cet ordinateur' : ', en ligne'} : il lit votre sujet et le nom de vos documents, pas leur contenu.`,
                      `One call to ${used.name}${used.isLocal ? ', on this computer' : ', online'}: it reads your subject and the names of your documents, not what they hold.`
                    )
                  : tx(
                      'Un appel au modèle par défaut : il lit votre sujet et le nom de vos documents, pas leur contenu.',
                      'One call to the default model: it reads your subject and the names of your documents, not what they hold.'
                    )}
              </span>
            </span>
          </label>
        </div>
      )}

      {step === 1 && (
        <div className="space-y-4" data-testid="step-launch">
          {(!start || documents.length > 0) && (
            <p className="text-[13px] text-[var(--text-primary)]" data-testid="launch-subject">
              {question}
              {documents.length > 0 && (
                <span className="block text-xs text-[var(--text-secondary)]">
                  Documents{tx(' : ', ': ')}
                  {documents.map((d) => d.name).join(', ')}
                </span>
              )}
            </p>
          )}
          {start ? (
            <section className={`${panel} p-4 space-y-1`} data-testid="will-get">
              <h2 className="text-sm font-semibold text-[var(--text-primary)]">{tx('Ce que vous recevrez', 'What you will receive')}</h2>
              {ticks.ids.map((id) => {
                const r = recipes.find((x) => x.id === (id === REPORT ? ticks.form.id : id));
                return (
                  <p key={id} className="text-[13px] text-[var(--text-primary)]" data-wanted={id}>
                    {id === REPORT && start.entry === 'project'
                      ? tx('1. Une étude avec ses sources', '1. A study with its sources')
                      : id === REPORT
                        ? tx('Une réponse claire avec ses sources, en Word et en PDF', 'A clear answer with its sources, in Word and PDF')
                        : id === 'application-complete'
                          ? tx('Une application prête à ouvrir sur votre ordinateur', 'An application ready to open on your computer')
                          : `${r?.name}${tx(' : ', ': ')}${r?.gives}`}
                  </p>
                );
              })}
              {start.entry === 'project' && (
                <ol className="list-decimal pl-5 pt-1 text-[13px] text-[var(--text-primary)]" start={2}>
                  {pathFor(question).map((id) => (
                    <li key={id}>{recipes.find((x) => x.id === id)?.name}</li>
                  ))}
                </ol>
              )}
              {start.entry === 'project' && (
                <p className="text-xs text-[var(--text-secondary)]">
                  {tx(
                    'L’étude d’abord. Chaque étape suivante attend votre clic, et tout est rangé dans un projet.',
                    'The study first. Each next step waits for your click, and everything is kept in a project.'
                  )}
                </p>
              )}
            </section>
          ) : (
            <Wanted recipes={recipes} ticks={ticks} question={question} documents={documents.map((d) => d.name)} model={main} onBack={() => setStep(0)} />
          )}
          {start && !skipped && advice.state?.busy && (
            <p className="flex items-center gap-2 text-[13px] text-[var(--text-secondary)]" role="status" data-testid="questions-busy">
              <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" />{' '}
              {tx(
                'Je lis votre demande pour voir s’il me manque quelque chose. Vous pouvez déjà lancer.',
                'Reading your request to see if something is missing. You can already start.'
              )}
            </p>
          )}
          {questions.length > 0 && (
            <Questions questions={questions} answers={answers} onChange={setAnswers} onSkip={start ? () => setSkipped(true) : undefined} />
          )}
          {start && used && <WhoLine workers={workers} models={models} open={who} onOpen={setWho} />}
          {start && !used && (
            <div className={`${panel} p-4 space-y-2`} data-testid="study-no-model">
              <p className="text-[13px] text-[var(--text-primary)]">
                {ready
                  ? tx(
                      'Aucun modèle gratuit n’est prêt. Choisissez celui qui fera le travail, ou ajoutez-en un.',
                      'No free model is ready. Choose the one that will do the work, or add one.'
                    )
                  : tx(
                      'Il faut un modèle pour travailler, et aucun n’est installé. Ajoutez-en un, puis revenez ici : votre texte est gardé.',
                      'A model is needed to work, and none is installed. Add one, then come back here: your text is kept.'
                    )}
              </p>
              {ready && (
                <ModelPicker
                  label={tx('Modèle', 'Model')}
                  models={models}
                  value={model}
                  onChange={setModel}
                  empty={{ label: tx('Choisir un modèle', 'Choose a model') }}
                />
              )}
              <button
                type="button"
                onClick={() => window.dispatchEvent(new Event('openlab:open-local-models'))}
                className={ready ? btn.secondary : btn.primary}
                data-testid="study-add-model"
              >
                <Plus className="w-4 h-4" aria-hidden="true" /> {tx('Ajouter un modèle', 'Add a model')}
              </button>
            </div>
          )}
          <Optional on={Boolean(start)}>
            {start && (
              <Wanted recipes={recipes} ticks={ticks} question={question} documents={documents.map((d) => d.name)} model={main} onBack={() => setStep(0)} />
            )}
            <div className={`${panel} p-4 grid gap-4 md:grid-cols-2`}>
              <div className="space-y-1.5">
                {!start && <ModelPicker testId="study-model" label={tx('Modèle', 'Model')} models={models} value={model} onChange={setModel} empty="default" />}
                {used && (
                  <p className="text-xs text-[var(--text-secondary)]" data-testid="study-model-where">
                    {used.isLocal
                      ? tx('Sur cet ordinateur : un résultat après l’autre.', 'On this computer: one result after the other.')
                      : tx(
                          'En ligne : votre sujet et les sources lui sont envoyés. Plusieurs résultats à la fois quand c’est sûr.',
                          'Online: your subject and the sources are sent to it. Several results at once when it is safe.'
                        )}
                  </p>
                )}
              </div>
              <div className="space-y-1 text-[13px] text-[var(--text-primary)]" data-testid="study-estimate">
                <span className={label}>{tx('Coût et durée', 'Cost and time')}</span>
                <p>
                  {e.usd > 0 && !e.priced
                    ? tx(
                        'Coût : pas encore mesuré avec vos études. Il s’affiche au fur et à mesure.',
                        'Cost: not measured yet with your studies. It is shown as it goes.'
                      )
                    : `${tx('Coût :', 'Cost:')} ${costText(e)}`}
                </p>
                <p>
                  {e.timed
                    ? tx(`Durée : environ ${about(e.minutes)}, d’après vos études précédentes.`, `Time: about ${about(e.minutes)}, from your earlier studies.`)
                    : tx('Durée : pas encore mesurée avec ce modèle.', 'Time: not measured yet with this model.')}
                </p>
                {e.timed && untimed.length > 0 && (
                  <p className="text-xs text-[var(--text-secondary)]">
                    {tx(`En plus, jamais mesuré ici : ${untimed.join(', ')}.`, `On top of it, never measured here: ${untimed.join(', ')}.`)}
                  </p>
                )}
              </div>
              {long && (
                <div className="md:col-span-2 flex flex-wrap items-center gap-2 text-[13px] text-[var(--text-primary)]" data-testid="study-long">
                  <span className="flex-1 basis-64">
                    {tx(
                      'Cette étude sera longue. Vous pouvez la lancer telle quelle, ou la raccourcir :',
                      'This study will be long. You can launch it as it is, or shorten it:'
                    )}
                  </span>
                  {fewer.length < team.length && lighter < e.minutes && (
                    <button type="button" onClick={() => setTeam(fewer)} className={btn.secondary} data-testid="study-fewer">
                      {tx(`Équipe réduite, environ ${about(lighter)}`, `Smaller team, about ${about(lighter)}`)}
                    </button>
                  )}
                  {faster && (
                    <button
                      type="button"
                      onClick={() => (setModel(faster.m.fullId), setLight(''), setTeam((l) => l.map((m) => ({ ...m, model: '' }))))}
                      className={btn.secondary}
                      data-testid="study-faster"
                    >
                      {tx(`${faster.m.name}, environ ${about(faster.minutes)}`, `${faster.m.name}, about ${about(faster.minutes)}`)}
                    </button>
                  )}
                </div>
              )}
              {warnings.map((w) => (
                <p key={w} className="md:col-span-2 text-xs text-[var(--warning)]">
                  {w}
                </p>
              ))}
            </div>
            <div className="space-y-1.5">
              <p className={label} aria-hidden="true">
                {tx('Liberté de l’équipe', 'Freedom of the team')}
              </p>
              <LevelChoice
                wide
                name="study-freedom"
                legend={tx('Liberté de l’équipe', 'Freedom of the team')}
                value={freedom.level}
                onChange={(l) => setFreedom({ ...freedom, level: l })}
              />
            </div>
            {freedom.level === 'read' && (
              <p className="text-xs text-[var(--warning)]">
                {tx(
                  'L’équipe ne lancera aucun programme : pas de calcul, ni de fichier Excel ou PDF.',
                  'The team will run no program: no calculation, and no Excel or PDF file.'
                )}
              </p>
            )}
            {!start && making && (
              <div className="space-y-1">
                <label className="flex items-center gap-2 min-h-6 text-[13px] font-medium text-[var(--text-primary)]">
                  <input
                    type="checkbox"
                    checked={squad}
                    onChange={(ev) => setSquad(ev.target.checked)}
                    className="w-4 h-4 shrink-0 accent-[var(--accent)]"
                    aria-describedby="team-mode"
                    data-testid="team-mode"
                  />
                  {tx('Mode Équipe', 'Team mode')}
                </label>
                <p id="team-mode" className="pl-6 text-xs text-[var(--text-secondary)]">
                  {tx(
                    'Un juge écrit les exemples avant le code, et un contradicteur relit la fiche avant la construction. Plus long. Vous choisissez le modèle de chacun dans « Agents ».',
                    'A judge writes the examples before the code, and a contradictor reads the sheet before it is built. Takes longer. You choose the model of each one in “Agents”.'
                  )}
                </p>
              </div>
            )}
            {freedom.level === 'free' && making && (
              <p className="text-xs text-[var(--text-secondary)]" data-testid="free-application">
                {tx(
                  'L’application sera construite sans attendre votre accord sur sa fiche. Ses paquets seront téléchargés depuis registry.npmjs.org seulement, dans une boîte fermée.',
                  'The application will be built without waiting for your agreement on its sheet. Its packages will be downloaded from registry.npmjs.org only, in a closed box.'
                )}
              </p>
            )}
            {!start && (
              <Fold
                id="team"
                title={tx('Agents', 'Agents')}
                value={[
                  team.map((m) => m.name).join(', '),
                  advice.state?.busy
                    ? tx('propositions en cours…', 'suggestions on their way…')
                    : advice.state?.proposals.length
                      ? tx(`${advice.state.proposals.length} proposé(s)`, `${advice.state.proposals.length} suggested`)
                      : '',
                ]
                  .filter(Boolean)
                  .join(' · ')}
                open={fold === 'team'}
                onOpen={setFold}
              >
                <div className="space-y-4" data-testid="step-team">
                  <div className="max-w-md">
                    <ModelPicker
                      testId="study-light-model"
                      label={tx('Modèle léger, pour chercher et lire les sources (facultatif)', 'Light model, to search and read the sources (optional)')}
                      models={models}
                      value={light}
                      onChange={setLight}
                      empty={{ label: tx('Le même pour tout', 'The same for everything') }}
                    />
                  </div>
                  <ul className="grid grid-cols-[repeat(auto-fill,minmax(15.5rem,1fr))] gap-2.5" data-testid="team-cards">
                    <MemberCard
                      id="orchestrator"
                      testId="orchestrator"
                      open={tuned === 'orchestrator'}
                      onOpen={setTuned}
                      face={<Workflow className="w-8 h-8 p-1.5 rounded-full bg-[var(--bg-surface-hover)] text-[var(--accent)] shrink-0" aria-hidden="true" />}
                      name={tx('Orchestrateur', 'Orchestrator')}
                      does={tx('Répartit le travail et suit l’avancement.', 'Splits the work and follows the progress.')}
                      facts={[
                        orchestrator === 'rules'
                          ? tx('le code seul, gratuit', 'the code alone, free')
                          : `${orchestrator === 'hybrid' ? tx('hybride', 'both') : tx('un modèle', 'a model')} · ${nameOf(lead || main)}`,
                      ]}
                    />
                    {team.map((m) => {
                      const Icon = EXPERT_ICON[m.role];
                      const own = models.find((x) => x.fullId === (m.model || main));
                      return (
                        <MemberCard
                          key={m.id}
                          id={m.id}
                          role={m.role}
                          open={tuned === m.id}
                          onOpen={setTuned}
                          face={
                            Icon ? (
                              <Icon className="w-8 h-8 p-1.5 rounded-full bg-[var(--bg-surface-hover)] text-[var(--accent)] shrink-0" aria-hidden="true" />
                            ) : (
                              <Face name={m.name} />
                            )
                          }
                          name={m.name}
                          does={m.does}
                          facts={[
                            modelOf(m) ? nameOf(modelOf(m)) : tx('modèle de l’équipe', 'model of the team'),
                            adjustable(own) && m.reasoning ? tx(`réflexion : ${levelLabel(m.reasoning)}`, `thinking: ${levelLabel(m.reasoning)}`) : '',
                            m.level && m.level !== freedom.level ? levelText(m.level)[0].toLowerCase() : '',
                          ]}
                          onRemove={() => (setTeam(team.filter((x) => x.id !== m.id)), tuned === m.id && setTuned(''))}
                        >
                          <ExtraLines member={m} extras={extras} onChange={(patch) => change(m.id, patch)} />
                        </MemberCard>
                      );
                    })}
                  </ul>
                  {(tuned === 'orchestrator' || team.some((m) => m.id === tuned)) && (
                    <section className={`${panel} !border-[var(--accent)] p-4 space-y-3`} data-testid="member-settings" aria-label={tx('Réglages', 'Settings')}>
                      <header className="flex items-center gap-3">
                        <h2 className="flex-1 text-[13px] font-semibold text-[var(--text-primary)]">
                          {tx('Réglages de', 'Settings of')}{' '}
                          {tuned === 'orchestrator' ? tx('l’orchestrateur', 'the orchestrator') : team.find((m) => m.id === tuned)!.name}
                        </h2>
                        <button type="button" onClick={() => setTuned('')} aria-label={tx('Fermer les réglages', 'Close the settings')} className={btn.icon}>
                          <X className="w-4 h-4" aria-hidden="true" />
                        </button>
                      </header>
                      {tuned === 'orchestrator' ? (
                        <div className="grid gap-4 md:grid-cols-2">
                          <label className="space-y-1.5">
                            <span className={label}>{tx('Comment il répartit', 'How it splits')}</span>
                            <select
                              value={orchestrator}
                              onChange={(ev) => setOrchestrator(ev.target.value as 'rules' | 'model' | 'hybrid')}
                              aria-label={tx('Type d’orchestrateur', 'Kind of orchestrator')}
                              className={field}
                            >
                              <option value="hybrid">
                                {tx('Hybride (recommandé) : un modèle propose, le code vérifie', 'Both (recommended): a model proposes, the code checks')}
                              </option>
                              <option value="rules">{tx('Le code seul : gratuit et prévisible', 'The code alone: free and predictable')}</option>
                              <option value="model">
                                {tx('Un modèle : il écrit le plan, vous le voyez avant', 'A model: it writes the plan, you see it first')}
                              </option>
                            </select>
                            {orchestrator === 'model' && (
                              <span className="block text-xs text-[var(--text-secondary)]">
                                {tx(
                                  'Il peut mal répartir. Les droits, les budgets et les vérifications restent ceux du code.',
                                  'It may split badly. The rights, the budgets and the checks stay those of the code.'
                                )}
                              </span>
                            )}
                          </label>
                          {orchestrator !== 'rules' && (
                            <ModelPicker
                              label={tx('Son modèle', 'Its model')}
                              models={models}
                              value={lead}
                              onChange={setLead}
                              empty={{ label: tx('Celui de l’équipe', 'The one of the team') }}
                            />
                          )}
                        </div>
                      ) : (
                        team
                          .filter((m) => m.id === tuned)
                          .map((m) => (
                            <div key={m.id} className="grid gap-4 md:grid-cols-2">
                              <ModelPicker
                                label={tx('Son modèle', 'Its model')}
                                models={models}
                                value={m.model || ''}
                                onChange={(v) => change(m.id, { model: v })}
                                empty={{ label: tx('Celui de l’équipe', 'The one of the team') }}
                              />
                              <ReasoningPicker
                                model={models.find((x) => x.fullId === (m.model || main))}
                                value={m.reasoning || ''}
                                onChange={(reasoning) => change(m.id, { reasoning })}
                              />
                            </div>
                          ))
                      )}
                    </section>
                  )}
                  {advice.state && (
                    <Advice
                      state={advice.state}
                      onChange={advice.change}
                      taken={(m) => team.some((x) => (m.spec_id ? x.spec_id === m.spec_id : m.role !== 'custom' && x.role === m.role))}
                      onAccept={(m) => setTeam((l) => [...l, withId(m)])}
                      extras={extras}
                    />
                  )}
                  <TeamExtras extras={extras} />
                  <div className="flex flex-wrap items-center gap-2">
                    <button type="button" onClick={() => setAdding(true)} className={btn.secondary} data-testid="add-specialist-open">
                      <Plus className="w-4 h-4" aria-hidden="true" /> {tx('Ajouter un agent', 'Add an agent')}
                    </button>
                    {absent.length > 0 && (
                      <button
                        type="button"
                        // In the usual order, with what was already set for those who are there.
                        onClick={() =>
                          setTeam((l) => [
                            ...catalog.base.map((r) => l.find((m) => m.role === r.role) || withId(r)),
                            ...l.filter((m) => !BASE.includes(m.role)),
                          ])
                        }
                        className={btn.secondary}
                        data-testid="add-all-roles"
                      >
                        <Plus className="w-4 h-4" aria-hidden="true" /> {tx('Ajouter tous les rôles', 'Add every role')}
                      </button>
                    )}
                    {catalog.teams.length > 0 && (
                      <select
                        value=""
                        aria-label={tx('Reprendre une équipe enregistrée', 'Use a saved team')}
                        onChange={(ev) => setTeam((catalog.teams.find((t) => t.id === ev.target.value)?.team || []).map(withId))}
                        className={`${field} !w-auto`}
                        data-testid="saved-teams"
                      >
                        <option value="">{tx('Reprendre une équipe…', 'Use a saved team…')}</option>
                        {catalog.teams.map((t) => (
                          <option key={t.id} value={t.id}>
                            {t.name}
                          </option>
                        ))}
                      </select>
                    )}
                  </div>
                  {small && (
                    <p className="text-xs text-[var(--text-secondary)]" data-testid="small-team">
                      {tx(
                        'Une petite équipe suffit souvent, et va plus vite. À la fin, un modèle relit le rapport phrase par phrase avec ses sources. Ajoutez des rôles ou des agents si le sujet le demande.',
                        'A small team is often enough, and goes faster. At the end, a model reads the report again with its sources, sentence by sentence. Add roles or agents if the subject needs them.'
                      )}
                    </p>
                  )}
                  <details>
                    <summary className="min-h-6 text-xs text-[var(--text-secondary)] cursor-pointer w-fit">
                      {tx('Garder cette équipe pour une prochaine étude', 'Keep this team for a next study')}
                    </summary>
                    <div className="flex flex-wrap items-center gap-2 pt-2">
                      <input
                        value={teamName}
                        maxLength={80}
                        onChange={(ev) => setTeamName(ev.target.value)}
                        aria-label={tx('Nom de l’équipe', 'Name of the team')}
                        placeholder={tx('Mon équipe', 'My team')}
                        className={`${field} !w-56`}
                      />
                      <button
                        type="button"
                        disabled={!teamName.trim() || !team.length}
                        className={btn.secondary}
                        onClick={async () => {
                          try {
                            onCatalog({
                              ...catalog,
                              teams: (
                                await api.saveResearchTeam(
                                  teamName,
                                  team.map(({ id: _i, ...m }) => m)
                                )
                              ).teams,
                            });
                            setTeamName('');
                          } catch (err: any) {
                            setError(err.message || String(err));
                          }
                        }}
                      >
                        {tx('Enregistrer', 'Save')}
                      </button>
                      {catalog.teams.map((t) => (
                        <span key={t.id} className="inline-flex items-center gap-1 text-xs text-[var(--text-secondary)]">
                          {t.name}
                          <button
                            type="button"
                            aria-label={tx(`Oublier l’équipe ${t.name}`, `Forget the team ${t.name}`)}
                            className={btn.icon}
                            onClick={async () => onCatalog({ ...catalog, teams: (await api.deleteResearchTeam(t.id)).teams })}
                          >
                            <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                          </button>
                        </span>
                      ))}
                    </div>
                  </details>
                  {after.some((r) => r.specialists.length > 0) && (
                    <p className="text-xs text-[var(--text-secondary)]" data-testid="with-results">
                      {tx('Viennent avec leur résultat :', 'Come with their result:')}{' '}
                      {after
                        .filter((r) => r.specialists.length)
                        .map(
                          (r) =>
                            `${catalog.experts
                              .filter((x) => r.specialists.includes(x.role))
                              .map((x) => x.name)
                              .join(', ')} (${r.name})`
                        )
                        .join(' ; ')}
                    </p>
                  )}
                </div>
              </Fold>
            )}
            <Fold
              id="sources"
              title="Sources"
              value={
                [
                  web && tx('le web', 'the web'),
                  ...asked.map((b) => b.name),
                  documents.length > 0 && tx('vos documents', 'your documents'),
                  project && useProject && tx('le projet', 'the project'),
                ]
                  .filter(Boolean)
                  .join(', ') || tx('aucune recherche', 'no search')
              }
              open={fold === 'sources'}
              onOpen={setFold}
            >
              <fieldset className="space-y-1">
                <legend className="sr-only">{tx('Sources autorisées', 'Allowed sources')}</legend>
                <label className="flex items-center gap-2 min-h-6 text-[13px] text-[var(--text-primary)]">
                  <input type="checkbox" checked={web} onChange={(ev) => setWeb(ev.target.checked)} className="accent-[var(--accent)]" />{' '}
                  {tx('Le web, avec le moteur de recherche que vous avez choisi', 'The web, with the search engine you chose')}
                </label>
                {(['proposed', 'others'] as const).map((which) => {
                  const rows = bases[which].map((b) => (
                    <label key={b.id} title={b.privacy} className="flex items-start gap-2 min-h-6 text-[13px] text-[var(--text-primary)]" data-base={b.id}>
                      <input
                        type="checkbox"
                        checked={isPicked(b)}
                        onChange={(ev) => setPicked({ ...picked, [b.id]: ev.target.checked })}
                        className="mt-1 accent-[var(--accent)]"
                      />
                      <span>
                        {b.name} <span className="text-xs text-[var(--text-secondary)]">{b.about}</span>
                      </span>
                    </label>
                  ));
                  return which === 'proposed' || !rows.length ? (
                    <React.Fragment key={which}>{rows}</React.Fragment>
                  ) : (
                    <details key={which}>
                      <summary className="min-h-6 leading-6 text-xs text-[var(--text-secondary)] cursor-pointer w-fit">
                        {tx(`Autres sources (${rows.length})`, `Other sources (${rows.length})`)}
                      </summary>
                      <div className="pt-1 space-y-1">{rows}</div>
                    </details>
                  );
                })}
                {(asked.length > 0 || web) && (
                  <p className="text-xs text-[var(--text-secondary)]" data-testid="study-where">
                    {tx('Les mots des recherches seront envoyés à', 'The words of the searches will be sent to')} :{' '}
                    {[web && tx('votre moteur web', 'your web engine'), ...asked.map((b) => b.name)].filter(Boolean).join(', ')}.{' '}
                    {asked.length > 0 &&
                      tx('Chaque question va aux plus utiles d’entre elles, cinq au plus.', 'Each question goes to the most useful of them, five at most.')}
                  </p>
                )}
                {baseFault && <p className="text-xs text-[var(--warning)]">{baseFault}</p>}
                {project && (
                  <label className="flex items-center gap-2 min-h-6 text-[13px] text-[var(--text-primary)]">
                    <input type="checkbox" checked={useProject} onChange={(ev) => setUseProject(ev.target.checked)} className="accent-[var(--accent)]" />{' '}
                    {tx('Les documents du projet', 'The documents of the project')}
                  </label>
                )}
              </fieldset>
            </Fold>
            <Fold
              id="limits"
              title={tx('Projet, limites et niveau de preuve', 'Project, limits and level of proof')}
              value={[
                place.kind === 'none' ? tx('sans projet', 'no project') : tx('dans un projet', 'in a project'),
                cap || minutes ? tx('avec une limite', 'with a limit') : tx('sans limite', 'no limit'),
                { quick: tx('rapide', 'quick'), balanced: tx('équilibré', 'balanced'), deep: tx('approfondi', 'thorough') }[level],
              ].join(' · ')}
              open={fold === 'limits'}
              onOpen={setFold}
            >
              <div className="space-y-4">
                <ProjectChoice value={place} onChange={setPlace} projects={projects} question={question} />
                <fieldset className="space-y-1.5">
                  <legend className={label}>{tx('Niveau de preuve', 'Level of proof')}</legend>
                  <div className="grid sm:grid-cols-3 gap-2">
                    {(
                      [
                        ['quick', tx('Rapide', 'Quick'), tx('Un tour de recherche, un premier avis.', 'One round of searches, a first opinion.')],
                        [
                          'balanced',
                          tx('Équilibré', 'Balanced'),
                          tx(
                            'Plus de sources, vérifiées une à une. Un 2e tour pour ce qui reste sans réponse.',
                            'More sources, checked one by one. A 2nd round for what has no answer.'
                          ),
                        ],
                        [
                          'deep',
                          tx('Approfondi', 'Thorough'),
                          tx('Beaucoup de sources et d’échanges, jusqu’à 3 tours. Le plus long.', 'Many sources and exchanges, up to 3 rounds. The longest.'),
                        ],
                      ] as const
                    ).map(([id, name, help]) => (
                      <label key={id} className={`${panel} p-3 cursor-pointer text-[13px] ${level === id ? '!border-[var(--accent)]' : ''}`}>
                        <input
                          type="radio"
                          name="level"
                          value={id}
                          checked={level === id}
                          onChange={() => setLevel(id)}
                          className="mr-2 accent-[var(--accent)]"
                        />
                        <span className="font-medium text-[var(--text-primary)]">{name}</span>
                        <span className="block text-xs text-[var(--text-secondary)] mt-0.5">{help}</span>
                      </label>
                    ))}
                  </div>
                </fieldset>
                <div className="space-y-2" data-testid="study-limits">
                  <div className="flex flex-wrap items-end gap-x-8 gap-y-3 text-[13px] text-[var(--text-primary)]">
                    <label className="space-y-1">
                      <span className="block font-medium">{tx('Budget maximum (facultatif)', 'Maximum budget (optional)')}</span>
                      <MoneyField usd={cap} onChange={setCap} testId="study-cap" />
                    </label>
                    <label className="space-y-1">
                      <span className="block font-medium">{tx('Durée maximum (facultatif)', 'Maximum time (optional)')}</span>
                      <span className="inline-flex items-center gap-1.5">
                        <input
                          type="number"
                          min={0}
                          max={6000}
                          value={minutes || ''}
                          onChange={(ev) => setMinutes(Math.max(0, Math.min(6000, Math.round(Number(ev.target.value)) || 0)))}
                          className={`${field} !w-20 text-right`}
                          data-testid="study-minutes"
                        />{' '}
                        min
                      </span>
                    </label>
                  </div>
                  <p className="text-xs text-[var(--text-secondary)]" data-testid="study-no-limit">
                    {!minutes && !cap
                      ? tx(
                          'Sans limite : l’étude va jusqu’au bout, en arrière-plan. Vous pouvez l’interrompre, la reprendre ou l’arrêter à tout moment, sans rien perdre.',
                          'No limit: the study goes to its end, in the background. You can pause it, go on or stop it at any time, and lose nothing.'
                        )
                      : tx(
                          'À la limite, l’étude s’arrête proprement : le travail fait est gardé, et vous pourrez la continuer.',
                          'At the limit, the study stops cleanly: the work done is kept, and you can go on with it.'
                        )}{' '}
                    {!cap &&
                      (e.usd > 0 || e.unknown) &&
                      tx(
                        'Un modèle de l’équipe est payant : un budget maximum évite les surprises.',
                        'A model of the team is paid: a maximum budget avoids surprises.'
                      )}
                  </p>
                </div>
              </div>
            </Fold>
          </Optional>
        </div>
      )}

      {error && (
        <p role="alert" className="text-[13px] text-[var(--danger)]">
          {error}
        </p>
      )}
      {step === 1 && away.length > 0 && (
        <p className="text-xs text-[var(--text-secondary)]" data-testid="study-away">
          {tx(
            `En ligne : ${away.join(', ')} recevra votre demande, les pages lues, vos documents joints et les notes de l’équipe.`,
            `Online: ${away.join(', ')} will receive your request, the pages read, your joined documents and the notes of the team.`
          )}
        </p>
      )}
      <div className="flex justify-between gap-2">
        <button type="button" onClick={() => (step && !start ? setStep(step - 1) : onCancel())} className={btn.secondary}>
          {step ? (
            <>
              <ArrowLeft className="w-4 h-4" aria-hidden="true" /> {tx('Retour', 'Back')}
            </>
          ) : (
            tx('Annuler', 'Cancel')
          )}
        </button>
        {step === 0 ? (
          <button type="button" disabled={question.trim().length < 8 || !ticks.ids.length} onClick={next} className={btn.primary} data-testid="study-next">
            {tx('Continuer', 'Continue')} <ArrowRight className="w-4 h-4" aria-hidden="true" />
          </button>
        ) : (
          <button
            type="button"
            disabled={busy || !used || !team.length || !ticks.ids.length || unplaced(place, question) || (reported && !outlineReady(shape, ticks.form))}
            onClick={launch}
            className={btn.primary}
            data-testid="study-launch"
          >
            {busy ? <Loader2 className="w-4 h-4 animate-spin" /> : <Play className="w-4 h-4" aria-hidden="true" />}{' '}
            {!start && questions.length && !questions.some((x) => answers[x.q]?.length)
              ? tx('Lancer sans répondre', 'Start without answering')
              : tx('Lancer', 'Start')}
          </button>
        )}
      </div>

      {who && step === 1 && (
        <WhoPanel
          workers={workers}
          models={models}
          busy={Boolean(advice.state?.busy)}
          said={advice.state?.said || ''}
          proposals={suggested}
          onAccept={(m) => {
            if (m.agent_id && m.role === 'developer') return putAgent('developer', m);
            setTeam((l) => [...l, { ...withId(m), added: true }]);
            const at = advice.state?.proposals.findIndex((x) => x.member.name === m.name) ?? -1;
            if (at >= 0) advice.change(at, null);
          }}
          onRefuse={(m) => setDeclined((l) => [...l, m.name])}
          onOther={() => setAdding(true)}
          onClose={() => setWho(false)}
        />
      )}
      {seat && (
        <AddSpecialist
          first="agents"
          experts={[]}
          agents={agents.filter((a) => a.status !== 'archived')}
          models={models}
          model={main}
          level={level}
          freedom={freedom.level}
          taken={team.flatMap((m) => m.agent_id || [])}
          onClose={() => setSeat('')}
          onAdd={(m) => {
            if (!m.agent_id) throw new Error(tx('Choisissez un de vos agents pour cette place.', 'Choose one of your agents for this place.'));
            putAgent(seat, m);
            setSeat('');
          }}
        />
      )}
      {adding && (
        <AddSpecialist
          experts={catalog.experts}
          mine={catalog.mine}
          agents={agents.filter((a) => a.status !== 'archived')}
          models={models}
          model={main}
          level={level}
          freedom={freedom.level}
          taken={team.flatMap((m) => [m.role, m.agent_id || '', m.spec_id || '']).filter((k) => k && !['custom', 'agent'].includes(k))}
          onClose={() => setAdding(false)}
          onProduce={(m) => {
            putAgent(builds ? 'developer' : 'writer', m);
            setAdding(false);
          }}
          onAdd={(m) => {
            setTeam([...team, { ...withId(m), added: true }]);
            setAdding(false);
          }}
        />
      )}
    </Screen>
  );
};

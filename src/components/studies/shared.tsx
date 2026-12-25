// What the screens of the studies share: the members of a team, their states, and honest estimates.
import React from 'react';
import {
  Briefcase,
  Building2,
  ClipboardList,
  Code,
  Cpu,
  GraduationCap,
  HeartPulse,
  Landmark,
  Languages,
  Leaf,
  Megaphone,
  NotebookPen,
  Palette,
  PenTool,
  Scale,
  ShieldCheck,
  ShoppingCart,
  Sigma,
  Sparkles,
  UserRound,
  Wallet,
  type LucideIcon,
} from 'lucide-react';
import type { AIModel, ResearchLevel, ResearchMember, ResearchStudy } from '../../types';
import { tx } from '../../i18n';
import { formatMoney, formatTokens } from '../../lib/format';
import { appStore } from '../../store/appStore';

export const BASE = ['researcher', 'analyst', 'critic', 'checker', 'writer'];
export const EXPERT_ICON: Record<string, LucideIcon> = {
  environment: Leaf,
  finance: Wallet,
  law: Scale,
  health: HeartPulse,
  marketing: Megaphone,
  property: Building2,
  jobs: Briefcase,
  security: ShieldCheck,
  education: GraduationCap,
  technology: Cpu,
  history: Landmark,
  creation: Palette,
  language: Languages,
  designer: PenTool,
  developer: Code,
  statistician: Sigma,
  fieldwork: ClipboardList,
  buyer: ShoppingCart,
  requirements: NotebookPen,
  custom: Sparkles,
  agent: UserRound,
};

export type MemberState = 'running' | 'done' | 'partial' | 'waiting' | 'failed' | 'untreated';
export const stateLabel = (s: MemberState) =>
  ({ running: tx('En cours', 'Working'), done: tx('Terminé', 'Finished'), partial: tx('En partie', 'In part'), waiting: tx('En attente', 'Waiting'), failed: tx('Sans réponse', 'No answer'), untreated: tx('Non traité', 'Not covered') })[s];

export function memberState(study: ResearchStudy, key: string): MemberState {
  const mine = study.steps.filter((x) => x.member === key);
  if (mine.some((x) => x.state === 'running')) return study.status === 'running' ? 'running' : 'waiting';
  if (mine.some((x) => x.state === 'waiting')) return 'waiting';
  if (mine.length && mine.every((x) => x.state === 'failed')) return 'failed';
  // The study ended before their turn: never said to be finished.
  if (mine.length && !mine.some((x) => x.state === 'done')) return 'untreated';
  // Something was left out, an answer to a colleague included: "1 step of 2" is not finished.
  if (mine.some((x) => ['skipped', 'failed'].includes(x.state))) return 'partial';
  return mine.length ? 'done' : 'waiting';
}

/** `undone`: the time, the money or the user ended it before everyone had worked. Never said to be finished. */
export const statusLabel = (s: ResearchStudy['status'], undone = false) =>
  undone && s === 'done'
    ? tx('Incomplète', 'Incomplete')
    : ({
    draft: tx('Brouillon', 'Draft'),
    running: tx('Étude en cours', 'Study in progress'),
    paused: tx('Interrompue', 'Paused'),
    stopped: tx('Arrêtée', 'Stopped'),
    done: tx('Terminée', 'Finished'),
  })[s];

export const nameOf = (team: ResearchMember[], key: string) =>
  key === 'user' ? tx('Vous', 'You') : key === 'orchestrator' ? tx('Orchestrateur', 'Orchestrator') : team.find((m) => m.key === key)?.name || 'OpenLab';

/** Initials in a circle, with a dot for the state. */
export const Face: React.FC<{ name: string; state?: MemberState; size?: number }> = ({ name, state, size = 32 }) => (
  <span className="relative inline-flex shrink-0" aria-hidden="true">
    <span
      className="rounded-full bg-[var(--bg-surface-hover)] text-[var(--text-primary)] font-medium inline-flex items-center justify-center"
      style={{ width: size, height: size, fontSize: size * 0.42 }}
    >
      {name[0]?.toUpperCase()}
    </span>
    {state && (
      <span
        className={`absolute -bottom-0.5 -right-0.5 rounded-full border-2 border-[var(--bg-main)] ${state === 'running' ? 'bg-[var(--success)]' : state === 'done' ? 'bg-[var(--accent)]' : state === 'failed' ? 'bg-[var(--danger)]' : 'bg-[var(--text-muted)]'}`}
        style={{ width: size * 0.34, height: size * 0.34 }}
      />
    )}
  </span>
);

export const duration = (ms: number) => {
  const s = Math.max(0, Math.round(ms / 1000));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  return h ? `${h} h ${String(m).padStart(2, '0')} min` : m ? `${m} min ${String(s % 60).padStart(2, '0')} s` : `${s} s`;
};
/** An estimate: never to the minute when it is long. */
export const about = (minutes: number) => (minutes < 90 ? `${minutes} min` : `${Math.round(minutes / 30) / 2} h`.replace('.', tx(',', '.')));
export const money = (usd: number) => formatMoney(usd, appStore.get().usageDisplay);

/** What a study asked of its models, in one line. What the cache saved comes from the provider, never from an estimate. */
/** The kind of a step, in the words of someone who only sees the result. */
export const stepName = (kind: string) =>
  ({
    search: tx('recherche', 'search'),
    work: tx('sa partie', 'its part'),
    answer: tx('réponse', 'answer'),
    critique: tx('contradiction', 'contradiction'),
    reply: tx('réponse', 'answer'),
    verify: tx('vérification', 'checking'),
    calc: tx('calcul', 'calculation'),
    section: tx('rédaction', 'writing'),
    sheet: tx('fiche', 'sheet'),
    build: tx('construction', 'building'),
    fix: tx('correction', 'correction'),
    '': tx('relecture', 'reading again'),
  })[kind] || kind;

export const measureText = (m: NonNullable<ResearchStudy['measure']>) => {
  const [read, wrote] = [formatTokens(m.tokens_in), formatTokens(m.tokens_out)];
  const cached = m.tokens_cached ? tx(` dont ${formatTokens(m.tokens_cached)} économisés grâce au cache`, ` (${formatTokens(m.tokens_cached)} saved by the cache)`) : '';
  return [
    `${m.estimated ? tx('Environ ', 'About ') : ''}${tx(`${read} tokens lus${cached}, ${wrote} écrits`, `${read} tokens read${cached}, ${wrote} written`)}`,
    tx(`${m.calls} appel${m.calls > 1 ? 's' : ''}`, `${m.calls} call${m.calls > 1 ? 's' : ''}`),
    duration(m.ms),
  ].join(' · ');
};

// --- Estimates: said as such, from the size of the work and what is known of the models ----------------------

const EXCHANGES: Record<ResearchLevel, number> = { quick: 1, balanced: 3, deep: 6 };
const callsOf = (m: { role: string }, level: ResearchLevel, experts: number) =>
  m.role === 'writer'
    ? 4 + experts
    : m.role === 'researcher'
      ? 2 + EXCHANGES[level]
      : m.role === 'analyst'
        ? 2
        : m.role === 'checker'
          ? // The claims, then the report: ten sentences at a time.
            3 + Math.ceil(experts / 2)
          : m.role === 'critic'
            ? 1
            : level === 'deep'
              ? 4
              : 3;

/** The steps of a member: what OpenLab has really timed in the last studies. */
const stepsOf = (m: { role: string }, level: ResearchLevel, experts: number) =>
  m.role === 'writer' ? 4 + experts : m.role === 'researcher' ? 1 + Math.ceil(EXCHANGES[level] / 2) : m.role === 'analyst' || m.role === 'checker' ? 2 : m.role === 'critic' ? 1 : level === 'deep' ? 2 : 1;
/** Past this, a smaller team or a faster model is proposed. */
export const VERY_LONG = 60;
/** What the subject itself asks for: figures are worked out twice, documents are read. */
const subjectOf = (question: string, documents: number) =>
  1 + Math.min(0.5, documents * 0.1) + (/\b(calcul|combien|chiffr|budget|co[uû]ts?|prix|rentab|bénéfice|how (?:much|many)|costs?|price|profit)/i.test(question) ? 0.2 : 0);

export function estimate(
  team: { role: string; model?: string }[],
  level: ResearchLevel,
  models: AIModel[],
  fallback: string,
  {
    pace = {},
    tokens = null,
    question = '',
    documents = 0,
  }: { pace?: Record<string, number>; tokens?: { read: number; wrote: number } | null; question?: string; documents?: number } = {}
) {
  const experts = team.filter((m) => !BASE.includes(m.role)).length;
  let timed = team.length > 0;
  let usd = 0;
  let seconds = 0;
  let unknown = false;
  for (const m of team) {
    const model = models.find((x) => x.fullId === (m.model || fallback));
    const calls = callsOf(m, level, experts);
    const real = pace[m.model || fallback];
    if (!real) timed = false;
    if (real) seconds += stepsOf(m, level, experts) * real;
    else if (!model || model.isLocal) seconds += calls * ({ fast: 20, ok: 60, slow: 180 }[model?.fit?.speed || 'ok'] || 60);
    else seconds += calls * 15;
    if (model && !model.isLocal) {
      if (model.priceIn === null || model.priceOut === null) unknown = true;
      else usd += (calls * ((tokens?.read ?? 9000) * model.priceIn + (tokens?.wrote ?? 900) * model.priceOut)) / 1e6;
    }
  }
  const subject = subjectOf(question, documents);
  // `timed`, `priced`: from what was measured here, and not only from the size of the work.
  return { usd: usd * subject, minutes: Math.max(1, Math.round((seconds * subject) / 60)), unknown, timed, priced: Boolean(tokens) };
}
export const costText = (e: { usd: number; unknown: boolean }) =>
  e.unknown
    ? tx('prix inconnu pour un modèle', 'unknown price for a model')
    : e.usd
      ? `≈ ${money(e.usd)}`
      : tx('gratuit, modèles locaux', 'free, local models');

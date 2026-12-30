// What a helper of an agent looks like, and an honest estimate of what it costs.
import {
  Briefcase, Building2, Cpu, GraduationCap, HeartPulse, Landmark, Languages, Leaf, Megaphone, Palette, Scale, ShieldCheck, Sparkles, UserRound, Wallet, type LucideIcon,
} from 'lucide-react';
import type { AIModel, ResearchLevel } from '../../../types';
import { tx } from '../../../i18n';
import { formatMoney } from '../../../lib/format';
import { appStore } from '../../../store/appStore';

const BASE = ['researcher', 'analyst', 'critic', 'checker', 'writer'];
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
  custom: Sparkles,
  agent: UserRound,
};

export const money = (usd: number) => formatMoney(usd, appStore.get().usageDisplay);
export const duration = (ms: number) => {
  const s = Math.max(0, Math.round(ms / 1000));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  return h ? `${h} h ${String(m).padStart(2, '0')} min` : m ? `${m} min ${String(s % 60).padStart(2, '0')} s` : `${s} s`;
};
/** An estimate: never to the minute when it is long. */
export const about = (minutes: number) => (minutes < 90 ? `${minutes} min` : `${Math.round(minutes / 30) / 2} h`.replace('.', tx(',', '.')));

// --- Estimates: said as such, from the size of the work and what is known of the models ----------------------

const EXCHANGES: Record<ResearchLevel, number> = { quick: 1, balanced: 3, deep: 6 };
const callsOf = (m: { role: string }, level: ResearchLevel, experts: number) =>
  m.role === 'writer'
    ? 4 + experts
    : m.role === 'researcher'
      ? 2 + EXCHANGES[level]
      : m.role === 'analyst'
        ? 2
        : m.role === 'critic' || m.role === 'checker'
          ? 1
          : level === 'deep'
            ? 4
            : 3;

/** The steps of a member: what OpenLab has really timed in the last studies. */
const stepsOf = (m: { role: string }, level: ResearchLevel, experts: number) =>
  m.role === 'writer' ? 4 + experts : m.role === 'researcher' ? 1 + Math.ceil(EXCHANGES[level] / 2) : m.role === 'analyst' ? 2 : m.role === 'critic' || m.role === 'checker' ? 1 : level === 'deep' ? 2 : 1;
/** What the subject itself asks for: figures are worked out twice, documents are read. */
const subjectOf = (question: string, documents: number) =>
  1 + Math.min(0.5, documents * 0.1) + (/\b(calcul|combien|chiffr|budget|co[uû]ts?|prix|rentab|bénéfice|how (?:much|many)|costs?|price|profit)/i.test(question) ? 0.2 : 0);

export function estimate(
  team: { role: string; model?: string }[],
  level: ResearchLevel,
  models: AIModel[],
  fallback: string,
  { pace = {}, question = '', documents = 0 }: { pace?: Record<string, number>; question?: string; documents?: number } = {}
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
      else usd += (calls * (9000 * model.priceIn + 900 * model.priceOut)) / 1e6;
    }
  }
  const subject = subjectOf(question, documents);
  return { usd: usd * subject, minutes: Math.max(1, Math.round((seconds * subject) / 60)), unknown, timed };
}
export const costText = (e: { usd: number; unknown: boolean }) =>
  e.unknown
    ? tx('prix inconnu pour un modèle', 'unknown price for a model')
    : e.usd
      ? `≈ ${money(e.usd)}`
      : tx('gratuit, modèles locaux', 'free, local models');

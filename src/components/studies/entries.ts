// The three ways into the studies, for someone who only knows what they want to do. An entry gathers kinds of results; it is
// worked out from them, never stored: an old study has its entry too, and nothing is converted.
import { Hammer, Search, Waypoints } from 'lucide-react';
import { tx } from '../../i18n';
import type { AIModel, JudgeResult, ResearchDraftMember } from '../../types';

export type Entry = 'atelier' | 'deep' | 'project';
/** What is built, rather than read. */
export const MAKES = ['application-complete', 'prototype-app', 'site', 'project'];

export const ENTRIES = () => [
  {
    id: 'atelier' as const,
    icon: Hammer,
    name: tx('L’Atelier', 'The Workshop'),
    does: tx('Construire une application ou un site', 'Build an application or a site'),
    plain: tx(
      'Dites ce qu’il vous faut. OpenLab le construit et l’essaie, vous l’ouvrez sur votre ordinateur.',
      'Say what you need. OpenLab builds it and tries it, you open it on your computer.'
    ),
  },
  {
    id: 'deep' as const,
    icon: Search,
    name: 'Deep Search',
    does: tx('Obtenir une réponse ou un document vérifié', 'Get a checked answer or document'),
    plain: tx(
      'Posez une question ou demandez un document. OpenLab cherche, vérifie et montre ses sources.',
      'Ask a question or ask for a document. OpenLab searches, checks and shows its sources.'
    ),
  },
  {
    id: 'project' as const,
    icon: Waypoints,
    name: tx('Le Projet', 'The Project'),
    does: tx('Mener une idée étape par étape', 'Take an idea step by step'),
    plain: tx(
      'Une étude, puis un business plan, puis une présentation. Vous validez avant chaque étape.',
      'A study, then a business plan, then slides. You agree before each step.'
    ),
  },
];
export const entryIcon = { atelier: Hammer, deep: Search, project: Waypoints };

/** `path`: a study that is the start of a project. */
export const entryOf = (results: string[] = []): Entry =>
  results.includes('path') ? 'project' : results.some((id) => MAKES.includes(id)) ? 'atelier' : 'deep';

const flat = (s: string) =>
  s
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase();
const BUILT =
  /\b(?:appli(?:cation)?s?|apps?|logiciel|site(?: web| internet| vitrine)?|page web|maquette|prototype|formulaire en ligne|software|website|web page|mockup)\b/;
/** “Manage the bookings of a hall”: a tool is wanted, though the word is not there. A question asks for an answer. */
const HANDLES =
  /^(?:je (?:veux|voudrais|souhaite) |i want to |i would like to )?(?:gerer|suivre|organiser|planifier|reserver|noter|enregistrer|manage|track|organi[sz]e|book|record)\b/;
const READ = /\b(?:business plan|rapport|etude|comparatif|presentation|note|synthese|bibliographie|report|study|comparison|slides)\b/;

const DELIVERABLES = [/\betude\b|\bstudy\b/, /business plan/, /presentation|diaporama|slides/, /maquette|prototype|mockup/];
/** What a project makes after its study: the usual two, then what its words name. */
export function pathFor(need: string): string[] {
  const said = flat(need);
  return ['business-plan', 'slides', ...(DELIVERABLES[3].test(said) || BUILT.test(said) ? ['prototype-app'] : [])];
}

/** What the words of a need point to. The person sees the choice, and can change it. */
export function entryFor(need: string): Entry {
  const said = flat(need.trim());
  if (/etape par etape|step by step|\b(?:mon|un) projet de\b/.test(said) || DELIVERABLES.filter((re) => re.test(said)).length > 1) return 'project';
  if (/\?\s*$/.test(said)) return 'deep';
  if (READ.test(said) && !/^(?:une? |an? )?(?:appli|app|site|logiciel)/.test(said)) return 'deep';
  return BUILT.test(said) || HANDLES.test(said) ? 'atelier' : 'deep';
}

/** Among the results that were guessed, those of this entry; none: the usual one. */
export function resultsFor(entry: Entry, guessed: string[], need: string, known: string[]): string[] {
  const mine = guessed.filter((id) => MAKES.includes(id) === (entry === 'atelier'));
  if (mine.length) return mine;
  if (entry !== 'atelier') return ['report'];
  const said = flat(need);
  const first = /\bsite\b|website/.test(said) ? 'site' : /maquette|prototype|mockup/.test(said) ? 'prototype-app' : 'application-complete';
  return [known.includes(first) ? first : 'prototype-app'];
}

/** The first screen again: the words are kept, and the entry only when the person chose it. Otherwise it follows the words. */
export const back = (at: { need?: string; entry?: Entry; own?: boolean }) => ({ id: '', need: at.need, ...(at.own ? { entry: at.entry } : {}) });

const NOT_A_WRITER = /embed|whisper|tts|rerank|ocr/i;
/**
 * The default model is not there: one that is, and that costs nothing. On this computer first, one that fits, the largest of
 * those. A paid model is never taken by itself.
 */
export function spareModel(models: Pick<AIModel, 'fullId' | 'isLocal' | 'fit' | 'sizeBytes' | 'priceIn' | 'priceOut' | 'priceRequest' | 'hasKey'>[]): string {
  const able = models.filter((m) => !NOT_A_WRITER.test(m.fullId));
  const here = able.filter((m) => m.isLocal && m.fit?.verdict !== 'too-big');
  const rank = (m: (typeof here)[0]) => (m.fit?.verdict === 'fits' ? 2 : m.fit ? 0 : 1);
  const local = here.sort((a, b) => rank(b) - rank(a) || (b.sizeBytes || 0) - (a.sizeBytes || 0))[0];
  return (local || able.find((m) => !m.isLocal && m.hasKey && m.priceIn === 0 && m.priceOut === 0 && !m.priceRequest))?.fullId || '';
}

/** The models of this computer that can be tested as a judge. */
export const testable = <T extends Pick<AIModel, 'fullId' | 'isLocal' | 'fit'>>(models: T[]): T[] =>
  models.filter((m) => m.isLocal && m.fit?.verdict !== 'too-big' && !NOT_A_WRITER.test(m.fullId));

/** Fewest false sentences accepted, then fewest wrong refusals, then the fastest. One that left many sentences aside is not proposed. */
export function bestJudge(results: Record<string, JudgeResult>, among: string[]): string {
  const able = among.filter((id) => results[id] && results[id].unjudged <= 6);
  const by = (a: JudgeResult, b: JudgeResult) => a.false_accepted - b.false_accepted || a.refused + a.unjudged - (b.refused + b.unjudged) || a.ms - b.ms;
  return able.sort((a, b) => by(results[a], results[b]))[0] || '';
}

export function judgeText(r: JudgeResult): string {
  const many = (n: number, one: string, more: string) => `${n} ${n > 1 ? more : one}`;
  const s = Math.round(r.ms / 1000);
  return [
    tx(many(r.false_accepted, 'erreur grave', 'erreurs graves'), many(r.false_accepted, 'serious mistake', 'serious mistakes')),
    tx(`${r.refused} refus à tort`, many(r.refused, 'wrong refusal', 'wrong refusals')),
    r.unjudged ? tx(`${r.unjudged} sans réponse`, `${r.unjudged} without an answer`) : '',
    s < 90 ? tx(`${s} secondes`, `${s} seconds`) : `${Math.round(s / 60)} min`,
  ]
    .filter(Boolean)
    .join(', ');
}

/**
 * One writer for the whole report: measured with the usual team, and with specialists of the catalogue who search the web
 * (tests/bench/RESULTS.md). Who brings something else keeps its own part: an analyst, a contradictor, an agent, a specialist of
 * the user with its documents, a member who was given a skill or a tool.
 */
export const oneWriter = (team: ResearchDraftMember[], web: boolean, catalogue: string[]): boolean =>
  team.every(
    (m) =>
      ['researcher', 'writer', 'checker'].includes(m.role) ||
      (web && catalogue.includes(m.role) && !m.agent_id && !m.spec_id && !m.skills?.length && !m.mcp)
  );

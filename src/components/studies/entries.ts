// The three ways into the studies, for someone who only knows what they want to do. An entry gathers kinds of results; it is
// worked out from them, never stored: an old study has its entry too, and nothing is converted.
import { Hammer, Search, Waypoints } from 'lucide-react';
import { tx } from '../../i18n';
import type { AIModel } from '../../types';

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

/** The only agent of the user that says it writes code. '' when there is none, or several: nothing is guessed then. */
export function onlyCoder(agents: { id: string; name: string; mission: string; status?: string }[]): string {
  const codes =
    /(?<!\p{L})(?:dev|développ\p{L}*|develop\p{L}*|programm\p{L}*|codeur|codeuse|coder|code|coding|ingénieur logiciel|software engineer)(?!\p{L})/iu;
  const able = agents.filter((a) => a.status !== 'archived' && (codes.test(a.name) || codes.test(a.mission.split('\n')[0])));
  return able.length === 1 ? able[0].id : '';
}

/** Is the model of this member the smallest of the team, when it writes or codes? Compared only between models of this computer. */
export function weakest(model: string, others: string[], models: Pick<AIModel, 'fullId' | 'isLocal' | 'sizeBytes'>[]): boolean {
  const size = (id: string) => models.find((m) => m.fullId === id && m.isLocal)?.sizeBytes || 0;
  const mine = size(model);
  const theirs = others
    .filter((id) => id !== model)
    .map(size)
    .filter(Boolean);
  return mine > 0 && theirs.length > 0 && theirs.every((n) => n > mine);
}

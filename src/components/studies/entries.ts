// The three ways into the studies, for someone who only knows what they want to do. An entry gathers kinds of results; it is
// worked out from them, never stored: an old study has its entry too, and nothing is converted.
import { Hammer, Search, Waypoints } from 'lucide-react';
import { tx } from '../../i18n';

export type Entry = 'atelier' | 'deep' | 'project';
/** What is built, rather than read. */
export const MAKES = ['application-complete', 'prototype-app', 'site', 'project'];

export const ENTRIES = () => [
  {
    id: 'atelier' as const,
    icon: Hammer,
    name: tx('L’Atelier', 'The Workshop'),
    does: tx('Construire une application ou un site', 'Build an application or a site'),
  },
  { id: 'deep' as const, icon: Search, name: 'Deep Search', does: tx('Obtenir une réponse ou un document vérifié', 'Get a checked answer or document') },
];
export const entryIcon = { atelier: Hammer, deep: Search, project: Waypoints };

export const entryOf = (results: string[] = []): Entry => (results.some((id) => MAKES.includes(id)) ? 'atelier' : 'deep');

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

/** What the words of a need point to. The person sees the choice, and can change it. */
export function entryFor(need: string): Entry {
  const said = flat(need.trim());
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

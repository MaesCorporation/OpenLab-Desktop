// What would keep an agent from doing its mission, said before it fails. Never blocks anything.
import type { AIModel, Agent, Connector, ProviderStatus, Skill } from '../types';
import { tx } from '../i18n';
import { missingModel } from './models';

export interface AgentWarning {
  id: string;
  text: string;
  /** Where it is fixed. */
  place?: 'connectors' | 'skills';
}

const SEARCH_TOOL = 'connector_web_search';

/** A mission that speaks of looking for something outside the computer. */
const WANTS_WEB = /(^|[^\p{L}])(veilles?|recherch\p{L}*|cherch\p{L}*|rep[ée]r\p{L}*|actualit\p{L}*|internet|(sur|du) (le )?web|en ligne|news|search\p{L}*|look(ing)? up|find (new|jobs|out)|spot|online|keep up)(?=$|[^\p{L}])/iu;

type Draft = Pick<Agent, 'mission' | 'tools' | 'model' | 'locality'> & Partial<Pick<Agent, 'effective_model' | 'skill_ids'>>;
interface Known {
  connectors: Connector[];
  models: AIModel[];
  providers: ProviderStatus[];
  defaults: { any: string; local: string; cloud: string };
  skills?: Skill[];
}

const covers = (tools: string[], t: string) => tools.some((have) => have === t || (have.endsWith('_') && t.startsWith(have)));

export function agentWarnings(a: Draft, { connectors, models, providers, defaults, skills = [] }: Known): AgentWarning[] {
  const out: AgentWarning[] = [];
  const search = connectors.find((c) => c.id === 'web_search')?.search;
  const chosen = a.tools?.includes(SEARCH_TOOL) || false;
  const wants = WANTS_WEB.test(a.mission.normalize('NFC'));
  if (search && (chosen || (a.tools === null && wants))) {
    if (!search.ready) out.push({ id: 'search', text: tx(`Il ne peut pas chercher sur le web. ${search.message}`, `It cannot search the web. ${search.message}`), place: 'connectors' });
    else if (search.limited)
      out.push({
        id: 'search-limited',
        text: tx('Il cherche avec DuckDuckGo, qui ne donne que des définitions. Branchez Tavily ou SearXNG pour une vraie recherche.', 'It searches with DuckDuckGo, which only gives definitions. Connect Tavily or SearXNG for a real search.'),
        place: 'connectors',
      });
  }
  if (a.tools && !chosen && wants) out.push({ id: 'no-search', text: tx('Sa mission parle de recherche ou de veille, mais l’outil « Chercher sur le web » n’est pas coché.', 'Its mission speaks of searching or watching, but the tool “Search the web” is not ticked.') });

  // Nothing is known of the models until their servers have answered.
  if (providers.length) {
    const id = a.model || a.effective_model || defaults[a.locality];
    if (!id) out.push({ id: 'model', text: tx('Il n’a aucun modèle pour répondre.', 'It has no model to answer with.') });
    else if (!models.some((m) => m.fullId === id)) {
      const gone = missingModel(id, providers);
      const why = gone.why || tx('pas installé', 'not installed');
      out.push({ id: 'model', text: tx(`Son modèle est introuvable : ${gone.name} · ${gone.provider} · ${why}.`, `Its model is not there: ${gone.name} · ${gone.provider} · ${why}.`) });
    }
  }

  for (const s of skills.filter((x) => a.skill_ids?.includes(x.id))) {
    if (!s.enabled) out.push({ id: `skill-off-${s.id}`, text: tx(`Le skill « ${s.name} » est désactivé.`, `The skill “${s.name}” is turned off.`), place: 'skills' });
    else if (s.missing?.length) out.push({ id: `skill-${s.id}`, text: tx(`Le skill « ${s.name} » est à configurer : ${s.missing.join(', ')}.`, `The skill “${s.name}” needs to be set up: ${s.missing.join(', ')}.`), place: 'skills' });
    const lacks = a.tools ? (s.tools || []).filter((t) => !covers(a.tools!, t)).map(toolLabel) : [];
    if (lacks.length)
      out.push({
        id: `skill-tools-${s.id}`,
        text: tx(`Le skill « ${s.name} » demande des outils que cet agent n’a pas : ${lacks.join(', ')}. Cochez-les si vous voulez qu’il s’en serve.`, `The skill “${s.name}” asks for tools this agent does not have: ${lacks.join(', ')}. Tick them if you want it to use them.`),
      });
  }
  return out;
}

export function toolLabel(id: string): string {
  const names: Record<string, string> = {
    connector_web_search: tx('chercher sur le web', 'search the web'),
    connector_http_fetch: tx('lire une adresse web', 'read a web address'),
    connector_fs_: tx('lire vos fichiers', 'read your files'),
    connector_shell_exec: tx('lancer des commandes', 'run commands'),
    skill_exec_: tx('lancer ses scripts', 'run its scripts'),
    skill_read: tx('lire un skill', 'read a skill'),
    file_versions: tx('relire les versions d’un fichier', 'look at the versions of a file'),
    connector_sqlite_query: tx('interroger une base de données', 'query a database'),
    agent_block: tx('continuer son travail', 'go on with its work'),
    sandbox_: tx('exécuter des programmes dans la boîte fermée', 'run programs in the closed box'),
    browser_: tx('utiliser le navigateur', 'use the browser'),
    channel_send: tx('écrire sur vos canaux', 'write to your channels'),
  };
  return names[id] || Object.entries(names).find(([k]) => k.endsWith('_') && id.startsWith(k))?.[1] || id;
}

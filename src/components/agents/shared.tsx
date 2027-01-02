import React, { useEffect, useState } from 'react';
import type { Agent } from '../../types';
import { api } from '../../services/api';
import { tx, txMap } from '../../i18n';
import opennova from '../../assets/opennova.webp';
import { initialsOf } from '../Sidebar';

type Face = { name: string; avatar?: string | null; status?: Agent['status'] | null };

export const AGENT_STATE = txMap({ active: ['actif', 'active'], paused: ['en pause', 'paused'], archived: ['archivé', 'archived'] });

/** Its picture: one or two characters, or its initials. The dot says whether it works. */
/** OpenNova's companion, packed with the app: the default face of the personal assistant, offline too. */
export const OPENNOVA_AVATAR = 'opennova';

export const AgentAvatar: React.FC<{ agent: Face; size?: number; dot?: boolean }> = ({ agent, size = 28, dot = true }) => (
  <span className="relative shrink-0 inline-flex" style={{ width: size, height: size }}>
    <span
      className="w-full h-full rounded-full bg-[var(--bg-surface-hover)] text-[var(--text-primary)] flex items-center justify-center font-medium leading-none"
      style={{ fontSize: Math.round(size * (agent.avatar ? 0.5 : 0.38)) }}
      aria-hidden="true"
    >
      {agent.avatar === OPENNOVA_AVATAR ? <img src={opennova} alt="" className="w-full h-full rounded-full object-cover" /> : agent.avatar || initialsOf(agent.name)}
    </span>
    {dot && (
      <span
        className={`absolute -bottom-px -right-px rounded-full border-2 border-[var(--bg-sidebar)] ${agent.status === 'active' ? 'bg-[var(--success)]' : 'bg-[var(--text-muted)]'}`}
        style={{ width: Math.max(8, size * 0.32), height: Math.max(8, size * 0.32) }}
        role="img"
        aria-label={AGENT_STATE[agent.status || 'active']}
      />
    )}
  </span>
);

/** What an agent is doing, in a few words. Never said by the colour alone. */
export function agentState(a: Agent): { text: string; tone: string } {
  if (a.status === 'archived') return { text: AGENT_STATE.archived, tone: 'text-[var(--text-muted)]' };
  if (a.waiting) return { text: tx('attend votre accord', 'needs your consent'), tone: 'text-[var(--warning)]' };
  if (a.status === 'paused') return { text: AGENT_STATE.paused, tone: 'text-[var(--text-muted)]' };
  if (a.running) return { text: tx('travaille', 'working'), tone: 'text-[var(--text-primary)]' };
  if (a.failed) return { text: tx('dernier travail en échec', 'last work failed'), tone: 'text-[var(--danger)]' };
  return { text: AGENT_STATE.active, tone: 'text-[var(--text-secondary)]' };
}

export function ago(iso?: string | null): string {
  if (!iso) return '';
  const s = Math.max(0, (Date.now() - Date.parse(iso)) / 1000);
  if (s < 60) return tx('à l’instant', 'just now');
  if (s < 3600) return tx(`il y a ${Math.floor(s / 60)} min`, `${Math.floor(s / 60)} min ago`);
  if (s < 86400) return tx(`il y a ${Math.floor(s / 3600)} h`, `${Math.floor(s / 3600)} h ago`);
  if (s < 7 * 86400) return tx(`il y a ${Math.floor(s / 86400)} j`, `${Math.floor(s / 86400)} d ago`);
  return new Date(iso).toLocaleDateString(tx('fr-FR', 'en-US'), { day: 'numeric', month: 'short' });
}

/** A group of tools, as the user knows it, and the names it covers. */
export interface ToolGroup {
  id: string;
  label: string;
  help: string;
}

/** The last list, so that a form that opens does not first say that there is no tool. */
let lastTools: string[] | null = null;

/** Said on the window when a server was just added: the lists of tools on the screen read them again. */
export const TOOLS_CHANGED = 'openlab:tools';

/** Only what is turned on: an agent cannot have more than OpenLab. null: not known yet, which is not "none". */
export function useToolGroups(): ToolGroup[] | null {
  const [names, setNames] = useState<string[] | null>(lastTools);
  useEffect(() => {
    const load = () =>
      api
        .listTools()
        .then((r) => setNames((lastTools = r.tools.map((t) => t.name))))
        .catch(() => setNames((n) => n || []));
    void load();
    window.addEventListener(TOOLS_CHANGED, load);
    return () => window.removeEventListener(TOOLS_CHANGED, load);
  }, []);
  if (!names) return null;
  const known: ToolGroup[] = [
    { id: 'connector_web_search', label: tx('Chercher sur le web', 'Search the web'), help: tx('lecture', 'reading') },
    { id: 'connector_http_fetch', label: tx('Lire une adresse web, ou y envoyer', 'Read a web address, or send to it'), help: tx('l’envoi : selon sa liberté', 'sending: by its freedom') },
    { id: 'channel_send', label: tx('Écrire sur vos messageries', 'Write on your channels'), help: tx('aux discussions reliées, selon sa liberté', 'to the linked discussions, by its freedom') },
    { id: 'connector_fs_', label: tx('Lire vos dossiers, et y enregistrer', 'Read your folders, and save in them'), help: tx('dossiers autorisés seulement', 'allowed folders only') },
    { id: 'connector_sqlite_query', label: tx('Lire une base SQLite', 'Read an SQLite database'), help: tx('lecture', 'reading') },
    {
      id: 'browser_',
      label: tx('Naviguer avec le navigateur d’OpenLab', 'Browse with OpenLab’s browser'),
      help: tx('envoyer, réserver, supprimer ou payer : selon sa liberté', 'sending, booking, deleting or paying: by its freedom'),
    },
    { id: 'sandbox_', label: tx('Créer des fichiers et calculer, dans une boîte fermée', 'Make files and compute, in a closed box'), help: tx('sans accès à vos fichiers ; un nouveau site vous est demandé', 'no access to your files; a new site is asked for') },
    { id: 'connector_shell_exec', label: tx('Lancer des commandes', 'Run commands'), help: tx('avec vos droits, hors de la boîte : selon sa liberté', 'with your rights, outside the box: by its freedom') },
    { id: 'skill_exec_', label: tx('Scripts des skills', 'Skill scripts'), help: tx('dans la boîte, selon sa liberté', 'in the box, by its freedom') },
  ];
  const servers = [...new Set(names.filter((n) => n.startsWith('mcp__')).map((n) => n.split('__')[1]))];
  return [
    ...known.filter((g) => names.some((n) => n === g.id || (g.id.endsWith('_') && n.startsWith(g.id)))),
    ...servers.map((s) => ({ id: `mcp__${s}__`, label: tx(`Serveur MCP « ${s.replace(/_/g, ' ')} »`, `MCP server “${s.replace(/_/g, ' ')}”`), help: tx('l’écriture : selon sa liberté', 'writing: by its freedom') })),
  ];
}

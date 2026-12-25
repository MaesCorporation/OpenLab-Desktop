// What models and agents can use. On each tab: what is already there first, with its state, then what can be added, then
// the finer ways, folded.
import React, { useState } from 'react';
import { Search, Server } from 'lucide-react';
import type { Agent, Connector, MCPServer, Skill } from '../types';
import { tx } from '../i18n';
import { Catalog } from './Catalog';
import { CodePluginsPanel } from './CodePluginsPanel';
import { ConnectorsTab } from './plugins/ConnectorsTab';
import { Fold } from './plugins/Fold';
import { ServerByHand } from './plugins/ServerByHand';
import { WhatIsWhat } from './plugins/WhatIsWhat';
import { ServerCards } from './ServerCards';
import { SkillsTab } from './skills/SkillsTab';
import { EmptyState, field, Screen, Tabs } from './ui';

type Tab = 'mcp' | 'connectors' | 'skills' | 'plugins';
interface PluginsViewProps {
  initialTab?: Tab;
  agents: Agent[];
  mcpServers: MCPServer[];
  connectors: Connector[];
  skills: Skill[];
  onUpdateMCP: (s: MCPServer[]) => void;
  onUpdateConnectors: (c: Connector[]) => void;
  onUpdateSkills: (s: Skill[]) => void;
}
export type Show = 'all' | 'on' | 'off';

export const PluginsView: React.FC<PluginsViewProps> = ({
  mcpServers,
  connectors,
  skills,
  onUpdateMCP,
  onUpdateConnectors,
  onUpdateSkills,
  agents,
  initialTab = 'connectors',
}) => {
  const [tab, setTab] = useState<Tab>(initialTab);
  const [query, setQuery] = useState('');
  const [show, setShow] = useState<Show>('all');
  const on = mcpServers.filter((s) => s.status === 'running').length;
  const servers = mcpServers.filter((s) => show === 'all' || (s.status === 'running') === (show === 'on'));
  return (
    <Screen
      title="Plug-ins"
      context={tx(
        'Les outils que vos modèles et vos agents peuvent utiliser. Ce qui agit demande toujours votre accord.',
        'The tools your models and agents can use. What acts always asks for your consent.'
      )}
      width="max-w-5xl"
      testId="plugins"
    >
      <WhatIsWhat />
      <Tabs
        label="Plug-ins"
        value={tab}
        onChange={(t) => (setTab(t), setShow('all'))}
        tabs={[
          { id: 'connectors', label: tx('Connecteurs', 'Connectors') },
          { id: 'mcp', label: tx('Serveurs MCP', 'MCP servers') },
          { id: 'skills', label: 'Skills' },
          { id: 'plugins', label: 'Plugins' },
        ]}
      />
      {tab !== 'plugins' && (
        <div className="flex flex-wrap items-center gap-3">
          <div className="relative flex-1 min-w-60">
            <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-[var(--text-secondary)] pointer-events-none" aria-hidden="true" />
            <input
              type="search"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              data-testid="plugins-search"
              placeholder={tx('Chercher parmi ce que vous avez déjà', 'Search among what you already have')}
              aria-label={tx('Chercher parmi ce que vous avez déjà', 'Search among what you already have')}
              className={`${field} !pl-9`}
            />
          </div>
          <div className="segments" role="group" aria-label={tx('Afficher', 'Show')}>
            {(
              [
                ['all', tx('Tout', 'All')],
                ['on', tx('Actifs', 'On')],
                ['off', tab === 'mcp' ? tx('Arrêtés', 'Stopped') : tx('Inactifs', 'Off')],
              ] as const
            ).map(([id, label]) => (
              <button key={id} type="button" data-on={show === id} data-show={id} aria-pressed={show === id} onClick={() => setShow(id)}>
                {label}
              </button>
            ))}
          </div>
        </div>
      )}

      {tab === 'connectors' && <ConnectorsTab connectors={connectors} query={query} show={show} onUpdate={onUpdateConnectors} />}

      {tab === 'mcp' && (
        <div className="space-y-3">
          {mcpServers.length ? (
            <section className="space-y-2">
              <h2 className="text-sm font-medium text-[var(--text-primary)]">
                {tx('Déjà ajoutés', 'Already added')}{' '}
                <span className="text-xs font-normal text-[var(--text-secondary)]">
                  {tx(`${on} en marche sur ${mcpServers.length}`, `${on} running out of ${mcpServers.length}`)}
                </span>
              </h2>
              <ServerCards servers={servers} onChange={onUpdateMCP} query={query} />
            </section>
          ) : (
            <EmptyState icon={<Server className="w-7 h-7" />} title={tx('Aucun serveur MCP', 'No MCP server')}>
              {tx(
                'Un serveur MCP donne à vos modèles les outils d’un service précis : agenda, base de données, application… Cherchez-en un ci-dessous.',
                'An MCP server gives your models the tools of a precise service: calendar, database, application… Look for one below.'
              )}
            </EmptyState>
          )}
          <Fold
            testId="mcp-catalog"
            open={!mcpServers.length}
            title={tx('Trouver un serveur', 'Find a server')}
            help={tx(
              'Le registre officiel MCP, avec un aperçu de sécurité avant l’ajout.',
              'The official MCP registry, with a security preview before adding.'
            )}
          >
            <Catalog only="mcp" servers={mcpServers} skills={skills} onServers={onUpdateMCP} onSkill={(_, s) => onUpdateSkills(s)} />
          </Fold>
          <Fold
            testId="mcp-advanced"
            title={tx('Options avancées', 'Advanced options')}
            help={tx(
              'Ajouter un serveur à la main, ou depuis le fichier mcp_config.json d’une autre application.',
              'Add a server by hand, or from the mcp_config.json file of another application.'
            )}
          >
            <ServerByHand onUpdate={onUpdateMCP} />
          </Fold>
        </div>
      )}

      {tab === 'skills' && (
        <SkillsTab skills={skills} agents={agents} servers={mcpServers} query={query} show={show} onServers={onUpdateMCP} onUpdate={onUpdateSkills} />
      )}
      {tab === 'plugins' && <CodePluginsPanel />}
    </Screen>
  );
};

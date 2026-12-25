// The know-how it is given, one skill at a time and never without its security panel, and the MCP servers it can use.
// What is already there comes first, with its state; then what fits it; then the catalogue; the rest last.
import React, { useState } from 'react';
import { FileText, PackageSearch, Puzzle, SlidersHorizontal, Sparkles } from 'lucide-react';
import type { MCPServer, Skill } from '../../../../types';
import { tx } from '../../../../i18n';
import { Catalog } from '../../../Catalog';
import { ServerCards } from '../../../ServerCards';
import { AddSkillForm } from '../../../skills/AddSkillForm';
import { useSkillAdd } from '../../../skills/useSkillAdd';
import { btn, field } from '../../../ui';
import { fits } from '../../AgentFields';
import { ToolChoice, useToolKinds } from '../../ToolChoices';
import { SkillGate, useSkillGate } from '../SkillGate';
import { giving, scriptsBy, Switch } from '../shared';
import { chip } from './Brain';
import { useFileSet } from './files';
import type { SectionProps } from './types';
import { Group, note } from './ui';

const groupId = (s: MCPServer) => `mcp__${s.name.replace(/[^a-zA-Z0-9_]/g, '_')}__`;

export const Skills: React.FC<SectionProps> = (p) => {
  const { spec, set, skills, servers, onTrySkill, onUpdateSkills, onUpdateServers, onOpenSkills } = p;
  const { change, gate } = useSkillGate(skills, spec, set, onTrySkill);
  const { groups } = useToolKinds();
  const { goTo } = useFileSet();
  const [fresh, setFresh] = useState<Skill | null>(null);
  const [query, setQuery] = useState('');
  const usable = skills.filter((s) => s.enabled);
  const given = usable.filter((s) => spec.skill_ids.includes(s.id));
  const advised = usable.filter((s) => !given.includes(s) && fits(s, spec, []));
  const others = usable.filter((s) => !given.includes(s) && !advised.includes(s));
  const added = (id: string, all: Skill[]) => {
    onUpdateSkills(all);
    setFresh(all.find((s) => s.id === id) || null);
  };
  const add = useSkillAdd(added);
  const row = (s: Skill) => (
    <li key={s.id} className="flex flex-wrap items-center gap-x-3 gap-y-2 py-2.5" data-skill={s.id}>
      <span className="flex-1 min-w-40">
        <span className="block text-[13px] text-[var(--text-primary)]">{s.name}</span>
        <span className={`block line-clamp-2 ${note}`}>{s.description}</span>
      </span>
      {s.external && <span className={chip}>{s.external.scripts.length ? tx('avec scripts', 'with scripts') : tx('instructions', 'instructions')}</span>}
      {spec.skill_ids.includes(s.id) && (
        <button type="button" onClick={() => goTo(`SKILL:${s.id}`)} className={btn.ghost} aria-label={tx(`Lire le fichier de ${s.name}`, `Read the file of ${s.name}`)}>
          <FileText className="w-4 h-4" aria-hidden="true" /> SKILL.md
        </button>
      )}
      <Switch
        on={spec.skill_ids.includes(s.id)}
        onChange={(on) => change({ skill_ids: on ? [...spec.skill_ids, s.id] : spec.skill_ids.filter((x) => x !== s.id) })}
        label={s.name}
      />
    </li>
  );
  const words = query.trim().toLowerCase();
  const matching = others.filter((s) => !words || `${s.name} ${s.description}`.toLowerCase().includes(words));
  const running = servers.filter((s) => s.status === 'running').length;
  const stopped = servers.length - running;
  return (
    <>
      <Group
        id="skills"
        icon={Puzzle}
        title={tx('Déjà ajoutés', 'Already added')}
        help={tx('Un skill donne un savoir-faire. Un serveur MCP donne les outils d’un service.', 'A skill gives a know-how. An MCP server gives the tools of a service.')}
        value={[
          tx(`${given.length} skill(s)`, `${given.length} skill(s)`),
          running > 0 && tx(`${running} serveur(s) en marche`, `${running} server(s) running`),
          stopped > 0 && tx(`${stopped} arrêté(s)`, `${stopped} stopped`),
        ]
          .filter(Boolean)
          .join(' · ')}
      >
        <section>
          <h4 className="text-xs font-semibold text-[var(--text-primary)]">{tx('Skills de cet agent', 'Skills of this agent')}</h4>
          {given.length ? (
            <ul className="divide-y divide-[var(--border-subtle)]" aria-label="Skills" data-testid="given-skills">
              {given.map(row)}
            </ul>
          ) : (
            <p className={note}>{tx('Aucun pour l’instant.', 'None so far.')}</p>
          )}
        </section>
        <section data-setting="mcp" className="space-y-2">
          <h4 className="text-xs font-semibold text-[var(--text-primary)]">{tx('Serveurs MCP, pour tous vos agents', 'MCP servers, for all your agents')}</h4>
          {servers.length ? (
            <ServerCards
              servers={servers}
              onChange={onUpdateServers}
              more={(s) => {
                const g = groups.find((x) => x.id === groupId(s));
                return (
                  g && (
                    <ul className="mt-1" data-testid="agent-server">
                      <ToolChoice group={g} draft={spec} set={set} known={groups.map((x) => x.id)} label={tx('Pour cet agent', 'For this agent')} help={tx('Ce qu’il peut faire avec ce serveur.', 'What it may do with this server.')} />
                    </ul>
                  )
                );
              }}
            />
          ) : (
            <p className={note}>{tx('Aucun serveur. Cherchez-en un dans le catalogue, plus bas.', 'No server. Look for one in the catalogue, below.')}</p>
          )}
        </section>
      </Group>
      <Group
        id="advised"
        icon={Sparkles}
        title={tx('Recommandés pour cet agent', 'Recommended for this agent')}
        help={tx('Vos skills qui parlent de la même chose que sa mission.', 'Your skills that speak of the same thing as its mission.')}
        value={advised.length ? advised.map((s) => s.name).join(', ') : tx('rien de plus', 'nothing more')}
      >
        {advised.length ? (
          <ul className="divide-y divide-[var(--border-subtle)]">{advised.map(row)}</ul>
        ) : (
          <p className={note}>
            {tx('Aucun autre de vos skills ne parle de sa mission. Le catalogue en propose, juste dessous.', 'None of your other skills speaks of its mission. The catalogue has some, just below.')}
          </p>
        )}
      </Group>
      <Group
        id="add-skill"
        lazy
        icon={PackageSearch}
        title={tx('Chercher dans le catalogue', 'Search the catalogue')}
        help={tx('Skills et serveurs MCP, avec leur aperçu de sécurité.', 'Skills and MCP servers, with their security preview.')}
        value={tx('ClawHub, GitHub, registre MCP', 'ClawHub, GitHub, MCP registry')}
      >
        <Catalog servers={servers} skills={skills} onServers={onUpdateServers} onSkill={added} />
      </Group>
      <Group
        id="skills-more"
        icon={SlidersHorizontal}
        title={tx('Options avancées', 'Advanced options')}
        help={tx('Une adresse précise, un dossier, une archive, ou vos autres skills.', 'A precise address, a folder, an archive, or your other skills.')}
        value={tx(`${others.length} autre(s) skill(s)`, `${others.length} other skill(s)`)}
      >
        <AddSkillForm busy={add.busy ? 'read' : ''} onRead={(source) => void add.read(source)} />
        {add.said}
        {others.length > 0 && (
          <details>
            <summary className={`py-1 cursor-pointer ${note}`}>{tx(`Vos ${others.length} autres skills`, `Your ${others.length} other skills`)}</summary>
            {others.length > 6 && (
              <input value={query} onChange={(e) => setQuery(e.target.value)} placeholder={tx('Chercher parmi eux', 'Search among them')} aria-label={tx('Chercher parmi vos skills', 'Search among your skills')} className={`${field} my-2`} />
            )}
            <ul className="divide-y divide-[var(--border-subtle)]">{matching.map(row)}</ul>
          </details>
        )}
        <button type="button" onClick={onOpenSkills} className={btn.ghost}>
          {tx('Tout gérer dans Plug-ins', 'Manage everything in Plug-ins')}
        </button>
      </Group>
      {gate}
      {fresh && (
        <SkillGate skill={fresh} runs={scriptsBy(spec)} onTry={onTrySkill} onClose={() => setFresh(null)} onGive={() => (set(giving(spec, fresh)), setFresh(null))} />
      )}
    </>
  );
};

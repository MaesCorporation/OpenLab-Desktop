// What it can use, tool by tool. The switches decide; TOOLS.md only holds notes.
import React from 'react';
import type { ToolRule } from '../../../../types';
import { tx } from '../../../../i18n';
import { field } from '../../../ui';
import { Check } from '../../AgentFields';
import { ListField, RuleSelect } from '../../Freedom';
import { useToolGroups } from '../../shared';
import { Switch } from '../shared';
import { MarkdownFile } from './files';
import { useOptions } from './Mission';
import type { SectionProps } from './types';
import { Group, note, Num, Row } from './ui';

/** The groups of tools of an agent, and what changes them. */
export function useTools({ spec, set }: Pick<SectionProps, 'spec' | 'set'>) {
  const groups = useToolGroups() || [];
  return {
    groups,
    has: (id: string) => spec.tools === null || spec.tools.includes(id),
    give: (id: string, on: boolean) => {
      const now = spec.tools === null ? groups.map((g) => g.id) : spec.tools;
      set({ tools: on ? [...now, id] : now.filter((x) => x !== id) });
    },
    rule: (id: string, v: ToolRule | '') => {
      const { [id]: _, ...rest } = spec.perms;
      set({ perms: v ? { ...rest, [id]: v } : rest });
    },
  };
}

export const ToolRow: React.FC<{ id: string; label: string; help: string; tools: ReturnType<typeof useTools>; spec: SectionProps['spec'] }> = ({
  id,
  label,
  help,
  tools,
  spec,
}) => (
  <li className="flex flex-wrap items-center gap-x-3 gap-y-2 py-2.5" data-tool={id} data-setting={`tool:${id}`}>
    <span className="flex-1 min-w-40">
      <span className="block text-[13px] text-[var(--text-primary)]">{label}</span>
      <span className={`block ${note}`}>{help}</span>
    </span>
    {tools.has(id) && (
      <RuleSelect
        value={spec.perms[id]}
        onChange={(v) => tools.rule(id, v)}
        label={label}
        level={spec.freedom.level}
        files={id === 'connector_fs_'}
        reads={spec.execution_mode !== 'Demander' && ['connector_web_search', 'connector_sqlite_query'].includes(id)}
      />
    )}
    <Switch on={tools.has(id)} onChange={(on) => tools.give(id, on)} label={label} />
  </li>
);

export const Tools: React.FC<SectionProps> = (p) => {
  const { spec, set } = p;
  const { o, change } = useOptions(p);
  const tools = useTools(p);
  return (
    <>
      <Group
        id="tools"
        testId="adv-tools-list"
        title={tx('Outils et permissions', 'Tools and permissions')}
        help={tx(
          'Une permission donnée ici vaut pour cet agent seulement, et se révoque en un clic. Un paiement suit toujours le plafond et les sites choisis dans Liberté.',
          'A permission given here is for this agent only, and is revoked in one click. A payment always follows the cap and the sites chosen in Freedom.'
        )}
      >
        <ul className="divide-y divide-[var(--border-subtle)]" aria-label={tx('Outils', 'Tools')}>
          {tools.groups
            .filter((g) => !g.id.startsWith('mcp__'))
            .map((g) => (
              <ToolRow key={g.id} {...g} tools={tools} spec={spec} />
            ))}
          {tools.groups.length > 0 && !tools.groups.some((g) => g.id === 'connector_shell_exec') && (
            <li className="py-2.5" data-setting="tool:connector_shell_exec">
              <span className="block text-[13px] text-[var(--text-primary)]">{tx('Lancer des commandes', 'Run commands')}</span>
              <span className={`block ${note}`}>
                {tx(
                  'Coupé pour tout OpenLab. S’ouvre dans Plug-ins › Connecteurs, puis se règle ici.',
                  'Turned off for the whole of OpenLab. Opened in Plug-ins › Connectors, then set here.'
                )}
              </span>
            </li>
          )}
        </ul>
        <Check
          checked={spec.tools === null}
          onChange={(on) => set({ tools: on ? null : tools.groups.map((g) => g.id) })}
          label={tx('Tous, y compris ceux que vous ajouterez', 'All of them, also those you add later')}
          help={tx('À réserver à un agent de confiance.', 'For an agent you trust.')}
        />
      </Group>
      <Group title={tx('Garde-fous', 'Safeguards')}>
        <Row
          id="confirm"
          label={tx('Confirmer les actions irréversibles', 'Confirm what cannot be undone')}
          help={tx(
            'Supprimer, payer, publier : il demande toujours, même en liberté totale.',
            'Deleting, paying, publishing: it always asks, even in full freedom.'
          )}
        >
          <Switch
            on={o.confirm}
            onChange={(confirm) => change({ confirm })}
            label={tx('Confirmer les actions irréversibles', 'Confirm what cannot be undone')}
            testId="opt-confirm"
          />
        </Row>
        <ListField
          setting="blocked_sites"
          id="opt-blocked"
          label={tx('Sites interdits', 'Forbidden sites')}
          value={o.blocked_sites}
          onChange={(blocked_sites) => change({ blocked_sites })}
          placeholder={tx('Aucun', 'None')}
          help={tx(
            'Il ne peut ni les lire ni y agir, quel que soit l’outil. Les règles par dossier sont dans Liberté.',
            'It can neither read them nor act on them, whatever the tool. The rules by folder are in Freedom.'
          )}
        />
      </Group>
      <Group title={tx('Rythme', 'Pace')}>
        <Row
          id="together"
          label={tx('Plusieurs lectures', 'Several readings')}
          help={tx('Une action qui change quelque chose se fait toujours seule.', 'An action that changes something is always done alone.')}
        >
          <select
            value={o.together ? 'yes' : 'no'}
            data-testid="opt-together"
            onChange={(e) => change({ together: e.target.value === 'yes' })}
            className={`${field} !w-44`}
          >
            <option value="no">{tx('L’une après l’autre', 'One after the other')}</option>
            <option value="yes">{tx('En même temps', 'At the same time')}</option>
          </select>
        </Row>
        <Row
          id="tries"
          label={tx('Essais quand une lecture échoue', 'Tries when a reading fails')}
          help={tx('Une action n’est jamais refaite toute seule.', 'An action is never done again by itself.')}
        >
          <Num value={o.tries} onChange={(v) => change({ tries: v || 1 })} min={1} max={5} testId="opt-tries" />
        </Row>
        <Row
          id="tool_seconds"
          label={tx('Délai maximum d’un outil', 'Longest time for a tool')}
          help={tx('Vide : le délai habituel de chaque outil.', 'Empty: the usual time of each tool.')}
        >
          <Num
            value={o.tool_seconds || null}
            onChange={(v) => change({ tool_seconds: v || 0 })}
            min={5}
            max={3600}
            unit={tx('secondes', 'seconds')}
            testId="opt-seconds"
            placeholder="—"
          />
        </Row>
        <Row
          id="max_searches"
          label={tx('Recherches web par réponse, au plus', 'Web searches for each answer, at most')}
          help={tx('Au-delà, il répond avec ce qu’il a trouvé.', 'Beyond that, it answers with what it found.')}
        >
          <Num value={spec.max_searches || null} onChange={(v) => set({ max_searches: v || 5 })} min={1} max={20} testId="agent-max-searches" />
        </Row>
      </Group>
      <div className="pt-5">
        <MarkdownFile
          file="TOOLS"
          help={tx(
            'Vos notes sur ses outils : chemins utiles, habitudes, avertissements. Les permissions se règlent plus haut, jamais dans ce texte.',
            'Your notes on its tools: useful paths, habits, warnings. The permissions are set above, never in this text.'
          )}
        />
      </div>
    </>
  );
};

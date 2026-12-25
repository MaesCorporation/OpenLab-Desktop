// What it can use, tool by tool. The switches decide; TOOLS.md only holds notes.
import React from 'react';
import { Gauge, ShieldAlert } from 'lucide-react';
import { tx } from '../../../../i18n';
import { field } from '../../../ui';
import { Check } from '../../AgentFields';
import { ListField } from '../../Freedom';
import { kindValue, ToolChoice, ToolPresets, ToolSummary, useToolKinds } from '../../ToolChoices';
import { Switch } from '../shared';
import { FileLink } from './files';
import { useOptions } from './Mission';
import type { SectionProps } from './types';
import { Group, note, Num, Row } from './ui';

export const Tools: React.FC<SectionProps> = (p) => {
  const { spec, set } = p;
  const { o, change } = useOptions(p);
  const { groups, kinds } = useToolKinds();
  const known = groups.map((g) => g.id);
  return (
    <>
      <Group
        id="tools"
        fixed
        testId="adv-tools-list"
        title={tx('Outils et permissions', 'Tools and permissions')}
        help={tx(
          'Pour cet agent seulement. Un paiement suit toujours le plafond et les sites choisis dans Liberté.',
          'For this agent only. A payment always follows the cap and the sites chosen in Freedom.'
        )}
      >
        <ToolSummary draft={spec} groups={groups} />
        <ToolPresets draft={spec} set={set} agentId={p.agentId || 'new'} />
      </Group>
      {kinds.map((k) => (
        <Group key={k.id} id={k.id} icon={k.icon} title={k.title} help={k.help} value={kindValue(spec, k.list)}>
          <ul className="-my-3 divide-y divide-[var(--border-subtle)]" aria-label={k.title}>
            {k.list.map((g) => (
              <ToolChoice key={g.id} group={g} draft={spec} set={set} known={known} />
            ))}
            {k.id === 'tools-code' && groups.length > 0 && !known.includes('connector_shell_exec') && (
              <li className="py-3" data-setting="tool:connector_shell_exec">
                <span className="block text-[13px] text-[var(--text-primary)]">{tx('Lancer des commandes', 'Run commands')}</span>
                <span className={`block ${note}`}>
                  {tx(
                    'Coupé pour tout OpenLab. S’ouvre dans Plug-ins › Connecteurs, puis se règle ici.',
                    'Turned off for the whole of OpenLab. Opened in Plug-ins › Connectors, then set here.'
                  )}
                </span>
              </li>
            )}
            {!k.list.length && k.id !== 'tools-code' && <li className={`py-3 ${note}`}>{tx('Aucun outil de ce genre n’est en marche.', 'No tool of this kind is on.')}</li>}
          </ul>
          {k.id === 'tools-links' && (
            <Check
              checked={spec.tools === null}
              onChange={(on) => set({ tools: on ? null : known })}
              label={tx('Tous les outils, y compris ceux que vous ajouterez', 'All the tools, also those you add later')}
              help={tx('À réserver à un agent de confiance.', 'For an agent you trust.')}
            />
          )}
        </Group>
      ))}
      <Group
        id="safeguards"
        icon={ShieldAlert}
        title={tx('Garde-fous', 'Safeguards')}
        help={tx('Ce qu’il ne fait jamais sans vous.', 'What it never does without you.')}
        value={`${o.confirm ? tx('Confirmation activée', 'Confirmation on') : tx('Confirmation selon sa liberté', 'Confirmation by its freedom')} · ${tx('Sites interdits', 'Forbidden sites')}${tx(' :', ':')} ${o.blocked_sites.length || tx('aucun', 'none')}`}
      >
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
      <Group
        id="pace"
        icon={Gauge}
        title={tx('Rythme', 'Pace')}
        help={tx('Essais, délais et nombre de recherches.', 'Tries, delays and number of searches.')}
        value={[
          o.together ? tx('En même temps', 'At the same time') : tx('L’une après l’autre', 'One after the other'),
          tx(`${o.tries} essai${o.tries > 1 ? 's' : ''}`, `${o.tries} ${o.tries > 1 ? 'tries' : 'try'}`),
          tx(`${spec.max_searches} recherches au plus`, `${spec.max_searches} searches at most`),
        ].join(' · ')}
      >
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
      <FileLink files={['TOOLS']} />
    </>
  );
};

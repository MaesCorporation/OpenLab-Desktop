// When it works by itself, and where it talks to its user. A sentence is enough for a schedule.
import React, { useEffect, useState } from 'react';
import { MessageSquare } from 'lucide-react';
import type { ChannelsData } from '../../../../types';
import { api } from '../../../../services/api';
import { tx } from '../../../../i18n';
import { WatchPanel } from '../../../proactive/WatchPanel';
import { fmtDate } from '../../../proactive/RunCard';
import { zones } from '../../../TasksView';
import { btn, field } from '../../../ui';
import { Check, InitiativeChoice, Label, ProactivityFields, QuietFields, SourceFields } from '../../AgentFields';
import { useOptions } from './Mission';
import type { SectionProps } from './types';
import { Group, note, Row } from './ui';

const here = Intl.DateTimeFormat().resolvedOptions().timeZone;

const Schedule: React.FC<SectionProps & { others: number }> = ({ spec, set, others }) => {
  const zone = spec.options.zone || here;
  const [plan, setPlan] = useState<{ ok: boolean; label: string; nextRuns?: string[]; error?: string } | null>(null);
  const { on, schedule } = spec.task;
  useEffect(() => {
    if (!on || !schedule.trim()) return setPlan(null);
    let live = true;
    const t = setTimeout(
      () =>
        void api
          .previewSchedule(schedule, zone)
          .then((r) => live && setPlan(r))
          .catch(() => {}),
      300
    );
    return () => {
      live = false;
      clearTimeout(t);
    };
  }, [on, schedule, zone]);
  return (
    <Group id="schedule" title={tx('Travail à heure fixe', 'Work at a set time')}>
      <Check
        checked={on}
        testId="agent-task-on"
        onChange={(yes) => set({ task: { ...spec.task, on: yes, prompt: spec.task.prompt || spec.mission } })}
        label={tx('Il travaille seul, à heure fixe', 'It works by itself, at a set time')}
      />
      {on && (
        <>
          <Label label={tx('Quand ?', 'When?')} help={tx('Une phrase suffit : « chaque lundi à 9h ».', 'A sentence is enough: “every monday at 9am”.')}>
            <input
              data-testid="agent-schedule"
              value={schedule}
              onChange={(e) => set({ task: { ...spec.task, schedule: e.target.value } })}
              className={field}
            />
          </Label>
          {plan && (
            <p className={plan.ok ? note : 'text-xs text-[var(--warning)]'} role="status" data-testid="schedule-read">
              {plan.ok
                ? `${plan.label || tx('Compris', 'Understood')} · ${tx('prochaines fois :', 'next times:')} ${(plan.nextRuns || [])
                    .slice(0, 3)
                    .map((r) => fmtDate(r))
                    .join(' · ')}`
                : plan.error || tx('Planification non comprise.', 'Schedule not understood.')}
            </p>
          )}
          <Label label={tx('Consigne', 'Instruction')}>
            <textarea
              data-testid="agent-task"
              rows={3}
              value={spec.task.prompt}
              onChange={(e) => set({ task: { ...spec.task, prompt: e.target.value } })}
              placeholder={tx('Ce qu’il doit faire à chaque fois', 'What it must do each time')}
              className={field}
            />
          </Label>
        </>
      )}
      {others > 0 && (
        <p className={note}>
          {tx(`Il a aussi ${others} autre(s) tâche(s), dans sa fiche, onglet Tâches.`, `It also has ${others} other task(s), on its page, Tasks tab.`)}
        </p>
      )}
    </Group>
  );
};

const Channels: React.FC<SectionProps> = ({ agentId, agent, agents, onOpenChannels }) => {
  const [data, setData] = useState<ChannelsData | null>(null);
  const [error, setError] = useState('');
  useEffect(() => {
    api
      .channels()
      .then(setData)
      .catch((e) => setError(e.message));
  }, []);
  const change = (body: Parameters<typeof api.changeSession>[0]) =>
    void api
      .changeSession(body)
      .then(setData)
      .catch((e) => setError(e.message));
  const label = (id: string) => data?.channels.find((c) => c.id === id)?.label || id;
  const linked = (data?.channels || []).filter((c) => c.linked && (!c.agentId || c.agentId === agentId));
  const mine = (s: ChannelsData['sessions'][number]) => Boolean(agentId) && s.agent_id === agentId;
  const groups = (data?.sessions || []).filter((s) => s.kind === 'group');
  const people = (data?.sessions || []).filter((s) => s.kind === 'private' && mine(s));
  return (
    <>
      <Group
        id="channels"
        title={tx('Messageries reliées', 'Linked channels')}
        help={tx(
          'Il vous écrit dans OpenLab, et sur les messageries que vous reliez. Les jetons restent dans le coffre chiffré.',
          'It writes to you in OpenLab, and on the channels you link. Tokens stay in the encrypted vault.'
        )}
        action={
          <button type="button" onClick={onOpenChannels} className={btn.ghost}>
            <MessageSquare className="w-4 h-4" aria-hidden="true" /> {tx('Voir les canaux', 'See the channels')}
          </button>
        }
      >
        {linked.length ? (
          <ul className="divide-y divide-[var(--border-subtle)]">
            {linked.map((c) => (
              <li key={c.id} className="flex flex-wrap items-center gap-3 py-2 text-[13px] text-[var(--text-primary)]">
                <span className="flex-1">
                  {c.label}
                  <span className={`block ${note}`}>
                    {c.agentId
                      ? tx('Son bot à lui : il ne répond que comme cet agent', 'Its own bot: it only answers as this agent')
                      : tx('Bot principal, partagé par vos agents', 'Main bot, shared by your agents')}
                  </span>
                </span>
                <span className={note}>{c.enabled ? tx('en service', 'on') : tx('arrêté', 'off')}</span>
              </li>
            ))}
          </ul>
        ) : (
          <p className={note}>{tx('Aucune pour l’instant.', 'None for now.')}</p>
        )}
      </Group>
      <Group
        id="people"
        title={tx('Personnes et groupes autorisés', 'Allowed people and groups')}
        help={tx(
          'En privé, vous seul pouvez lui parler. Dans un groupe, il répond seulement si vous l’autorisez ici et si on le mentionne, sans accès à votre mémoire, à vos fichiers ni à vos projets.',
          'In private, only you can talk to it. In a group, it only answers if you allow it here and it is mentioned, without access to your memory, your files or your projects.'
        )}
      >
        {people.length > 0 && (
          <p className={note}>{tx('En privé : ', 'In private: ') + people.map((s) => `${s.title || tx('vous', 'you')} (${label(s.channel)})`).join(', ')}</p>
        )}
        {groups.length ? (
          <ul className="divide-y divide-[var(--border-subtle)]">
            {groups.map((s) => (
              <li key={s.id} className="flex flex-wrap items-center gap-3 py-2 text-[13px] text-[var(--text-primary)]" data-testid="agent-group">
                <span className="flex-1 min-w-40">
                  {s.title || tx('Groupe sans nom', 'Unnamed group')} <span className={note}>· {label(s.channel)}</span>
                  {s.allowed && !mine(s) && (
                    <span className={`block ${note}`}>
                      {tx('Y répond : ', 'Answers there: ')}
                      {agents.find((a) => a.id === s.agent_id)?.name || tx('agent principal', 'main agent')}
                    </span>
                  )}
                </span>
                {mine(s) && s.allowed && (
                  <select
                    value={s.members}
                    onChange={(e) => change({ id: s.id, members: e.target.value as 'owner' | 'all' })}
                    aria-label={tx('Qui peut lui parler', 'Who can talk to it')}
                    className={`${field} !w-auto !py-1.5`}
                  >
                    <option value="owner">{tx('Moi seulement', 'Only me')}</option>
                    <option value="all">{tx('Tout le groupe', 'The whole group')}</option>
                  </select>
                )}
                {agent && (
                  <button
                    type="button"
                    onClick={() => change(mine(s) && s.allowed ? { id: s.id, allowed: false } : { id: s.id, agent_id: agentId, allowed: true })}
                    className={btn.ghost}
                  >
                    {mine(s) && s.allowed ? tx('Retirer', 'Remove') : tx('Autoriser cet agent', 'Allow this agent')}
                  </button>
                )}
              </li>
            ))}
          </ul>
        ) : (
          <p className={note}>
            {tx(
              'Aucun groupe : invitez le bot dans un groupe et mentionnez-le, il apparaîtra ici.',
              'No group: invite the bot to a group and mention it, and it will appear here.'
            )}
          </p>
        )}
        {error && (
          <p role="alert" className="text-xs text-[var(--danger)]">
            {error}
          </p>
        )}
      </Group>
    </>
  );
};

export const When: React.FC<SectionProps> = (p) => {
  const { spec, set, agentId, projects, stamp } = p;
  const { o, change } = useOptions(p);
  const [tasks, setTasks] = useState(0);
  useEffect(() => {
    if (agentId)
      api
        .agent(agentId)
        .then((d) => setTasks(d.tasks.length))
        .catch(() => {});
  }, [agentId, stamp]);
  return (
    <div>
      <Schedule {...p} others={Math.max(0, tasks - 1)} />
      <Group title={tx('Rythme', 'Pace')}>
        <Row
          id="zone"
          label={tx('Fuseau horaire', 'Time zone')}
          help={tx('Pour ses horaires, ses heures actives et ses heures de silence.', 'For its schedules, its active hours and its quiet hours.')}
        >
          <select value={o.zone} data-testid="opt-zone" onChange={(e) => change({ zone: e.target.value })} className={`${field} !w-60`}>
            <option value="">{tx(`Celui de l’ordinateur (${here})`, `The one of the computer (${here})`)}</option>
            {zones.map((z) => (
              <option key={z} value={z}>
                {z}
              </option>
            ))}
          </select>
        </Row>
        <InitiativeChoice draft={spec} set={set} />
        {spec.proactivity.enabled && <ProactivityFields draft={spec} set={set} details quiet={false} />}
        <QuietFields draft={spec} set={set} />
      </Group>
      <Group
        id="watch"
        title={tx('Consigne de veille', 'What to watch')}
        help={tx(
          'Ce qu’il regarde quand il travaille de lui-même. Réutilisable dans une tâche avec {{veille}}. Gardée dans AGENT.md, section Mission.',
          'What it looks at when it works by itself. Usable in a task with {{watch}}. Kept in AGENT.md, Mission section.'
        )}
      >
        <textarea
          rows={3}
          maxLength={2000}
          value={o.watch}
          data-testid="opt-watch"
          aria-label={tx('Consigne de veille', 'What to watch')}
          onChange={(e) => change({ watch: e.target.value })}
          placeholder={tx('Les nouveaux appels d’offres de plus de 5 000 €, et rien d’autre', 'New calls for tender above €5,000, and nothing else')}
          className={field}
        />
      </Group>
      <Group id="events" title={tx('Événements déclencheurs', 'Events that start it')}>
        {agentId ? (
          <WatchPanel projects={projects} version={stamp} agentId={agentId} calm />
        ) : (
          <SourceFields sources={spec.sources} onChange={(sources) => set({ sources })} />
        )}
      </Group>
      <Channels {...p} />
    </div>
  );
};

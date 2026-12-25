// What it remembers and what it reads. MEMORY.md is a live file: it is saved on its own, at once.
import React, { useEffect, useState } from 'react';
import { BookOpen, Brain, Download, FolderKanban, UserRound } from 'lucide-react';
import type { AgentDetail, MemoryData } from '../../../../types';
import { api } from '../../../../services/api';
import { tx } from '../../../../i18n';
import { Memories } from '../../../memory/sections';
import { btn } from '../../../ui';
import { Check, Choice } from '../../AgentFields';
import { Switch } from '../shared';
import { FileLink } from './files';
import { useOptions } from './Mission';
import type { SectionProps } from './types';
import { Group, note, Num, Row, saveText, Setting } from './ui';

export const Memory: React.FC<SectionProps> = (p) => {
  const { spec, set, agentId, projects, stamp } = p;
  const { o, change } = useOptions(p);
  const [detail, setDetail] = useState<AgentDetail | null>(null);
  const [error, setError] = useState('');
  const [said, setSaid] = useState('');
  const load = () =>
    api
      .agent(agentId)
      .then(setDetail)
      .catch((e) => setError(e.message));
  useEffect(() => {
    if (agentId) void load();
  }, [agentId, stamp]);
  const act = async (q: Promise<MemoryData>) => {
    setError('');
    try {
      await q;
      await load();
      return true;
    } catch (e: any) {
      setError(e.message || String(e));
      return false;
    }
  };
  const inProjects = projects.filter((x) => spec.project_ids.includes(x.id));
  return (
    <>
      <Group
        id="shared"
        icon={UserRound}
        title={tx('Ce qu’il sait de vous', 'What it knows about you')}
        help={tx('Mémoire partagée ou à lui seul, et oubli.', 'Shared memory or its own, and forgetting.')}
        value={[
          spec.shared_memory ? tx('mémoire partagée', 'shared memory') : tx('la sienne seulement', 'its own only'),
          o.keep_days ? tx(`oubli après ${o.keep_days} jours`, `forgets after ${o.keep_days} days`) : tx('garde tout', 'keeps everything'),
        ].join(' · ')}
      >
        <Choice
          legend={tx('Mémoire', 'Memory')}
          value={spec.shared_memory ? 'shared' : 'own'}
          onChange={(v) => set({ shared_memory: v === 'shared' })}
          options={[
            { id: 'shared', label: tx('Partagée : votre profil, la mémoire commune, et la sienne', 'Shared: your profile, the shared memory, and its own') },
            {
              id: 'own',
              label: tx('La sienne seulement', 'Its own only'),
              help: tx('Il ne sait de vous que ce que vous lui dites.', 'It only knows what you tell it.'),
            },
          ]}
        />
        <Row
          id="keep_days"
          label={tx('Oubli automatique', 'Forgetting by itself')}
          help={tx(
            'Un souvenir qui n’a pas changé depuis ce délai est oublié. Vide : il garde tout.',
            'A memory unchanged for that long is forgotten. Empty: it keeps everything.'
          )}
        >
          <Num
            value={o.keep_days || null}
            onChange={(v) => change({ keep_days: v || 0 })}
            min={1}
            max={3650}
            unit={tx('jours', 'days')}
            testId="opt-keep-days"
            placeholder="—"
          />
        </Row>
      </Group>
      <Group
        id="projects"
        icon={FolderKanban}
        value={inProjects.map((x) => x.name).join(', ') || tx('aucun', 'none')}
        title={tx('Projets liés', 'Linked projects')}
        help={tx(
          'Il lit leurs documents et suit leurs consignes. Rien d’un autre projet ne lui parvient.',
          'It reads their documents and follows their instructions. Nothing of another project reaches it.'
        )}
      >
        {projects.length ? (
          <div className="space-y-2">
            {projects.map((x) => (
              <Check
                key={x.id}
                checked={spec.project_ids.includes(x.id)}
                onChange={(on) => set({ project_ids: on ? [...spec.project_ids, x.id] : spec.project_ids.filter((i) => i !== x.id) })}
                label={x.name}
                help={tx(`${x.documents.length} document(s)`, `${x.documents.length} document(s)`)}
              />
            ))}
          </div>
        ) : (
          <p className={note}>{tx('Aucun projet. Vous pourrez en lier plus tard.', 'No projects. You can link some later.')}</p>
        )}
        {inProjects.some((x) => x.documents.length > 0) && (
          <details>
            <summary className={`py-1 cursor-pointer ${note}`}>{tx('Voir ses sources de connaissance', 'See its sources of knowledge')}</summary>
            <ul className="pl-4 list-disc text-xs text-[var(--text-primary)]">
              {inProjects.flatMap((x) => x.documents.map((d) => <li key={d.id}>{`${d.filename} · ${x.name}`}</li>))}
            </ul>
          </details>
        )}
        <Row
          id="cite"
          label={tx('Citer ses sources, toujours', 'Always cite its sources')}
          help={tx(
            'S’il a lu une page ou un document sans le citer, OpenLab ajoute la liste sous sa réponse.',
            'If it read a page or a document without citing it, OpenLab adds the list under its answer.'
          )}
        >
          <Switch on={o.cite} onChange={(cite) => change({ cite })} label={tx('Citer ses sources, toujours', 'Always cite its sources')} testId="opt-cite" />
        </Row>
      </Group>
      {agentId ? (
        <>
          <Group
            id="memories"
            icon={Brain}
            title={tx('Ce qu’il retient', 'What it remembers')}
            help={tx('Ses souvenirs, un par un. Vous pouvez les corriger.', 'Its memories, one by one. You can correct them.')}
            value={
              detail
                ? detail.memories.length
                  ? tx(`${detail.memories.length} souvenir(s)`, `${detail.memories.length} memories`)
                  : tx('rien pour l’instant', 'nothing yet')
                : ''
            }
          >
            {detail && <Memories memories={detail.memories} projects={projects} act={act} agents={[]} agentId={agentId} />}
            <Setting id="memory-export">
              <button
                type="button"
                data-testid="memory-export"
                className={btn.ghost}
                onClick={async () => {
                  try {
                    const f = await api.agentMemoryFile(agentId);
                    saveText(f.name, f.content);
                    setSaid(
                      f.left
                        ? tx(`Exportée, sans ${f.left} souvenir(s) sensible(s).`, `Exported, without ${f.left} sensitive memories.`)
                        : tx('Exportée, sans secret.', 'Exported, without secrets.')
                    );
                  } catch (e: any) {
                    setError(e.message);
                  }
                }}
              >
                <Download className="w-4 h-4" aria-hidden="true" /> {tx('Exporter sans secrets (.md)', 'Export without secrets (.md)')}
              </button>
              {said && (
                <span role="status" className={`ml-2 ${note}`}>
                  {said}
                </span>
              )}
            </Setting>
          </Group>
          {error && (
            <p role="alert" className="text-xs text-[var(--danger)]">
              {error}
            </p>
          )}
          <FileLink files={spec.shared_memory ? ['MEMORY', 'USER', 'GOALS'] : ['MEMORY']} />
        </>
      ) : (
        <Group
          id="memories"
          icon={BookOpen}
          title={tx('Ses premiers souvenirs', 'Its first memories')}
          value={spec.memories.split('\n').filter((l) => l.trim()).length || tx('aucun', 'none')}
          help={tx('Une ligne par souvenir, gardée à la création de l’agent.', 'One line for each memory, kept when the agent is created.')}
        >
          <textarea
            rows={5}
            aria-label="MEMORY.md"
            data-testid="agent-memory"
            value={spec.memories}
            onChange={(e) => set({ memories: e.target.value })}
            placeholder={tx('- Préfère les réponses courtes\n- Habite à Nantes', '- Prefers short answers\n- Lives in Nantes')}
            className="w-full p-3 rounded-[var(--radius-control)] bg-[var(--bg-main)] border border-[var(--border-subtle)] text-[13px] font-mono-code text-[var(--text-primary)] placeholder-[var(--text-muted)]"
          />
        </Group>
      )}
    </>
  );
};

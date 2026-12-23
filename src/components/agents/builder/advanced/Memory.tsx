// What it remembers and what it reads. MEMORY.md is a live file: it is saved on its own, at once.
import React, { useEffect, useState } from 'react';
import { Download } from 'lucide-react';
import type { AgentDetail, MemoryData } from '../../../../types';
import { api } from '../../../../services/api';
import { tx } from '../../../../i18n';
import { FileEditor } from '../../../memory/FileEditor';
import { Memories } from '../../../memory/sections';
import { btn } from '../../../ui';
import { Check, Choice } from '../../AgentFields';
import { Switch } from '../shared';
import { Earlier, FileFold, Seen, type View } from './files';
import { useOptions } from './Mission';
import type { SectionProps } from './types';
import { Fold, Group, note, Num, Row, saveText, Setting } from './ui';

/** A file of the workspace as it is on the disk. @param kept shown for reference: it is not the agent's */
const WorkspaceFile: React.FC<{ id: string; path: string; name: string; stamp: number; kept?: string; onSaved?: () => void }> = ({
  id,
  path,
  name,
  stamp,
  kept,
  onSaved,
}) => {
  const [view, setView] = useState<View>('see');
  const [open, setOpen] = useState(false);
  const [text, setText] = useState<string | null>(null);
  const [off, setOff] = useState('');
  const [saved, setSaved] = useState(0);
  const [back, setBack] = useState('');
  const [error, setError] = useState('');
  useEffect(() => {
    if (!open) return;
    api
      .openFile(path)
      .then((f) => (setText(f.content), setOff('')))
      .catch((e) => setOff(e.message));
  }, [path, stamp, saved, open]);
  /** An earlier version is put back like any change: the present one stays in the history. */
  const restore = async (content: string) => {
    try {
      const now = await api.openFile(path);
      const r = await api.saveFile(path, content, now.hash);
      if ('conflict' in r) throw new Error(tx('Le fichier vient de changer. Recommencez.', 'The file has just changed. Try again.'));
      setBack(tx('Version remise en place.', 'Version put back.'));
      setSaved((n) => n + 1);
      setView('see');
      onSaved?.();
    } catch (e: any) {
      setError(e.message || String(e));
    }
  };
  return (
    <FileFold
      id={id}
      name={name}
      state={kept ? tx('le vôtre, pour tous les agents', 'yours, for all agents') : tx('écrit aussi par l’agent', 'also written by the agent')}
      view={view}
      onView={setView}
      open={open}
      onOpen={setOpen}
      folder={off ? undefined : () => void api.openFileFolder(path).catch((e) => setError(e.message))}
    >
      {kept && <p className={note}>{kept}</p>}
      {(off || error) && (
        <p role="alert" className="text-xs text-[var(--danger)]">
          {off || error}
        </p>
      )}
      {back && (
        <p role="status" className={note}>
          {back}
        </p>
      )}
      {!open || off || text === null ? null : view === 'see' ? (
        <Seen text={text} />
      ) : view === 'edit' ? (
        <FileEditor
          path={path}
          rows={14}
          version={stamp + saved}
          help={tx(
            'Enregistré tout de suite, avec son propre bouton : l’agent écrit aussi dans ce fichier.',
            'Saved at once, with its own button: the agent also writes in this file.'
          )}
          onSaved={() => (setSaved((n) => n + 1), onSaved?.())}
        />
      ) : (
        <Earlier
          stamp={saved + stamp}
          load={async () => (await api.fileHistory(path)).versions}
          open={(n) => api.fileVersion(path, n)}
          onBack={(content) => void restore(content)}
          empty={tx('Une seule version pour l’instant.', 'Only one version so far.')}
        />
      )}
    </FileFold>
  );
};

export const Memory: React.FC<SectionProps> = (p) => {
  const { spec, set, agentId, projects, stamp } = p;
  const { o, change } = useOptions(p);
  const [detail, setDetail] = useState<AgentDetail | null>(null);
  const [error, setError] = useState('');
  const [said, setSaid] = useState('');
  const [turn, setTurn] = useState(0);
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
      setTurn((n) => n + 1);
      return true;
    } catch (e: any) {
      setError(e.message || String(e));
      return false;
    }
  };
  const inProjects = projects.filter((x) => spec.project_ids.includes(x.id));
  return (
    <div>
      <Group id="shared" title={tx('Ce qu’il sait de vous', 'What it knows about you')}>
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
          <Fold
            id="memories"
            title={tx('Ce qu’il retient', 'What it remembers')}
            value={
              detail &&
              (detail.memories.length
                ? tx(`${detail.memories.length} souvenir(s)`, `${detail.memories.length} memories`)
                : tx('rien pour l’instant', 'nothing yet'))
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
          </Fold>
          {error && (
            <p role="alert" className="text-xs text-[var(--danger)]">
              {error}
            </p>
          )}
          <div className="pt-5 space-y-3">
            <WorkspaceFile id="MEMORY" name="MEMORY.md" path={`agents/${agentId}/MEMORY.md`} stamp={stamp + turn} onSaved={() => void load()} />
            {spec.shared_memory && (
              <>
                {(['USER', 'GOALS'] as const).map((f) => (
                  <WorkspaceFile
                    key={f}
                    id={f}
                    name={`${f}.md`}
                    path={`${f}.md`}
                    stamp={stamp}
                    kept={
                      f === 'USER'
                        ? tx(
                            'Votre profil, que cet agent lit. Le modifier vaut pour tous vos agents.',
                            'Your profile, which this agent reads. Changing it is for all your agents.'
                          )
                        : tx(
                            'Vos objectifs, que cet agent lit. Les modifier vaut pour tous vos agents.',
                            'Your goals, which this agent reads. Changing them is for all your agents.'
                          )
                    }
                  />
                ))}
              </>
            )}
          </div>
        </>
      ) : (
        <Group
          id="file:MEMORY"
          title={tx('Ses premiers souvenirs · MEMORY.md', 'Its first memories · MEMORY.md')}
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
    </div>
  );
};

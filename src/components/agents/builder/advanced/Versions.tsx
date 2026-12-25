// Each save keeps the version before. Two of them can be compared, and one file can go back alone.
import React, { useEffect, useRef, useState } from 'react';
import { CheckCircle2, Download, GitCompare, History, PackageCheck, Upload } from 'lucide-react';
import type { AgentComparison, AgentVersion } from '../../../../types';
import { api } from '../../../../services/api';
import { tx } from '../../../../i18n';
import { DiffLines } from '../../../DiffLines';
import { btn, field } from '../../../ui';
import { ago } from '../../shared';
import { download } from '../shared';
import { chip } from './Brain';
import type { SectionProps } from './types';
import { Group, note } from './ui';

export const Versions: React.FC<SectionProps & { onImported: (draftId: string) => void }> = ({ agentId, dirty, stamp, onRestored, onImported }) => {
  const [versions, setVersions] = useState<AgentVersion[]>([]);
  const [from, setFrom] = useState(0);
  const [to, setTo] = useState(0);
  const [seen, setSeen] = useState<AgentComparison | null>(null);
  const [exported, setExported] = useState('');
  const [said, setSaid] = useState('');
  const [error, setError] = useState('');
  const picker = useRef<HTMLInputElement>(null);
  const act = async (fn: () => Promise<unknown>) => {
    setError('');
    setSaid('');
    try {
      await fn();
    } catch (e: any) {
      setError(e.message || String(e));
    }
  };
  const load = async () => {
    const list = (await api.agentBuilder(agentId)).versions;
    setVersions(list);
    setTo(list[0]?.n || 0);
    setFrom(list[1]?.n || 0);
    setSeen(null);
  };
  useEffect(() => {
    if (agentId) void act(load);
  }, [agentId, stamp]);
  const back = (n: number, key = '', name = '') =>
    act(async () => {
      await api.rollbackAgent(agentId, n, key);
      onRestored();
      await load();
      setSaid(
        key
          ? tx(`${name} est revenu à la version ${n}.`, `${name} is back to version ${n}.`)
          : tx(`L’agent est revenu à la version ${n}.`, `The agent is back to version ${n}.`)
      );
    });
  const pick = (value: number, change: (n: number) => void, label: string) => (
    <select value={value} onChange={(e) => (change(Number(e.target.value)), setSeen(null))} aria-label={label} className={`${field} !w-28`}>
      {versions.map((v) => (
        <option key={v.n} value={v.n}>
          v{v.n}
        </option>
      ))}
    </select>
  );
  const mark = (m: { ok?: number; total?: number }) =>
    m.total ? ` · ${tx(`${m.ok} sur ${m.total} à l’étude gelée`, `${m.ok} out of ${m.total} on the frozen set`)}` : '';
  return (
    <>
      {agentId ? (
        <>
          <Group
            id="versions"
            icon={History}
            value={versions.length ? tx(`v${versions[0].n}, ${versions.length} gardée(s)`, `v${versions[0].n}, ${versions.length} kept`) : ''}
            title={tx('Versions', 'Versions')}
            help={tx(
              'Revenir en arrière crée une nouvelle version : rien n’est perdu. Ses permissions restent celles d’aujourd’hui.',
              'Going back makes a new version: nothing is lost. Its permissions stay those of today.'
            )}
          >
            {dirty && (
              <p className="text-xs text-[var(--warning)]">
                {tx('Enregistrez ou annulez vos changements avant de revenir en arrière.', 'Save or cancel your changes before going back.')}
              </p>
            )}
            <ol className="max-h-64 overflow-y-auto divide-y divide-[var(--border-subtle)]" tabIndex={0} aria-label={tx('Versions', 'Versions')}>
              {versions.map((v, i) => (
                <li key={v.n} className="flex flex-wrap items-center gap-3 py-2">
                  <span className="flex-1 min-w-24 text-[13px] text-[var(--text-primary)]">
                    v{v.n} {i === 0 && <span className={chip}>{tx('Actuelle', 'Current')}</span>}
                    <span className={`block ${note}`}>{[ago(v.created_at), v.note].filter(Boolean).join(' · ')}</span>
                  </span>
                  {i > 0 && (
                    <button type="button" disabled={dirty} onClick={() => void back(v.n)} className={btn.ghost}>
                      {tx('Restaurer', 'Restore')}
                    </button>
                  )}
                </li>
              ))}
            </ol>
          </Group>
          <Group
            id="compare"
            testId="adv-compare"
            icon={GitCompare}
            title={tx('Comparer deux versions', 'Compare two versions')}
            help={tx('Ce qui a changé, ligne par ligne.', 'What changed, line by line.')}
          >
            {versions.length > 1 ? (
              <>
                <div className="flex flex-wrap items-center gap-2 text-[13px] text-[var(--text-secondary)]">
                  {tx('de', 'from')} {pick(from, setFrom, tx('Version de départ', 'First version'))} {tx('à', 'to')}{' '}
                  {pick(to, setTo, tx('Version d’arrivée', 'Second version'))}
                  <button
                    type="button"
                    disabled={from === to}
                    onClick={() => void act(async () => setSeen(await api.compareAgent(agentId, from, to)))}
                    className={btn.secondary}
                    data-testid="compare-run"
                  >
                    {tx('Comparer', 'Compare')}
                  </button>
                </div>
                {seen && (
                  <div className="space-y-4" data-testid="compare-result">
                    <p className={note}>
                      v{seen.from.n}
                      {mark(seen.from.mark)} → v{seen.to.n}
                      {mark(seen.to.mark)}
                    </p>
                    {!seen.files.length && !seen.settings.length && <p className={note}>{tx('Aucune différence.', 'No difference.')}</p>}
                    {seen.files.map((f) => (
                      <section key={f.key} className="space-y-1.5" data-compared={f.key}>
                        <header className="flex flex-wrap items-center gap-2">
                          <h4 className="flex-1 text-[13px] font-medium text-[var(--text-primary)]">{f.name}</h4>
                          {f.there && seen.to.n === versions[0]?.n && (
                            <button
                              type="button"
                              disabled={dirty}
                              onClick={() => void back(seen.from.n, f.key, f.name)}
                              className={btn.ghost}
                              data-testid="file-restore"
                            >
                              {tx(`Revenir à celui de la v${seen.from.n}`, `Go back to the one of v${seen.from.n}`)}
                            </button>
                          )}
                        </header>
                        <DiffLines lines={f.lines} testId="compare-diff" />
                      </section>
                    ))}
                    {seen.settings.length > 0 && (
                      <section className="space-y-1.5">
                        <h4 className="text-[13px] font-medium text-[var(--text-primary)]">{tx('Réglages', 'Settings')}</h4>
                        <dl className="text-[13px] space-y-1">
                          {seen.settings.map((s) => (
                            <div key={s.what} className="flex flex-col sm:flex-row sm:gap-3">
                              <dt className="w-44 shrink-0 text-[var(--text-secondary)]">{s.what}</dt>
                              <dd className="min-w-0 break-words text-[var(--text-primary)]">
                                <span className="text-[var(--text-secondary)]">{s.before || '—'}</span> → {s.after || '—'}
                              </dd>
                            </div>
                          ))}
                        </dl>
                      </section>
                    )}
                  </div>
                )}
              </>
            ) : (
              <p className={note}>{tx('Une seule version pour l’instant.', 'Only one version so far.')}</p>
            )}
          </Group>
          <Group
            id="export"
            testId="adv-export"
            icon={PackageCheck}
            title={tx('Exporter sans secrets', 'Export without secrets')}
            help={tx('Un fichier à partager, sans clé ni permission.', 'A file to share, without key or permission.')}
          >
            <ul className="space-y-2 text-[13px] text-[var(--text-primary)]">
              {[
                [
                  tx('Sa fiche, ses fichiers Markdown, ses blocs, ses sous-agents', 'Its page, its Markdown files, its blocks, its sub-agents'),
                  tx('Et sa tâche, s’il en a une', 'And its task, if it has one'),
                ],
                [
                  tx('Aucune clé, aucun mot de passe, aucune permission', 'No key, no password, no permission'),
                  tx('Vérifié avant l’export ; importé, il repart en « Demander »', 'Checked before the export; once imported, it starts again at “Ask”'),
                ],
                [tx('Ni mémoire, ni dossiers, ni conversations', 'No memory, no folders, no conversations'), tx('Ils restent chez vous', 'They stay with you')],
              ].map(([a, b]) => (
                <li key={a} className="flex items-start gap-2">
                  <CheckCircle2 className="w-4 h-4 mt-0.5 shrink-0 text-[var(--success)]" aria-hidden="true" />
                  <span>
                    {a}
                    <span className={`block ${note}`}>{b}</span>
                  </span>
                </li>
              ))}
            </ul>
            <button
              type="button"
              data-testid="agent-export"
              className={btn.secondary}
              onClick={() =>
                void act(async () => {
                  const f = await api.exportAgent(agentId);
                  download(f.filename, f.content);
                  setExported(f.filename);
                })
              }
            >
              <Download className="w-4 h-4" aria-hidden="true" /> {tx('Exporter (.json)', 'Export (.json)')}
            </button>
            {exported && (
              <span role="status" className={`ml-2 ${note}`}>
                {exported}
              </span>
            )}
          </Group>
        </>
      ) : (
        <p className={`px-1 ${note}`}>
          {tx('Les versions et l’export commencent à la création de l’agent.', 'Versions and export start when the agent is created.')}
        </p>
      )}
      <Group
        id="import"
        icon={Upload}
        title={tx('Importer un agent', 'Import an agent')}
        help={tx(
          'Il arrive toujours comme brouillon, sans permission : rien ne démarre avant votre accord.',
          'It always comes as a draft, without permission: nothing starts before your consent.'
        )}
      >
        <input
          ref={picker}
          type="file"
          accept=".json,application/json"
          hidden
          onChange={(e) => {
            const f = e.target.files?.[0];
            e.target.value = '';
            if (f) void act(async () => onImported((await api.importAgent(await f.text())).id));
          }}
        />
        <button type="button" onClick={() => picker.current?.click()} className={btn.ghost} data-testid="adv-import">
          <Upload className="w-4 h-4" aria-hidden="true" /> {tx('Choisir un fichier', 'Choose a file')}
        </button>
      </Group>
      {said && (
        <p role="status" className={note}>
          {said}
        </p>
      )}
      {error && (
        <p role="alert" className="text-xs text-[var(--danger)]">
          {error}
        </p>
      )}
    </>
  );
};

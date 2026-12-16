import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Check, Download, Loader2, Mic, Search, Trash2, X } from 'lucide-react';
import { api } from '../services/api';
import type { LocalModelJob, LocalModelsState } from '../types';
import { useTx, tx } from '../i18n';

const size = (bytes: number) => {
  const gb = bytes >= 1e9;
  return `${(bytes / (gb ? 1e9 : 1e6)).toLocaleString(tx('fr-FR', 'en-US'), { maximumFractionDigits: gb ? 1 : 0 })} ${gb ? tx('Go', 'GB') : tx('Mo', 'MB')}`;
};

const PRIMARY = 'px-3 py-1.5 rounded-lg bg-[var(--accent)] text-[var(--accent-fg)] text-xs font-medium disabled:opacity-40 flex items-center gap-1.5 shrink-0';
const SECONDARY =
  'px-3 py-1.5 rounded-lg border border-[var(--border-subtle)] text-xs text-[var(--text-secondary)] hover:text-[var(--text-primary)] flex items-center gap-1.5 shrink-0';

interface Props {
  /** Called with "openlab:<id>" when the user picks an installed model. */
  onUse: (fullId: string) => void;
  /** First launch: suggestions only, no Hugging Face search. */
  compact?: boolean;
}

/** Download, use and delete models run by OpenLab itself (no Ollama needed). */
export const LocalModelsPanel: React.FC<Props> = ({ onUse, compact = false }) => {
  const tx = useTx();
  const [state, setState] = useState<LocalModelsState | null>(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState('');
  const [confirmDelete, setConfirmDelete] = useState('');
  const [query, setQuery] = useState('');
  const [results, setResults] = useState<{ repo: string; downloads: number; license: string }[] | null>(null);
  const [repo, setRepo] = useState('');
  const [files, setFiles] = useState<{ name: string; repo: string; file: string; size: number }[] | null>(null);
  const openRepo = useRef('');

  const fail = (e: any) => setError(e?.message || String(e));
  const refresh = useCallback(() => {
    api.localModels().then(setState).catch(fail);
  }, []);
  useEffect(() => {
    refresh();
    window.addEventListener('openlab:local-models', refresh);
    return () => window.removeEventListener('openlab:local-models', refresh);
  }, [refresh]);

  const run = async (key: string, fn: () => Promise<void>) => {
    setBusy(key);
    setError('');
    try {
      await fn();
    } catch (e) {
      fail(e);
    } finally {
      setBusy('');
    }
  };
  const act = (action: 'download' | 'cancel' | 'delete', body: { id: string } | { repo: string; file: string }) =>
    run('id' in body ? body.id : body.file, async () => setState(await api.localModelAction(action, body)));

  if (!state) return <p className="text-xs text-[var(--text-secondary)]">{error || tx('Chargement…', 'Loading…')}</p>;
  if (!state.supported)
    return (
      <p className="text-xs text-[var(--text-secondary)]">
        {tx('Le moteur intégré n’existe pas pour ce système. Utilisez Ollama ou LM Studio.', 'The built-in engine does not exist for this system. Use Ollama or LM Studio.')}
      </p>
    );

  const statusText = (j: LocalModelJob) =>
    ({
      queued: tx('En attente', 'Queued'),
      engine: tx('Installation du moteur', 'Installing the engine'),
      downloading: tx('Téléchargement', 'Downloading'),
      verifying: tx('Vérification du fichier', 'Checking the file'),
      paused: tx('En pause', 'Paused'),
      error: j.error,
    })[j.status];

  const jobCard = (j: LocalModelJob) => {
    const pct = j.total ? Math.min(100, Math.floor((j.received / j.total) * 100)) : 0;
    const stopped = j.status === 'paused' || j.status === 'error';
    return (
      <li key={j.id} className="p-3 rounded-[var(--radius-control)] bg-[var(--bg-surface)] border border-[var(--border-subtle)] space-y-2" data-testid={`job-${j.id}`}>
        <div className="flex items-center gap-2">
          <div className="min-w-0 flex-1">
            <div className="text-sm font-medium text-[var(--text-primary)] truncate">{j.name}</div>
            <div className={`text-xs ${j.status === 'error' ? 'text-[var(--danger)]' : 'text-[var(--text-secondary)]'}`} role={j.status === 'error' ? 'alert' : undefined}>
              {statusText(j)} {j.status !== 'verifying' && j.status !== 'queued' && `· ${size(j.received)} / ${size(j.total)}`}
            </div>
          </div>
          {stopped && (
            <button className={PRIMARY} disabled={busy === j.id} onClick={() => act('download', { id: j.id })}>
              <Download size={13} /> {tx('Reprendre', 'Resume')}
            </button>
          )}
          <button className={SECONDARY} disabled={busy === j.id} onClick={() => act('cancel', { id: j.id })}>
            <X size={13} /> {tx('Annuler', 'Cancel')}
          </button>
        </div>
        <div
          role="progressbar"
          aria-label={j.name}
          aria-valuemin={0}
          aria-valuemax={100}
          aria-valuenow={pct}
          className="h-1.5 rounded-full bg-[var(--bg-main)] overflow-hidden"
        >
          <div className="h-full bg-[var(--accent)]" style={{ width: `${pct}%` }} />
        </div>
      </li>
    );
  };

  const deleteButton = (m: { id: string; name: string }) => (
    <button
      className={SECONDARY}
      disabled={busy === m.id}
      onBlur={() => setConfirmDelete('')}
      onClick={() => {
        if (confirmDelete !== m.id) return setConfirmDelete(m.id);
        setConfirmDelete('');
        act('delete', { id: m.id });
      }}
      aria-label={`${tx('Supprimer', 'Delete')} ${m.name}`}
    >
      <Trash2 size={13} /> {confirmDelete === m.id && tx('Confirmer', 'Confirm')}
    </button>
  );

  const installedIds = new Set(state.installed.map((m) => m.id));
  const jobIds = new Set(state.jobs.map((j) => j.id));
  const suggestions = state.catalog.filter((m) => !m.installed && !jobIds.has(m.id));
  const shown = compact ? suggestions.filter((m) => m.size < state.totalRam * 0.6).slice(0, 4) : suggestions;

  return (
    <div className="space-y-4" data-testid="local-models">
      <p className="text-xs text-[var(--text-secondary)]">
        {tx(
          'Téléchargez un modèle et discutez : rien d’autre à installer, et vos messages restent sur cet ordinateur.',
          'Download a model and chat: nothing else to install, and your messages stay on this computer.'
        )}{' '}
        {tx(`Espace libre : ${size(state.freeBytes)}.`, `Free space: ${size(state.freeBytes)}.`)}
      </p>

      {error && (
        <p role="alert" className="text-xs text-[var(--danger)]">
          {error}
        </p>
      )}

      {state.jobs.length > 0 && <ul className="space-y-2">{state.jobs.map(jobCard)}</ul>}

      {state.installed.length > 0 && (
        <section className="space-y-2">
          <h3 className="text-xs font-medium text-[var(--text-secondary)]">{tx('Installés', 'Installed')}</h3>
          <ul className="space-y-2">
            {state.installed.map((m) => (
              <li key={m.id} className="p-3 rounded-[var(--radius-control)] bg-[var(--bg-surface)] border border-[var(--border-subtle)] flex items-center gap-2">
                <Check size={14} className="text-[var(--success)] shrink-0" />
                <div className="min-w-0 flex-1">
                  <div className="text-sm font-medium text-[var(--text-primary)] truncate">{m.name}</div>
                  <div className="text-xs text-[var(--text-secondary)]">{size(m.size)}</div>
                </div>
                {state.engineInstalled && (
                  <button className={PRIMARY} onClick={() => onUse(`openlab:${m.id}`)}>
                    {tx('Utiliser', 'Use')}
                  </button>
                )}
                {!compact && deleteButton(m)}
              </li>
            ))}
          </ul>
        </section>
      )}

      {shown.length > 0 && (
        <section className="space-y-2">
          <h3 className="text-xs font-medium text-[var(--text-secondary)]">{tx('Suggestions', 'Suggestions')}</h3>
          <ul className="space-y-2">
            {shown.map((m) => (
              <li key={m.id} className="p-3 rounded-[var(--radius-control)] bg-[var(--bg-surface)] border border-[var(--border-subtle)] flex items-center gap-2">
                <div className="min-w-0 flex-1">
                  <div className="text-sm font-medium text-[var(--text-primary)] flex items-center gap-2 flex-wrap">
                    {m.name}
                    {m.id === state.recommended && (
                      <span className="px-1.5 py-0.5 rounded text-[11px] font-normal border border-[var(--border-strong)] text-[var(--text-primary)]">
                        {tx('Conseillé pour cet ordinateur', 'Recommended for this computer')}
                      </span>
                    )}
                  </div>
                  <div className="text-xs text-[var(--text-secondary)]">
                    {m.use} · {size(m.size)} · {m.license}
                  </div>
                  {m.size > state.totalRam * 0.6 && (
                    <div className="text-xs text-[var(--warning)]">{tx('Risque d’être trop lourd pour cet ordinateur.', 'May be too heavy for this computer.')}</div>
                  )}
                </div>
                <button
                  className={PRIMARY}
                  disabled={busy === m.id}
                  onClick={() => act('download', { id: m.id })}
                  data-testid={`install-${m.id}`}
                  aria-label={`${tx('Installer', 'Install')} ${m.name}`}
                >
                  {busy === m.id ? <Loader2 size={13} className="animate-spin" /> : <Download size={13} />} {tx('Installer', 'Install')}
                </button>
              </li>
            ))}
          </ul>
        </section>
      )}

      {!compact && !jobIds.has(state.voice.id) && (
        <section className="space-y-2">
          <h3 className="text-xs font-medium text-[var(--text-secondary)]">{tx('Dictée vocale', 'Dictation')}</h3>
          <div className="p-3 rounded-[var(--radius-control)] bg-[var(--bg-surface)] border border-[var(--border-subtle)] flex items-center gap-2">
            {state.voice.installed ? <Check size={14} className="text-[var(--success)] shrink-0" /> : <Mic size={14} className="text-[var(--text-secondary)] shrink-0" />}
            <div className="min-w-0 flex-1">
              <div className="text-sm font-medium text-[var(--text-primary)]">{state.voice.name}</div>
              <div className="text-xs text-[var(--text-secondary)]">
                {tx('Parlez au lieu d’écrire : votre voix reste sur cet ordinateur.', 'Speak instead of typing: your voice stays on this computer.')} · {size(state.voice.size)} · {state.voice.license}
              </div>
            </div>
            {state.voice.installed ? (
              deleteButton(state.voice)
            ) : (
              <button
                className={PRIMARY}
                disabled={busy === state.voice.id}
                onClick={() => act('download', { id: state.voice.id })}
                data-testid="install-voice"
                aria-label={`${tx('Installer', 'Install')} ${state.voice.name}`}
              >
                <Download size={13} /> {tx('Installer', 'Install')}
              </button>
            )}
          </div>
        </section>
      )}

      {!compact && (
        <section className="space-y-2">
          <form
            className="flex gap-2"
            onSubmit={(e) => {
              e.preventDefault();
              run('search', async () => {
                setResults(null);
                setRepo('');
                setResults((await api.searchLocalModels(query)).results);
              });
            }}
          >
            <input
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder={tx('Chercher un autre modèle sur Hugging Face…', 'Search another model on Hugging Face…')}
              aria-label={tx('Chercher un modèle sur Hugging Face', 'Search a model on Hugging Face')}
              className="flex-1 min-w-0 px-3 py-1.5 rounded-lg bg-[var(--bg-surface)] border border-[var(--border-subtle)] text-xs text-[var(--text-primary)]"
            />
            <button className={SECONDARY} disabled={!query.trim() || busy === 'search'}>
              {busy === 'search' ? <Loader2 size={13} className="animate-spin" /> : <Search size={13} />} {tx('Chercher', 'Search')}
            </button>
          </form>
          {results?.length === 0 && <p className="text-xs text-[var(--text-secondary)]">{tx('Aucun résultat.', 'No results.')}</p>}
          <ul className="space-y-1">
            {results?.map((r) => (
              <li key={r.repo} className="rounded-lg border border-[var(--border-subtle)] p-2">
                <button
                  className="w-full text-left text-xs text-[var(--text-primary)]"
                  aria-expanded={repo === r.repo}
                  onClick={() => {
                    const next = repo === r.repo ? '' : r.repo;
                    openRepo.current = next;
                    setRepo(next);
                    setFiles(null);
                    if (next)
                      run(next, async () => {
                        const found = (await api.localModelFiles(next)).files;
                        if (openRepo.current === next) setFiles(found);
                      });
                  }}
                >
                  {r.repo} <span className="text-[var(--text-secondary)]">{r.license && `· ${r.license}`}</span>
                </button>
                {repo === r.repo && (
                  <ul className="mt-2 space-y-1">
                    {!files && busy === r.repo && <li className="text-xs text-[var(--text-secondary)]">{tx('Chargement…', 'Loading…')}</li>}
                    {files?.length === 0 && <li className="text-xs text-[var(--text-secondary)]">{tx('Aucun fichier utilisable.', 'No usable file.')}</li>}
                    {files?.map((f) => (
                      <li key={f.file} className="flex items-center gap-2 text-xs text-[var(--text-secondary)]">
                        <span className="flex-1 min-w-0 truncate">{f.name}</span>
                        <span>{size(f.size)}</span>
                        <button
                          className={SECONDARY}
                          disabled={busy === f.file || installedIds.has(f.name) || jobIds.has(f.name)}
                          onClick={() => act('download', { repo: f.repo, file: f.file })}
                          aria-label={`${tx('Installer', 'Install')} ${f.name}`}
                        >
                          <Download size={13} /> {tx('Installer', 'Install')}
                        </button>
                      </li>
                    ))}
                  </ul>
                )}
              </li>
            ))}
          </ul>
        </section>
      )}
    </div>
  );
};

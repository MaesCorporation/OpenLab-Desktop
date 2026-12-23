import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Check, Download, Eye, Loader2, Mic, RefreshCw, Search, Trash2, X } from 'lucide-react';
import { api } from '../services/api';
import type { LocalModelJob, LocalModelsState, ModelFit } from '../types';
import { useTx, tx } from '../i18n';
import { hardwareNote, hardwareText, PARTIAL, sizeText, speedText, TOO_BIG } from '../lib/hardware';
import { ModelsHelp } from './ModelsExplained';

const size = sizeText;

const PRIMARY = 'px-3 py-1.5 rounded-lg bg-[var(--accent)] text-[var(--accent-fg)] text-xs font-medium disabled:opacity-40 flex items-center gap-1.5 shrink-0';
const SECONDARY =
  'px-3 py-1.5 rounded-lg border border-[var(--border-subtle)] text-xs text-[var(--text-secondary)] hover:text-[var(--text-primary)] flex items-center gap-1.5 shrink-0';

interface Props {
  /** Called with "openlab:<id>" when the user picks an installed model. */
  onUse: (fullId: string) => void;
  /** First launch: suggestions only, no Hugging Face search. */
  compact?: boolean;
}

/** A download never starts at the first click: its size and what will be left on the disk come first. */
const Install: React.FC<{ id: string; name: string; bytes: number; free: number; busy: boolean; onConfirm: () => void; quiet?: boolean }> = ({ id, name, bytes, free, busy, onConfirm, quiet }) => {
  const tx = useTx();
  const [asked, setAsked] = useState(false);
  if (asked)
    return (
      <span className="flex flex-wrap items-center justify-end gap-1.5" data-testid={`confirm-${id}`}>
        <span className="text-xs text-[var(--text-secondary)]">{tx(`${size(bytes)} à télécharger, il restera ${size(Math.max(0, free - bytes))}.`, `${size(bytes)} to download, ${size(Math.max(0, free - bytes))} will be left.`)}</span>
        <button type="button" className={SECONDARY} onClick={() => setAsked(false)}>
          {tx('Annuler', 'Cancel')}
        </button>
        <button type="button" className={PRIMARY} autoFocus onClick={onConfirm} data-testid={`install-${id}-yes`}>
          {tx('Confirmer', 'Confirm')}
        </button>
      </span>
    );
  return (
    <button type="button" className={quiet ? SECONDARY : PRIMARY} disabled={busy} onClick={() => setAsked(true)} data-testid={`install-${id}`} aria-label={`${tx('Télécharger', 'Download')} ${name}`}>
      {busy ? <Loader2 size={13} className="animate-spin" /> : <Download size={13} />} {tx('Télécharger', 'Download')}
    </button>
  );
};

/** Does it fit here: said for every model, without forbidding any. */
const Fit: React.FC<{ fit: ModelFit | null | undefined; badge?: boolean }> = ({ fit, badge = true }) => {
  const tx = useTx();
  if (!fit) return null;
  if (fit.verdict === 'too-big') return <div className="text-xs text-[var(--warning)]">{TOO_BIG()}</div>;
  if (fit.verdict === 'partial') return <div className="text-xs text-[var(--text-secondary)]">{PARTIAL()}</div>;
  return badge ? (
    <span className="inline-block px-1.5 py-0.5 rounded text-[11px] border border-[var(--border-strong)] text-[var(--text-primary)]" data-testid="fits-here">
      {tx('Adapté à votre ordinateur', 'Fits your computer')}
    </span>
  ) : null;
};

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
  /** First launch: the whole catalogue, when the three proposals are not enough. */
  const [all, setAll] = useState(false);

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
  const hw = state.hardware;
  const model = (id: string | null) => state.catalog.find((m) => m.id === id);
  const PICKS = [
    ['recommended', tx('Recommandé pour votre ordinateur', 'Recommended for your computer')],
    ['light', tx('Plus léger et rapide', 'Lighter and faster')],
    ['powerful', tx('Plus puissant', 'More powerful')],
  ] as const;
  const picks = PICKS.map(([key, title]) => ({ key, title, m: model(state.picks[key]) })).filter((p) => p.m && !jobIds.has(p.m.id) && !p.m.installed);
  const picked = new Set(picks.map((p) => p.m!.id));
  const shown = state.catalog.filter((m) => !m.installed && !jobIds.has(m.id) && (!compact || all || !hw) && !picked.has(m.id));
  const details = (m: LocalModelsState['catalog'][number]) =>
    [size(m.size), m.vision ? tx('texte et images', 'text and pictures') : tx('texte seul', 'text only'), m.tools ? tx('sait utiliser des outils', 'can use tools') : tx('sans outils', 'no tools'), speedText(m.fit)].filter(Boolean).join(' · ');

  return (
    <div className="space-y-4" data-testid="local-models">
      <p className="text-xs text-[var(--text-secondary)]">
        {tx(
          'Téléchargez un modèle et discutez : rien d’autre à installer, et vos messages restent sur cet ordinateur.',
          'Download a model and chat: nothing else to install, and your messages stay on this computer.'
        )}
      </p>
      <div className="text-xs text-[var(--text-secondary)] space-y-1" data-testid="hardware">
        <p>
          <span className="text-[var(--text-primary)]">{hw ? hardwareText(hw, state.freeBytes) : tx(`Votre ordinateur n’a pas pu être lu : voici tout le catalogue. Espace libre : ${size(state.freeBytes)}.`, `Your computer could not be read: here is the whole catalogue. Free space: ${size(state.freeBytes)}.`)}</span>{' '}
          {hw && hardwareNote(hw)}
        </p>
        <p className="flex flex-wrap items-center gap-x-3">
          <span>{tx('Lu sur cet ordinateur, jamais envoyé.', 'Read on this computer, never sent.')}</span>
          <button type="button" className="inline-flex items-center gap-1 min-h-6 underline underline-offset-2 hover:text-[var(--text-primary)]" disabled={busy === 'hardware'} onClick={() => run('hardware', async () => setState(await api.localModels(true)))} data-testid="hardware-refresh">
            <RefreshCw size={12} className={busy === 'hardware' ? 'animate-spin' : ''} /> {tx('Vérifier à nouveau', 'Check again')}
          </button>
          {!compact && <ModelsHelp />}
        </p>
      </div>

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
                  <div className="text-xs text-[var(--text-secondary)]">{[size(m.size), m.vision ? tx('texte et images', 'text and pictures') : tx('texte seul', 'text only'), speedText(m.fit)].filter(Boolean).join(' · ')}</div>
                  <Fit fit={m.fit} />
                </div>
                {m.sight > 0 && !jobIds.has(m.id) && (
                  <button className={SECONDARY} disabled={busy === m.id} onClick={() => act('download', { id: m.id })} data-testid={`sight-${m.id}`}>
                    <Eye size={13} /> {tx(`Ajouter la vision (${size(m.sight)})`, `Add sight (${size(m.sight)})`)}
                  </button>
                )}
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

      {picks.length > 0 && (
        <section className="space-y-2" data-testid="model-picks">
          <h3 className="text-xs font-medium text-[var(--text-secondary)]">{tx('Choisis pour votre ordinateur', 'Chosen for your computer')}</h3>
          <ul className="space-y-2">
            {picks.map(({ key, title, m }) => (
              <li key={key} data-testid={`pick-${key}`} data-model={m!.id} className={`p-3 rounded-[var(--radius-control)] bg-[var(--bg-surface)] border ${key === 'recommended' ? 'border-[var(--border-strong)]' : 'border-[var(--border-subtle)]'} space-y-1`}>
                <div className="text-xs font-medium text-[var(--text-primary)]">{title}</div>
                <div className="flex flex-wrap items-center gap-2">
                  <div className="min-w-0 flex-1 basis-56">
                    <div className="text-sm font-medium text-[var(--text-primary)]">{m!.name}</div>
                    <div className="text-xs text-[var(--text-secondary)]">{m!.use}</div>
                    <div className="text-xs text-[var(--text-secondary)]">{details(m!)}</div>
                    <Fit fit={m!.fit} badge={false} />
                  </div>
                  <Install id={m!.id} name={m!.name} bytes={m!.size} free={state.freeBytes} busy={busy === m!.id} quiet={key !== 'recommended'} onConfirm={() => act('download', { id: m!.id })} />
                </div>
              </li>
            ))}
          </ul>
          {hw && !state.picks.powerful && <p className="text-xs text-[var(--text-secondary)]">{tx('Aucun modèle plus puissant du catalogue ne tient vraiment sur cet ordinateur.', 'No more powerful model of the catalogue really fits on this computer.')}</p>}
        </section>
      )}

      {compact && hw && (
        <button type="button" onClick={() => setAll(!all)} aria-expanded={all} data-testid="whole-catalogue" className="min-h-6 text-xs text-[var(--text-secondary)] hover:text-[var(--text-primary)] underline underline-offset-2">
          {all ? tx('Masquer le reste du catalogue', 'Hide the rest of the catalogue') : tx('Voir tout le catalogue', 'See the whole catalogue')}
        </button>
      )}

      {shown.length > 0 && (
        <section className="space-y-2" data-testid="model-catalogue">
          <h3 className="text-xs font-medium text-[var(--text-secondary)]">{tx('Téléchargeables', 'To download')}</h3>
          <ul className="space-y-2">
            {shown.map((m) => (
              <li key={m.id} className="p-3 rounded-[var(--radius-control)] bg-[var(--bg-surface)] border border-[var(--border-subtle)] flex flex-wrap items-center gap-2">
                <div className="min-w-0 flex-1 basis-56">
                  <div className="text-sm font-medium text-[var(--text-primary)]">{m.name}</div>
                  <div className="text-xs text-[var(--text-secondary)]">{m.use}</div>
                  <div className="text-xs text-[var(--text-secondary)]">
                    {details(m)} · {m.license}
                  </div>
                  <Fit fit={m.fit} />
                </div>
                <Install id={m.id} name={m.name} bytes={m.size} free={state.freeBytes} busy={busy === m.id} quiet onConfirm={() => act('download', { id: m.id })} />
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
              <Install id="voice" name={state.voice.name} bytes={state.voice.size} free={state.freeBytes} busy={busy === state.voice.id} onConfirm={() => act('download', { id: state.voice.id })} />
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
                        <Install id={f.name} name={f.name} bytes={f.size} free={state.freeBytes} busy={busy === f.file || installedIds.has(f.name) || jobIds.has(f.name)} quiet onConfirm={() => act('download', { repo: f.repo, file: f.file })} />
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

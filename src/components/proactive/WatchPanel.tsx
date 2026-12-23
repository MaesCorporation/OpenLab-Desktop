import React, { useEffect, useState } from 'react';
import { FolderOpen, Globe, Pencil, Plus, RefreshCw, Rss, Trash2 } from 'lucide-react';
import type { EventSource, Project, SourcesData } from '../../types';
import { api } from '../../services/api';
import { btn, EmptyState } from '../ui';
import { tx } from '../../i18n';
import { fmtDate } from './RunCard';

const field = 'w-full px-3 py-2 rounded-[var(--radius-control)] bg-[var(--bg-main)] border border-[var(--border-subtle)] text-sm text-[var(--text-primary)]';
const icon = 'p-1.5 rounded-lg text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-surface-hover)]';
const ICONS = {
  rss: <Rss className="w-4 h-4" aria-hidden="true" />,
  http: <Globe className="w-4 h-4" aria-hidden="true" />,
  file: <FolderOpen className="w-4 h-4" aria-hidden="true" />,
  github: <span className="w-4 text-center text-xs font-mono-code" aria-hidden="true">{'<>'}</span>,
};
const MINUTE = 60_000;

type Draft = Partial<EventSource> & { kind: EventSource['kind'] };

/** Feeds, pages, folders and repositories read without a model, and what to do with what is new. */
/** @param calm inside a page of settings: no main button, no large empty space */
export const WatchPanel: React.FC<{ projects: Project[]; version: number; agentId?: string; calm?: boolean }> = ({ projects, version, agentId, calm }) => {
  const [data, setData] = useState<SourcesData | null>(null);
  const [draft, setDraft] = useState<Draft | null>(null);
  const [token, setToken] = useState('');
  const [error, setError] = useState('');
  const bridge = (window as any).electronAPI;

  useEffect(() => {
    api
      .sources()
      .then(setData)
      .catch((e) => setError(e.message));
  }, [version]);
  if (!data) return error ? <p className="text-sm text-[var(--danger)]">{error}</p> : null;

  const act = async (p: Promise<SourcesData>) => {
    setError('');
    try {
      setData(await p);
      return true;
    } catch (e: any) {
      setError(e.message || String(e));
      return false;
    }
  };
  const sources = agentId ? data.sources.filter((s) => s.agent_id === agentId) : data.sources;
  const target = (s: EventSource) => s.config.url || s.config.path || s.config.repo || '';
  const setConfig = (patch: EventSource['config']) => draft && setDraft({ ...draft, config: { ...draft.config, ...patch } });

  return (
    <div className="space-y-5" data-testid="watch">
      <div className="flex items-start justify-between gap-4">
        <p className={`${calm ? 'text-xs' : 'text-sm'} text-[var(--text-secondary)]`}>
          {tx(
            'OpenLab lit ces sources à intervalles réguliers, sans modèle. La première lecture retient ce qui existe déjà ; seules les nouveautés comptent ensuite.',
            'OpenLab reads these sources at regular intervals, without a model. The first reading notes what is already there; only what is new counts afterwards.'
          )}
        </p>
        {bridge && (
          <button
            onClick={() => setDraft({ kind: 'rss', action: agentId ? 'notify' : 'inbox', agent_id: agentId, poll_interval_ms: 30 * MINUTE, config: {} })}
            className={calm ? `${btn.secondary} shrink-0` : 'flex items-center gap-1.5 px-3 py-2 rounded-[var(--radius-control)] bg-[var(--accent)] text-[var(--accent-fg)] text-sm font-medium shrink-0'}
          >
            <Plus className="w-4 h-4" aria-hidden="true" /> {tx('Surveiller', 'Watch')}
          </button>
        )}
      </div>
      {error && (
        <p role="alert" className="text-sm text-[var(--danger)]">
          {error}
        </p>
      )}
      {calm && sources.length === 0 && !draft && <p className="text-[13px] text-[var(--text-secondary)]">{tx('Rien n’est surveillé pour l’instant.', 'Nothing is watched so far.')}</p>}
      {!calm && sources.length === 0 && !draft && (
        <EmptyState title={tx('Rien n’est surveillé', 'Nothing is watched')}>
          {tx('Un flux d’actualités, une page web, un dossier ou un dépôt GitHub : OpenLab vous prévient quand il y a du nouveau.', 'A news feed, a web page, a folder or a GitHub repository: OpenLab tells you when something is new.')}
        </EmptyState>
      )}

      {draft && (
        <form
          data-testid="source-form"
          className="p-4 rounded-[var(--radius-panel)] border border-[var(--border-subtle)] space-y-3"
          onSubmit={async (e) => {
            e.preventDefault();
            const { id, kind, name, config, poll_interval_ms, action, prompt, project_id, agent_id } = draft;
            if (await act(api.changeSource('', { id, kind, name, config, poll_interval_ms, action, prompt, project_id, agent_id }))) setDraft(null);
          }}
        >
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs text-[var(--text-muted)]">
            <label className="space-y-1">
              {tx('Quoi', 'What')}
              <select value={draft.kind} disabled={Boolean(draft.id)} onChange={(e) => setDraft({ ...draft, kind: e.target.value as Draft['kind'], config: {} })} className={field}>
                <option value="rss">{tx('Flux RSS ou Atom', 'RSS or Atom feed')}</option>
                <option value="http">{tx('Page web', 'Web page')}</option>
                <option value="file">{tx('Dossier de cet ordinateur', 'Folder on this computer')}</option>
                <option value="github">GitHub</option>
              </select>
            </label>
            <label className="space-y-1">
              {tx('Nom (facultatif)', 'Name (optional)')}
              <input value={draft.name || ''} onChange={(e) => setDraft({ ...draft, name: e.target.value })} className={field} />
            </label>
          </div>
          {(draft.kind === 'rss' || draft.kind === 'http') && (
            <input required type="url" value={draft.config?.url || ''} onChange={(e) => setConfig({ url: e.target.value })} aria-label={tx('Adresse', 'Address')} placeholder="https://…" className={field} />
          )}
          {draft.kind === 'file' && (
            <div className="flex gap-2">
              <input required value={draft.config?.path || ''} onChange={(e) => setConfig({ path: e.target.value })} aria-label={tx('Dossier', 'Folder')} placeholder={tx('Dossier autorisé dans Plug-ins › Connecteurs', 'Folder allowed in Plug-ins › Connectors')} className={field} />
              {bridge?.selectFolder && (
                <button
                  type="button"
                  onClick={async () => {
                    const path = await bridge.selectFolder();
                    if (path) setConfig({ path });
                  }}
                  className="px-3 rounded-[var(--radius-control)] border border-[var(--border-subtle)] text-sm shrink-0"
                >
                  {tx('Choisir', 'Choose')}
                </button>
              )}
            </div>
          )}
          {draft.kind === 'github' && (
            <>
              <input required value={draft.config?.repo || ''} onChange={(e) => setConfig({ repo: e.target.value })} aria-label={tx('Dépôt', 'Repository')} placeholder={tx('propriétaire/nom', 'owner/name')} className={field} />
              <div className="flex flex-wrap gap-4 text-xs text-[var(--text-secondary)]">
                {(
                  [
                    ['releases', tx('Versions', 'Releases')],
                    ['issues', 'Issues'],
                    ['pulls', 'Pull requests'],
                    ['checks', tx('Échecs des vérifications', 'Failed checks')],
                  ] as const
                ).map(([w, label]) => {
                  const what = draft.config?.what || ['releases'];
                  return (
                    <label key={w} className="flex items-center gap-1.5">
                      <input type="checkbox" checked={what.includes(w)} onChange={(e) => setConfig({ what: e.target.checked ? [...what, w] : what.filter((x) => x !== w) })} className="accent-[var(--accent)]" />
                      {label}
                    </label>
                  );
                })}
              </div>
              <div className="flex gap-2">
                <input
                  type="password"
                  autoComplete="off"
                  value={token}
                  onChange={(e) => setToken(e.target.value)}
                  aria-label={tx('Jeton GitHub', 'GitHub token')}
                  placeholder={data.hasGithubToken ? tx('Jeton enregistré — saisir pour remplacer', 'Token saved — type to replace') : tx('Jeton GitHub (dépôts privés, facultatif)', 'GitHub token (private repositories, optional)')}
                  className={field}
                />
                <button type="button" disabled={!token} onClick={async () => (await act(api.changeSource('/github-token', { token }))) && setToken('')} className="px-3 rounded-[var(--radius-control)] border border-[var(--border-subtle)] text-sm shrink-0 disabled:opacity-50">
                  OK
                </button>
              </div>
            </>
          )}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs text-[var(--text-muted)]">
            <label className="space-y-1">
              {tx('Lire toutes les', 'Read every')}
              <select value={draft.poll_interval_ms} onChange={(e) => setDraft({ ...draft, poll_interval_ms: Number(e.target.value) })} className={field}>
                {[5, 15, 30, 60, 360, 1440].map((m) => (
                  <option key={m} value={m * MINUTE}>
                    {m < 60 ? `${m} min` : `${m / 60} h`}
                  </option>
                ))}
              </select>
            </label>
            <label className="space-y-1">
              {tx('Quand il y a du nouveau', 'When something is new')}
              <select value={draft.action} onChange={(e) => setDraft({ ...draft, action: e.target.value as EventSource['action'] })} className={field}>
                <option value="inbox">{tx('Le ranger dans Activité', 'File it in Activity')}</option>
                <option value="notify">{tx('Me prévenir', 'Notify me')}</option>
                <option value="run">{tx('Donner une consigne au modèle', 'Give the model an instruction')}</option>
              </select>
            </label>
          </div>
          {draft.action === 'run' && (
            <>
              <textarea
                required
                rows={3}
                value={draft.prompt || ''}
                onChange={(e) => setDraft({ ...draft, prompt: e.target.value })}
                aria-label={tx('Consigne', 'Instruction')}
                placeholder={tx('Par exemple : résume ce qui est nouveau en trois points.', 'For example: sum up what is new in three points.')}
                className={field}
              />
              <select value={draft.project_id || ''} onChange={(e) => setDraft({ ...draft, project_id: e.target.value || null })} aria-label={tx('Projet', 'Project')} className={field}>
                <option value="">{tx('Aucun projet', 'No project')}</option>
                {projects.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name}
                  </option>
                ))}
              </select>
            </>
          )}
          <div className="flex justify-end gap-2">
            <button type="button" onClick={() => setDraft(null)} className="px-4 py-2 text-sm text-[var(--text-secondary)]">
              {tx('Annuler', 'Cancel')}
            </button>
            <button type="submit" className="px-4 py-2 rounded-[var(--radius-control)] bg-[var(--accent)] text-[var(--accent-fg)] text-sm font-medium">
              {tx('Enregistrer', 'Save')}
            </button>
          </div>
        </form>
      )}

      <ul className="space-y-2">
        {sources.map((s) => (
          <li key={s.id} data-testid="source" className="p-3 rounded-[var(--radius-control)] bg-[var(--bg-surface)] border border-[var(--border-subtle)] flex items-start gap-3">
            <span className="mt-0.5 text-[var(--text-secondary)]">{ICONS[s.kind]}</span>
            <div className="min-w-0 flex-1 text-[11px] text-[var(--text-muted)]">
              <span className="text-sm text-[var(--text-primary)]">{s.name}</span>
              <div className="truncate">{target(s)}</div>
              <div>
                {s.enabled ? tx(`lu le ${fmtDate(s.last_polled_at)} · prochaine lecture ${fmtDate(s.next_poll_at)}`, `read ${fmtDate(s.last_polled_at)} · next reading ${fmtDate(s.next_poll_at)}`) : tx('arrêté', 'stopped')}
              </div>
              {s.last_error && (
                <div className="text-[var(--danger)]">
                  {s.last_error} {s.errors > 1 && tx(`(${s.errors} fois de suite)`, `(${s.errors} times in a row)`)}
                </div>
              )}
            </div>
            {bridge && (
              <>
                <label className="flex items-center gap-1 text-[11px] text-[var(--text-secondary)]">
                  <input type="checkbox" checked={s.enabled} onChange={(e) => act(api.changeSource('', { id: s.id, enabled: e.target.checked }))} aria-label={`${tx('Activer', 'Enable')} ${s.name}`} className="accent-[var(--accent)]" />
                </label>
                <button className={icon} aria-label={`${tx('Lire maintenant', 'Read now')} : ${s.name}`} onClick={() => act(api.changeSource(`/${s.id}/check`))}>
                  <RefreshCw className="w-4 h-4" />
                </button>
                <button className={icon} aria-label={`${tx('Modifier', 'Edit')} : ${s.name}`} onClick={() => setDraft(s)}>
                  <Pencil className="w-4 h-4" />
                </button>
                <button
                  className={icon}
                  aria-label={`${tx('Supprimer', 'Delete')} : ${s.name}`}
                  onClick={() => window.confirm(tx(`Ne plus surveiller « ${s.name} » ?`, `Stop watching “${s.name}”?`)) && act(api.deleteSource(s.id))}
                >
                  <Trash2 className="w-4 h-4" />
                </button>
              </>
            )}
          </li>
        ))}
      </ul>

      {!agentId && data.events.some((e) => e.status !== 'ignored') && (
        <section className="space-y-1.5">
          <h2 className="text-sm font-medium text-[var(--text-primary)]">{tx('Dernières nouveautés', 'Latest news')}</h2>
          {data.events
            .filter((e) => e.status !== 'ignored')
            .map((e) => (
              <p key={e.id} className="text-xs text-[var(--text-secondary)]">
                <span className="text-[var(--text-muted)]">
                  {fmtDate(e.detected_at)} · {e.source_name} ·{' '}
                </span>
                {e.url ? (
                  <a href={e.url} target="_blank" rel="noreferrer" className="text-[var(--accent)] hover:underline">
                    {e.title}
                  </a>
                ) : (
                  e.title
                )}
              </p>
            ))}
        </section>
      )}
    </div>
  );
};

// Code plugins (API v2): install from GitHub or a folder after reviewing exactly
// what the plugin can do and which files will be installed.
import React, { useState } from 'react';
import { AlertTriangle, FolderOpen, GitBranch, Power, ShieldCheck, Trash2, Puzzle, ExternalLink } from 'lucide-react';
import { api } from '../services/api';
import { useSecureSurface } from '../extensions/registry';
import { reloadPlugins, usePlugins, openPluginPanel } from '../plugins/host';

import { tx } from '../i18n';
interface Preview {
  token: string;
  manifest: { id: string; name: string; version: string; description: string; author: string; homepage: string; panel: { title: string } | null };
  permissions: { kind: string; text: string }[];
  files: { name: string; size: number; sha256: string }[];
  source: { type: string; repo?: string; dir?: string; ref?: string; sha?: string; path?: string };
  update: { from: string; morePermissions: boolean } | null;
}

const btn = 'flex items-center gap-1.5 px-3.5 py-2 rounded-[var(--radius-control)] text-xs font-medium';

export const CodePluginsPanel: React.FC = () => {
  const { plugins } = usePlugins();
  const [repo, setRepo] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [preview, setPreview] = useState<Preview | null>(null);
  const [confirmRemove, setConfirmRemove] = useState<string | null>(null);
  // The review screen is security-critical: themes and user CSS are switched off while it is open.
  useSecureSurface(preview !== null);

  const run = async (fn: () => Promise<void>) => {
    setBusy(true);
    setError('');
    try {
      await fn();
    } catch (e: any) {
      setError(String(e?.message || e));
    } finally {
      setBusy(false);
    }
  };
  const fromGitHub = () => run(async () => setPreview(await api.previewPlugin({ type: 'github', repo: repo.trim() })));
  const fromFolder = () =>
    run(async () => {
      const folder = await (window as any).electronAPI?.selectFolder?.();
      if (folder) setPreview(await api.previewPlugin({ type: 'folder', path: folder }));
    });
  const install = () =>
    run(async () => {
      await api.installPlugin(preview!.token);
      setPreview(null);
      setRepo('');
      await reloadPlugins();
    });

  return (
    <div className="space-y-4" data-testid="code-plugins">
      <div className="rounded-[var(--radius-panel)] border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-4 space-y-3">
        <div className="flex items-start gap-2 text-sm text-[var(--text-secondary)]">
          <ShieldCheck className="w-4 h-4 mt-0.5 text-[var(--success)] shrink-0" aria-hidden="true" />
          <p>
            {tx(
              'Un plugin s’exécute dans un cadre isolé : il ne voit ni vos conversations, ni vos clés, ni vos fichiers. Il ne peut joindre que les sites qu’il déclare, et ses outils passent par les mêmes approbations que les autres. Un plugin installé démarre désactivé.',
              'A plugin runs in an isolated frame: it sees none of your conversations, keys or files. It can only reach the sites it declares, and its tools go through the same approvals as the others. An installed plugin starts disabled.'
            )}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <label className="sr-only" htmlFor="plugin-repo">
            {tx('Dépôt GitHub', 'GitHub repository')}
          </label>
          <input
            id="plugin-repo"
            value={repo}
            onChange={(e) => setRepo(e.target.value)}
            onKeyDown={(e) => e.key === 'Enter' && repo.trim() && fromGitHub()}
            placeholder={tx('propriétaire/dépôt[/dossier][@branche]', 'owner/repo[/folder][@branch]')}
            className="flex-1 min-w-[16rem] px-3 py-2 rounded-[var(--radius-control)] bg-[var(--bg-main)] border border-[var(--border-subtle)] text-sm text-[var(--text-primary)]"
          />
          <button
            disabled={busy || !repo.trim()}
            onClick={fromGitHub}
            className={`${btn} bg-[var(--accent)] hover:bg-[var(--accent-hover)] text-[var(--accent-fg)] disabled:opacity-50`}
          >
            <GitBranch className="w-3.5 h-3.5" aria-hidden="true" /> {tx('Vérifier depuis GitHub', 'Review from GitHub')}
          </button>
          <button
            disabled={busy}
            onClick={fromFolder}
            className={`${btn} bg-[var(--bg-surface)] hover:bg-[var(--bg-surface-hover)] border border-[var(--border-subtle)] text-[var(--text-primary)]`}
          >
            <FolderOpen className="w-3.5 h-3.5" aria-hidden="true" /> {tx('Depuis un dossier', 'From a folder')}
          </button>
        </div>
        {error && (
          <p role="alert" className="text-xs text-[var(--danger)]">
            {error}
          </p>
        )}
      </div>

      {preview && (
        <div
          className="rounded-[var(--radius-panel)] border-2 border-[var(--accent)] bg-[var(--bg-elevated)] p-5 space-y-4"
          role="dialog"
          aria-label={tx('Vérification du plugin', 'Plugin review')}
          data-testid="plugin-review"
        >
          <div>
            <h2 className="text-lg font-semibold text-[var(--text-primary)]">
              {preview.manifest.name} <span className="text-sm font-normal text-[var(--text-muted)]">v{preview.manifest.version}</span>
            </h2>
            <p className="text-sm text-[var(--text-secondary)]">{preview.manifest.description}</p>
            <p className="text-xs text-[var(--text-muted)] mt-1">
              {preview.manifest.author && (
                <>
                  {tx('Auteur déclaré :', 'Declared author:')} {preview.manifest.author} ·{' '}
                </>
              )}
              {tx('Identifiant :', 'ID:')} <code>{preview.manifest.id}</code>
            </p>
          </div>
          {preview.update && (
            <div className="flex items-start gap-2 text-sm rounded-[var(--radius-control)] p-3 bg-[var(--bg-surface)]">
              <AlertTriangle className="w-4 h-4 mt-0.5 text-[var(--warning)] shrink-0" aria-hidden="true" />
              <span className="text-[var(--text-primary)]">
                {tx(`Mise à jour depuis la v${preview.update.from}.`, `Update from v${preview.update.from}.`)}
                {preview.update.morePermissions
                  ? tx(
                      ' Cette version demande plus de droits : elle sera désactivée après installation, à vous de la réactiver.',
                      ' This version asks for more permissions: it will be disabled after install, for you to turn back on.'
                    )
                  : tx(' Les droits demandés ne changent pas.', ' The requested permissions do not change.')}
              </span>
            </div>
          )}
          <div>
            <h3 className="text-sm font-medium text-[var(--text-primary)] mb-1">
              {tx('Ce que ce plugin pourra faire', 'What this plugin will be able to do')}
            </h3>
            <ul className="space-y-1" data-testid="plugin-permissions">
              {preview.permissions.map((p, i) => (
                <li key={i} className={`text-sm ${p.kind === 'network' ? 'text-[var(--warning)]' : 'text-[var(--text-secondary)]'}`}>
                  • {p.text}
                </li>
              ))}
            </ul>
          </div>
          <div>
            <h3 className="text-sm font-medium text-[var(--text-primary)] mb-1">{tx('Provenance et fichiers', 'Source and files')}</h3>
            <p className="text-xs text-[var(--text-secondary)] break-all">
              {preview.source.type === 'github' ? (
                <>
                  GitHub {preview.source.repo}
                  {preview.source.dir ? `/${preview.source.dir}` : ''} · commit <code>{preview.source.sha}</code>{' '}
                  {tx('(figé : c’est exactement ce code qui sera installé)', '(pinned: this exact code is what gets installed)')}
                </>
              ) : (
                <>
                  {tx('Dossier local', 'Local folder')} {preview.source.path}
                </>
              )}
            </p>
            <ul className="mt-2 max-h-40 overflow-y-auto text-[11px] font-mono text-[var(--text-muted)] space-y-0.5">
              {preview.files.map((f) => (
                <li key={f.name} className="break-all">
                  {f.name} · {f.size} {tx('o', 'B')} · sha256 {f.sha256}
                </li>
              ))}
            </ul>
          </div>
          <div className="flex justify-end gap-2">
            <button onClick={() => setPreview(null)} className={`${btn} bg-[var(--bg-surface)] hover:bg-[var(--bg-surface-hover)] text-[var(--text-primary)]`}>
              {tx('Annuler', 'Cancel')}
            </button>
            <button
              disabled={busy}
              onClick={install}
              className={`${btn} bg-[var(--accent)] hover:bg-[var(--accent-hover)] text-[var(--accent-fg)] disabled:opacity-50`}
              data-testid="plugin-install"
            >
              {tx('Installer (désactivé)', 'Install (disabled)')}
            </button>
          </div>
        </div>
      )}

      {plugins.length === 0 ? (
        <p className="text-sm text-[var(--text-muted)]">{tx('Aucun plugin installé.', 'No plugins installed.')}</p>
      ) : (
        <ul className="space-y-2">
          {plugins.map((p) => (
            <li key={p.id} className="rounded-[var(--radius-panel)] border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-4" data-testid="plugin-row">
              <div className="flex items-start gap-3">
                <Puzzle className="w-5 h-5 mt-0.5 text-[var(--text-muted)]" aria-hidden="true" />
                <div className="flex-1 min-w-0">
                  <div className="text-sm font-medium text-[var(--text-primary)]">
                    {p.manifest?.name || p.id} {p.manifest && <span className="text-xs text-[var(--text-muted)]">v{p.manifest.version}</span>}
                    <span className={`ml-2 text-[11px] ${p.enabled ? 'text-[var(--success)]' : 'text-[var(--text-muted)]'}`}>
                      {p.enabled ? tx('activé', 'enabled') : tx('désactivé', 'disabled')}
                    </span>
                  </div>
                  {p.manifest && <p className="text-xs text-[var(--text-secondary)]">{p.manifest.description}</p>}
                  {p.error && (
                    <p role="alert" className="text-xs text-[var(--danger)]">
                      {p.error}
                    </p>
                  )}
                  {p.permissions && <p className="text-[11px] text-[var(--text-muted)] mt-1">{p.permissions.map((x) => x.text).join(' · ')}</p>}
                  {p.source?.type === 'github' && (
                    <p className="text-[11px] text-[var(--text-muted)] break-all">
                      GitHub {p.source.repo} @ {p.source.sha?.slice(0, 12)}
                    </p>
                  )}
                </div>
                <div className="flex items-center gap-1">
                  {p.enabled && p.manifest?.panel && (
                    <button
                      onClick={() => openPluginPanel(p.id)}
                      className="p-2 rounded-lg text-[var(--text-secondary)] hover:bg-[var(--bg-surface-hover)]"
                      aria-label={`${tx('Ouvrir', 'Open')} ${p.manifest.panel.title}`}
                    >
                      <ExternalLink className="w-4 h-4" />
                    </button>
                  )}
                  {!p.broken && (
                    <button
                      onClick={() => run(async () => void (await api.setPluginEnabled(p.id, !p.enabled), await reloadPlugins()))}
                      className="p-2 rounded-lg text-[var(--text-secondary)] hover:bg-[var(--bg-surface-hover)]"
                      aria-label={p.enabled ? `${tx('Désactiver', 'Disable')} ${p.id}` : `${tx('Activer', 'Enable')} ${p.id}`}
                      data-testid="plugin-toggle"
                    >
                      <Power className="w-4 h-4" />
                    </button>
                  )}
                  {confirmRemove === p.id ? (
                    <button
                      onClick={() => run(async () => void (await api.removePlugin(p.id), setConfirmRemove(null), await reloadPlugins()))}
                      className={`${btn} bg-[var(--danger)] text-[var(--accent-fg)]`}
                    >
                      {tx('Confirmer la suppression', 'Confirm removal')}
                    </button>
                  ) : (
                    <button
                      onClick={() => setConfirmRemove(p.id)}
                      className="p-2 rounded-lg text-[var(--text-secondary)] hover:bg-[var(--bg-surface-hover)]"
                      aria-label={`${tx('Supprimer', 'Remove')} ${p.id}`}
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  )}
                </div>
              </div>
            </li>
          ))}
        </ul>
      )}
      <p className="text-xs text-[var(--text-muted)]">
        {tx('Créer un plugin : voir', 'Build a plugin: see')} <code>docs/plugins.md</code> {tx('et l’exemple', 'and the example')}{' '}
        <code>examples/plugins/word-tools</code>.
      </p>
    </div>
  );
};

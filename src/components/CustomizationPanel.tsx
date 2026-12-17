import React, { useEffect, useState } from 'react';
import { Wand2, Eye, EyeOff, Check, X, Download, Upload, RotateCcw, Puzzle, AlertTriangle, Loader2 } from 'lucide-react';
import { api, type CustomTheme } from '../services/api';
import { setCustomization, setThemePreview, useCustomization } from '../extensions/registry';

import { tx } from '../i18n';
const card = 'p-4 rounded-[var(--radius-panel)] border border-[var(--border-subtle)] space-y-3';
const btn =
  'inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs border border-[var(--border-subtle)] text-[var(--text-primary)] hover:bg-[var(--bg-surface-hover)] disabled:opacity-50 focus-visible:outline-2 focus-visible:outline-[var(--accent)]';
const primary =
  'inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium bg-[var(--accent)] hover:bg-[var(--accent-hover)] text-[var(--accent-fg)] disabled:opacity-50';

type Proposal = { theme: CustomTheme; userCss?: string; rejected: string[]; summary: string };

/** Rows of the diff: token, mode, before → after. */
function diffRows(before: CustomTheme, after: CustomTheme) {
  const rows: { mode: string; token: string; from: string; to: string }[] = [];
  for (const mode of ['all', 'dark', 'light'] as const) {
    const a = before[mode] || {};
    const b = after[mode] || {};
    for (const k of new Set([...Object.keys(a), ...Object.keys(b)])) if (a[k] !== b[k]) rows.push({ mode, token: k, from: a[k] || '—', to: b[k] || '—' });
  }
  return rows;
}

const Swatch: React.FC<{ value: string }> = ({ value }) =>
  value === '—' ? null : (
    <span className="inline-block w-3 h-3 rounded-sm border border-[var(--border-subtle)] align-middle mr-1" style={{ background: value }} aria-hidden="true" />
  );

export const CustomizationPanel: React.FC = () => {
  const { customization: c, preview } = useCustomization();
  const [prompt, setPrompt] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [info, setInfo] = useState('');
  const [proposal, setProposal] = useState<Proposal | null>(null);
  const [points, setPoints] = useState<{ name: string }[]>([]);

  const loadPoints = () =>
    api
      .listRestorePoints()
      .then((r) => setPoints(r.restorePoints))
      .catch(() => {});
  useEffect(() => {
    loadPoints();
    return () => setThemePreview(null);
  }, []);

  const run = async (fn: () => Promise<void>) => {
    setBusy(true);
    setError('');
    setInfo('');
    try {
      await fn();
    } catch (e: any) {
      setError(e?.message || String(e));
    } finally {
      setBusy(false);
    }
  };

  const merged = (p: Proposal): CustomTheme => ({
    all: { ...c.theme.all, ...p.theme.all },
    dark: { ...c.theme.dark, ...p.theme.dark },
    light: { ...c.theme.light, ...p.theme.light },
  });

  const ask = () =>
    run(async () => {
      setThemePreview(null);
      const r = await api.aiCustomize(prompt);
      setProposal(r.proposal);
    });

  const apply = () =>
    run(async () => {
      if (!proposal) return;
      const next = await api.saveCustomization({
        theme: merged(proposal),
        ...(proposal.userCss !== undefined ? { userCss: proposal.userCss } : {}),
        reason: 'ai',
      });
      setCustomization(next);
      setThemePreview(null);
      setProposal(null);
      setInfo(tx('Appliqué. Un point de restauration a été créé juste avant.', 'Applied. A restore point was created just before.'));
      loadPoints();
    });

  const toggleExtension = (id: string, enabled: boolean) =>
    run(async () => {
      const disabled = new Set(c.layout.disabledExtensions);
      if (enabled) disabled.delete(id);
      else disabled.add(id);
      setCustomization(await api.saveCustomization({ layout: { ...c.layout, disabledExtensions: [...disabled] }, reason: 'extensions' }));
      loadPoints();
    });

  const exportProfile = () =>
    run(async () => {
      const profile = await api.exportProfile();
      const url = URL.createObjectURL(new Blob([JSON.stringify(profile, null, 2)], { type: 'application/json' }));
      const a = document.createElement('a');
      a.href = url;
      a.download = `openlab-${new Date().toISOString().slice(0, 10)}.olprofile`;
      a.click();
      URL.revokeObjectURL(url);
    });

  const importProfile = (file: File) =>
    run(async () => {
      if (file.size > 512 * 1024) throw new Error(tx('Fichier trop gros (512 Ko max).', 'File too large (512 KB max).'));
      const data = JSON.parse(await file.text());
      setCustomization(await api.importProfile(data));
      setInfo(tx('Profil importé. L’ancien état est dans les points de restauration.', 'Profile imported. The previous state is in the restore points.'));
      loadPoints();
    });

  const restore = (name: string) =>
    run(async () => {
      setCustomization(await api.restoreCustomization(name));
      setInfo(tx('Point de restauration appliqué.', 'Restore point applied.'));
      loadPoints();
    });

  const reset = () =>
    run(async () => {
      setCustomization(await api.saveCustomization({ theme: null, userCss: null, reason: 'reset' }));
      setInfo(tx('Thème par défaut rétabli (restaurable).', 'Default theme restored (can be undone).'));
      loadPoints();
    });

  const rows = proposal ? diffRows(c.theme, merged(proposal)) : [];

  return (
    <div className="space-y-5" data-ol-slot="settings.customization">
      {c.safeMode && (
        <div role="status" className="p-3 rounded-[var(--radius-control)] text-xs border border-[var(--warning)] text-[var(--warning)]">
          {tx(
            'Mode sans échec actif : les personnalisations sont ignorées et ne peuvent pas être modifiées.',
            'Safe mode on: customizations are ignored and cannot be changed.'
          )}
        </div>
      )}
      {c.errors.length > 0 && (
        <div role="alert" className="p-3 rounded-[var(--radius-control)] text-xs border border-[var(--warning)] space-y-1">
          {c.errors.map((e, i) => (
            <div key={i} className="flex gap-1.5 text-[var(--warning)]">
              <AlertTriangle className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
              <span>
                <code className="font-mono-code">{e.source}</code> : {e.message}
              </span>
            </div>
          ))}
        </div>
      )}
      {error && (
        <div role="alert" className="text-xs text-[var(--danger)]">
          {error}
        </div>
      )}
      {info && (
        <div role="status" className="text-xs text-[var(--success)]">
          {info}
        </div>
      )}

      <section className={card}>
        <h3 className="flex items-center gap-2 text-sm font-medium text-[var(--text-primary)]">
          <Wand2 className="w-4 h-4" aria-hidden="true" /> {tx('Personnaliser avec l’IA', 'Customize with AI')}
        </h3>
        <p className="text-xs text-[var(--text-secondary)]">
          {tx(
            'Décrivez l’apparence voulue. Le modèle par défaut propose des jetons de couleur ; vous voyez l’aperçu et les différences avant de valider. Rien n’est appliqué sans votre accord.',
            'Describe the look you want. The default model suggests color tokens; you see the preview and the differences before confirming. Nothing is applied without your OK.'
          )}
        </p>
        <textarea
          value={prompt}
          onChange={(e) => setPrompt(e.target.value)}
          rows={2}
          aria-label={tx('Description de l’apparence voulue', 'Description of the look you want')}
          placeholder={tx(
            'Ex. : un thème sombre bleu nuit, accent cyan, texte un peu plus contrasté',
            'E.g. a dark midnight-blue theme, cyan accent, slightly higher-contrast text'
          )}
          className="w-full rounded-[var(--radius-control)] bg-[var(--bg-main)] border border-[var(--border-subtle)] px-3 py-2 text-sm text-[var(--text-primary)] placeholder-[var(--text-muted)] focus:outline-none focus:border-[var(--accent)]"
        />
        <button className={primary} disabled={busy || !prompt.trim() || c.safeMode} onClick={ask}>
          {busy ? <Loader2 className="w-3.5 h-3.5 animate-spin" aria-hidden="true" /> : <Wand2 className="w-3.5 h-3.5" aria-hidden="true" />}{' '}
          {tx('Proposer', 'Suggest')}
        </button>

        {proposal && (
          <div className="space-y-2" data-testid="ai-proposal">
            {proposal.summary && <p className="text-xs text-[var(--text-primary)]">{proposal.summary}</p>}
            {proposal.rejected.length > 0 && (
              <p className="text-[11px] text-[var(--warning)]">
                {tx('Valeurs refusées (non sûres) :', 'Rejected values (unsafe):')} {proposal.rejected.join(', ')}
              </p>
            )}
            <div className="max-h-56 overflow-auto rounded-[var(--radius-control)] border border-[var(--border-subtle)]">
              <table className="w-full text-[11px]">
                <thead className="bg-[var(--bg-elevated)] text-[var(--text-muted)]">
                  <tr>
                    <th className="text-left px-2 py-1 font-normal">{tx('Mode', 'Mode')}</th>
                    <th className="text-left px-2 py-1 font-normal">{tx('Jeton', 'Token')}</th>
                    <th className="text-left px-2 py-1 font-normal">{tx('Avant', 'Before')}</th>
                    <th className="text-left px-2 py-1 font-normal">{tx('Après', 'After')}</th>
                  </tr>
                </thead>
                <tbody>
                  {rows.map((r) => (
                    <tr key={r.mode + r.token} className="border-t border-[var(--border-subtle)] text-[var(--text-secondary)]">
                      <td className="px-2 py-1">{r.mode}</td>
                      <td className="px-2 py-1 font-mono-code">{r.token}</td>
                      <td className="px-2 py-1 font-mono-code">
                        <Swatch value={r.from} />
                        {r.from}
                      </td>
                      <td className="px-2 py-1 font-mono-code text-[var(--text-primary)]">
                        <Swatch value={r.to} />
                        {r.to}
                      </td>
                    </tr>
                  ))}
                  {!rows.length && (
                    <tr>
                      <td colSpan={4} className="px-2 py-2 text-[var(--text-muted)]">
                        {tx('Aucun changement de jeton.', 'No token changes.')}
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
            {proposal.userCss && (
              <pre className="max-h-32 overflow-auto rounded-[var(--radius-control)] bg-[var(--bg-main)] p-2 text-[11px] font-mono-code text-[var(--text-secondary)]">
                {proposal.userCss}
              </pre>
            )}
            <div className="flex flex-wrap gap-2">
              <button className={btn} onClick={() => setThemePreview(preview ? null : merged(proposal))} aria-pressed={!!preview}>
                {preview ? <EyeOff className="w-3.5 h-3.5" aria-hidden="true" /> : <Eye className="w-3.5 h-3.5" aria-hidden="true" />}
                {preview ? tx('Arrêter l’aperçu', 'Stop preview') : tx('Aperçu', 'Preview')}
              </button>
              <button className={primary} disabled={busy} onClick={apply}>
                <Check className="w-3.5 h-3.5" aria-hidden="true" /> {tx('Appliquer', 'Apply')}
              </button>
              <button
                className={btn}
                onClick={() => {
                  setThemePreview(null);
                  setProposal(null);
                }}
              >
                <X className="w-3.5 h-3.5" aria-hidden="true" /> {tx('Abandonner', 'Discard')}
              </button>
            </div>
          </div>
        )}
      </section>

      <section className={card}>
        <h3 className="flex items-center gap-2 text-sm font-medium text-[var(--text-primary)]">
          <Puzzle className="w-4 h-4" aria-hidden="true" /> Extensions
        </h3>
        {c.extensions.length === 0 ? (
          <p className="text-xs text-[var(--text-secondary)]">
            {tx('Aucune extension. Déposez un dossier contenant un', 'No extensions. Drop a folder containing a')}{' '}
            <code className="font-mono-code">manifest.json</code> {tx('dans', 'into')} <code className="font-mono-code">extensions/</code>{' '}
            {tx('du dossier de données (exemples dans', 'in the data folder (examples in')} <code className="font-mono-code">examples/extensions/</code>
            {tx(') : il est chargé à chaud.', '): it is loaded live.')}
          </p>
        ) : (
          c.extensions.map((e) => (
            <label key={e.id} className="flex items-start justify-between gap-3 p-3 rounded-[var(--radius-control)] bg-[var(--bg-main)] border border-[var(--border-subtle)]">
              <span>
                <span className="block text-sm text-[var(--text-primary)]">
                  {e.name} <span className="text-[11px] text-[var(--text-muted)]">v{e.version}</span>
                </span>
                <span className="block text-xs text-[var(--text-secondary)]">{e.description}</span>
                <span className="block text-[11px] text-[var(--text-muted)]">
                  {Object.keys({ ...e.tokens.all, ...e.tokens.dark, ...e.tokens.light }).length} {tx('jetons', 'tokens')} ·{' '}
                  {e.css ? 'CSS' : tx('sans CSS', 'no CSS')} · {e.prompts.length} {tx('modèles de messages', 'message templates')}
                </span>
              </span>
              <input
                type="checkbox"
                className="accent-[var(--accent)] w-4 h-4 mt-1"
                checked={e.enabled}
                disabled={busy || c.safeMode}
                onChange={(ev) => toggleExtension(e.id, ev.target.checked)}
              />
            </label>
          ))
        )}
      </section>

      <section className={card}>
        <h3 className="text-sm font-medium text-[var(--text-primary)]">{tx('Profils et restauration', 'Profiles and restore')}</h3>
        <div className="flex flex-wrap gap-2">
          <button className={btn} onClick={exportProfile} disabled={busy}>
            <Download className="w-3.5 h-3.5" aria-hidden="true" /> {tx('Exporter (.olprofile)', 'Export (.olprofile)')}
          </button>
          <label className={`${btn} cursor-pointer`}>
            <Upload className="w-3.5 h-3.5" aria-hidden="true" /> {tx('Importer…', 'Import…')}
            <input
              type="file"
              accept=".olprofile,application/json"
              className="sr-only"
              disabled={busy || c.safeMode}
              onChange={(e) => e.target.files?.[0] && importProfile(e.target.files[0])}
            />
          </label>
          <button className={btn} onClick={reset} disabled={busy || c.safeMode}>
            <RotateCcw className="w-3.5 h-3.5" aria-hidden="true" /> {tx('Thème par défaut', 'Default theme')}
          </button>
        </div>
        <p className="text-[11px] text-[var(--text-muted)]">
          {tx(
            'Un profil contient seulement le thème, la disposition et user.css : ni clés, ni conversations.',
            'A profile holds only the theme, the layout and user.css: no keys, no conversations.'
          )}
        </p>
        {points.length > 0 && (
          <ul className="space-y-1 max-h-48 overflow-auto">
            {points.map((p) => (
              <li key={p.name} className="flex items-center justify-between gap-2 text-xs text-[var(--text-secondary)]">
                <span className="font-mono-code truncate">{p.name}</span>
                <button className={btn} onClick={() => restore(p.name)} disabled={busy || c.safeMode}>
                  {tx('Restaurer', 'Restore')}
                </button>
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
};

import React, { useEffect, useRef, useState } from 'react';
import { X, Eye, Code2, Copy, Check, Download, Layers, AlertTriangle, GitCompare, Wand2, ExternalLink, Columns2, Pencil, Maximize2, Minimize2 } from 'lucide-react';
import type { Artifact } from '../types';
import { ArtifactFrame } from './ArtifactFrame';
import { btn } from './ui';

import { tx } from '../i18n';
interface ArtifactPanelProps {
  artifact: Artifact;
  onClose: () => void;
  /** Ask the model to fix a render error (new version of the same artifact). */
  onFix?: (artifact: Artifact, error: string) => void;
  /** Saves what the user wrote as a new version. */
  onSave?: (artifact: Artifact, content: string) => Promise<void>;
  fullscreen?: boolean;
  onToggleFullscreen?: () => void;
}

/** Line diff (LCS) between two versions, for the "Comparer" view. */
function lineDiff(a: string, b: string): Array<{ t: ' ' | '+' | '-'; s: string }> {
  const x = a.split('\n');
  const y = b.split('\n');
  if (x.length * y.length > 4_000_000) return [{ t: ' ', s: tx('(versions trop longues pour être comparées ici)', '(versions too long to compare here)') }];
  const dp: number[][] = Array.from({ length: x.length + 1 }, () => new Array(y.length + 1).fill(0));
  for (let i = x.length - 1; i >= 0; i--) for (let j = y.length - 1; j >= 0; j--) dp[i][j] = x[i] === y[j] ? dp[i + 1][j + 1] + 1 : Math.max(dp[i + 1][j], dp[i][j + 1]);
  const out: Array<{ t: ' ' | '+' | '-'; s: string }> = [];
  let i = 0;
  let j = 0;
  while (i < x.length && j < y.length) {
    if (x[i] === y[j]) {
      out.push({ t: ' ', s: x[i++] });
      j++;
    } else if (dp[i + 1][j] >= dp[i][j + 1]) out.push({ t: '-', s: x[i++] });
    else out.push({ t: '+', s: y[j++] });
  }
  while (i < x.length) out.push({ t: '-', s: x[i++] });
  while (j < y.length) out.push({ t: '+', s: y[j++] });
  return out;
}

const WIDTH_KEY = 'openlab_artifact_panel_width';
const readWidth = () => {
  try {
    return Math.min(1400, Math.max(360, Number(localStorage.getItem(WIDTH_KEY)) || 640));
  } catch {
    return 640;
  }
};

type View = 'preview' | 'code' | 'split' | 'diff';

/**
 * Side panel for an artifact: preview / code / side by side / diff, versions,
 * full screen, resizable. The preview runs in the sandboxed ArtifactFrame.
 */
export const ArtifactPanel: React.FC<ArtifactPanelProps> = ({ artifact, onClose, onFix, onSave, fullscreen = false, onToggleFullscreen }) => {
  const [view, setView] = useState<View>('preview');
  const [versionIdx, setVersionIdx] = useState(Math.max(0, (artifact.versions?.length || 1) - 1));
  const [copied, setCopied] = useState(false);
  const [renderError, setRenderError] = useState('');
  const [width, setWidth] = useState(readWidth);
  const dragging = useRef(false);
  /** null: not being changed. */
  const [draft, setDraft] = useState<string | null>(null);
  const [saveError, setSaveError] = useState('');
  useEffect(() => {
    setDraft(null);
    setSaveError('');
  }, [artifact.id]);

  useEffect(() => {
    setVersionIdx(Math.max(0, (artifact.versions?.length || 1) - 1));
  }, [artifact.id, artifact.versions?.length]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && fullscreen) onToggleFullscreen?.();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [fullscreen, onToggleFullscreen]);

  const activeVersion = artifact.versions?.[versionIdx] || artifact.versions?.[0];
  const code = activeVersion?.content || '';
  const frameKey = `${artifact.id}:${activeVersion?.id || versionIdx}`;
  useEffect(() => setRenderError(''), [frameKey]);

  const startDrag = (e: React.PointerEvent) => {
    dragging.current = true;
    (e.target as HTMLElement).setPointerCapture(e.pointerId);
  };
  const onDrag = (e: React.PointerEvent) => {
    if (!dragging.current) return;
    const w = Math.min(window.innerWidth - 420, Math.max(360, window.innerWidth - e.clientX));
    setWidth(w);
  };
  const endDrag = () => {
    if (!dragging.current) return;
    dragging.current = false;
    try {
      localStorage.setItem(WIDTH_KEY, String(width));
    } catch {
      // per-viewer preference only
    }
  };

  const handleCopy = () => {
    navigator.clipboard.writeText(code);
    setCopied(true);
    setTimeout(() => setCopied(false), 1500);
  };
  const handleDownload = () => {
    const ext = artifact.type === 'react' ? 'tsx' : artifact.type === 'mermaid' ? 'md' : artifact.type;
    const body = artifact.type === 'mermaid' ? `\`\`\`mermaid\n${code}\n\`\`\`\n` : code;
    const url = URL.createObjectURL(new Blob([body], { type: 'text/plain;charset=utf-8' }));
    const a = document.createElement('a');
    a.href = url;
    a.download = `${artifact.title.replace(/[^a-z0-9_-]/gi, '_')}.${ext}`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const iconBtn =
    'p-1.5 rounded-lg text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-surface)] focus-visible:outline-2 focus-visible:outline-[var(--accent)]';
  const tabBtn = (v: View, icon: React.ReactNode, label: string) => (
    <button
      role="tab"
      aria-selected={view === v}
      onClick={() => setView(v)}
      className={`flex items-center gap-1 px-2.5 py-1 rounded-md text-xs whitespace-nowrap ${
        view === v ? 'bg-[var(--bg-surface)] text-[var(--text-primary)]' : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
      }`}
    >
      {icon}
      <span>{label}</span>
    </button>
  );
  const codeView =
    draft !== null ? (
      <div className="w-full h-full flex flex-col">
        <textarea
          autoFocus
          spellCheck={false}
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
          aria-label={tx('Contenu de l’artéfact', 'Content of the artifact')}
          data-testid="artifact-editor"
          className="flex-1 min-h-0 w-full resize-none p-4 text-xs font-mono-code text-[var(--text-primary)] leading-relaxed bg-[var(--bg-main)]"
        />
        <div className="flex flex-wrap items-center justify-end gap-2 p-2 border-t border-[var(--border-subtle)]">
          {saveError && (
            <span role="alert" className="flex-1 text-xs text-[var(--danger)]">
              {saveError}
            </span>
          )}
          <button type="button" onClick={() => setDraft(null)} className={btn.secondary}>
            {tx('Annuler', 'Cancel')}
          </button>
          <button
            type="button"
            data-testid="artifact-save"
            disabled={!draft.trim() || draft === code}
            onClick={async () => {
              try {
                await onSave!(artifact, draft);
                setDraft(null);
                setView('preview');
              } catch (e: any) {
                setSaveError(e.message || String(e));
              }
            }}
            className={btn.primary}
          >
            {tx(`Enregistrer la version ${artifact.current_version + 1}`, `Save version ${artifact.current_version + 1}`)}
          </button>
        </div>
      </div>
    ) : (
    <pre className="w-full h-full overflow-auto p-4 text-xs font-mono-code text-[var(--text-primary)] leading-relaxed m-0 bg-[var(--bg-main)]">
      <code>{code}</code>
    </pre>
    );
  const preview = <ArtifactFrame key={frameKey} kind={artifact.type} code={code} title={artifact.title} className="w-full h-full" onError={setRenderError} />;

  return (
    <aside
      className={
        fullscreen
          ? 'fixed inset-0 z-40 bg-[var(--bg-sidebar)] flex flex-col'
          : 'relative h-full shrink-0 border-l border-[var(--border-subtle)] bg-[var(--bg-sidebar)] flex flex-col'
      }
      style={fullscreen ? undefined : { width }}
      aria-label={`${tx('Artéfact', 'Artifact')} ${artifact.title}`}
      data-testid="artifact-panel"
    >
      {!fullscreen && (
        <div
          role="separator"
          aria-orientation="vertical"
          aria-label={tx('Redimensionner le panneau', 'Resize the panel')}
          onPointerDown={startDrag}
          onPointerMove={onDrag}
          onPointerUp={endDrag}
          className="absolute left-0 top-0 bottom-0 w-1.5 -translate-x-1/2 cursor-col-resize hover:bg-[var(--accent)]/40 z-10"
        />
      )}

      <div className="px-3 pt-2 pb-1.5 border-b border-[var(--border-subtle)] space-y-1.5">
        <div className="flex items-center gap-2 min-w-0">
          <Layers className="w-4 h-4 text-[var(--accent)] shrink-0" aria-hidden="true" />
          <span className="text-sm font-medium text-[var(--text-primary)] truncate flex-1" title={artifact.title}>
            {artifact.title}
          </span>
          {artifact.versions && artifact.versions.length > 1 && (
            <select
              value={versionIdx}
              onChange={(e) => setVersionIdx(Number(e.target.value))}
              aria-label={tx('Version de l’artéfact', 'Artifact version')}
              className="bg-[var(--bg-surface)] border border-[var(--border-subtle)] rounded-lg px-1.5 py-0.5 text-xs text-[var(--text-primary)]"
            >
              {artifact.versions.map((v, i) => (
                <option key={v.id} value={i}>
                  v{v.version}
                </option>
              ))}
            </select>
          )}
          {onToggleFullscreen && (
            <button
              onClick={onToggleFullscreen}
              aria-label={fullscreen ? tx('Quitter le plein écran', 'Exit full screen') : tx('Plein écran', 'Full screen')}
              title={fullscreen ? tx('Quitter le plein écran (Échap)', 'Exit full screen (Esc)') : tx('Plein écran', 'Full screen')}
              className={iconBtn}
            >
              {fullscreen ? <Minimize2 className="w-4 h-4" /> : <Maximize2 className="w-4 h-4" />}
            </button>
          )}
          <button onClick={onClose} aria-label={tx('Fermer le panneau', 'Close the panel')} title={tx('Fermer', 'Close')} className={iconBtn}>
            <X className="w-4 h-4" />
          </button>
        </div>
        <div className="flex items-center justify-between gap-2">
          <div className="flex bg-[var(--bg-main)] border border-[var(--border-subtle)] rounded-lg p-0.5 overflow-x-auto" role="tablist">
            {tabBtn('preview', <Eye className="w-3.5 h-3.5" aria-hidden="true" />, tx('Aperçu', 'Preview'))}
            {tabBtn('code', <Code2 className="w-3.5 h-3.5" aria-hidden="true" />, 'Code')}
            {tabBtn('split', <Columns2 className="w-3.5 h-3.5" aria-hidden="true" />, tx('Côte à côte', 'Side by side'))}
            {(artifact.versions?.length || 0) > 1 && tabBtn('diff', <GitCompare className="w-3.5 h-3.5" aria-hidden="true" />, tx('Comparer', 'Compare'))}
          </div>
          <div className="flex items-center gap-0.5 shrink-0">
            {onSave && draft === null && (
              <button
                onClick={() => {
                  setDraft(code);
                  setView('code');
                }}
                aria-label={tx('Modifier', 'Edit')}
                title={tx('Modifier', 'Edit')}
                data-testid="artifact-edit"
                className={iconBtn}
              >
                <Pencil className="w-4 h-4" />
              </button>
            )}
            <button onClick={handleCopy} aria-label={tx('Copier le code', 'Copy the code')} title={tx('Copier le code', 'Copy the code')} className={iconBtn}>
              {copied ? <Check className="w-4 h-4 text-[var(--success)]" /> : <Copy className="w-4 h-4" />}
            </button>
            {(window as any).electronAPI?.openArtifactWindow && (
              <button
                onClick={() => (window as any).electronAPI.openArtifactWindow(artifact.type, code, artifact.title)}
                aria-label={tx('Ouvrir dans une fenêtre séparée', 'Open in a separate window')}
                title={tx('Ouvrir dans une fenêtre séparée', 'Open in a separate window')}
                className={iconBtn}
              >
                <ExternalLink className="w-4 h-4" />
              </button>
            )}
            <button onClick={handleDownload} aria-label={tx('Télécharger', 'Download')} title={tx('Télécharger', 'Download')} className={iconBtn}>
              <Download className="w-4 h-4" />
            </button>
          </div>
        </div>
      </div>

      {renderError && view !== 'code' && (
        <div role="alert" className="flex gap-2 px-4 py-2 text-xs text-[var(--warning)] bg-amber-500/10 border-b border-amber-500/30">
          <AlertTriangle className="w-3.5 h-3.5 shrink-0 mt-0.5" aria-hidden="true" />
          <span className="break-words flex-1">
            {tx('Erreur de rendu :', 'Render error:')} {renderError}
          </span>
          {onFix && (
            <button onClick={() => onFix(artifact, renderError)} className="flex items-center gap-1 shrink-0 px-2 py-0.5 rounded-md border border-[var(--warning)] hover:bg-amber-500/10">
              <Wand2 className="w-3.5 h-3.5" aria-hidden="true" /> {tx('Demander une correction', 'Ask for a fix')}
            </button>
          )}
        </div>
      )}

      <div className="flex-1 min-h-0 flex bg-[var(--bg-main)]">
        {view === 'preview' && <div className="flex-1 min-w-0 bg-white">{preview}</div>}
        {view === 'code' && <div className="flex-1 min-w-0">{codeView}</div>}
        {view === 'split' && (
          <>
            <div className="w-1/2 min-w-0 border-r border-[var(--border-subtle)]">{codeView}</div>
            <div className="w-1/2 min-w-0 bg-white">{preview}</div>
          </>
        )}
        {view === 'diff' && (
          <pre className="flex-1 overflow-auto p-4 text-xs font-mono-code leading-relaxed m-0" aria-label={tx('Différences avec la version précédente', 'Differences from the previous version')}>
            {lineDiff(artifact.versions?.[versionIdx - 1]?.content ?? '', code).map((l, k) => (
              <div key={k} className={l.t === '+' ? 'bg-emerald-500/10 text-[var(--success)]' : l.t === '-' ? 'bg-red-500/10 text-[var(--danger)]' : 'text-[var(--text-secondary)]'}>
                {l.t} {l.s}
              </div>
            ))}
          </pre>
        )}
      </div>
    </aside>
  );
};

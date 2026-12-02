import React, { useEffect, useRef, useState } from 'react';
import { X, Eye, Code2, Copy, Check, Download, Layers, AlertTriangle, GitCompare, Wand2, ExternalLink } from 'lucide-react';
import type { Artifact } from '../types';

interface ArtifactPanelProps {
  artifact: Artifact;
  onClose: () => void;
  /** Ask the model to fix a render error (new version of the same artifact). */
  onFix?: (artifact: Artifact, error: string) => void;
}

/** Line diff (LCS) between two versions, for the "Comparer" tab. */
function lineDiff(a: string, b: string): Array<{ t: ' ' | '+' | '-'; s: string }> {
  const x = a.split('\n');
  const y = b.split('\n');
  if (x.length * y.length > 4_000_000) return [{ t: ' ', s: '(versions trop longues pour être comparées ici)' }];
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

/**
 * Renders an artifact in /artifact-frame: a sandboxed iframe (opaque origin,
 * no access to the app, its storage or the preload) whose CSP forbids any
 * network request. Libraries come from the local, hash-checked /vendor.
 */
export const ArtifactPanel: React.FC<ArtifactPanelProps> = ({ artifact, onClose, onFix }) => {
  const [tab, setTab] = useState<'preview' | 'code' | 'diff'>('preview');
  const [versionIdx, setVersionIdx] = useState(Math.max(0, (artifact.versions?.length || 1) - 1));
  const [copied, setCopied] = useState(false);
  const [renderError, setRenderError] = useState('');
  const frameRef = useRef<HTMLIFrameElement>(null);

  useEffect(() => {
    setVersionIdx(Math.max(0, (artifact.versions?.length || 1) - 1));
  }, [artifact.id, artifact.versions?.length]);

  const activeVersion = artifact.versions?.[versionIdx] || artifact.versions?.[0];
  const code = activeVersion?.content || '';
  // A new frame per artifact/version: each render starts from a clean document.
  const frameKey = `${artifact.id}:${activeVersion?.id || versionIdx}`;

  useEffect(() => {
    setRenderError('');
    const onMessage = (e: MessageEvent) => {
      const frame = frameRef.current;
      if (!frame || e.source !== frame.contentWindow) return;
      const d = e.data || {};
      if (d.source !== 'openlab-artifact') return;
      if (d.type === 'ready') {
        frame.contentWindow?.postMessage({ type: 'openlab:render', kind: artifact.type, code }, '*');
      } else if (d.type === 'error') {
        setRenderError(String(d.message || 'Erreur de rendu').slice(0, 500));
      }
    };
    window.addEventListener('message', onMessage);
    return () => window.removeEventListener('message', onMessage);
  }, [frameKey, artifact.type, code]);

  const handleCopy = () => {
    navigator.clipboard.writeText(code);
    setCopied(true);
    setTimeout(() => setCopied(false), 1500);
  };

  const handleDownload = () => {
    const ext = artifact.type === 'react' ? 'tsx' : artifact.type === 'mermaid' ? 'md' : artifact.type;
    const body = artifact.type === 'mermaid' ? `\`\`\`mermaid\n${code}\n\`\`\`\n` : code;
    const blob = new Blob([body], { type: 'text/plain;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${artifact.title.replace(/[^a-z0-9_-]/gi, '_')}.${ext}`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const iconBtn =
    'p-1.5 rounded-lg text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-surface)] focus-visible:outline-2 focus-visible:outline-[var(--accent)]';

  return (
    <aside className="w-[48%] min-w-[380px] max-w-[760px] h-full border-l border-[var(--border-subtle)] bg-[var(--bg-sidebar)] flex flex-col">
      <div className="h-12 px-4 border-b border-[var(--border-subtle)] flex items-center justify-between gap-2">
        <div className="flex items-center gap-2 min-w-0">
          <Layers className="w-4 h-4 text-[var(--accent)] shrink-0" aria-hidden="true" />
          <span className="text-sm font-medium text-[var(--text-primary)] truncate">{artifact.title}</span>
        </div>

        <div className="flex items-center gap-1.5">
          {artifact.versions && artifact.versions.length > 0 && (
            <select
              value={versionIdx}
              onChange={(e) => setVersionIdx(Number(e.target.value))}
              aria-label="Version de l’artéfact"
              className="bg-[var(--bg-surface)] border border-[var(--border-subtle)] rounded-lg px-2 py-1 text-xs text-[var(--text-primary)]"
            >
              {artifact.versions.map((v, i) => (
                <option key={v.id} value={i}>
                  v{v.version}
                </option>
              ))}
            </select>
          )}

          <div className="flex bg-[var(--bg-main)] border border-[var(--border-subtle)] rounded-lg p-0.5" role="tablist">
            <button
              role="tab"
              aria-selected={tab === 'preview'}
              onClick={() => setTab('preview')}
              className={`flex items-center gap-1 px-2.5 py-1 rounded-md text-xs ${
                tab === 'preview' ? 'bg-[var(--bg-surface)] text-[var(--text-primary)]' : 'text-[var(--text-secondary)]'
              }`}
            >
              <Eye className="w-3.5 h-3.5" aria-hidden="true" />
              <span>Aperçu</span>
            </button>
            <button
              role="tab"
              aria-selected={tab === 'code'}
              onClick={() => setTab('code')}
              className={`flex items-center gap-1 px-2.5 py-1 rounded-md text-xs ${
                tab === 'code' ? 'bg-[var(--bg-surface)] text-[var(--text-primary)]' : 'text-[var(--text-secondary)]'
              }`}
            >
              <Code2 className="w-3.5 h-3.5" aria-hidden="true" />
              <span>Code</span>
            </button>
          </div>

          {(artifact.versions?.length || 0) > 1 && (
            <button
              onClick={() => setTab(tab === 'diff' ? 'preview' : 'diff')}
              aria-pressed={tab === 'diff'}
              aria-label="Comparer avec la version précédente"
              title="Comparer avec la version précédente"
              className={iconBtn}
            >
              <GitCompare className="w-4 h-4" />
            </button>
          )}
          <button onClick={handleCopy} aria-label="Copier le code" title="Copier le code" className={iconBtn}>
            {copied ? <Check className="w-4 h-4 text-emerald-400" /> : <Copy className="w-4 h-4" />}
          </button>
          {(window as any).electronAPI?.openArtifactWindow && (
            <button
              onClick={() => (window as any).electronAPI.openArtifactWindow(artifact.type, code, artifact.title)}
              aria-label="Ouvrir dans une fenêtre séparée"
              title="Ouvrir dans une fenêtre séparée"
              className={iconBtn}
            >
              <ExternalLink className="w-4 h-4" />
            </button>
          )}
          <button onClick={handleDownload} aria-label="Télécharger" title="Télécharger" className={iconBtn}>
            <Download className="w-4 h-4" />
          </button>
          <button onClick={onClose} aria-label="Fermer le panneau" title="Fermer" className={iconBtn}>
            <X className="w-4 h-4" />
          </button>
        </div>
      </div>

      {renderError && tab === 'preview' && (
        <div role="alert" className="flex gap-2 px-4 py-2 text-xs text-amber-300 bg-amber-500/10 border-b border-amber-500/30">
          <AlertTriangle className="w-3.5 h-3.5 shrink-0 mt-0.5" aria-hidden="true" />
          <span className="break-words flex-1">Erreur de rendu : {renderError}</span>
          {onFix && (
            <button
              onClick={() => onFix(artifact, renderError)}
              className="flex items-center gap-1 shrink-0 px-2 py-0.5 rounded-md border border-amber-500/40 hover:bg-amber-500/10"
            >
              <Wand2 className="w-3.5 h-3.5" aria-hidden="true" /> Demander une correction
            </button>
          )}
        </div>
      )}

      <div className="flex-1 min-h-0 bg-[var(--bg-main)]">
        {tab === 'preview' ? (
          <iframe
            key={frameKey}
            ref={frameRef}
            title={artifact.title}
            src="./artifact-frame"
            sandbox="allow-scripts"
            referrerPolicy="no-referrer"
            className="w-full h-full border-0 bg-white"
          />
        ) : tab === 'diff' ? (
          <pre className="w-full h-full overflow-auto p-4 text-xs font-mono-code leading-relaxed m-0" aria-label="Différences avec la version précédente">
            {lineDiff(artifact.versions?.[versionIdx - 1]?.content ?? '', code).map((l, k) => (
              <div
                key={k}
                className={l.t === '+' ? 'bg-emerald-500/10 text-emerald-300' : l.t === '-' ? 'bg-red-500/10 text-red-300' : 'text-[var(--text-secondary)]'}
              >
                {l.t} {l.s}
              </div>
            ))}
          </pre>
        ) : (
          <pre className="w-full h-full overflow-auto p-4 text-xs font-mono-code text-[var(--text-primary)] leading-relaxed m-0">
            <code>{code}</code>
          </pre>
        )}
      </div>
    </aside>
  );
};

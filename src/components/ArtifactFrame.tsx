import React, { useEffect, useRef, useState } from 'react';
import type { Artifact } from '../types';

import { tx } from '../i18n';
interface ArtifactFrameProps {
  kind: Artifact['type'];
  code: string;
  title: string;
  /** Grow to the content height (inline previews), capped at maxHeight. */
  autoHeight?: boolean;
  maxHeight?: number;
  minHeight?: number;
  /** Not interactive (gallery thumbnails). */
  inert?: boolean;
  className?: string;
  onError?: (message: string) => void;
  onRendered?: () => void;
  /** Design comments: answer to a postMessage({ type: 'openlab:pick', id, x, y }). */
  onPicked?: (id: string, element: string) => void;
  /** Presses every button and looks at every screen once it is shown, then says what it saw (server/artifact/probe.mjs). */
  onTried?: (report: object) => void;
  frameRef?: React.MutableRefObject<HTMLIFrameElement | null>;
  style?: React.CSSProperties;
}

// In the desktop app, Electron cancels any request of an artifact frame outside the app
// (risk C5). A paired browser has no such guard: an artifact could navigate its own
// frame to a site and carry its content in the URL. There, artifacts run on request.
const isDesktop = () => typeof window !== 'undefined' && !!(window as any).electronAPI;
let remoteRunAll = false;

/**
 * Sandboxed render of an artifact: <iframe src="/artifact-frame" sandbox="allow-scripts">.
 * Opaque origin, CSP without network access; code sent by postMessage.
 */
export const ArtifactFrame: React.FC<ArtifactFrameProps> = ({
  kind,
  code,
  title,
  autoHeight = false,
  maxHeight = 520,
  minHeight = 120,
  inert = false,
  className = '',
  onError,
  onRendered,
  onPicked,
  onTried,
  frameRef,
  style,
}) => {
  const ref = useRef<HTMLIFrameElement | null>(null);
  const [height, setHeight] = useState<number | null>(null);
  const [allowed, setAllowed] = useState(() => isDesktop() || remoteRunAll);
  const cb = useRef({ onError, onRendered, onPicked, onTried });
  cb.current = { onError, onRendered, onPicked, onTried };
  const probe = Boolean(onTried);

  useEffect(() => {
    const onMessage = (e: MessageEvent) => {
      const frame = ref.current;
      if (!frame || e.source !== frame.contentWindow) return;
      const d = e.data || {};
      if (d.source !== 'openlab-artifact') return;
      if (d.type === 'ready') frame.contentWindow?.postMessage({ type: 'openlab:render', kind, code, probe, bare: autoHeight || inert }, '*');
      else if (d.type === 'size' && autoHeight) setHeight(Math.max(minHeight, Math.min(maxHeight, Number(d.height) || 0)));
      else if (d.type === 'error') cb.current.onError?.(String(d.message || tx('Erreur de rendu', 'Render error')).slice(0, 500));
      else if (d.type === 'rendered') {
        cb.current.onRendered?.();
        if (probe) frame.contentWindow?.postMessage({ type: 'openlab:try' }, '*');
      } else if (d.type === 'tried') cb.current.onTried?.(d.report || {});
      else if (d.type === 'picked') cb.current.onPicked?.(String(d.id || ''), String(d.element || '').slice(0, 200));
    };
    window.addEventListener('message', onMessage);
    return () => window.removeEventListener('message', onMessage);
  }, [kind, code, probe, autoHeight, inert, maxHeight, minHeight]);

  if (!allowed) {
    return (
      <div
        className={`flex flex-col items-center justify-center gap-2 p-4 text-center bg-[var(--bg-surface)] text-[var(--text-secondary)] text-xs ${className}`}
        style={autoHeight ? { minHeight, width: '100%' } : style}
        data-testid="artifact-run-gate"
      >
        <p className="max-w-sm">
          {tx(
            'Sur un appareil appairé, un artéfact n’est exécuté qu’à votre demande : son code pourrait envoyer son contenu vers un site en changeant d’adresse.',
            'On a paired device, an artifact only runs when you ask: its code could send its content to a website by changing its address.'
          )}
        </p>
        {!inert && (
          <div className="flex gap-2">
            <button
              onClick={() => setAllowed(true)}
              className="px-3 py-1.5 rounded-lg bg-[var(--accent)] text-[var(--accent-fg)] font-medium"
            >
              {tx('Exécuter l’aperçu', 'Run the preview')}
            </button>
            <button
              onClick={() => {
                remoteRunAll = true;
                setAllowed(true);
              }}
              className="px-3 py-1.5 rounded-lg border border-[var(--border-subtle)] text-[var(--text-primary)]"
            >
              {tx('Toujours pendant cette session', 'Always for this session')}
            </button>
          </div>
        )}
      </div>
    );
  }

  return (
    <iframe
      ref={(el) => {
        ref.current = el;
        if (frameRef) frameRef.current = el;
      }}
      title={title}
      src="./artifact-frame"
      sandbox="allow-scripts"
      referrerPolicy="no-referrer"
      tabIndex={inert ? -1 : undefined}
      aria-hidden={inert || undefined}
      className={`border-0 bg-white ${inert ? 'pointer-events-none' : ''} ${className}`}
      style={autoHeight ? { height: height ?? minHeight, width: '100%' } : style}
    />
  );
};

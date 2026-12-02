import React, { useEffect, useRef, useState } from 'react';
import type { Artifact } from '../types';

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
}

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
}) => {
  const ref = useRef<HTMLIFrameElement>(null);
  const [height, setHeight] = useState<number | null>(null);
  const cb = useRef({ onError, onRendered });
  cb.current = { onError, onRendered };

  useEffect(() => {
    const onMessage = (e: MessageEvent) => {
      const frame = ref.current;
      if (!frame || e.source !== frame.contentWindow) return;
      const d = e.data || {};
      if (d.source !== 'openlab-artifact') return;
      if (d.type === 'ready') frame.contentWindow?.postMessage({ type: 'openlab:render', kind, code, bare: autoHeight || inert }, '*');
      else if (d.type === 'size' && autoHeight) setHeight(Math.max(minHeight, Math.min(maxHeight, Number(d.height) || 0)));
      else if (d.type === 'error') cb.current.onError?.(String(d.message || 'Erreur de rendu').slice(0, 500));
      else if (d.type === 'rendered') cb.current.onRendered?.();
    };
    window.addEventListener('message', onMessage);
    return () => window.removeEventListener('message', onMessage);
  }, [kind, code, autoHeight, inert, maxHeight, minHeight]);

  return (
    <iframe
      ref={ref}
      title={title}
      src="./artifact-frame"
      sandbox="allow-scripts"
      referrerPolicy="no-referrer"
      tabIndex={inert ? -1 : undefined}
      aria-hidden={inert || undefined}
      className={`border-0 bg-white ${inert ? 'pointer-events-none' : ''} ${className}`}
      style={autoHeight ? { height: height ?? minHeight, width: '100%' } : undefined}
    />
  );
};

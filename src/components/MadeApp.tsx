import React, { useEffect, useState } from 'react';
import { ArrowLeft, Code2, ExternalLink, RotateCw } from 'lucide-react';
import type { MadeInFolder } from '../types';
import { api } from '../services/api';
import { tx } from '../i18n';
import { btn } from './ui';

/** An application made in a folder, used on its own: neither its files nor its session around it. */
export const MadeApp: React.FC<{ app: MadeInFolder; onClose: () => void; onOpenSession: () => void }> = ({ app, onClose, onOpenSession }) => {
  const [url, setUrl] = useState<string | null>(null);
  const [error, setError] = useState('');
  const [stamp, setStamp] = useState(0);
  useEffect(() => {
    let here = true;
    api.codePage(app.conversation_id).then(
      (r) => here && setUrl(r.url),
      (e) => here && setError(e.message)
    );
    return () => {
      here = false;
    };
  }, [app.conversation_id]);
  return (
    <section aria-label={app.title} data-testid="made-app" className="w-full h-full min-h-0 flex flex-col bg-[var(--bg-main)]">
      <div className="shrink-0 h-11 px-3 flex items-center gap-2 border-b border-[var(--border-subtle)]">
        <button type="button" onClick={onClose} className={btn.ghost} data-testid="made-back">
          <ArrowLeft className="w-4 h-4" aria-hidden="true" />
          {tx('Bibliothèque', 'Library')}
        </button>
        <h1 className="flex-1 min-w-0 truncate text-sm font-medium text-[var(--text-primary)]">{app.title}</h1>
        <button type="button" onClick={() => setStamp((n) => n + 1)} title={tx('Actualiser', 'Refresh')} aria-label={tx('Actualiser', 'Refresh')} className={btn.icon}>
          <RotateCw className="w-3.5 h-3.5" aria-hidden="true" />
        </button>
        {url && (
          <a href={url} target="_blank" rel="noreferrer noopener" title={tx('Ouvrir dans le navigateur', 'Open in the browser')} aria-label={tx('Ouvrir dans le navigateur', 'Open in the browser')} className={btn.icon}>
            <ExternalLink className="w-3.5 h-3.5" aria-hidden="true" />
          </a>
        )}
        <button type="button" onClick={onOpenSession} title={tx('Modifier dans Code', 'Change it in Code')} aria-label={tx('Modifier dans Code', 'Change it in Code')} className={btn.icon}>
          <Code2 className="w-3.5 h-3.5" aria-hidden="true" />
        </button>
      </div>
      {url ? (
        // As in the panel of Code: another origin, closed to the window, to other sites and to downloads.
        <iframe key={stamp} src={url} title={app.title} sandbox="allow-scripts allow-forms allow-modals allow-same-origin" referrerPolicy="no-referrer" className="flex-1 min-h-0 w-full bg-white" />
      ) : (
        <p role="status" className="p-8 text-center text-sm text-[var(--text-secondary)]">
          {error || (url === '' ? tx('Cette application n’a plus de page à afficher. Ouvrez sa session pour la retrouver.', 'This application has no page to show any more. Open its session to find it again.') : tx('Ouverture…', 'Opening…'))}
        </p>
      )}
    </section>
  );
};

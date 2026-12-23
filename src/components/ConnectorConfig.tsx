import React, { useState } from 'react';
import { FolderPlus, X } from 'lucide-react';
import type { Connector } from '../types';
import { api } from '../services/api';
import { WebSearchConfig } from './WebSearchConfig';
import { StudySources } from './studies/StudySources';

import { tx } from '../i18n';
interface ConnectorConfigProps {
  connector: Connector;
  onUpdate: (c: Connector[]) => void;
}

/** Security-relevant settings of built-in connectors (allowed folders, private network access). */
export const ConnectorConfig: React.FC<ConnectorConfigProps> = ({ connector, onUpdate }) => {
  const [manualPath, setManualPath] = useState('');
  const [error, setError] = useState('');
  const bridge = (window as any).electronAPI;

  const save = async (config: Record<string, unknown>) => {
    setError('');
    try {
      const res = await api.updateConnector(connector.id, { config });
      onUpdate(res.connectors);
    } catch (e: any) {
      setError(e.message || String(e));
    }
  };

  if (connector.id === 'filesystem') {
    const roots = (connector.config.allowedPaths as string[] | undefined) || [];
    const addRoot = (p: string) => {
      const trimmed = p.trim();
      if (!trimmed || roots.includes(trimmed)) return;
      save({ ...connector.config, allowedPaths: [...roots, trimmed] });
    };
    return (
      <div className="space-y-2">
        <div className="text-xs text-[var(--text-muted)]">
          {tx('Dossiers accessibles au modèle', 'Folders the model can access')}{' '}
          {roots.length === 0 && tx('(aucun : le connecteur ne peut rien lire)', '(none: the connector cannot read anything)')}
        </div>
        {roots.map((r) => (
          <div key={r} className="flex items-center gap-2 text-xs font-mono-code text-[var(--text-primary)]">
            <span className="truncate flex-1" title={r}>
              {r}
            </span>
            <button
              onClick={() => save({ ...connector.config, allowedPaths: roots.filter((x) => x !== r) })}
              aria-label={`${tx('Retirer', 'Remove')} ${r}`}
              className="p-0.5 rounded text-[var(--text-muted)] hover:text-[var(--danger)]"
            >
              <X className="w-3 h-3" />
            </button>
          </div>
        ))}
        {bridge?.selectFolder ? (
          <button
            onClick={async () => {
              const folder = await bridge.selectFolder();
              if (folder) addRoot(folder);
            }}
            className="flex items-center gap-1 text-xs text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
          >
            <FolderPlus className="w-3.5 h-3.5" aria-hidden="true" /> {tx('Ajouter un dossier', 'Add a folder')}
          </button>
        ) : (
          <div className="flex flex-wrap gap-1.5">
            <input
              value={manualPath}
              onChange={(e) => setManualPath(e.target.value)}
              placeholder={tx('Chemin absolu du dossier', 'Absolute folder path')}
              aria-label={tx('Chemin absolu du dossier à autoriser', 'Absolute path of the folder to allow')}
              className="flex-1 min-w-0 px-2 py-1 rounded-lg bg-[var(--bg-main)] border border-[var(--border-subtle)] text-xs font-mono-code"
            />
            <button
              onClick={() => {
                addRoot(manualPath);
                setManualPath('');
              }}
              className="px-2 py-1 rounded-lg text-xs border border-[var(--border-subtle)]"
            >
              {tx('Ajouter', 'Add')}
            </button>
          </div>
        )}
        {error && <p className="text-xs text-[var(--danger)]">{error}</p>}
      </div>
    );
  }

  if (connector.id === 'http_rest') {
    const setPermission = async (key: 'read' | 'write', on: boolean) => {
      try {
        onUpdate((await api.updateConnector(connector.id, { permissions: { ...connector.permissions, [key]: on } })).connectors);
      } catch (e: any) {
        setError(e.message || String(e));
      }
    };
    const allowPrivate = connector.config.allowPrivateNetwork === true;
    return (
      <div className="space-y-1.5">
        {(
          [
            ['read', tx('Lire des adresses (GET)', 'Read addresses (GET)')],
            ['write', tx('Envoyer des données (POST, PUT, DELETE), avec votre accord', 'Send data (POST, PUT, DELETE), with your consent')],
          ] as const
        ).map(([key, label]) => (
          <label key={key} className="flex items-start gap-2 text-xs text-[var(--text-secondary)] cursor-pointer">
            <input
              type="checkbox"
              checked={connector.permissions[key] !== false}
              onChange={(e) => setPermission(key, e.target.checked)}
              className="mt-0.5 accent-[var(--accent)]"
            />
            <span>{label}</span>
          </label>
        ))}
        <details open={allowPrivate}>
          <summary className="py-1 cursor-pointer text-xs text-[var(--text-secondary)]">{tx('Option sensible : réseau local', 'Sensitive option: local network')}</summary>
          <label className="flex items-start gap-2 text-xs text-[var(--text-secondary)] cursor-pointer">
            <input
              type="checkbox"
              checked={allowPrivate}
              onChange={(e) => save({ ...connector.config, allowPrivateNetwork: e.target.checked })}
              className="mt-0.5 accent-[var(--accent)]"
            />
            <span>
              {tx(
                'Autoriser l’accès au réseau local et à cet ordinateur (déconseillé : un contenu piégé pourrait viser vos appareils internes).',
                'Allow access to the local network and this computer (not recommended: booby-trapped content could target your internal devices).'
              )}
            </span>
          </label>
        </details>
        {error && <p className="text-xs text-[var(--danger)]">{error}</p>}
      </div>
    );
  }

  if (connector.id === 'web_search') {
    return (
      <>
        <WebSearchConfig connector={connector} onUpdate={onUpdate} />
        <StudySources />
      </>
    );
  }

  if (connector.id === 'shell') {
    return (
      <p className=" text-xs text-[var(--text-muted)]">
        {tx('Chaque commande vous est montrée telle quelle et doit être approuvée avant exécution.', 'Each command is shown to you as is and must be approved before it runs.')}
      </p>
    );
  }

  return null;
};

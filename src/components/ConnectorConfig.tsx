import React, { useState } from 'react';
import { FolderPlus, X } from 'lucide-react';
import type { Connector } from '../types';
import { api } from '../services/api';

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
      <div className="space-y-2 pt-2 border-t border-[var(--border-subtle)]">
        <div className="text-[11px] text-[var(--text-muted)]">
          Dossiers accessibles au modèle {roots.length === 0 && '(aucun : le connecteur ne peut rien lire)'}
        </div>
        {roots.map((r) => (
          <div key={r} className="flex items-center gap-2 text-[11px] font-mono-code text-[var(--text-primary)]">
            <span className="truncate flex-1" title={r}>
              {r}
            </span>
            <button
              onClick={() => save({ ...connector.config, allowedPaths: roots.filter((x) => x !== r) })}
              aria-label={`Retirer ${r}`}
              className="p-0.5 rounded text-[var(--text-muted)] hover:text-red-400"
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
            <FolderPlus className="w-3.5 h-3.5" aria-hidden="true" /> Ajouter un dossier
          </button>
        ) : (
          <div className="flex gap-1.5">
            <input
              value={manualPath}
              onChange={(e) => setManualPath(e.target.value)}
              placeholder="Chemin absolu du dossier"
              aria-label="Chemin absolu du dossier à autoriser"
              className="flex-1 min-w-0 px-2 py-1 rounded-lg bg-[var(--bg-main)] border border-[var(--border-subtle)] text-[11px] font-mono-code"
            />
            <button
              onClick={() => {
                addRoot(manualPath);
                setManualPath('');
              }}
              className="px-2 py-1 rounded-lg text-xs border border-[var(--border-subtle)]"
            >
              Ajouter
            </button>
          </div>
        )}
        {error && <p className="text-[11px] text-red-400">{error}</p>}
      </div>
    );
  }

  if (connector.id === 'http_rest') {
    const allowPrivate = connector.config.allowPrivateNetwork === true;
    return (
      <div className="pt-2 border-t border-[var(--border-subtle)]">
        <label className="flex items-start gap-2 text-[11px] text-[var(--text-secondary)] cursor-pointer">
          <input
            type="checkbox"
            checked={allowPrivate}
            onChange={(e) => save({ ...connector.config, allowPrivateNetwork: e.target.checked })}
            className="mt-0.5 accent-[var(--accent)]"
          />
          <span>
            Autoriser l’accès au réseau local et à cet ordinateur (déconseillé : un contenu piégé pourrait viser vos appareils
            internes).
          </span>
        </label>
        {error && <p className="text-[11px] text-red-400">{error}</p>}
      </div>
    );
  }

  if (connector.id === 'shell') {
    return (
      <p className="pt-2 border-t border-[var(--border-subtle)] text-[11px] text-[var(--text-muted)]">
        Chaque commande vous est montrée telle quelle et doit être approuvée avant exécution.
      </p>
    );
  }

  return null;
};

import React, { useState } from 'react';
import { FolderPlus, X } from 'lucide-react';
import type { Connector } from '../types';
import { api } from '../services/api';

import { tx } from '../i18n';
interface ConnectorConfigProps {
  connector: Connector;
  onUpdate: (c: Connector[]) => void;
}

const ENGINES: Record<string, { label: string; key: boolean; url: boolean; help: string }> = {
  duckduckgo: {
    get label() {
      return tx('DuckDuckGo – réponses instantanées (limité)', 'DuckDuckGo – instant answers (limited)');
    },
    key: false,
    url: false,
    get help() {
      return tx('Définitions encyclopédiques uniquement : ce n’est pas un moteur de recherche complet.', 'Encyclopedic definitions only: this is not a full search engine.');
    },
  },
  searxng: {
    get label() {
      return tx('SearXNG (votre instance)', 'SearXNG (your instance)');
    },
    key: false,
    url: true,
    get help() {
      return tx('Métamoteur libre, auto-hébergeable. Activez le format JSON (search.formats) dans settings.yml.', 'Free, self-hostable metasearch engine. Enable the JSON format (search.formats) in settings.yml.');
    },
  },
  brave: {
    label: 'Brave Search API',
    key: true,
    url: false,
    get help() {
      return tx('Clé gratuite ou payante sur api-dashboard.search.brave.com.', 'Free or paid key at api-dashboard.search.brave.com.');
    },
  },
  tavily: {
    label: 'Tavily',
    key: true,
    url: false,
    get help() {
      return tx('Clé sur app.tavily.com (forfait gratuit disponible).', 'Key at app.tavily.com (free plan available).');
    },
  },
};

const WebSearchConfig: React.FC<{ connector: Connector; save: (c: Record<string, unknown>) => Promise<void>; error: string }> = ({ connector, save, error }) => {
  const cfg = connector.config as Record<string, any>;
  const engine = (cfg.engine as string) || 'duckduckgo';
  const [url, setUrl] = useState(String(cfg.searxngUrl || ''));
  const [key, setKey] = useState('');
  const e = ENGINES[engine];
  const base = { engine, searxngUrl: cfg.searxngUrl || '' };
  return (
    <div className="space-y-2 pt-2 border-t border-[var(--border-subtle)] text-[11px]">
      <label className="flex items-center gap-2 text-[var(--text-secondary)]">
        {tx('Moteur', 'Engine')}
        <select value={engine} onChange={(ev) => save({ ...base, engine: ev.target.value })} className="flex-1 min-w-32 px-2 py-1 rounded-lg bg-[var(--bg-main)] border border-[var(--border-subtle)]">
          {Object.entries(ENGINES).map(([id, x]) => (
            <option key={id} value={id}>
              {x.label}
            </option>
          ))}
        </select>
      </label>
      <p className="text-[var(--text-muted)]">{e?.help}</p>
      {e?.url && (
        <div className="flex flex-wrap gap-1.5">
          <input
            value={url}
            onChange={(ev) => setUrl(ev.target.value)}
            placeholder="http://127.0.0.1:8888"
            aria-label={tx('URL de l’instance SearXNG', 'SearXNG instance URL')}
            className="flex-1 min-w-0 px-2 py-1 rounded-lg bg-[var(--bg-main)] border border-[var(--border-subtle)] font-mono-code"
          />
          <button onClick={() => save({ ...base, searxngUrl: url.trim() })} className="px-2 py-1 rounded-lg border border-[var(--border-subtle)]">
            OK
          </button>
        </div>
      )}
      {e?.key && (
        <div className="flex flex-wrap gap-1.5">
          <input
            type="password"
            autoComplete="off"
            value={key}
            onChange={(ev) => setKey(ev.target.value)}
            placeholder={cfg.hasApiKey ? tx('Clé enregistrée — saisir pour remplacer', 'Key saved — type to replace') : tx('Clé API', 'API key')}
            aria-label={tx('Clé API du moteur de recherche', 'Search engine API key')}
            className="flex-1 min-w-0 px-2 py-1 rounded-lg bg-[var(--bg-main)] border border-[var(--border-subtle)] font-mono-code"
          />
          <button
            onClick={async () => {
              await save({ ...base, apiKey: key });
              setKey('');
            }}
            disabled={!key}
            className="px-2 py-1 rounded-lg border border-[var(--border-subtle)]"
          >
            OK
          </button>
        </div>
      )}
      {error && <p className="text-[var(--danger)]">{error}</p>}
    </div>
  );
};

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
          {tx('Dossiers accessibles au modèle', 'Folders the model can access')}{' '}
          {roots.length === 0 && tx('(aucun : le connecteur ne peut rien lire)', '(none: the connector cannot read anything)')}
        </div>
        {roots.map((r) => (
          <div key={r} className="flex items-center gap-2 text-[11px] font-mono-code text-[var(--text-primary)]">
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
              className="flex-1 min-w-0 px-2 py-1 rounded-lg bg-[var(--bg-main)] border border-[var(--border-subtle)] text-[11px] font-mono-code"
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
        {error && <p className="text-[11px] text-[var(--danger)]">{error}</p>}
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
      <div className="pt-2 space-y-1.5 border-t border-[var(--border-subtle)]">
        {(
          [
            ['read', tx('Lire des adresses (GET)', 'Read addresses (GET)')],
            ['write', tx('Envoyer des données (POST, PUT, DELETE), avec votre accord', 'Send data (POST, PUT, DELETE), with your consent')],
          ] as const
        ).map(([key, label]) => (
          <label key={key} className="flex items-start gap-2 text-[11px] text-[var(--text-secondary)] cursor-pointer">
            <input
              type="checkbox"
              checked={connector.permissions[key] !== false}
              onChange={(e) => setPermission(key, e.target.checked)}
              className="mt-0.5 accent-[var(--accent)]"
            />
            <span>{label}</span>
          </label>
        ))}
        <label className="flex items-start gap-2 text-[11px] text-[var(--text-secondary)] cursor-pointer">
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
        {error && <p className="text-[11px] text-[var(--danger)]">{error}</p>}
      </div>
    );
  }

  if (connector.id === 'web_search') {
    return <WebSearchConfig connector={connector} save={save} error={error} />;
  }

  if (connector.id === 'shell') {
    return (
      <p className="pt-2 border-t border-[var(--border-subtle)] text-[11px] text-[var(--text-muted)]">
        {tx('Chaque commande vous est montrée telle quelle et doit être approuvée avant exécution.', 'Each command is shown to you as is and must be approved before it runs.')}
      </p>
    );
  }

  return null;
};

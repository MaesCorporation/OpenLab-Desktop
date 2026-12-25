// How the models search the web: which engine, what it really does, and whether it works.
import React, { useState } from 'react';
import { Loader2 } from 'lucide-react';
import type { Connector } from '../types';
import { api } from '../services/api';
import { tx } from '../i18n';
import { MoneyField } from './MoneyField';
import { fmtDate } from './proactive/RunCard';
import { btn, field } from './ui';

const ADVICE: Record<string, () => string> = {
  browser: () => tx('Recommandé : sans clé ni service en plus', 'Recommended: no key, no extra service'),
  searxng: () => tx('Pour une instance à vous', 'For an instance of your own'),
};
const KEY_HELP: Record<string, { url: string; text: () => string }> = {
  tavily: {
    url: 'https://app.tavily.com',
    text: () => tx('Créez une clé gratuite sur app.tavily.com, puis collez-la ici.', 'Create a free key at app.tavily.com, then paste it here.'),
  },
  brave: {
    url: 'https://api-dashboard.search.brave.com',
    text: () =>
      tx('Créez une clé sur api-dashboard.search.brave.com, puis collez-la ici.', 'Create a key at api-dashboard.search.brave.com, then paste it here.'),
  },
};

export const WebSearchConfig: React.FC<{ connector: Connector; onUpdate: (c: Connector[]) => void }> = ({ connector, onUpdate }) => {
  const cfg = connector.config as Record<string, any>;
  const engines = connector.engines || [];
  const engine = engines.find((e) => e.id === (cfg.engine || 'browser'));
  const [url, setUrl] = useState(String(cfg.searxngUrl || ''));
  const [key, setKey] = useState('');
  const [error, setError] = useState('');
  const [testing, setTesting] = useState(false);
  const [result, setResult] = useState<{ ok: boolean; message: string } | null>(null);
  if (!engine) return null;

  const save = async (config: Record<string, unknown>) => {
    setError('');
    setResult(null);
    try {
      onUpdate((await api.updateConnector('web_search', { config })).connectors);
      return true;
    } catch (e: any) {
      setError(e.message || String(e));
      return false;
    }
  };
  const test = async () => {
    setTesting(true);
    setError('');
    setResult(null);
    try {
      const r = await api.testConnector('web_search');
      onUpdate(r.connectors);
      setResult(r);
    } catch (e: any) {
      setError(e.message || String(e));
    } finally {
      setTesting(false);
    }
  };
  const state = connector.search;
  const health = cfg.health as { ok: boolean; results: number; latencyMs: number; at: string } | undefined;
  const price = Number(cfg.prices?.[engine.id]) || 0;
  const said = error
    ? error
    : result
      ? result.message
      : state && !state.ready
        ? state.message
        : health?.ok
          ? tx(
              `Dernière recherche réussie : ${health.results} résultat(s) en ${health.latencyMs} ms, ${fmtDate(health.at)}.`,
              `Last search worked: ${health.results} result(s) in ${health.latencyMs} ms, ${fmtDate(health.at)}.`
            )
          : tx('Pas encore testé.', 'Not tested yet.');
  const wrong = Boolean(error) || (result ? !result.ok : state?.ready === false);

  const choice = (e: (typeof engines)[number]) => (
    <label
      key={e.id}
      data-engine={e.id}
      className={`flex items-start gap-2.5 px-3 py-2 rounded-[var(--radius-control)] border cursor-pointer ${engine.id === e.id ? 'border-[var(--accent)]' : 'border-[var(--border-subtle)] hover:bg-[var(--bg-surface)]'}`}
    >
      <input type="radio" name="search-engine" value={e.id} checked={engine.id === e.id} onChange={() => save({ engine: e.id })} className="mt-1 accent-[var(--accent)]" />
      <span className="min-w-0 text-[13px] text-[var(--text-primary)]">
        {e.label}
        {ADVICE[e.id] && <span className="ml-2 text-xs text-[var(--accent)]">{ADVICE[e.id]()}</span>}
        <span className="block text-xs text-[var(--text-secondary)]">
          {e.about} {e.needsKey ? tx('Clé requise.', 'Key required.') : tx('Sans clé.', 'No key.')} {e.privacy}
        </span>
      </span>
    </label>
  );
  return (
    <div className="space-y-4" data-testid="web-search-config">
      <fieldset className="space-y-1.5">
        <legend className="text-[13px] font-medium text-[var(--text-primary)] mb-1.5">{tx('Comment chercher', 'How to search')}</legend>
        {engines.filter((e) => e.needsBrowser).map(choice)}
        <details open={!engine.needsBrowser} data-testid="other-engines">
          <summary className="py-1 cursor-pointer text-xs text-[var(--text-secondary)]">
            {tx('Autres moteurs, avec une clé ou un serveur à vous', 'Other engines, with a key or a server of yours')}
          </summary>
          <div className="pt-1.5 space-y-1.5">{engines.filter((e) => !e.needsBrowser).map(choice)}</div>
        </details>
      </fieldset>

      {engine.needsBrowser &&
        (connector.browserAvailable ? (
          <div className="space-y-1.5">
            <label htmlFor="browser-engine" className="block text-[13px] font-medium text-[var(--text-primary)]">
              {tx('Moteur de recherche', 'Search engine')}
            </label>
            <div className="flex flex-wrap gap-2">
              <select
                id="browser-engine"
                data-testid="browser-engine"
                value={String(cfg.browserEngine || 'duckduckgo')}
                onChange={(e) => save({ browserEngine: e.target.value })}
                className={`${field} !w-auto min-w-52`}
              >
                {(connector.browserEngines || []).map((b) => (
                  <option key={b.id} value={b.id}>
                    {b.label}
                  </option>
                ))}
              </select>
              <button
                type="button"
                data-testid="show-browser"
                onClick={() => api.showBrowser().catch((e) => setError(e.message || String(e)))}
                className={btn.secondary}
              >
                {tx('Voir le navigateur', 'Show the browser')}
              </button>
            </div>
            <p className="text-xs text-[var(--text-secondary)]" data-testid="engine-everywhere">
              {tx(
                'Le même partout : discussions, agents, études et barre d’adresse du navigateur. OpenLab n’en change jamais tout seul.',
                'The same everywhere: chats, agents, studies and the address bar of the browser. OpenLab never changes it by itself.'
              )}
            </p>
            <p className="text-xs text-[var(--text-secondary)]">
              {tx(
                'Un site qui demande une vérification (« je ne suis pas un robot ») arrête la recherche : OpenLab ne la contourne jamais. Vous pouvez la faire vous-même dans le navigateur, ou changer de moteur.',
                'A site that asks for a check (“I am not a robot”) stops the search: OpenLab never gets around it. You can do it yourself in the browser, or change engine.'
              )}
            </p>
          </div>
        ) : (
          <p className="text-xs text-[var(--warning)]">
            {tx(
              'Le navigateur d’OpenLab n’existe que dans l’application de bureau. Sur un serveur, choisissez un autre moteur.',
              'OpenLab’s browser only exists in the desktop app. On a server, choose another engine.'
            )}
          </p>
        ))}

      {engine.needsUrl && (
        <form
          onSubmit={(e) => {
            e.preventDefault();
            save({ searxngUrl: url });
          }}
          className="space-y-1.5"
        >
          <label htmlFor="searxng-url" className="block text-[13px] font-medium text-[var(--text-primary)]">
            {tx('Adresse de votre instance', 'Address of your instance')}
          </label>
          <div className="flex flex-wrap gap-2">
            <input
              id="searxng-url"
              value={url}
              onChange={(e) => setUrl(e.target.value)}
              placeholder="http://127.0.0.1:8888"
              className={`${field} flex-1 !w-auto min-w-52 font-mono-code`}
            />
            <button type="submit" disabled={url.trim() === (cfg.searxngUrl || '')} className={btn.secondary}>
              {tx('Enregistrer', 'Save')}
            </button>
          </div>
          {cfg.searxngTrust === 'unconfirmed' && (
            <div className="flex flex-wrap items-center gap-2 text-xs text-[var(--text-secondary)]">
              <span className="flex-1 min-w-52">
                {tx(
                  'Cette adresse est sur votre réseau, pas sur cet ordinateur. En mode local uniquement, elle n’est utilisée que si vous confirmez que c’est votre instance.',
                  'This address is on your network, not on this computer. In local-only mode, it is only used if you confirm that it is your instance.'
                )}
              </span>
              <button type="button" data-testid="confirm-instance" onClick={() => save({ confirmInstance: true })} className={btn.secondary}>
                {tx('C’est mon instance', 'It is my instance')}
              </button>
            </div>
          )}
          {cfg.searxngTrust === 'confirmed' && (
            <p className="text-xs text-[var(--text-secondary)]">
              {tx(
                'Confirmée comme votre instance. Si vous changez l’adresse, il faudra la confirmer de nouveau.',
                'Confirmed as your instance. If you change the address, you will have to confirm it again.'
              )}
            </p>
          )}
        </form>
      )}

      {engine.needsKey && (
        <form
          onSubmit={async (e) => {
            e.preventDefault();
            if (await save({ apiKey: key })) setKey('');
          }}
          className="space-y-1.5"
        >
          <label htmlFor="search-key" className="block text-[13px] font-medium text-[var(--text-primary)]">
            {tx(`Clé ${engine.label}`, `${engine.label} key`)}
          </label>
          <div className="flex flex-wrap gap-2">
            <input
              id="search-key"
              type="password"
              autoComplete="off"
              value={key}
              onChange={(e) => setKey(e.target.value)}
              placeholder={
                cfg.hasApiKey
                  ? tx('Clé enregistrée. Saisissez-en une autre pour la remplacer.', 'Key saved. Type another one to replace it.')
                  : tx('Clé API', 'API key')
              }
              className={`${field} flex-1 !w-auto min-w-52 font-mono-code`}
            />
            <button type="submit" disabled={!key.trim()} className={btn.secondary}>
              {tx('Enregistrer', 'Save')}
            </button>
            {cfg.hasApiKey && (
              <button type="button" onClick={() => save({ apiKey: '' })} className={btn.ghost}>
                {tx('Effacer', 'Erase')}
              </button>
            )}
          </div>
          <p className="text-xs text-[var(--text-secondary)]">
            <a href={KEY_HELP[engine.id]?.url} target="_blank" rel="noreferrer" className="underline">
              {KEY_HELP[engine.id]?.text()}
            </a>{' '}
            {tx('Elle est chiffrée sur cet ordinateur.', 'It is encrypted on this computer.')}
          </p>
        </form>
      )}

      {engine.needsKey && (
        <div>
          <label htmlFor="search-price" className="block text-[13px] font-medium text-[var(--text-primary)] mb-1.5">
            {tx('Prix d’une recherche', 'Price of a search')}
          </label>
          <MoneyField
            key={engine.id}
            id="search-price"
            testId="search-price"
            digits={4}
            onlyOnBlur
            usd={price}
            onChange={(usd) => Math.abs(usd - price) > 1e-6 && save({ prices: { [engine.id]: usd } })}
          />
          <p className="mt-1.5 text-xs text-[var(--text-secondary)]">
            {tx(
              'Facultatif, selon votre forfait. S’il est renseigné, chaque recherche compte dans les budgets. Sinon, Activité ne montre que leur nombre.',
              'Optional, depending on your plan. When set, each search counts in the budgets. Otherwise, Activity only shows how many there were.'
            )}
          </p>
        </div>
      )}

      <div className="flex flex-wrap items-center gap-3">
        <button type="button" onClick={test} disabled={testing} data-testid="test-search" className={btn.secondary}>
          {testing && <Loader2 className="w-3.5 h-3.5 animate-spin" aria-hidden="true" />}
          {testing ? tx('Recherche de contrôle…', 'Test search…') : tx('Tester', 'Test')}
        </button>
        <p role="status" data-testid="search-state" className={`flex-1 min-w-52 text-xs ${wrong ? 'text-[var(--danger)]' : 'text-[var(--text-secondary)]'}`}>
          {said}
        </p>
      </div>
      <p className="text-xs text-[var(--text-secondary)]">
        {tx(
          'Seule la requête écrite par le modèle est envoyée. OpenLab n’y ajoute ni votre mémoire ni vos documents. Chaque recherche est notée dans Activité › Historique, sur cet ordinateur.',
          'Only the query written by the model is sent. OpenLab adds neither your memory nor your documents to it. Each search is written down in Activity › History, on this computer.'
        )}
      </p>
    </div>
  );
};

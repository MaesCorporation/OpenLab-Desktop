// Under an answer: where it comes from, or why the web gave nothing. The list is made by the backend from
// what the tools returned, never by the model.
import React, { useState } from 'react';
import { ChevronRight } from 'lucide-react';
import type { Connector, Message } from '../types';
import { api, getCredentials } from '../services/api';
import { appStore, useAppStore } from '../store/appStore';
import { tx } from '../i18n';
import { btn } from './ui';

const NAMES: Record<string, string> = { tavily: 'Tavily', brave: 'Brave', searxng: 'SearXNG', duckduckgo: 'DuckDuckGo' };

/** The message that carries the advice about the search: one for each conversation, never one for each call. */
export const adviceFor = (messages: Message[]) =>
  messages.find((m) => {
    const s = m.meta?.search;
    return s?.status === 'blocked' || (s?.status === 'empty' && s.engine === 'duckduckgo');
  })?.id;

const BOX = 'mt-2 px-3 py-2 rounded-[var(--radius-control)] border border-[var(--border-subtle)] flex flex-wrap items-center gap-3 text-[13px] text-[var(--text-primary)]';

/** Local-only mode, with a SearXNG address on the network that the user never confirmed: asked here, once. */
const ConfirmInstance: React.FC<{ address: string; confirmed: boolean }> = ({ address, confirmed }) => {
  const [error, setError] = useState('');
  const set = useAppStore((x) => x.setConnectors);
  return (
    <div data-testid="search-confirm" className={BOX}>
      <span className="flex-1 min-w-52">
        {confirmed
          ? tx('C’est noté. Posez de nouveau votre question pour lancer la recherche.', 'Noted. Ask your question again to start the search.')
          : tx('Réponse sans recherche web. En mode local uniquement, OpenLab n’utilise que votre propre SearXNG. Cette adresse est-elle la vôtre ?', 'Answered without a web search. In local-only mode, OpenLab only uses your own SearXNG. Is this address yours?')}
        {!confirmed && <code className="block font-mono-code text-xs break-all">{address}</code>}
        {error && (
          <span role="alert" className="block text-xs text-[var(--danger)]">
            {error}
          </span>
        )}
      </span>
      {!confirmed && (
        <>
          <button type="button" onClick={() => appStore.get().openPlugins('connectors')} className={btn.ghost}>
            {tx('La changer', 'Change it')}
          </button>
          <button
            type="button"
            data-testid="confirm-instance"
            onClick={async () => {
              try {
                set((await api.updateConnector('web_search', { config: { confirmInstance: true } })).connectors);
              } catch (e: any) {
                setError(e.message || String(e));
              }
            }}
            className={btn.secondary}
          >
            {tx('C’est mon instance', 'It is my instance')}
          </button>
        </>
      )}
    </div>
  );
};

/** Extracts of the project given to the model for this answer. Those it names come first. */
const DocumentSources: React.FC<{ message: Message }> = ({ message }) => {
  const list = message.meta?.documents || [];
  const named = (title: string) => message.content.toLowerCase().includes(title.toLowerCase().replace(/\.\w{1,5}$/, ''));
  const files = [...new Map(list.map((d) => [d.id || d.title, { ...d, extracts: list.filter((x) => (x.id || x.title) === (d.id || d.title)) }])).values()].sort((a, b) => Number(named(b.title)) - Number(named(a.title)));
  return (
    <details className="mt-2 text-xs group/doc" data-testid="document-sources">
      <summary className="flex items-center gap-1 py-1 cursor-pointer list-none [&::-webkit-details-marker]:hidden text-[var(--text-secondary)] hover:text-[var(--text-primary)]">
        <ChevronRight className="w-3.5 h-3.5 shrink-0 group-open/doc:rotate-90" aria-hidden="true" />
        <span className="shrink-0">{tx(`${files.length} document${files.length > 1 ? 's' : ''} du projet`, `${files.length} project document${files.length > 1 ? 's' : ''}`)}</span>
        <span className="truncate">· {files.map((f) => f.title).join(', ')}</span>
      </summary>
      <div className="mt-1 ml-[18px] space-y-2">
        <p className="text-[var(--text-secondary)]">{tx('Extraits donnés au modèle pour cette réponse.', 'Extracts given to the model for this answer.')}</p>
        {files.map((f) => (
          <div key={f.id || f.title} data-testid="document-source">
            <p className="text-[var(--text-primary)] font-medium break-words">
              {f.title}
              {named(f.title) && <span className="ml-2 font-normal text-[var(--text-secondary)]">{tx('cité dans la réponse', 'named in the answer')}</span>}
            </p>
            {f.extracts.map((x, i) => (
              <blockquote key={i} className="mt-1 pl-3 border-l border-[var(--border-strong)] text-[var(--text-secondary)] whitespace-pre-wrap break-words max-h-40 overflow-y-auto" tabIndex={0}>
                {x.excerpt}
              </blockquote>
            ))}
          </div>
        ))}
      </div>
    </details>
  );
};

export const MessageSources: React.FC<{ message: Message; advice: boolean }> = ({ message, advice }) => (
  <>
    {Boolean(message.meta?.documents?.length) && <DocumentSources message={message} />}
    <WebSources message={message} advice={advice} />
    <BrowserActs message={message} />
  </>
);

/** What the browser really did: said by OpenLab from the tools, whatever the answer above claims. */
const BrowserActs: React.FC<{ message: Message }> = ({ message }) => {
  const b = message.meta?.browser;
  if (!b) return null;
  const rows: [string, string[]][] = [
    [tx('Fait avec votre accord', 'Done with your consent'), b.agreed],
    [tx('Fait seul, comme vous l’avez permis', 'Done alone, as you allowed'), b.alone || []],
    [tx('Refusé par vous, donc pas fait', 'Refused by you, so not done'), b.refused],
    [tx('Refusé par vos réglages, donc pas fait', 'Refused by your settings, so not done'), b.ruled || []],
    [tx('Jamais fait par un agent', 'Never done by an agent'), b.never],
    [tx('Site interdit', 'Forbidden site'), b.blocked],
  ];
  if (!rows.some(([, list]) => list.length)) return null;
  return (
    <div data-testid="browser-acts" className="mt-2 px-3 py-2 rounded-[var(--radius-panel)] border border-[var(--border-subtle)] text-xs text-[var(--text-secondary)] space-y-1">
      <p className="font-medium text-[var(--text-primary)]">{tx('Dans le navigateur, selon OpenLab', 'In the browser, according to OpenLab')}</p>
      {rows
        .filter(([, list]) => list.length)
        .map(([label, list]) => (
          <p key={label}>
            <span className="text-[var(--text-primary)]">{label} :</span> {list.join(' · ')}
          </p>
        ))}
    </div>
  );
};

const WebSources: React.FC<{ message: Message; advice: boolean }> = ({ message, advice }) => {
  const s = message.meta?.search;
  const open = useAppStore((x) => x.openPlugins);
  const config = useAppStore((x) => x.connectors.find((c: Connector) => c.id === 'web_search')?.config);
  const engine = config?.engine;
  const [asked] = useState(() => config?.searxngTrust === 'unconfirmed');
  if (!s) return null;
  const box = (testId: string, text: string) => (
    <div data-testid={testId} className={BOX}>
      <span className="flex-1 min-w-52">{text}</span>
      {getCredentials().kind === 'app' && (
        <button type="button" data-testid="open-search-connector" onClick={() => open('connectors')} className={btn.secondary}>
          {tx('Ouvrir le connecteur', 'Open the connector')}
        </button>
      )}
    </div>
  );
  if (s.status === 'ok') {
    const n = s.sources.length;
    return (
      <details className="mt-2 text-xs group/src" data-testid="sources">
        <summary className="flex items-center gap-1 py-0.5 cursor-pointer list-none [&::-webkit-details-marker]:hidden text-[var(--text-secondary)] hover:text-[var(--text-primary)]">
          <ChevronRight className="w-3.5 h-3.5 shrink-0 group-open/src:rotate-90" aria-hidden="true" />
          <span className="shrink-0">{`${n} source${n > 1 ? 's' : ''}`}</span>
          <span className="truncate">· {[...new Set(s.sources.map((x) => x.domain))].join(', ')}</span>
        </summary>
        <ol className="mt-1 ml-[18px]">
          {s.sources.map((x) => (
            <li key={x.url} className="flex items-center gap-2">
              <a href={x.url} target="_blank" rel="noreferrer noopener" className="min-w-0 truncate py-1 text-[var(--text-primary)] hover:underline">
                {x.title}
              </a>
              <span className="shrink-0 text-[var(--text-secondary)]">{x.domain}</span>
            </li>
          ))}
        </ol>
      </details>
    );
  }
  const trust = config?.searxngTrust;
  if (s.status === 'blocked' && advice && engine === 'searxng' && getCredentials().kind === 'app' && (trust === 'unconfirmed' || (asked && trust === 'confirmed')))
    return <ConfirmInstance address={String(config?.searxngUrl || '')} confirmed={trust === 'confirmed'} />;
  if (s.status === 'blocked') return advice ? box('search-blocked', tx(`Réponse sans recherche web. ${s.message}`, `Answered without a web search. ${s.message}`)) : null;
  // The advice only makes sense while the limited engine is still the one in use.
  if (s.status === 'empty' && advice && engine === 'duckduckgo')
    return box('search-advice', tx('Recherche sans résultat avec DuckDuckGo. Branchez Tavily ou SearXNG pour une vraie recherche.', 'No result with DuckDuckGo. Connect Tavily or SearXNG for a real search.'));
  return (
    <p data-testid="search-nothing" className="mt-2 text-xs text-[var(--text-secondary)]">
      {s.status === 'empty'
        ? tx(`Recherche web sans résultat (${NAMES[s.engine] || s.engine}).`, `Web search without a result (${NAMES[s.engine] || s.engine}).`)
        : tx(`La recherche web n’a pas marché. ${s.message}`, `The web search did not work. ${s.message}`)}
    </p>
  );
};

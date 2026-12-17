// Under an answer: where it comes from, or why the web gave nothing. The list is made by the backend from
// what the tools returned, never by the model.
import React from 'react';
import { ChevronRight } from 'lucide-react';
import type { Message } from '../types';
import { getCredentials } from '../services/api';
import { useAppStore } from '../store/appStore';
import { tx } from '../i18n';
import { btn } from './ui';

const NAMES: Record<string, string> = { tavily: 'Tavily', brave: 'Brave', searxng: 'SearXNG', duckduckgo: 'DuckDuckGo' };

/** The message that carries the advice about the search: one for each conversation, never one for each call. */
export const adviceFor = (messages: Message[]) =>
  messages.find((m) => {
    const s = m.meta?.search;
    return s?.status === 'blocked' || (s?.status === 'empty' && s.engine === 'duckduckgo');
  })?.id;

export const MessageSources: React.FC<{ message: Message; advice: boolean }> = ({ message, advice }) => {
  const s = message.meta?.search;
  const open = useAppStore((x) => x.openPlugins);
  const engine = useAppStore((x) => x.connectors.find((c) => c.id === 'web_search')?.config.engine);
  if (!s) return null;
  const box = (testId: string, text: string) => (
    <div data-testid={testId} className="mt-2 px-3 py-2 rounded-[var(--radius-control)] border border-[var(--border-subtle)] flex flex-wrap items-center gap-3 text-[13px] text-[var(--text-primary)]">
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

// Looking for words in a document on screen. The page is not touched: the browser colours the places found.
import React, { useEffect, useRef, useState } from 'react';
import { ChevronDown, ChevronUp, Search } from 'lucide-react';
import { tx } from '../../i18n';
import { btn, field } from '../ui';

/** One character for one: accents and capitals do not count, the places stay right. */
const plain = (s: string) => s.replace(/[^\x20-\x7e]/g, (c) => c.normalize('NFD')[0]).toLowerCase();
const BLOCK = 'p,li,td,th,h1,h2,h3,h4,h5,h6,pre,div,section,body';

/** Every place where the words are, even when a part of them is in bold. */
function placesOf(root: HTMLElement, words: string): Range[] {
  const nodes: { node: Text; at: number }[] = [];
  let all = '';
  let block: Element | null = null;
  const walk = root.ownerDocument.createTreeWalker(root, 4 /* the texts */);
  for (let n = walk.nextNode() as Text | null; n; n = walk.nextNode() as Text | null) {
    if (n.parentElement?.closest('style,script')) continue;
    const own = n.parentElement!.closest(BLOCK);
    if (own !== block) all += '\n';
    block = own;
    nodes.push({ node: n, at: all.length });
    all += plain(n.data);
  }
  const out: Range[] = [];
  const q = plain(words);
  const where = (i: number) => {
    let [low, high] = [0, nodes.length - 1];
    while (low < high) {
      const mid = (low + high + 1) >> 1;
      if (nodes[mid].at <= i) low = mid;
      else high = mid - 1;
    }
    return nodes[low];
  };
  for (let i = all.indexOf(q); i >= 0 && out.length < 1000; i = all.indexOf(q, i + q.length)) {
    const [a, z] = [where(i), where(i + q.length - 1)];
    const range = root.ownerDocument.createRange();
    range.setStart(a.node, i - a.at);
    range.setEnd(z.node, i + q.length - z.at);
    out.push(range);
  }
  return out;
}

/** `root`: where to look, in the window or in a closed frame of it. `turn`: changes when what is shown changes. */
export const Find: React.FC<{ root: () => HTMLElement | null | undefined; turn?: unknown }> = ({ root, turn }) => {
  const [query, setQuery] = useState('');
  const [count, setCount] = useState(0);
  const [at, setAt] = useState(0);
  const found = useRef<Range[]>([]);
  const look = useRef(root);
  look.current = root;
  useEffect(() => {
    const el = look.current();
    found.current = el && query.trim() ? placesOf(el, query.trim()) : [];
    setCount(found.current.length);
    setAt(0);
  }, [query, turn]);
  useEffect(() => {
    const win = look.current()?.ownerDocument.defaultView as (Window & typeof globalThis) | null | undefined;
    if (!win?.CSS?.highlights) return;
    win.CSS.highlights.set('found', new win.Highlight(...found.current));
    const here = found.current[at];
    win.CSS.highlights.set('found-here', new win.Highlight(...(here ? [here] : [])));
    here?.startContainer.parentElement?.scrollIntoView({ block: 'center' });
    return () => {
      win.CSS.highlights.delete('found');
      win.CSS.highlights.delete('found-here');
    };
  }, [at, count, query, turn]);
  const go = (step: number) => count && setAt((at + step + count) % count);
  return (
    <span className="flex items-center gap-1" data-testid="doc-search">
      <span className="relative">
        <Search className="w-3.5 h-3.5 absolute left-2 top-1/2 -translate-y-1/2 text-[var(--text-muted)]" aria-hidden="true" />
        <input
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          onKeyDown={(e) => {
            e.stopPropagation();
            if (e.key === 'Enter') go(e.shiftKey ? -1 : 1);
          }}
          placeholder={tx('Chercher…', 'Search…')}
          aria-label={tx('Chercher dans le document', 'Search the document')}
          className={`${field} !w-44 !py-1 !text-xs !pl-7`}
        />
      </span>
      {query.trim() && (
        <>
          <span role="status" className="text-xs text-[var(--text-secondary)]" data-testid="doc-hits">
            {count ? `${at + 1} / ${count}` : tx('Rien', 'None')}
          </span>
          <button onClick={() => go(-1)} disabled={!count} aria-label={tx('Précédent', 'Previous')} className={`${btn.ghost} !min-h-7 !px-1.5`}>
            <ChevronUp className="w-3.5 h-3.5" aria-hidden="true" />
          </button>
          <button onClick={() => go(1)} disabled={!count} aria-label={tx('Suivant', 'Next')} className={`${btn.ghost} !min-h-7 !px-1.5`}>
            <ChevronDown className="w-3.5 h-3.5" aria-hidden="true" />
          </button>
        </>
      )}
    </span>
  );
};

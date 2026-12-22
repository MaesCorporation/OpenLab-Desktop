// A text, a page or a program: read with its colours and its line numbers, seen as a page, or changed.
import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Search } from 'lucide-react';
import { tx } from '../../i18n';
import { extOf, familyOf } from '../../lib/sandbox';
import { MessageMarkdown } from '../MessageMarkdown';
import { btn, field } from '../ui';
import { Find } from './Find';

const LANGUAGE: Record<string, string> = { mjs: 'js', cjs: 'js', jsx: 'js', tsx: 'ts', htm: 'xml', html: 'xml', svg: 'xml', vue: 'xml', ps1: 'shell', bat: 'shell', cmd: 'shell', toml: 'ini', cfg: 'ini', conf: 'ini', env: 'ini', jsonl: 'json', ipynb: 'json' }; // prettier-ignore

/** Nothing of the outside, nothing that runs: a page as a picture of itself. */
const closed = (html: string) =>
  `<!doctype html><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="default-src 'none'; img-src data:; style-src 'unsafe-inline'; font-src data:">${html}`;

/** A document on its page: a closed frame, without scripts, whose links lead nowhere. */
export const Paper: React.FC<{ html: string; raw?: boolean }> = ({ html, raw }) => {
  const css = getComputedStyle(document.documentElement);
  const c = (n: string) => css.getPropertyValue(n);
  const frame = useRef<HTMLIFrameElement>(null);
  const [turn, setTurn] = useState(0);
  const paper = (
    <iframe
      ref={frame}
      onLoad={() => setTurn((n) => n + 1)}
      // A document made here from a Word file: OpenLab looks for words in it. Scripts never run, in one or the other.
      sandbox={raw ? '' : 'allow-same-origin'}
      title={tx('Aperçu du document', 'Preview of the document')}
      data-testid={raw ? 'preview-page' : 'preview-html'}
      className={`w-full rounded-xl border-0 ${raw ? 'h-full max-w-4xl bg-white' : 'min-h-0 flex-1 bg-[var(--bg-elevated)]'}`}
      srcDoc={closed(
        raw
          ? html
          : `<style>body{margin:0 auto;padding:32px;max-width:46rem;font:15px/1.6 system-ui,sans-serif;color:${c('--text-primary')};background:${c('--bg-elevated')}}img{max-width:100%}table{border-collapse:collapse}td,th{border:1px solid ${c('--border-subtle')};padding:4px 8px}a{color:inherit}::highlight(found){background:color-mix(in srgb,${c('--warning')} 35%,transparent)}::highlight(found-here){background:color-mix(in srgb,${c('--warning')} 75%,transparent)}</style>${html}`
      )}
    />
  );
  if (raw) return paper;
  return (
    <div className="flex h-full w-full max-w-4xl flex-col rounded-xl bg-[var(--bg-elevated)]">
      <div className="px-3 pt-3">
        <Find root={() => frame.current?.contentDocument?.body} turn={turn} />
      </div>
      {paper}
    </div>
  );
};

/** A Markdown document. Its links may lead anywhere: the address is read before it is opened. */
export const Written = React.forwardRef<HTMLDivElement, { text: string }>(({ text }, ref) => {
  const [link, setLink] = useState('');
  return (
    <div
      ref={ref}
      className="prose-chat prose-doc mx-auto max-w-3xl"
      onClickCapture={(e) => {
        const a = (e.target as HTMLElement).closest('a');
        if (!a || a.closest('[data-asked]')) return;
        e.preventDefault();
        e.stopPropagation();
        if (/^https?:/i.test(a.href) && !a.href.startsWith(window.location.origin)) setLink(a.href);
      }}
    >
      {link && (
        <p
          role="status"
          data-asked
          data-testid="link-asked"
          className="sticky top-0 z-10 m-0 mb-2 flex flex-wrap items-center gap-2 rounded-lg p-2 text-xs bg-[var(--bg-surface)] text-[var(--text-primary)] border border-[var(--border-subtle)]"
        >
          <span className="min-w-0 break-all">{tx(`Ce lien mène à : ${link}`, `This link leads to: ${link}`)}</span>
          <a href={link} target="_blank" rel="noreferrer noopener" onClick={() => setLink('')} className={`${btn.secondary} !min-h-7 !py-1 text-xs`}>
            {tx('Ouvrir', 'Open')}
          </a>
          <button onClick={() => setLink('')} className={`${btn.ghost} !min-h-7 !py-1 text-xs`}>
            {tx('Non', 'No')}
          </button>
        </p>
      )}
      <MessageMarkdown content={text} />
    </div>
  );
});

/** A program with its colours. Only words and colours are taken from the colouring: nothing of it is a page. */
const Code: React.FC<{ text: string; ext: string; query: string }> = ({ text, ext, query }) => {
  const [shown, setShown] = useState<React.ReactNode>(text);
  useEffect(() => {
    let gone = false;
    setShown(text);
    import('highlight.js/lib/common')
      .then(({ default: hljs }) => {
        const language = LANGUAGE[ext] || ext;
        if (gone || text.length > 200_000 || !hljs.getLanguage(language)) return;
        const tree = new DOMParser().parseFromString(hljs.highlight(text, { language, ignoreIllegals: true }).value, 'text/html').body;
        const read = (n: Node, i: number): React.ReactNode =>
          n instanceof HTMLElement ? (
            <span key={i} className={n.className}>
              {[...n.childNodes].map(read)}
            </span>
          ) : (
            n.textContent
          );
        setShown([...tree.childNodes].map(read));
      })
      .catch(() => {}); // without colours, it can still be read
    return () => {
      gone = true;
    };
  }, [text, ext]);
  const lines = useMemo(() => text.split('\n'), [text]);
  const hits = useMemo(() => {
    const q = query.trim().toLowerCase();
    return q ? lines.flatMap((l, i) => (l.toLowerCase().includes(q) ? [i] : [])) : [];
  }, [lines, query]);
  const first = useRef<HTMLSpanElement>(null);
  useEffect(() => first.current?.scrollIntoView({ block: 'center' }), [hits]);
  return (
    <div className="flex text-[13px] leading-[1.6] font-mono-code">
      <pre className="m-0 pr-3 mr-3 text-right select-none text-[var(--text-muted)] border-r border-[var(--border-subtle)]" aria-hidden="true">
        {lines.map((_, i) => (
          <span
            key={i}
            ref={i === hits[0] ? first : undefined}
            className={`block ${hits.includes(i) ? 'text-[var(--text-primary)] bg-[var(--warning)]/40' : ''}`}
          >
            {i + 1}
          </span>
        ))}
      </pre>
      <pre className="code-preview m-0 flex-1 min-w-0 overflow-x-auto leading-[1.6] whitespace-pre" data-testid="preview-code">
        <code className="hljs">{shown}</code>
      </pre>
    </div>
  );
};

export const TextView: React.FC<{ text: string; name: string; cut?: boolean; className: string; onText?: (text: string) => void }> = ({
  text,
  name,
  cut,
  className,
  onText,
}) => {
  const ext = extOf(name);
  const page = /^(html?|svg)$/.test(ext);
  const markdown = /^(md|markdown)$/.test(ext);
  const [mode, setMode] = useState<'source' | 'page'>(markdown || page ? 'page' : 'source');
  const written = useRef<HTMLDivElement>(null);
  const [query, setQuery] = useState('');
  const coloured = ['code', 'web', 'data', 'base'].includes(familyOf(name)) || ext === 'svg';
  const count = query.trim() ? text.toLowerCase().split(query.trim().toLowerCase()).length - 1 : 0;
  const tab = (id: typeof mode, label: string) => (
    <button key={id} onClick={() => setMode(id)} aria-pressed={mode === id} className={`${mode === id ? btn.secondary : btn.ghost} !min-h-7 !py-0.5 !text-xs`}>
      {label}
    </button>
  );
  return (
    <div className={`${className} flex flex-col gap-2 !overflow-hidden`} data-testid="preview-text">
      <div className="flex flex-wrap items-center gap-1.5">
        {(page || markdown) && !onText && [tab('page', tx('Page', 'Page')), tab('source', 'Source')]}
        {markdown && !onText && mode === 'page' && <Find root={() => written.current} turn={text} />}
        {page && (onText || mode === 'page') && (
          <span className="text-xs text-[var(--text-secondary)]">{tx('Aperçu sans scripts ni réseau.', 'Preview without scripts or network.')}</span>
        )}
        {!onText && (mode === 'source' || !(page || markdown)) && (
          <>
            <span className="relative">
              <Search className="w-3.5 h-3.5 absolute left-2 top-1/2 -translate-y-1/2 text-[var(--text-muted)]" aria-hidden="true" />
              <input
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                onKeyDown={(e) => e.stopPropagation()}
                placeholder={tx('Chercher…', 'Search…')}
                aria-label={tx('Chercher dans le texte', 'Search the text')}
                className={`${field} !w-44 !py-1 !text-xs !pl-7`}
              />
            </span>
            {query.trim() && <span className="text-xs text-[var(--text-secondary)]">{tx(`${count} fois`, `${count} times`)}</span>}
          </>
        )}
      </div>
      {onText ? (
        <div className={`min-h-0 flex-1 grid gap-3 ${markdown || page ? 'lg:grid-cols-2' : ''}`}>
          <textarea
            value={text}
            onChange={(e) => onText(e.target.value)}
            onKeyDown={(e) => {
              e.stopPropagation();
              if (e.key !== 'Tab' || !coloured) return;
              e.preventDefault();
              document.execCommand('insertText', false, ext === 'py' ? '    ' : '  ');
            }}
            spellCheck={!coloured}
            aria-label={tx('Contenu du fichier', 'Content of the file')}
            data-testid="text-input"
            className={`${field} h-full resize-none !text-[13px] leading-relaxed font-mono-code`}
          />
          {markdown && (
            <div className="min-h-0 overflow-auto" tabIndex={0}>
              <Written text={text} />
            </div>
          )}
          {page && <Paper raw html={text} />}
        </div>
      ) : mode === 'page' && markdown ? (
        <div className="min-h-0 flex-1 overflow-auto" tabIndex={0}>
          <Written ref={written} text={text} />
        </div>
      ) : mode === 'page' && page ? (
        <div className="min-h-0 flex-1 flex justify-center">
          <Paper raw html={text} />
        </div>
      ) : (
        <div className="min-h-0 flex-1 overflow-auto" tabIndex={0}>
          {text ? (
            <Code text={text} ext={coloured ? ext : ''} query={query} />
          ) : (
            <p className="text-[13px]">{tx('Ce fichier est vide.', 'This file is empty.')}</p>
          )}
        </div>
      )}
      {cut && <p className="text-xs text-[var(--text-secondary)]">{tx('La suite est dans le fichier.', 'The rest is in the file.')}</p>}
    </div>
  );
};

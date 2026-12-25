import React, { useState } from 'react';
import ReactMarkdown, { type Components, type Options } from 'react-markdown';
import remarkGfm from 'remark-gfm';
import { Code2, Copy, Check, Download, Eye, Maximize2, ChevronDown, ChevronRight, Loader2, Layers, Workflow, Image as ImageIcon, FileCode2 } from 'lucide-react';
import type { Artifact } from '../types';
import { ArtifactFrame } from './ArtifactFrame';

import { tx } from '../i18n';
const ARTIFACT_LANGS: Record<string, Artifact['type']> = { html: 'html', tsx: 'react', jsx: 'react', react: 'react', svg: 'svg', mermaid: 'mermaid' };
const TYPE_ICON: Record<Artifact['type'], React.ReactNode> = {
  react: <FileCode2 className="w-4 h-4" aria-hidden="true" />,
  html: <Layers className="w-4 h-4" aria-hidden="true" />,
  svg: <ImageIcon className="w-4 h-4" aria-hidden="true" />,
  mermaid: <Workflow className="w-4 h-4" aria-hidden="true" />,
};
const TYPE_LABEL: Record<Artifact['type'], string> = { react: 'React', html: 'HTML', svg: 'SVG', get mermaid() {
    return tx('Diagramme', 'Diagram');
  },
};

function download(name: string, ext: string, body: string) {
  const url = URL.createObjectURL(new Blob([body], { type: 'text/plain;charset=utf-8' }));
  const a = document.createElement('a');
  a.href = url;
  a.download = `${name.replace(/[^a-z0-9_-]/gi, '_')}.${ext}`;
  a.click();
  URL.revokeObjectURL(url);
}

const btn =
  'flex items-center gap-1 px-2 py-1 rounded-md text-[11px] text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-surface-hover)] focus-visible:outline-2 focus-visible:outline-[var(--accent)]';

const CopyButton: React.FC<{ text: string }> = ({ text }) => {
  const [ok, setOk] = useState(false);
  return (
    <button
      className={btn}
      onClick={() => {
        navigator.clipboard.writeText(text);
        setOk(true);
        setTimeout(() => setOk(false), 1500);
      }}
      aria-label={tx('Copier le code', 'Copy the code')}
    >
      {ok ? <Check className="w-3.5 h-3.5 text-[var(--success)]" /> : <Copy className="w-3.5 h-3.5" />}
      {ok ? tx('Copié', 'Copied') : tx('Copier', 'Copy')}
    </button>
  );
};

/** Plain code block: language header, copy, folded when long. */
const CodeBlock: React.FC<{ lang: string; code: string }> = ({ lang, code }) => {
  const lines = code.split('\n').length;
  const long = lines > 24;
  const [open, setOpen] = useState(!long);
  return (
    <div className="my-3 rounded-[var(--radius-control)] border border-[var(--border-subtle)] bg-[var(--bg-sidebar)] overflow-hidden not-prose">
      <div className="flex items-center justify-between px-3 py-1 border-b border-[var(--border-subtle)] text-[11px] text-[var(--text-muted)]">
        <span className="font-mono-code">{lang || tx('texte', 'text')}</span>
        <div className="flex items-center gap-1">
          {long && (
            <button className={btn} onClick={() => setOpen(!open)} aria-expanded={open}>
              {open ? <ChevronDown className="w-3.5 h-3.5" /> : <ChevronRight className="w-3.5 h-3.5" />}
              {open ? tx('Replier', 'Fold') : tx(`Afficher ${lines} lignes`, `Show ${lines} lines`)}
            </button>
          )}
          <CopyButton text={code} />
        </div>
      </div>
      <pre className={`m-0 p-3 overflow-x-auto text-xs font-mono-code text-[var(--text-primary)] ${open ? '' : 'max-h-32 overflow-hidden [mask-image:linear-gradient(to_bottom,black_40%,transparent)]'}`}>
        <code>{code}</code>
      </pre>
    </div>
  );
};

interface ArtifactBlockProps {
  type: Artifact['type'];
  title: string;
  code: string;
  artifact?: Artifact;
  streaming?: boolean;
  onOpen?: (art: Artifact, opts?: { fullscreen?: boolean }) => void;
}

/**
 * Artifact inside the conversation: compact card instead of the raw code.
 * SVG and diagrams render inline; HTML/React open in the side panel.
 */
const ArtifactBlock: React.FC<ArtifactBlockProps> = ({ type, title, code, artifact, streaming, onOpen }) => {
  const [showCode, setShowCode] = useState(false);
  const [error, setError] = useState('');
  const lines = code.split('\n').length;
  const inline = !streaming && (type === 'svg' || type === 'mermaid');
  const ext = type === 'react' ? 'tsx' : type === 'mermaid' ? 'md' : type;
  return (
    <div className="my-3 rounded-[var(--radius-panel)] border border-[var(--border-subtle)] bg-[var(--bg-surface)] overflow-hidden not-prose" data-testid="artifact-block">
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5 px-3 py-2.5">
        <span className="w-9 h-9 shrink-0 rounded-[var(--radius-control)] bg-[var(--accent)]/15 text-[var(--accent)] flex items-center justify-center">
          {streaming ? <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" /> : TYPE_ICON[type]}
        </span>
        <div className="min-w-[11rem] flex-1">
          <div className="text-sm font-medium text-[var(--text-primary)] truncate" title={title}>
            {title}
          </div>
          <div className="text-[11px] text-[var(--text-muted)]">
            {streaming
              ? tx(`Génération en cours… ${lines} lignes`, `Generating… ${lines} lines`)
              : `${TYPE_LABEL[type]}${artifact ? ` · v${artifact.current_version}` : ''} · ${lines} ${tx('lignes', 'lines')}`}
          </div>
        </div>
        {!streaming && (
          <div className="flex flex-wrap items-center justify-end gap-0.5">
            {artifact && onOpen && (
              <>
                <button className={btn} onClick={() => onOpen(artifact)} aria-label={tx(`Ouvrir l’aperçu de ${title}`, `Open the preview of ${title}`)}>
                  <Eye className="w-3.5 h-3.5" /> {tx('Aperçu', 'Preview')}
                </button>
                <button className={btn} onClick={() => onOpen(artifact, { fullscreen: true })} aria-label={tx(`Ouvrir ${title} en plein écran`, `Open ${title} full screen`)}>
                  <Maximize2 className="w-3.5 h-3.5" />
                </button>
              </>
            )}
            <button className={btn} onClick={() => setShowCode(!showCode)} aria-expanded={showCode}>
              <Code2 className="w-3.5 h-3.5" /> Code
            </button>
            <CopyButton text={code} />
            <button
              className={btn}
              onClick={() => download(title, ext, type === 'mermaid' ? `\`\`\`mermaid\n${code}\n\`\`\`\n` : code)}
              aria-label={tx(`Télécharger ${title}`, `Download ${title}`)}
            >
              <Download className="w-3.5 h-3.5" />
            </button>
          </div>
        )}
      </div>
      {inline && (
        <div className="border-t border-[var(--border-subtle)] bg-white">
          <ArtifactFrame kind={type} code={code} title={title} autoHeight maxHeight={480} minHeight={80} onError={setError} />
        </div>
      )}
      {error && <div className="px-3 py-1.5 text-[11px] text-[var(--warning)] border-t border-[var(--border-subtle)]">{tx('Erreur de rendu :', 'Render error:')} {error}</div>}
      {(showCode || streaming) && (
        <pre className={`m-0 p-3 border-t border-[var(--border-subtle)] bg-[var(--bg-sidebar)] overflow-auto text-xs font-mono-code text-[var(--text-primary)] ${streaming ? 'max-h-40' : 'max-h-96'}`}>
          <code>{streaming ? code.split('\n').slice(-12).join('\n') : code}</code>
        </pre>
      )}
    </div>
  );
};

interface MessageMarkdownProps {
  content: string;
  /** Artifacts attached to this message (matched to fenced blocks by title, then type). */
  artifacts?: Artifact[];
  streaming?: boolean;
  onOpenArtifact?: (art: Artifact, opts?: { fullscreen?: boolean }) => void;
  /** What a screen adds to the usual reading: the sentences of a study that can be opened. */
  plugins?: Options['rehypePlugins'];
  parts?: Components;
}

export const MessageMarkdown: React.FC<MessageMarkdownProps> = ({ content, artifacts = [], streaming = false, onOpenArtifact, plugins, parts }) => {
  const used = new Set<string>();
  return (
    <ReactMarkdown
      remarkPlugins={[remarkGfm]}
      rehypePlugins={plugins}
      components={{
        ...parts,
        pre({ node, children }) {
          const codeEl: any = (node as any)?.children?.[0];
          const lang = String(codeEl?.properties?.className?.[0] || '').replace(/^language-/, '').toLowerCase();
          const meta = String(codeEl?.data?.meta || '');
          const text = String(codeEl?.children?.map((c: any) => c.value || '').join('') || '').replace(/\n$/, '');
          const type = ARTIFACT_LANGS[lang];
          const isArtifact = type && (type === 'svg' || type === 'mermaid' || text.length >= 40);
          if (!isArtifact) return <CodeBlock lang={lang} code={text || String(children)} />;
          // An apostrophe belongs to a title between double quotes, as the server reads it.
          const named = meta.match(/title="([^"]{1,120})"|title='([^']{1,120})'/);
          const title = named?.[1] || named?.[2] || `${tx('Artéfact', 'Artifact')} ${TYPE_LABEL[type]}`;
          const art =
            artifacts.find((a) => !used.has(a.id) && a.title === title) || artifacts.find((a) => !used.has(a.id) && a.type === type);
          if (art) used.add(art.id);
          return <ArtifactBlock type={type} title={title} code={text} artifact={art} streaming={streaming} onOpen={onOpenArtifact} />;
        },
      }}
    >
      {content}
    </ReactMarkdown>
  );
};

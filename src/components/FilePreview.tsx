// What a file looks like, inside OpenLab: tables, Word, PDF, slides, text, pictures, sound. Nothing in it is ever run.
import React, { useEffect, useRef, useState } from 'react';
import type { FilePreviewData } from '../types';
import { api } from '../services/api';
import { tx } from '../i18n';
import { extOf, familyOf, sizeOf } from '../lib/sandbox';
import { FileLogo } from './FileLogo';
import { MessageMarkdown } from './MessageMarkdown';
import { SlidesPreview } from './SlidesPreview';
import { btn } from './ui';

const TYPES: Record<string, string> = {
  svg: 'image/svg+xml',
  jpg: 'image/jpeg',
  mp3: 'audio/mpeg',
  m4a: 'audio/mp4',
  mov: 'video/mp4',
  m4v: 'video/mp4',
};
const page = 'h-full w-full max-w-5xl overflow-auto rounded-xl p-5 bg-[var(--bg-elevated)] text-[var(--text-primary)]';
const letter = (n: number): string => (n < 26 ? '' : letter(Math.floor(n / 26) - 1)) + String.fromCharCode(65 + (n % 26));

const Sheets: React.FC<{ data: Extract<FilePreviewData, { kind: 'table' }> }> = ({ data }) => {
  const [at, setAt] = useState(0);
  const [count, setCount] = useState(200);
  const s = data.sheets[at];
  if (!s) return <p className={page}>{tx('Ce fichier est vide.', 'This file is empty.')}</p>;
  const width = Math.max(1, ...s.rows.map((r) => r.length));
  return (
    <div className={`${page} flex flex-col gap-2 !h-auto max-h-full !overflow-hidden !p-3`} data-testid="preview-table">
      <div className="min-h-0 flex-1 overflow-auto" tabIndex={0}>
        <table className="border-collapse text-[13px]">
          <thead>
            <tr>
              <th className="sticky top-0 bg-[var(--bg-surface)]" />
              {Array.from({ length: width }, (_, i) => (
                <th key={i} scope="col" className="sticky top-0 px-2 py-1 text-xs font-normal text-[var(--text-secondary)] bg-[var(--bg-surface)]">
                  {letter(i)}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {s.rows.slice(0, count).map((r, i) => (
              <tr key={i}>
                <th scope="row" className="px-2 text-xs font-normal text-right text-[var(--text-secondary)] bg-[var(--bg-surface)]">
                  {i + 1}
                </th>
                {Array.from({ length: width }, (_, j) => (
                  <td
                    key={j}
                    className={`px-2 py-1 border border-[var(--border-subtle)] whitespace-pre-wrap align-top max-w-96 ${typeof r[j] === 'number' ? 'text-right tabular-nums' : ''}`}
                  >
                    {typeof r[j] === 'number' ? (r[j] as number).toLocaleString(tx('fr-FR', 'en-US'), { maximumFractionDigits: 10, useGrouping: false }) : r[j]}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
        {s.rows.length > count && (
          <button onClick={() => setCount(s.rows.length)} className={`${btn.secondary} mt-2`}>
            {tx(`Voir les ${s.rows.length} lignes`, `Show all ${s.rows.length} rows`)}
          </button>
        )}
      </div>
      <div className="flex flex-wrap items-center gap-1 text-xs text-[var(--text-secondary)]">
        {data.sheets.length > 1 &&
          data.sheets.map((x, i) => (
            <button key={i} onClick={() => setAt(i)} aria-pressed={i === at} className={i === at ? btn.secondary : btn.ghost}>
              {x.name}
            </button>
          ))}
        <span className="px-1">
          {[
            tx(`${s.rows.length} lignes, ${width} colonnes`, `${s.rows.length} rows, ${width} columns`),
            s.formulas > 0 && tx(`${s.formulas} formules`, `${s.formulas} formulas`),
            s.cut && tx('la suite est dans le fichier', 'the rest is in the file'),
            data.macros && tx('contient des macros, jamais exécutées ici', 'holds macros, never run here'),
          ]
            .filter(Boolean)
            .join(' · ')}
        </span>
      </div>
    </div>
  );
};

/** Drawn page by page: no reader outside, no script of the document. */
const Pdf: React.FC<{ blob: Blob }> = ({ blob }) => {
  const box = useRef<HTMLDivElement>(null);
  const [pages, setPages] = useState({ done: 0, all: 0, error: '' });
  useEffect(() => {
    let gone = false;
    const urls: string[] = [];
    (async () => {
      const { getDocumentProxy } = await import('unpdf');
      const pdf = await getDocumentProxy(new Uint8Array(await blob.arrayBuffer()), { disableFontFace: false, useSystemFonts: true });
      const all = Math.min(pdf.numPages, 100);
      for (let n = 1; n <= all && !gone; n++) {
        const p = await pdf.getPage(n);
        const view = p.getViewport({ scale: 1.6 });
        const canvas = document.createElement('canvas');
        canvas.width = view.width;
        canvas.height = view.height;
        const words = await p.getTextContent();
        const label = `${tx('Page', 'Page')} ${n}. ${words.items.map((x) => ('str' in x ? x.str : '')).join(' ')}`.slice(0, 5000);
        await p.render({ canvas, canvasContext: canvas.getContext('2d')!, viewport: view }).promise;
        const picture = await new Promise<Blob | null>((ok) => canvas.toBlob(ok));
        if (gone || !picture) return;
        const img = new Image();
        img.src = URL.createObjectURL(picture);
        urls.push(img.src);
        img.alt = label;
        img.className = 'block w-full max-w-3xl mx-auto mb-3 rounded-lg';
        box.current?.append(img);
        setPages({ done: n, all: pdf.numPages, error: '' });
      }
    })().catch(
      () =>
        !gone &&
        setPages((s) => ({
          ...s,
          error: tx('Ce PDF ne peut pas être affiché ici. Téléchargez-le pour l’ouvrir.', 'This PDF cannot be shown here. Download it to open it.'),
        }))
    );
    const el = box.current;
    return () => {
      gone = true;
      urls.forEach((u) => URL.revokeObjectURL(u));
      el?.replaceChildren();
    };
  }, [blob]);
  return (
    <div className={page} tabIndex={0} data-testid="preview-pdf" data-pages={pages.done}>
      <p role="status" className="mb-3 text-xs text-center text-[var(--text-secondary)]">
        {pages.error ||
          (pages.done === 0
            ? tx('Ouverture…', 'Opening…')
            : pages.all > 100
              ? tx(`Les 100 premières pages sur ${pages.all}`, `The first 100 of ${pages.all} pages`)
              : tx(`${pages.all} page${pages.all > 1 ? 's' : ''}`, `${pages.all} page${pages.all > 1 ? 's' : ''}`))}
      </p>
      <div ref={box} />
    </div>
  );
};

/** A Word document on its page: a closed frame, without scripts, whose links lead nowhere. */
const Paper: React.FC<{ html: string }> = ({ html }) => {
  const css = getComputedStyle(document.documentElement);
  const c = (n: string) => css.getPropertyValue(n);
  return (
    <iframe
      sandbox=""
      title={tx('Aperçu du document', 'Preview of the document')}
      data-testid="preview-html"
      className="h-full w-full max-w-4xl rounded-xl border-0 bg-[var(--bg-elevated)]"
      srcDoc={`<!doctype html><meta charset="utf-8"><style>body{margin:0 auto;padding:32px;max-width:46rem;font:15px/1.6 system-ui,sans-serif;color:${c('--text-primary')};background:${c('--bg-elevated')}}img{max-width:100%}table{border-collapse:collapse}td,th{border:1px solid ${c('--border-subtle')};padding:4px 8px}a{color:inherit}</style>${html}`}
    />
  );
};

const LANGUAGE: Record<string, string> = { mjs: 'js', cjs: 'js', jsx: 'js', tsx: 'ts', htm: 'xml', html: 'xml', vue: 'xml', ps1: 'shell', bat: 'shell', cmd: 'shell', toml: 'ini', cfg: 'ini', conf: 'ini', env: 'ini', jsonl: 'json', ipynb: 'json' };
/** A program, read with its colours. Only words and colours are taken from the colouring: nothing of it is a page. */
const Code: React.FC<{ text: string; ext: string }> = ({ text, ext }) => {
  const [shown, setShown] = useState<React.ReactNode>(text);
  useEffect(() => {
    let gone = false;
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
  return (
    <pre className="code-preview m-0 text-[13px] leading-relaxed font-mono-code whitespace-pre-wrap break-words" data-testid="preview-code">
      <code className="hljs">{shown}</code>
    </pre>
  );
};

export const FilePreview: React.FC<{ file: { id: string; name: string } }> = ({ file }) => {
  const [data, setData] = useState<FilePreviewData | null>(null);
  const [media, setMedia] = useState<{ blob: Blob; url: string } | null>(null);
  const [error, setError] = useState('');
  useEffect(() => {
    let url = '';
    let gone = false;
    (async () => {
      const { preview } = await api.filePreview(file.id);
      if (['image', 'pdf', 'sound', 'film'].includes(preview.kind)) {
        const raw = await api.keptFile(file.id);
        const ext = extOf(file.name);
        const blob = new Blob([raw], {
          type: TYPES[ext] || `${{ image: 'image', sound: 'audio', film: 'video' }[preview.kind as string] || 'application'}/${ext}`,
        });
        if (gone) return;
        url = URL.createObjectURL(blob);
        setMedia({ blob, url });
      }
      if (!gone) setData(preview);
    })().catch((e) => !gone && setError(e.message));
    return () => {
      gone = true;
      if (url) URL.revokeObjectURL(url);
    };
  }, [file.id, file.name]);

  if (error)
    return (
      <p role="alert" className="text-sm text-[var(--text-primary)]">
        {error}
      </p>
    );
  if (!data)
    return (
      <p role="status" className="text-sm text-[var(--text-primary)]">
        {tx('Ouverture…', 'Opening…')}
      </p>
    );
  if (data.kind === 'table') return <Sheets data={data} />;
  if (data.kind === 'html') return <Paper html={data.html} />;
  if (data.kind === 'pdf') return <Pdf blob={media!.blob} />;
  if (data.kind === 'image') return <img src={media!.url} alt={file.name} className="max-h-full max-w-full rounded-lg" data-testid="preview-image" />;
  if (data.kind === 'sound') return <audio src={media!.url} controls data-testid="preview-sound" />;
  if (data.kind === 'film') return <video src={media!.url} controls className="max-h-full max-w-full rounded-lg" data-testid="preview-film" />;
  if (data.kind === 'slides' && data.deck?.slides.length) return <SlidesPreview deck={data.deck} className={page} />;
  if (data.kind === 'slides')
    return (
      <ol className={`${page} space-y-3`} tabIndex={0} data-testid="preview-slides">
        {data.slides.map((s, i) => (
          <li key={i} className="p-4 rounded-lg border border-[var(--border-subtle)]">
            <p className="text-xs text-[var(--text-secondary)]">
              {i + 1} / {data.slides.length}
            </p>
            {s.map((t, j) => (
              <p key={j} className={j === 0 ? 'text-base font-semibold' : 'text-sm'}>
                {t}
              </p>
            ))}
          </li>
        ))}
      </ol>
    );
  if (data.kind === 'list')
    return (
      <ul className={page} tabIndex={0} data-testid="preview-list">
        {data.files.map((f) => (
          <li key={f.name} className="flex justify-between gap-4 py-1 text-sm border-b border-[var(--border-subtle)]">
            <span className="flex items-center gap-2 break-all">
              <FileLogo name={f.name} small /> {f.name}
            </span>
            <span className="shrink-0 text-xs text-[var(--text-secondary)]">{sizeOf(f.size)}</span>
          </li>
        ))}
      </ul>
    );
  if (data.kind === 'text')
    return (
      <div className={page} tabIndex={0} data-testid="preview-text">
        {/^(md|markdown)$/.test(extOf(file.name)) ? (
          <MessageMarkdown content={data.text} />
        ) : data.text && ['code', 'web', 'data', 'base'].includes(familyOf(file.name)) ? (
          <Code text={data.text} ext={extOf(file.name)} />
        ) : (
          <pre className="text-[13px] font-mono-code whitespace-pre-wrap break-words">{data.text || tx('Ce fichier est vide.', 'This file is empty.')}</pre>
        )}
        {data.cut && <p className="pt-3 text-xs text-[var(--text-secondary)]">{tx('La suite est dans le fichier.', 'The rest is in the file.')}</p>}
      </div>
    );
  return (
    <p className="max-w-md p-5 text-center text-sm rounded-xl bg-[var(--bg-elevated)] text-[var(--text-primary)]" data-testid="preview-none">
      {(data.kind === 'unknown' && data.why) ||
        tx(
          'Pas d’aperçu pour ce type de fichier. Téléchargez-le pour l’ouvrir dans son application.',
          'No preview for this type of file. Download it to open it in its application.'
        )}
    </p>
  );
};

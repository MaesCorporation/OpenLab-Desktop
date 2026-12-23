// A PDF drawn page by page, here: no reader outside, no script of the document. Its words can be searched and selected.
import React, { useEffect, useMemo, useRef, useState } from 'react';
import { ChevronDown, ChevronUp, ImageDown, Search, ZoomIn, ZoomOut } from 'lucide-react';
import { tx } from '../../i18n';
import { saveBlob } from '../../lib/sandbox';
import { btn, field } from '../ui';

const FIRST = 60;
const SCALE = 1.8;
interface Word {
  t: string;
  /** In parts of the page, so that they follow its size. */
  x: number;
  y: number;
  w: number;
  h: number;
}
interface Page {
  url: string;
  blob: Blob;
  ratio: number;
  words: Word[];
}
const plain = (s: string) => s.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();

/** One word laid over its drawing: invisible, but selected and found. */
const Laid: React.FC<{ word: Word; ratio: number; hit: boolean; now: boolean }> = ({ word, ratio, hit, now }) => {
  const ref = useRef<HTMLSpanElement>(null);
  useEffect(() => {
    const el = ref.current;
    // The font of the page is not the one here: the word is stretched to its real width.
    if (el && el.offsetWidth) el.style.transform = `scaleX(${(word.w * (el.offsetParent as HTMLElement).offsetWidth) / el.offsetWidth})`;
  }, [word]);
  return (
    <span
      ref={ref}
      data-now={now || undefined}
      className={`absolute origin-left whitespace-pre text-transparent leading-none ${hit ? (now ? 'bg-[var(--warning)]/60' : 'bg-[var(--warning)]/30') : ''}`}
      style={{ left: `${word.x * 100}%`, top: `${word.y * 100}%`, fontSize: `${word.h * ratio * 100}cqw` }}
    >
      {word.t}
    </span>
  );
};

export const PdfView: React.FC<{ blob: Blob; name: string; className: string; onScanned?: () => React.ReactNode }> = ({ blob, name, className, onScanned }) => {
  const [pages, setPages] = useState<Page[]>([]);
  const [all, setAll] = useState(0);
  const [limit, setLimit] = useState(FIRST);
  const [error, setError] = useState('');
  const [zoom, setZoom] = useState(100);
  const [query, setQuery] = useState('');
  const [at, setAt] = useState(0);
  const box = useRef<HTMLDivElement>(null);
  const made = useRef<Page[]>([]);

  useEffect(() => {
    let gone = false;
    made.current = [];
    return () => {
      gone = true;
      if (gone) made.current.forEach((p) => URL.revokeObjectURL(p.url));
    };
  }, [blob]);
  useEffect(() => {
    let gone = false;
    (async () => {
      const { getDocumentProxy } = await import('unpdf');
      const pdf = await getDocumentProxy(new Uint8Array(await blob.arrayBuffer()), { disableFontFace: false, useSystemFonts: true });
      setAll(pdf.numPages);
      for (let n = made.current.length + 1; n <= Math.min(pdf.numPages, limit) && !gone; n++) {
        const p = await pdf.getPage(n);
        const view = p.getViewport({ scale: SCALE });
        const canvas = document.createElement('canvas');
        canvas.width = view.width;
        canvas.height = view.height;
        const { items } = await p.getTextContent();
        await p.render({ canvas, canvasContext: canvas.getContext('2d')!, viewport: view }).promise;
        const picture = await new Promise<Blob | null>((ok) => canvas.toBlob(ok));
        if (gone || !picture) return;
        const words = items.flatMap((i) => {
          if (!('str' in i) || !i.str.trim()) return [];
          const [x, y] = view.convertToViewportPoint(i.transform[4], i.transform[5]);
          const h = Math.hypot(i.transform[2], i.transform[3]) * SCALE;
          return [{ t: i.str, x: x / view.width, y: (y - h * 0.85) / view.height, w: (i.width * SCALE) / view.width, h: h / view.height }];
        });
        made.current.push({ url: URL.createObjectURL(picture), blob: picture, ratio: view.height / view.width, words });
        setPages([...made.current]);
      }
    })().catch(
      () =>
        !gone && setError(tx('Ce PDF ne peut pas être affiché ici. Téléchargez-le pour l’ouvrir.', 'This PDF cannot be shown here. Download it to open it.'))
    );
    return () => {
      gone = true;
    };
  }, [blob, limit]);

  const hits = useMemo(() => {
    const q = plain(query.trim());
    if (!q) return [];
    return pages.flatMap((p, n) => p.words.flatMap((w, i) => (plain(w.t).includes(q) ? [`${n}-${i}`] : [])));
  }, [pages, query]);
  const found = new Set(hits);
  const now = hits[at % Math.max(1, hits.length)];
  useEffect(() => {
    if (now) box.current?.querySelector('[data-now]')?.scrollIntoView({ block: 'center' });
  }, [now]);
  const empty = pages.length > 0 && pages.length >= Math.min(all, limit) && pages.every((p) => !p.words.length);
  const seen = () => {
    const el = box.current!;
    const list = [...el.querySelectorAll<HTMLElement>('[data-page]')];
    return Math.max(
      0,
      list.findIndex((p) => p.offsetTop + p.offsetHeight > el.scrollTop + el.clientHeight / 3)
    );
  };
  const tool = `${btn.ghost} text-xs`;
  return (
    <div className={`${className} flex flex-col gap-2 !overflow-hidden`} data-testid="preview-pdf" data-pages={pages.length}>
      <div className="flex flex-wrap items-center gap-1">
        <span className="relative">
          <Search className="w-3.5 h-3.5 absolute left-2 top-1/2 -translate-y-1/2 text-[var(--text-muted)]" aria-hidden="true" />
          <input
            value={query}
            onChange={(e) => {
              setQuery(e.target.value);
              setAt(0);
            }}
            onKeyDown={(e) => {
              e.stopPropagation();
              if (e.key === 'Enter') setAt((n) => (n + (e.shiftKey ? hits.length - 1 : 1)) % Math.max(1, hits.length));
            }}
            placeholder={tx('Chercher…', 'Search…')}
            aria-label={tx('Chercher dans le PDF', 'Search the PDF')}
            className={`${field} !w-44 !py-1 !text-xs !pl-7`}
            data-testid="pdf-search"
          />
        </span>
        {query.trim() && (
          <span className="flex items-center text-xs text-[var(--text-secondary)]" role="status" data-testid="pdf-hits">
            {hits.length ? `${(at % hits.length) + 1} / ${hits.length}` : tx('Rien', 'Nothing')}
            <button
              onClick={() => setAt((n) => (n + hits.length - 1) % Math.max(1, hits.length))}
              aria-label={tx('Résultat précédent', 'Previous result')}
              className={btn.icon}
            >
              <ChevronUp className="w-4 h-4" aria-hidden="true" />
            </button>
            <button onClick={() => setAt((n) => (n + 1) % Math.max(1, hits.length))} aria-label={tx('Résultat suivant', 'Next result')} className={btn.icon}>
              <ChevronDown className="w-4 h-4" aria-hidden="true" />
            </button>
          </span>
        )}
        <button onClick={() => setZoom((z) => Math.max(40, z - 20))} aria-label={tx('Réduire', 'Zoom out')} className={btn.icon}>
          <ZoomOut className="w-4 h-4" aria-hidden="true" />
        </button>
        <span className="w-11 text-center text-xs tabular-nums">{zoom} %</span>
        <button onClick={() => setZoom((z) => Math.min(300, z + 20))} aria-label={tx('Agrandir', 'Zoom in')} className={btn.icon}>
          <ZoomIn className="w-4 h-4" aria-hidden="true" />
        </button>
        <button
          onClick={() => {
            const n = seen();
            if (pages[n]) saveBlob(pages[n].blob, `${name.replace(/\.[^.]*$/, '')}-page-${n + 1}.png`);
          }}
          disabled={!pages.length}
          className={tool}
        >
          <ImageDown className="w-3.5 h-3.5" aria-hidden="true" /> {tx('Cette page en image', 'This page as a picture')}
        </button>
        <span role="status" className="ml-auto text-xs text-[var(--text-secondary)]">
          {error || (pages.length === 0 ? tx('Ouverture…', 'Opening…') : tx(`${all} page${all > 1 ? 's' : ''}`, `${all} page${all > 1 ? 's' : ''}`))}
        </span>
      </div>
      {empty && (
        <div className="flex flex-wrap items-center gap-2 px-3 py-2 rounded-lg text-[13px] bg-[var(--bg-surface)]" data-testid="pdf-scanned">
          <span className="flex-1 basis-64">
            {tx(
              'Ce PDF est fait d’images (document scanné) : il n’a pas de texte à chercher ni à copier.',
              'This PDF is made of pictures (scanned document): it has no text to search or copy.'
            )}
          </span>
          {onScanned?.()}
        </div>
      )}
      <div className="flex min-h-0 flex-1 gap-3">
        {pages.length > 1 && (
          <ol className="hidden md:block w-24 shrink-0 overflow-y-auto space-y-2 m-0 p-0.5 list-none" aria-label={tx('Pages', 'Pages')}>
            {pages.map((p, n) => (
              <li key={n}>
                <button
                  onClick={() => box.current?.querySelector(`[data-page="${n + 1}"]`)?.scrollIntoView()}
                  className="block w-full text-center"
                  aria-label={`Page ${n + 1}`}
                >
                  <img src={p.url} alt="" loading="lazy" className="w-full rounded border border-[var(--border-subtle)]" />
                  <span className="text-[11px] text-[var(--text-secondary)]">{n + 1}</span>
                </button>
              </li>
            ))}
          </ol>
        )}
        <div ref={box} tabIndex={0} className="relative min-w-0 flex-1 overflow-auto">
          {pages.map((p, n) => (
            <div
              key={n}
              data-page={n + 1}
              className="relative mx-auto mb-3"
              style={{ width: `${zoom}%`, maxWidth: `${(768 * zoom) / 100}px`, containerType: 'inline-size' }}
            >
              <img src={p.url} alt={`Page ${n + 1}`} className="block w-full rounded-lg" draggable={false} />
              <div className="absolute inset-0 overflow-hidden select-text cursor-text">
                {p.words.map((w, i) => (
                  <React.Fragment key={i}>
                    <Laid word={w} ratio={p.ratio} hit={found.has(`${n}-${i}`)} now={now === `${n}-${i}`} />{' '}
                  </React.Fragment>
                ))}
              </div>
            </div>
          ))}
          {pages.length >= limit && all > limit && (
            <p className="text-center">
              <button onClick={() => setLimit((l) => l + FIRST)} className={btn.secondary}>
                {tx(`Voir la suite (${all - limit} pages)`, `Show more (${all - limit} pages)`)}
              </button>
            </p>
          )}
        </div>
      </div>
    </div>
  );
};

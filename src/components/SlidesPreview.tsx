// The slides of a presentation, drawn where the file puts things, on its own colours. Read-only.
import React from 'react';
import type { DeckLine, FilePreviewData } from '../types';
import { tx } from '../i18n';

type Deck = NonNullable<Extract<FilePreviewData, { kind: 'slides' }>['deck']>;

export const SlidesPreview: React.FC<{ deck: Deck; className: string; first?: number; total?: number }> = ({ deck, className, first = 0, total = deck.slides.length }) => {
  // Sizes follow the width of the slide on the screen.
  const size = (pt: number) => `${(pt / deck.width) * 100}cqw`;
  const lines = (all: DeckLine[], small = 1) =>
    all.map((l, i) => (
      <p
        key={i}
        className="m-0 whitespace-pre-wrap break-words"
        style={{ textAlign: l.align, paddingLeft: size(((l.level || 0) + (l.bullet ? 1 : 0)) * 18), minHeight: '0.6em', lineHeight: 1.15, marginBottom: size(4) }}
      >
        {l.words.map((w, j) => (
          <span
            key={j}
            style={{ fontSize: size((w.pt || 18) * small), color: w.c, fontWeight: w.b ? 700 : undefined, fontStyle: w.i ? 'italic' : undefined }}
          >
            {j === 0 && l.bullet ? '• ' : ''}
            {w.t}
          </span>
        ))}
      </p>
    ));
  return (
    <ol className={`${className} space-y-5 list-none`} tabIndex={0} data-testid="preview-slides" data-slides={deck.slides.length}>
      {deck.slides.map((s, i) => (
        <li key={i}>
          <p className="pb-1 text-xs text-[var(--text-secondary)]">
            {tx('Diapositive', 'Slide')} {first + i + 1} / {total}
          </p>
          <div
            className="relative w-full overflow-hidden rounded-lg border border-[var(--border-strong)]"
            style={{ aspectRatio: `${deck.width} / ${deck.height}`, containerType: 'inline-size', background: s.ground, color: s.ink }}
          >
            {s.shapes.map((x, j) => {
              const place: React.CSSProperties = { position: 'absolute', left: `${x.x}%`, top: `${x.y}%`, width: `${x.w}%`, height: `${x.h}%` };
              if (x.picture) return <img key={j} src={x.picture} alt={x.alt || tx('Image de la diapositive', 'Picture of the slide')} style={{ ...place, objectFit: 'contain' }} />;
              if (x.note)
                return (
                  <p key={j} style={{ ...place, fontSize: size(14) }} className="m-0 grid place-items-center text-center border border-dashed border-current">
                    {x.note}
                  </p>
                );
              if (x.rows)
                return (
                  <table key={j} style={{ ...place, height: 'auto' }} className="border-collapse table-fixed">
                    <tbody>
                      {x.rows.map((r, a) => (
                        <tr key={a}>
                          {r.map((c, b) => (
                            <td key={b} className="border border-current align-top" style={{ padding: size(4) }}>
                              {lines(c)}
                            </td>
                          ))}
                        </tr>
                      ))}
                    </tbody>
                  </table>
                );
              return (
                <div
                  key={j}
                  className="flex flex-col"
                  style={{
                    ...place,
                    minHeight: place.height,
                    height: x.fill ? place.height : 'auto',
                    padding: `${size(4)} ${size(7)}`,
                    background: x.fill,
                    borderRadius: x.round === 'ellipse' ? '50%' : x.round ? size(10) : undefined,
                    justifyContent: x.anchor === 'ctr' ? 'center' : x.anchor === 'b' ? 'flex-end' : 'flex-start',
                  }}
                >
                  {lines(x.lines || [])}
                </div>
              );
            })}
          </div>
        </li>
      ))}
    </ol>
  );
};

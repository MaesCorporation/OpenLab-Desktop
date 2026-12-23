// A presentation changed slide by slide: its texts, its notes, its order. The drawing beside is the one of the file itself.
import React, { useEffect, useState } from 'react';
import { ArrowDown, ArrowUp, Plus, Trash2 } from 'lucide-react';
import type { FileModel, FileOp, FilePreviewData } from '../../types';
import { tx } from '../../i18n';
import { btn, field } from '../ui';
import { SlidesPreview } from '../SlidesPreview';

/** A text sent when the user leaves it. */
const Words: React.FC<{ value: string; label: string; onSave: (v: string) => void; rows?: number }> = ({ value, label, onSave, rows }) => {
  const [text, setText] = useState(value);
  useEffect(() => setText(value), [value]);
  return (
    <textarea
      value={text}
      rows={rows || Math.min(8, Math.max(1, text.split('\n').length))}
      onChange={(e) => setText(e.target.value)}
      onKeyDown={(e) => e.stopPropagation()}
      onBlur={() => text !== value && onSave(text)}
      aria-label={label}
      className={`${field} !text-[13px] resize-y`}
      data-testid="slide-text"
    />
  );
};

export const DeckEdit: React.FC<{
  model: Extract<FileModel, { kind: 'deck' }>;
  data: Extract<FilePreviewData, { kind: 'slides' }>;
  onOps: (ops: FileOp[]) => void;
  className: string;
}> = ({ model, data, onOps, className }) => {
  const count = model.slides.length;
  const add = (after: number) => onOps([{ op: 'addSlide', after, title: tx('Nouvelle diapositive', 'New slide'), text: '' }]);
  return (
    <ol className={`${className} space-y-6 list-none`} data-testid="deck-edit">
      {model.slides.map((s, i) => (
        <li key={i} className="grid gap-3 lg:grid-cols-[minmax(0,1.3fr)_minmax(0,1fr)]">
          <div className="min-w-0">
            {data.deck?.slides[i] && <SlidesPreview deck={{ ...data.deck, slides: [data.deck.slides[i]] }} first={i} total={count} className="" />}
            <div className="flex flex-wrap items-center gap-0.5 pt-1">
              <button
                onClick={() => onOps([{ op: 'moveSlide', slide: i, to: i - 1 }])}
                disabled={i === 0}
                aria-label={tx('Monter', 'Move up')}
                title={tx('Monter', 'Move up')}
                className={btn.icon}
              >
                <ArrowUp className="w-4 h-4" aria-hidden="true" />
              </button>
              <button
                onClick={() => onOps([{ op: 'moveSlide', slide: i, to: i + 1 }])}
                disabled={i === count - 1}
                aria-label={tx('Descendre', 'Move down')}
                title={tx('Descendre', 'Move down')}
                className={btn.icon}
              >
                <ArrowDown className="w-4 h-4" aria-hidden="true" />
              </button>
              <button onClick={() => add(i)} className={`${btn.ghost} text-xs`} data-testid="add-slide">
                <Plus className="w-3.5 h-3.5" aria-hidden="true" /> {tx('Diapositive après', 'Slide after')}
              </button>
              <button
                onClick={() => onOps([{ op: 'dropSlide', slide: i }])}
                disabled={count === 1}
                aria-label={tx(`Supprimer la diapositive ${i + 1}`, `Delete slide ${i + 1}`)}
                title={tx('Supprimer', 'Delete')}
                className={btn.icon}
              >
                <Trash2 className="w-4 h-4" aria-hidden="true" />
              </button>
            </div>
          </div>
          <div className="space-y-2 min-w-0">
            {s.boxes.map((b) => (
              <Words
                key={b.n}
                value={b.text}
                label={
                  b.title
                    ? tx(`Titre de la diapositive ${i + 1}`, `Title of slide ${i + 1}`)
                    : tx(`Texte ${b.n + 1} de la diapositive ${i + 1}`, `Text ${b.n + 1} of slide ${i + 1}`)
                }
                onSave={(text) => onOps([{ op: 'box', slide: i, n: b.n, text }])}
              />
            ))}
            <label className="block text-xs text-[var(--text-secondary)] space-y-1">
              <span>{tx('Notes de l’orateur', 'Speaker notes')}</span>
              <Words
                value={s.notes || ''}
                label={tx(`Notes de la diapositive ${i + 1}`, `Notes of slide ${i + 1}`)}
                rows={2}
                onSave={(text) => onOps([{ op: 'notes', slide: i, text }])}
              />
            </label>
          </div>
        </li>
      ))}
    </ol>
  );
};

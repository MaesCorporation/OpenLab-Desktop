// A Word document changed paragraph by paragraph: its words, its style, its tables. What is not touched stays as Word made it.
import React, { useLayoutEffect, useRef, useState } from 'react';
import { Bold, Italic, Plus, Trash2, Underline } from 'lucide-react';
import type { DocBlock, FileModel, FileOp } from '../../types';
import { tx } from '../../i18n';
import { btn, field } from '../ui';

const wordsOf = (b: DocBlock) => (b.runs || []).map((r) => r.t).join('');
const SIZE: Record<number, string> = { 1: 'text-2xl font-semibold', 2: 'text-xl font-semibold', 3: 'text-lg font-semibold' };
const lookOf = (b: DocBlock) => (b.kind === 'title' ? SIZE[Math.min(3, b.level || 1)] : 'text-[15px] leading-relaxed');

export const DocEdit: React.FC<{ model: Extract<FileModel, { kind: 'document' }>; onOps: (ops: FileOp[]) => void; className: string }> = ({
  model,
  onOps,
  className,
}) => {
  const [on, setOn] = useState<number | null>(null);
  const [draft, setDraft] = useState('');
  const input = useRef<HTMLTextAreaElement>(null);
  useLayoutEffect(() => {
    const el = input.current;
    if (!el) return;
    el.style.height = '0';
    el.style.height = `${el.scrollHeight}px`;
  }, [draft, on]);
  const flat = (blocks: DocBlock[]): DocBlock[] => blocks.flatMap((b) => (b.kind === 'table' ? flat((b.rows || []).flat(2)) : [b]));
  const all = flat(model.blocks);
  const chosen = all.find((b) => b.n === on);
  const inTable = on !== null && !model.blocks.some((b) => b.n === on && b.kind !== 'table');
  const waiting = (): FileOp[] => (chosen && draft !== wordsOf(chosen) ? [{ op: 'words', n: chosen.n, text: draft }] : []);
  const send = (...ops: FileOp[]) => {
    const todo = [...waiting(), ...ops];
    if (todo.length) onOps(todo);
  };
  const open = (b: DocBlock) => {
    if (b.n === on) return;
    send();
    setOn(b.n);
    setDraft(wordsOf(b));
  };
  const mark = (m: 'b' | 'i' | 'u') => {
    const el = input.current;
    if (!el || !chosen) return;
    const [from, to] = el.selectionStart === el.selectionEnd ? [0, draft.length] : [el.selectionStart, el.selectionEnd];
    let at = 0;
    // Everything chosen already has it: it goes away.
    const has = (chosen.runs || []).filter((r) => ((at += r.t.length), at > from && at - r.t.length < to)).every((r) => r[m]);
    send({ op: 'mark', n: chosen.n, from, to, mark: m, on: !has });
  };
  const keep = (e: React.MouseEvent) => e.preventDefault(); // the selection stays in the text
  const tool = `${btn.icon} !w-8 !h-8`;

  const para = (b: DocBlock, cell = false) => {
    const look = `${cell ? 'text-sm' : lookOf(b)} ${{ center: 'text-center', right: 'text-right', justify: 'text-justify', left: '' }[b.align || 'left']}`;
    const pictures = b.pictures?.map((p, i) =>
      p.picture ? (
        <img key={i} src={p.picture} alt={p.alt || ''} className="max-w-full my-1" />
      ) : (
        <span key={i} className="block text-xs italic text-[var(--text-secondary)]">
          {p.note}
        </span>
      )
    );
    const bullet = b.kind === 'item' && (
      <span aria-hidden="true" className="shrink-0 w-5 text-center">
        •
      </span>
    );
    return (
      <div key={b.n} className="flex" style={{ paddingLeft: (b.depth || 0) * 20 }}>
        {bullet}
        <div className="flex-1 min-w-0">
          {b.n === on ? (
            <textarea
              ref={input}
              autoFocus
              value={draft}
              rows={1}
              onChange={(e) => setDraft(e.target.value)}
              onKeyDown={(e) => {
                e.stopPropagation();
                if (e.key === 'Escape') {
                  e.preventDefault();
                  setDraft(wordsOf(b));
                  setOn(null);
                } else if (e.key === 'Enter' && !e.shiftKey && !cell) {
                  // The rest of the paragraph goes to a new one, below.
                  e.preventDefault();
                  const at = e.currentTarget.selectionStart;
                  const rest = draft.slice(e.currentTarget.selectionEnd);
                  onOps([{ op: 'words', n: b.n, text: draft.slice(0, at) }, { op: 'add', after: b.n, text: rest, ...(b.kind === 'title' ? { style: 'text' } : {}) }]); // prettier-ignore
                  setOn(b.n + 1);
                  setDraft(rest);
                } else if (e.key === 'Backspace' && !draft && !cell && all.length > 1) {
                  e.preventDefault();
                  onOps([{ op: 'drop', n: b.n }]);
                  setOn(null);
                }
              }}
              data-owns-escape
              aria-label={tx('Texte du paragraphe', 'Text of the paragraph')}
              data-testid="paragraph-input"
              className={`${look} block w-full resize-none overflow-hidden bg-transparent rounded-sm outline-2 outline-offset-2 outline-[var(--focus)]`}
            />
          ) : (
            <p
              role="button"
              tabIndex={0}
              onClick={() => open(b)}
              onKeyDown={(e) => {
                if (e.key !== 'Enter') return;
                e.preventDefault();
                open(b);
              }}
              data-testid="paragraph"
              className={`${look} m-0 min-h-[1.4em] whitespace-pre-wrap break-words cursor-text rounded-sm hover:bg-[var(--bg-surface)]`}
            >
              {(b.runs || []).map((r, i) => (
                <span key={i} className={`${r.b ? 'font-bold' : ''} ${r.i ? 'italic' : ''} ${r.u ? 'underline' : ''}`}>
                  {r.t}
                </span>
              ))}
            </p>
          )}
          {pictures}
        </div>
      </div>
    );
  };

  return (
    <div className={`${className} flex flex-col gap-3`} data-testid="doc-edit">
      <div
        className="flex flex-wrap items-center gap-1 pb-2 border-b border-[var(--border-subtle)]"
        role="toolbar"
        aria-label={tx('Mise en forme', 'Formatting')}
      >
        <select
          value={chosen ? (chosen.kind === 'title' ? `h${Math.min(3, chosen.level || 1)}` : chosen.kind) : ''}
          disabled={!chosen}
          onChange={(e) => send({ op: 'style', n: on, style: e.target.value })}
          aria-label={tx('Style du paragraphe', 'Style of the paragraph')}
          className={`${field} !w-auto !py-1 !text-xs`}
        >
          {!chosen && <option value="">{tx('Choisissez un paragraphe', 'Choose a paragraph')}</option>}
          <option value="text">{tx('Texte', 'Text')}</option>
          <option value="h1">{tx('Titre 1', 'Title 1')}</option>
          <option value="h2">{tx('Titre 2', 'Title 2')}</option>
          <option value="h3">{tx('Titre 3', 'Title 3')}</option>
          <option value="item">{tx('Liste', 'List')}</option>
        </select>
        {(
          [
            ['b', Bold, tx('Gras', 'Bold')],
            ['i', Italic, tx('Italique', 'Italic')],
            ['u', Underline, tx('Souligné', 'Underlined')],
          ] as const
        ).map(([m, Icon, label]) =>
          // prettier-ignore
          <button key={m} onMouseDown={keep} onClick={() => mark(m)} disabled={!chosen} aria-label={label} title={label} className={tool}>
            <Icon className="w-4 h-4" aria-hidden="true" />
          </button>
        )}
        <button
          onMouseDown={keep}
          onClick={() => {
            const after = chosen && !inTable ? chosen.n : (all.at(-1)?.n ?? -1);
            send({ op: 'add', after, text: '', style: 'text' });
            setOn(after + 1);
            setDraft('');
          }}
          className={`${btn.ghost} text-xs`}
        >
          <Plus className="w-3.5 h-3.5" aria-hidden="true" /> {tx('Paragraphe', 'Paragraph')}
        </button>
        {inTable && (
          <>
            <button onMouseDown={keep} onClick={() => send({ op: 'addLine', n: on })} className={`${btn.ghost} text-xs`}>
              <Plus className="w-3.5 h-3.5" aria-hidden="true" /> {tx('Ligne', 'Row')}
            </button>
            <button
              onMouseDown={keep}
              onClick={() => {
                onOps([{ op: 'dropLine', n: on }]);
                setOn(null);
              }}
              className={`${btn.ghost} text-xs`}
            >
              − {tx('Ligne', 'Row')}
            </button>
          </>
        )}
        <button
          onMouseDown={keep}
          onClick={() => {
            onOps([{ op: 'drop', n: on }]);
            setOn(null);
          }}
          disabled={!chosen}
          aria-label={tx('Supprimer le paragraphe', 'Delete the paragraph')}
          title={tx('Supprimer le paragraphe', 'Delete the paragraph')}
          className={tool}
        >
          <Trash2 className="w-4 h-4" aria-hidden="true" />
        </button>
        {chosen && draft !== wordsOf(chosen) && (
          <button onMouseDown={keep} onClick={() => send()} className={`${btn.secondary} text-xs`} data-testid="paragraph-done">
            {tx('Valider ce texte', 'Apply this text')}
          </button>
        )}
      </div>
      <div className="min-h-0 flex-1 overflow-auto space-y-2 px-2" onBlur={(e) => !e.currentTarget.parentElement!.contains(e.relatedTarget as Node) && send()}>
        {model.blocks.map((b, i) =>
          b.kind === 'table' ? (
            <table key={`t${i}`} className="border-collapse w-full">
              <tbody>
                {b.rows!.map((r, y) => (
                  <tr key={y}>
                    {r.map((c, x) => (
                      <td key={x} className="px-2 py-1 border border-[var(--border-subtle)] align-top">
                        {c.map((p) =>
                          p.kind === 'table' ? (
                            <span key="t" className="text-xs italic">
                              {tx('Tableau dans le tableau', 'Table in the table')}
                            </span>
                          ) : (
                            para(p, true)
                          )
                        )}
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          ) : (
            para(b)
          )
        )}
      </div>
    </div>
  );
};

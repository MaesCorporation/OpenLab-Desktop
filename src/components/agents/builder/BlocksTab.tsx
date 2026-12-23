// The agent as blocks, one under the other: each one is a sentence. Nothing to code.
import React, { useState } from 'react';
import { ArrowDown, ArrowUp, CalendarClock, Pencil, Plus, Trash2, X } from 'lucide-react';
import type { AgentBlock, BlockKind } from '../../../types';
import { tx } from '../../../i18n';
import { btn, field, panel } from '../../ui';
import { Check, Label } from '../AgentFields';
import { KIND_ICON, kindExample, kindHelp, kindLabel, KINDS, newBlock, type TabProps } from './shared';

const Link: React.FC<{ together?: boolean }> = ({ together }) => (
  <div className="flex items-center justify-center h-6 text-[11px] text-[var(--text-secondary)]" aria-hidden={!together}>
    {together ? <span>{tx('en même temps', 'at the same time')}</span> : <span className="w-px h-full bg-[var(--border-strong)]" />}
  </div>
);

export const triggerText = (spec: TabProps['spec']) =>
  [
    spec.task.on && spec.task.schedule,
    spec.sources.length > 0 && tx('quand une source change', 'when a source changes'),
    tx('quand vous lui écrivez', 'when you write to it'),
  ]
    .filter(Boolean)
    .join(', ')
    .replace(/^./, (c) => c.toUpperCase());

export const BlocksTab: React.FC<TabProps> = ({ spec, set }) => {
  const [open, setOpen] = useState('');
  const flow = spec.flow;
  const change = (id: string, patch: Partial<AgentBlock>) => set({ flow: flow.map((b) => (b.id === id ? { ...b, ...patch } : b)) });
  const move = (i: number, by: number) => {
    const next = [...flow];
    [next[i], next[i + by]] = [next[i + by], next[i]];
    set({ flow: next.map((b, k) => (k ? b : { ...b, together: false })) });
  };
  const add = (kind: BlockKind) => {
    const b = newBlock(kind);
    // The message to the user stays last.
    const last = flow.at(-1)?.kind === 'tell' && kind !== 'tell' ? flow.length - 1 : flow.length;
    set({ flow: [...flow.slice(0, last), b, ...flow.slice(last)] });
    setOpen(b.id);
  };
  const reads = (b?: AgentBlock) => b?.kind === 'read' || b?.kind === 'search';

  return (
    <div className="grid grid-cols-1 lg:grid-cols-[1fr_19rem] gap-5 items-start" data-testid="builder-blocks">
      <ol className="min-w-0">
        <li className={`${panel} p-3.5`} data-testid="block-trigger">
          <div className="flex items-start gap-3">
            <CalendarClock className="w-5 h-5 mt-0.5 shrink-0 text-[var(--accent)]" aria-hidden="true" />
            <div className="flex-1 min-w-0">
              <h3 className="text-[13px] font-semibold text-[var(--text-primary)]">{tx('Déclencheur', 'Trigger')}</h3>
              <p className="text-[13px] text-[var(--text-secondary)]">{triggerText(spec)}</p>
            </div>
            <button type="button" onClick={() => setOpen(open === 'trigger' ? '' : 'trigger')} aria-expanded={open === 'trigger'} className={btn.ghost}>
              <Pencil className="w-3.5 h-3.5" aria-hidden="true" /> {tx('Modifier', 'Change')}
            </button>
          </div>
          {open === 'trigger' && (
            <div className="mt-3 pt-3 border-t border-[var(--border-subtle)] space-y-3">
              <Check
                checked={spec.task.on}
                onChange={(on) => set({ task: { ...spec.task, on, prompt: spec.task.prompt || spec.mission } })}
                label={tx('Il travaille seul, à heure fixe', 'It works by itself, at a set time')}
              />
              {spec.task.on && (
                <Label label={tx('Quand ?', 'When?')} help={tx('Une phrase suffit : « chaque lundi à 9h ».', 'A sentence is enough: “every monday at 9am”.')}>
                  <input
                    value={spec.task.schedule}
                    onChange={(e) => set({ task: { ...spec.task, schedule: e.target.value } })}
                    className={field}
                    data-testid="block-when"
                  />
                </Label>
              )}
            </div>
          )}
        </li>
        {flow.map((b, i) => {
          const Icon = KIND_ICON[b.kind];
          const helper = spec.helpers.find((h) => h.id === b.helper);
          return (
            <li key={b.id} data-testid="block" data-kind={b.kind}>
              <Link together={b.together} />
              <div className={`${panel} p-3.5 ${b.text.trim() ? '' : 'border-[var(--accent)]'}`}>
                <div className="flex items-start gap-3">
                  <Icon className="w-5 h-5 mt-0.5 shrink-0 text-[var(--accent)]" aria-hidden="true" />
                  <div className="flex-1 min-w-0">
                    <h3 className="text-[13px] font-semibold text-[var(--text-primary)]">
                      {kindLabel(b.kind)}
                      {helper && <span className="font-normal text-[var(--text-secondary)]"> · {helper.name}</span>}
                    </h3>
                    <p className="text-[13px] text-[var(--text-secondary)] break-words">
                      {b.text || tx('Écrivez ce que fait ce bloc.', 'Write what this block does.')}
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => setOpen(open === b.id ? '' : b.id)}
                    aria-expanded={open === b.id}
                    aria-label={`${tx('Modifier', 'Change')} ${i + 1} ${kindLabel(b.kind)}`}
                    className={btn.ghost}
                  >
                    <Pencil className="w-3.5 h-3.5" aria-hidden="true" /> {tx('Modifier', 'Change')}
                  </button>
                </div>
                {open === b.id && (
                  <div className="mt-3 pt-3 border-t border-[var(--border-subtle)] space-y-3">
                    <Label label={kindHelp(b.kind)}>
                      <input
                        autoFocus
                        value={b.text}
                        maxLength={600}
                        placeholder={kindExample(b.kind)}
                        onChange={(e) => change(b.id, { text: e.target.value })}
                        onKeyDown={(e) => e.key === 'Enter' && setOpen('')}
                        className={field}
                        data-testid="block-text"
                      />
                    </Label>
                    {spec.helpers.some((h) => h.on) && b.kind !== 'ask' && (
                      <Label label={tx('Qui le fait ?', 'Who does it?')}>
                        <select value={b.helper} onChange={(e) => change(b.id, { helper: e.target.value })} className={field}>
                          <option value="">{tx('L’agent lui-même', 'The agent itself')}</option>
                          {spec.helpers
                            .filter((h) => h.on)
                            .map((h) => (
                              <option key={h.id} value={h.id}>
                                {h.name}
                              </option>
                            ))}
                        </select>
                      </Label>
                    )}
                    {reads(b) && reads(flow[i - 1]) && (
                      <Check
                        checked={b.together}
                        onChange={(together) => change(b.id, { together })}
                        label={tx('En même temps que le bloc d’avant', 'At the same time as the block before')}
                      />
                    )}
                    <div className="flex flex-wrap gap-1.5">
                      <button type="button" disabled={i === 0} onClick={() => move(i, -1)} className={btn.secondary}>
                        <ArrowUp className="w-4 h-4" aria-hidden="true" /> {tx('Monter', 'Up')}
                      </button>
                      <button type="button" disabled={i === flow.length - 1} onClick={() => move(i, 1)} className={btn.secondary}>
                        <ArrowDown className="w-4 h-4" aria-hidden="true" /> {tx('Descendre', 'Down')}
                      </button>
                      <button type="button" onClick={() => set({ flow: flow.filter((x) => x.id !== b.id) })} className={btn.danger}>
                        <Trash2 className="w-4 h-4" aria-hidden="true" /> {tx('Retirer', 'Remove')}
                      </button>
                      <button type="button" onClick={() => setOpen('')} className={`${btn.ghost} ml-auto`}>
                        <X className="w-4 h-4" aria-hidden="true" /> {tx('Fermer', 'Close')}
                      </button>
                    </div>
                  </div>
                )}
              </div>
            </li>
          );
        })}
        {flow.length === 0 && (
          <li>
            <Link />
            <p className={`${panel} border-dashed p-5 text-center text-[13px] text-[var(--text-secondary)]`}>
              {tx(
                'Sans bloc, il suit seulement sa mission. Ajoutez un bloc pour décider de l’ordre.',
                'Without a block, it only follows its mission. Add a block to decide the order.'
              )}
            </p>
          </li>
        )}
      </ol>
      <aside className={`${panel} p-3.5`}>
        <h2 className="text-sm font-semibold text-[var(--text-primary)]">{tx('Ajouter un bloc', 'Add a block')}</h2>
        <ul className="mt-2 space-y-1">
          <li>
            <button
              type="button"
              onClick={() => (set({ task: { ...spec.task, on: true, prompt: spec.task.prompt || spec.mission } }), setOpen('trigger'))}
              className={`${btn.ghost} w-full !justify-start text-left`}
            >
              <CalendarClock className="w-4 h-4 shrink-0 text-[var(--accent)]" aria-hidden="true" />
              <span className="flex-1">
                <span className="block text-[var(--text-primary)]">{tx('Déclencheur', 'Trigger')}</span>
                <span className="block text-xs font-normal">{tx('Quand il se met au travail.', 'When it starts to work.')}</span>
              </span>
            </button>
          </li>
          {KINDS.map((k) => {
            const Icon = KIND_ICON[k];
            return (
              <li key={k}>
                <button
                  type="button"
                  data-add={k}
                  disabled={flow.length >= 12}
                  onClick={() => add(k)}
                  className={`${btn.ghost} w-full !justify-start text-left`}
                >
                  <Icon className="w-4 h-4 shrink-0 text-[var(--accent)]" aria-hidden="true" />
                  <span className="flex-1">
                    <span className="block text-[var(--text-primary)]">{kindLabel(k)}</span>
                    <span className="block text-xs font-normal">{kindHelp(k)}</span>
                  </span>
                  <Plus className="w-4 h-4 shrink-0" aria-hidden="true" />
                </button>
              </li>
            );
          })}
        </ul>
        <p className="mt-3 pt-3 border-t border-[var(--border-subtle)] text-xs text-[var(--text-secondary)]">
          {tx(
            'Quand il travaille seul, OpenLab fait les blocs un par un, dans cet ordre. Dans une discussion, ils lui servent de guide.',
            'When it works by itself, OpenLab runs the blocks one by one, in this order. In a conversation, they guide it.'
          )}
        </p>
      </aside>
    </div>
  );
};

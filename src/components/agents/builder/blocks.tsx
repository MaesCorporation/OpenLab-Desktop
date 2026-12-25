// The blocks of a section: closed, each one says in a line what is set in it; one is open at a time. Closing a block only
// hides it, so that nothing typed in it is lost.
import React, { createContext, useContext, useId, useRef, useState } from 'react';
import { ChevronDown, type LucideIcon } from 'lucide-react';
import { note } from './advanced/note';

interface Blocks {
  open: string;
  pick: (id: string) => void;
}
const Context = createContext<Blocks | null>(null);

const KEY = 'openlab.blocks';
/** Agents whose blocks are remembered, the oldest leaving first. */
const MANY = 80;
type Kept = Record<string, Record<string, string>>;
const read = (): Kept => {
  try {
    return JSON.parse(localStorage.getItem(KEY) || '{}') || {};
  } catch {
    return {};
  }
};

/**
 * The block open in a section, remembered for each agent. An agent that is not created yet starts from the main one.
 * @returns the block open, and what opens another one ('' closes them all)
 */
export function useOpenBlock(agent: string, section: string, main: string): [string, (id: string) => void] {
  const [now, setNow] = useState<Kept>(() => (agent ? read() : {}));
  const of = agent || 'new';
  const pick = (id: string) =>
    setNow((was) => {
      const next = { ...was, [of]: { ...was[of], [section]: id } };
      if (agent)
        try {
          const { [of]: mine, ...others } = { ...read(), [of]: next[of] };
          localStorage.setItem(KEY, JSON.stringify(Object.fromEntries([...Object.entries(others).slice(1 - MANY), [of, mine]])));
        } catch {
          // Not remembered: the page works all the same.
        }
      return next;
    });
  return [now[of]?.[section] ?? main, pick];
}

/** One block open at a time among those inside. */
export const BlockList: React.FC<{ open: string; onOpen: (id: string) => void; className?: string; children: React.ReactNode }> = ({
  open,
  onOpen,
  className = '',
  children,
}) => (
  <Context.Provider value={{ open, pick: onOpen }}>
    <div className={`space-y-2.5 ${className}`}>{children}</div>
  </Context.Provider>
);

interface BlockProps {
  id: string;
  title: string;
  help?: React.ReactNode;
  /** What is set in it, seen while it is closed. */
  value?: React.ReactNode;
  icon?: LucideIcon;
  testId?: string;
  action?: React.ReactNode;
  /** Something in it waits for the user. */
  warn?: boolean;
  /** Asks something outside: only made once it has been opened. */
  lazy?: boolean;
  children: React.ReactNode;
}

export const Block: React.FC<BlockProps> = ({ id, title, help, value, icon: Icon, testId, action, warn, lazy, children }) => {
  const blocks = useContext(Context)!;
  const body = useId();
  const open = blocks.open === id;
  const seen = useRef(false);
  if (open) seen.current = true;
  return (
    <section
      data-block={id}
      data-setting={id}
      data-testid={testId}
      data-open={open}
      className={`rounded-[var(--radius-panel)] border bg-[var(--bg-elevated)] ${open ? 'border-[var(--border-strong)]' : 'border-[var(--border-subtle)] hover:border-[var(--border-strong)]'}`}
    >
      <h3>
        <button
          type="button"
          aria-expanded={open}
          aria-controls={body}
          onClick={() => blocks.pick(open ? '' : id)}
          className="w-full min-h-14 flex items-center gap-3 px-4 py-2.5 text-left rounded-[var(--radius-panel)]"
        >
          {Icon && (
            <span
              className={`w-8 h-8 shrink-0 rounded-full flex items-center justify-center ${open ? 'bg-[color-mix(in_oklab,var(--accent)_12%,transparent)] text-[var(--accent)]' : 'bg-[var(--bg-surface)] text-[var(--text-secondary)]'}`}
            >
              <Icon className="w-4 h-4" aria-hidden="true" />
            </span>
          )}
          <span className="flex-1 min-w-0 flex flex-wrap items-center gap-x-4 gap-y-0.5">
            <span className="flex-1 min-w-48">
              <span className="block text-[13px] font-semibold text-[var(--text-primary)]">{title}</span>
              {help && <span className={`block font-normal ${note}`}>{help}</span>}
            </span>
            {!open && value !== undefined && value !== '' && (
              <span
                data-testid="block-value"
                className={`max-w-full sm:max-w-[45%] line-clamp-2 break-words sm:text-right text-xs font-normal ${warn ? 'text-[var(--warning)]' : 'text-[var(--text-secondary)]'}`}
              >
                {value}
              </span>
            )}
          </span>
          <ChevronDown className={`w-4 h-4 shrink-0 text-[var(--text-secondary)] ${open ? 'rotate-180' : ''}`} aria-hidden="true" />
        </button>
      </h3>
      <div id={body} hidden={!open}>
        {/* What is inside has no blocks of its own to open here, unless it says so. */}
        <Context.Provider value={null}>
          <div className="px-4 pb-5 pt-3 border-t border-[var(--border-subtle)] space-y-4">
            {action && <div className="flex flex-wrap justify-end gap-2">{action}</div>}
            {(!lazy || seen.current) && children}
          </div>
        </Context.Provider>
      </div>
    </section>
  );
};

export const useBlocks = () => useContext(Context);

/** Opens the block that holds an element. @returns false when it was already open */
export const openAround = (el: HTMLElement, pick: (id: string) => void) => {
  const closed = el.closest<HTMLElement>('[data-block][data-open=false]');
  if (!closed) return false;
  pick(closed.dataset.block!);
  return true;
};

// One search for every setting, at each level: it opens the right place, shows the setting, and changes nothing.
import React, { useState } from 'react';
import { Search } from 'lucide-react';
import { tx } from '../../../i18n';
import { entries, find, sections, type Entry } from './advanced/find';
import { note } from './advanced/note';

export const SettingSearch: React.FC<{ made: boolean; onGo: (e: Entry) => void }> = ({ made, onGo }) => {
  const [query, setQuery] = useState('');
  const [at, setAt] = useState(0);
  const [open, setOpen] = useState(false);
  const found = find(
    query,
    entries().filter((e) => made || !e.made)
  );
  const names = Object.fromEntries(sections().map((s) => [s.id, s.title]));
  const choose = (e: Entry) => (setOpen(false), setQuery(''), onGo(e));
  const shown = open && query.trim().length > 0;
  return (
    <div className="relative" onBlur={(e) => !e.currentTarget.contains(e.relatedTarget) && setOpen(false)}>
      <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-[var(--text-secondary)] pointer-events-none" aria-hidden="true" />
      <input
        type="search"
        role="combobox"
        aria-expanded={shown}
        aria-controls="adv-found"
        aria-activedescendant={shown && found[at] ? `adv-found-${at}` : undefined}
        aria-label={tx('Chercher un réglage', 'Search a setting')}
        data-testid="adv-search"
        value={query}
        placeholder={tx('Chercher un réglage : plafond, température, MCP, mémoire…', 'Search a setting: cap, temperature, MCP, memory…')}
        onFocus={() => setOpen(true)}
        onChange={(e) => (setQuery(e.target.value), setAt(0), setOpen(true))}
        onKeyDown={(e) => {
          if (e.key === 'Escape') return setOpen(false);
          const step = { ArrowDown: 1, ArrowUp: -1 }[e.key];
          if (step) setAt(Math.max(0, Math.min(found.length - 1, at + step)));
          else if (e.key === 'Enter' && found[at]) choose(found[at]);
          else return;
          e.preventDefault();
        }}
        className="w-full pl-9 pr-3 py-2 rounded-[var(--radius-control)] bg-[var(--bg-main)] border border-[var(--border-subtle)] text-[13px] text-[var(--text-primary)] placeholder-[var(--text-muted)]"
      />
      {shown && (
        <ul
          id="adv-found"
          role="listbox"
          data-testid="adv-found"
          aria-label={tx('Réglages trouvés', 'Settings found')}
          className="absolute z-20 inset-x-0 mt-1 p-1 rounded-[var(--radius-panel)] border border-[var(--border-subtle)] bg-[var(--bg-elevated)] shadow-lg"
        >
          {found.map((e, i) => (
            <li
              key={`${e.section}-${e.id}`}
              id={`adv-found-${i}`}
              role="option"
              aria-selected={i === at}
              data-entry={e.id}
              onMouseEnter={() => setAt(i)}
              // Before the field loses the focus, which closes the list.
              onMouseDown={(x) => (x.preventDefault(), choose(e))}
              onClick={() => choose(e)}
              className={`flex items-baseline gap-3 px-3 py-2 rounded-[var(--radius-control)] cursor-pointer text-[13px] text-[var(--text-primary)] ${i === at ? 'bg-[var(--bg-surface)]' : ''}`}
            >
              <span className="flex-1 min-w-0 truncate">{e.label}</span>
              <span className={note}>{names[e.section]}</span>
            </li>
          ))}
          {!found.length && <li className={`px-3 py-2 ${note}`}>{tx('Aucun réglage de ce nom.', 'No setting of that name.')}</li>}
        </ul>
      )}
    </div>
  );
};

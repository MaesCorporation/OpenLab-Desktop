// The first screen of the studies: one field, and the way in that its words point to. Everything else is under “More”.
import React, { useState } from 'react';
import { ArrowRight, BookOpen, Library, Plus, Users } from 'lucide-react';
import { tx } from '../../i18n';
import { btn, field } from '../ui';
import { ENTRIES, type Entry, entryFor } from './entries';

const EXAMPLES = () => [
  tx('Gérer les réservations de salles d’une association', 'Manage the room bookings of an association'),
  tx('Que dois-je respecter pour vendre un jouet en ligne ?', 'What rules must I follow to sell a toy online?'),
  tx('Un business plan pour une boulangerie', 'A business plan for a bakery'),
];

export const Start: React.FC<{ need?: string; entry?: Entry; onGo: (need: string, entry: Entry, own: boolean) => void; onPlace: (id: string) => void }> = ({
  need: first = '',
  entry: picked,
  onGo,
  onPlace,
}) => {
  const [need, setNeed] = useState(first);
  /** Chosen by the person: it no longer follows the words. */
  const [own, setOwn] = useState<Entry | ''>(picked || '');
  const entry = own || (need.trim().length > 3 ? entryFor(need) : '');
  const ready = need.trim().length >= 8;
  return (
    <form
      className="space-y-4"
      data-testid="studies-start"
      onSubmit={(e) => {
        e.preventDefault();
        if (ready && entry) onGo(need.trim(), entry, Boolean(own));
      }}
    >
      <div className="space-y-1.5">
        <label htmlFor="st-need" className="block text-base font-semibold text-[var(--text-primary)]">
          {tx('Que voulez-vous faire ?', 'What do you want to do?')}
        </label>
        <textarea
          id="st-need"
          rows={3}
          maxLength={4000}
          value={need}
          onChange={(e) => setNeed(e.target.value)}
          placeholder={tx('Écrivez-le avec vos mots, comme à un ami.', 'Write it in your own words, as to a friend.')}
          className={field}
          data-testid="need"
        />
        {!need && (
          <div className="flex flex-wrap items-center gap-1.5 text-xs text-[var(--text-secondary)]">
            <span>{tx('Par exemple :', 'For example:')}</span>
            {EXAMPLES().map((x) => (
              <button
                key={x}
                type="button"
                onClick={() => setNeed(x)}
                className="text-left px-2 py-1 min-h-6 rounded-md border border-[var(--border-subtle)] hover:text-[var(--text-primary)]"
              >
                {x}
              </button>
            ))}
          </div>
        )}
      </div>
      <fieldset>
        <legend className="sr-only">{tx('Comment', 'How')}</legend>
        <div className="grid gap-3 sm:grid-cols-[repeat(auto-fit,minmax(15rem,1fr))]">
          {ENTRIES().map(({ id, icon: Icon, name, does, plain }) => (
            <label
              key={id}
              className={`flex items-start gap-3 p-4 cursor-pointer rounded-[var(--radius-panel,12px)] border bg-[var(--bg-main)] focus-within:ring-2 focus-within:ring-[var(--accent)] ${entry === id ? 'border-[var(--accent)]' : 'border-[var(--border-subtle)] hover:border-[var(--border-strong)]'}`}
              data-entry={id}
            >
              <input type="radio" name="entry" value={id} checked={entry === id} onChange={() => setOwn(id)} className="sr-only" />
              <Icon className={`w-6 h-6 mt-0.5 shrink-0 ${entry === id ? 'text-[var(--accent)]' : 'text-[var(--text-secondary)]'}`} aria-hidden="true" />
              <span className="min-w-0">
                <span className="block text-sm font-semibold text-[var(--text-primary)]">{name}</span>
                <span className="block text-[13px] font-medium text-[var(--text-primary)]">{does}</span>
                <span className="block mt-1 text-[13px] text-[var(--text-secondary)]">{plain}</span>
                {entry === id && !own && (
                  <span className="block mt-1 text-xs text-[var(--accent)]">{tx('Proposé d’après vos mots', 'Suggested from your words')}</span>
                )}
              </span>
            </label>
          ))}
        </div>
      </fieldset>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <details data-testid="studies-more">
          <summary className="min-h-6 leading-6 text-[13px] text-[var(--text-secondary)] cursor-pointer w-fit">{tx('Plus', 'More')}</summary>
          <div className="flex flex-wrap gap-2 pt-2">
            <button type="button" onClick={() => onPlace('new')} className={btn.secondary} data-testid="new-study-button">
              <Plus className="w-4 h-4" aria-hidden="true" /> {tx('Nouvelle étude, avec tous les choix', 'New study, with every choice')}
            </button>
            <button type="button" onClick={() => onPlace('specialists')} className={btn.secondary} data-testid="my-specialists-open">
              <Users className="w-4 h-4" aria-hidden="true" /> {tx('Mes agents d’étude', 'My study agents')}
            </button>
            <button type="button" onClick={() => onPlace('recipes')} className={btn.secondary} data-testid="my-recipes-open">
              <BookOpen className="w-4 h-4" aria-hidden="true" /> {tx('Mes recettes', 'My recipes')}
            </button>
            <button type="button" onClick={() => onPlace('library')} className={btn.secondary} data-testid="library-open">
              <Library className="w-4 h-4" aria-hidden="true" /> {tx('Bibliothèque de sources', 'Source library')}
            </button>
          </div>
        </details>
        <button type="submit" disabled={!ready || !entry} className={btn.primary} data-testid="start-go">
          {tx('Continuer', 'Continue')} <ArrowRight className="w-4 h-4" aria-hidden="true" />
        </button>
      </div>
    </form>
  );
};

// The library of sources: what the studies read, kept once. What is offered again, what stays private and what to delete.
import React, { useEffect, useState } from 'react';
import { ArrowLeft, FileText, Globe, Loader2, Search, Trash2 } from 'lucide-react';
import type { LibraryItem, SourceLibraryView } from '../../types';
import { api } from '../../services/api';
import { tx } from '../../i18n';
import { Switch } from '../agents/builder/shared';
import { Sure } from '../dialog';
import { btn, EmptyState, field, panel, Screen } from '../ui';

const note = 'text-xs text-[var(--text-secondary)]';
const RELIABILITY = () => ({
  '': '',
  official: tx('Officiel', 'Official'),
  scientific: tx('Scientifique', 'Scientific'),
  press: tx('Presse', 'Press'),
  commercial: tx('Commercial', 'Commercial'),
  unknown: tx('Fiabilité inconnue', 'Reliability unknown'),
});
const day = (iso: string) => iso.slice(0, 10);

/** What deleting takes away, and what stays. */
const consequence = (x: LibraryItem) =>
  x.uses.length
    ? tx(
        `Utilisée dans : ${x.uses.map((u) => `« ${u.title} »`).join(', ')}. Ces études gardent leur copie et leurs rapports s’ouvrent toujours. Elle ne sera plus proposée aux suivantes.`,
        `Used in: ${x.uses.map((u) => `“${u.title}”`).join(', ')}. These studies keep their copy and their reports still open. It will not be offered to the next ones.`
      )
    : tx('Elle ne sera plus proposée aux études.', 'It will not be offered to studies any more.');

const Item: React.FC<{
  x: LibraryItem;
  onSave: (body: { collection?: string; tags?: string; kept?: boolean; shared?: boolean }) => void;
  onRemove: () => Promise<void>;
  onStudy: (id: string) => void;
}> = ({ x, onSave, onRemove, onStudy }) => {
  const [tags, setTags] = useState(x.tags);
  const [collection, setCollection] = useState(x.collection);
  const Icon = x.kind === 'web' ? Globe : FileText;
  const box = (checked: boolean, key: 'kept' | 'shared', text: string) => (
    <label className="flex items-center gap-2 min-h-6 text-[13px] text-[var(--text-primary)]">
      <input type="checkbox" checked={checked} onChange={(e) => onSave({ [key]: e.target.checked })} /> {text}
    </label>
  );
  return (
    <li className={`${panel} p-4 space-y-2`} data-testid="library-item">
      <div className="flex items-start gap-3">
        <Icon className="w-4 h-4 mt-1 text-[var(--text-secondary)] shrink-0" aria-hidden="true" />
        <div className="min-w-0 flex-1">
          {x.url ? (
            <a
              href={x.url}
              target="_blank"
              rel="noreferrer"
              className="block truncate leading-6 text-sm font-medium text-[var(--text-primary)] hover:underline"
            >
              {x.title}
            </a>
          ) : (
            <span className="block truncate leading-6 text-sm font-medium text-[var(--text-primary)]">{x.title}</span>
          )}
          <p className={note}>
            {[
              x.private && tx('Privé : reste dans son projet', 'Private: stays in its project'),
              x.base,
              RELIABILITY()[x.reliability],
              x.doaj && tx('revue en accès libre répertoriée par DOAJ', 'open access journal listed by DOAJ'),
              x.published && tx(`publié ${x.published}`, `published ${x.published}`),
              tx(`lu le ${day(x.read_at)}`, `read on ${day(x.read_at)}`),
              !x.valid && tx('trop ancien : sera relu', 'too old: will be read again'),
            ]
              .filter(Boolean)
              .join(' · ')}
          </p>
        </div>
        <Sure
          label={tx('Supprimer', 'Delete')}
          ariaLabel={tx(`Supprimer « ${x.title} »`, `Delete “${x.title}”`)}
          icon={<Trash2 className="w-4 h-4" aria-hidden="true" />}
          iconOnly
          consequence={consequence(x)}
          onConfirm={onRemove}
        />
      </div>
      <details>
        <summary className={`${note} cursor-pointer leading-6`}>{tx('Voir la fiche', 'See the card')}</summary>
        <p className="mt-1 text-[13px] whitespace-pre-wrap break-words text-[var(--text-primary)]">{x.card}</p>
      </details>
      {x.uses.length > 0 && (
        <p className={`${note} flex flex-wrap items-center gap-x-2`} data-testid="library-uses">
          {tx('Utilisé dans ces études :', 'Used in these studies:')}
          {x.uses.map((u, i) =>
            u.id ? (
              <button key={u.id} type="button" onClick={() => onStudy(u.id)} className="min-h-6 underline text-[var(--text-primary)] text-left">
                {u.title}
              </button>
            ) : (
              <span key={i}>
                {u.title} {tx('(supprimée)', '(deleted)')}
              </span>
            )
          )}
        </p>
      )}
      <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
        <input
          className={`${field} flex-1 basis-40`}
          value={collection}
          list="library-collections"
          placeholder={tx('Collection', 'Collection')}
          aria-label={tx(`Collection de « ${x.title} »`, `Collection of “${x.title}”`)}
          onChange={(e) => setCollection(e.target.value)}
          onBlur={() => collection !== x.collection && onSave({ collection })}
          onKeyDown={(e) => e.key === 'Enter' && onSave({ collection })}
        />
        <input
          className={`${field} flex-1 basis-40`}
          value={tags}
          placeholder={tx('Étiquettes (avec des virgules)', 'Tags (with commas)')}
          aria-label={tx(`Étiquettes de « ${x.title} »`, `Tags of “${x.title}”`)}
          onChange={(e) => setTags(e.target.value)}
          onBlur={() => tags !== x.tags && onSave({ tags })}
          onKeyDown={(e) => e.key === 'Enter' && onSave({ tags })}
        />
        {box(x.kept, 'kept', tx('Garder même sans étude', 'Keep even without a study'))}
        {x.private && box(x.shared, 'shared', tx('Autoriser toutes mes études à le lire', 'Let all my studies read it'))}
      </div>
    </li>
  );
};

export const SourceLibrary: React.FC<{ onBack: () => void; onStudy: (id: string) => void }> = ({ onBack, onStudy }) => {
  const [view, setView] = useState<SourceLibraryView | null>(null);
  const [q, setQ] = useState('');
  const [collection, setCollection] = useState('');
  const [busy, setBusy] = useState(false);
  const [said, setSaid] = useState('');
  const show = async (ask: Promise<SourceLibraryView>) => {
    try {
      const v = await ask;
      setView(v);
      if (v.added !== undefined) setSaid(tx(`${v.added} source(s) ajoutée(s) depuis vos études.`, `${v.added} source(s) added from your studies.`));
    } catch (e: any) {
      setSaid(e.message || String(e));
    }
  };
  useEffect(() => {
    api.sourceLibrary().then(setView, (e) => setSaid(e.message || String(e)));
  }, []);
  const feed = async () => {
    setBusy(true);
    await show(api.searchLibrary({ q, feed: true }));
    setBusy(false);
  };
  const items = view?.items.filter((x) => !collection || x.collection === collection) || [];
  return (
    <Screen
      title={tx('Bibliothèque de sources', 'Source library')}
      context={tx(
        'Les pages et les documents lus par vos études, gardés une fois et proposés à la suivante avant le web. Un document à vous reste dans son projet.',
        'The pages and documents your studies read, kept once and offered to the next one before the web. A document of yours stays in its project.'
      )}
      actions={
        <button type="button" onClick={onBack} className={btn.secondary}>
          <ArrowLeft className="w-4 h-4" aria-hidden="true" /> {tx('Études', 'Studies')}
        </button>
      }
      width="max-w-5xl"
      testId="source-library"
    >
      {view && (
        <div className="space-y-4">
          <div className={`${panel} p-4 space-y-3`}>
            <div className="flex items-center gap-2">
              <Switch
                on={view.offer}
                onChange={(offer) => void show(api.searchLibrary({ q, offer }))}
                label={tx('Proposer ces sources aux prochaines études', 'Offer these sources to the next studies')}
                testId="library-offer"
              />
              <span className="text-[13px] text-[var(--text-primary)]" aria-hidden="true">
                {tx('Proposer ces sources aux prochaines études', 'Offer these sources to the next studies')}
              </span>
            </div>
            <div className="flex items-center gap-2">
              <Switch
                on={view.meaning}
                onChange={(meaning) => void show(api.searchLibrary({ q, meaning }))}
                label={tx('Chercher aussi par le sens', 'Search by meaning too')}
                testId="library-meaning"
              />
              <span className="text-[13px] text-[var(--text-primary)]" aria-hidden="true">
                {tx('Chercher aussi par le sens', 'Search by meaning too')}
              </span>
            </div>
            {view.meaning && !view.meaningReady && (
              <p className={note}>
                {tx(
                  'Aucun modèle de recherche par le sens sur cet ordinateur n’est réglé pour les projets : la recherche reste par les mots.',
                  'No local model for search by meaning is set for projects: the search stays by words.'
                )}
              </p>
            )}
            <div className="flex flex-wrap items-center gap-2">
              <button type="button" onClick={feed} disabled={busy} className={btn.secondary} data-testid="library-feed">
                {busy && <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" />}
                {tx('Ajouter les sources de mes études précédentes', 'Add the sources of my earlier studies')}
              </button>
              <p className={note} role="status">
                {said}
              </p>
            </div>
          </div>
          <form
            role="search"
            className="flex flex-wrap items-center gap-2"
            onSubmit={(e) => {
              e.preventDefault();
              void show(api.searchLibrary({ q }));
            }}
          >
            <input
              className={`${field} flex-1 basis-60`}
              value={q}
              onChange={(e) => setQ(e.target.value)}
              placeholder={tx('Chercher dans les sources', 'Search the sources')}
              aria-label={tx('Chercher dans les sources', 'Search the sources')}
            />
            {view.collections.length > 0 && (
              <select className={field} value={collection} onChange={(e) => setCollection(e.target.value)} aria-label={tx('Collection', 'Collection')}>
                <option value="">{tx('Toutes les collections', 'All collections')}</option>
                {view.collections.map((c) => (
                  <option key={c}>{c}</option>
                ))}
              </select>
            )}
            <button type="submit" className={btn.secondary}>
              <Search className="w-4 h-4" aria-hidden="true" /> {tx('Chercher', 'Search')}
            </button>
          </form>
          <datalist id="library-collections">
            {view.collections.map((c) => (
              <option key={c} value={c} />
            ))}
          </datalist>
          {items.length ? (
            <ul className="space-y-3">
              {items.map((x) => (
                <Item
                  key={x.id}
                  x={x}
                  onStudy={onStudy}
                  onSave={(body) => void show(api.saveLibraryItem(x.id, { ...body, q }))}
                  onRemove={() => show(api.removeLibraryItem(x.id))}
                />
              ))}
            </ul>
          ) : (
            <EmptyState
              icon={<Search className="w-7 h-7" />}
              title={view.total ? tx('Aucune source ne correspond', 'No source matches') : tx('La bibliothèque est vide', 'The library is empty')}
            />
          )}
        </div>
      )}
    </Screen>
  );
};

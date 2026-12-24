// What a finished study can still give: its facts, one line each, and the results made from them, without a new search. On a
// result: the study it comes from, and what it lacks, searched one point at a time.
import React, { useEffect, useState } from 'react';
import { ArrowLeft, Check, CircleDot, FilePlus2, Lightbulb, Loader2, Pencil, Search } from 'lucide-react';
import type { RecipeChoice, ResearchCatalog, ResearchFact, ResearchStudy } from '../../types';
import { api } from '../../services/api';
import { tx } from '../../i18n';
import { btn, field, panel } from '../ui';
import { Cite } from './Coverage';
import { DueMark } from './Due';
import { RecipeAsks } from './Recipe';
import { statusLabel } from './shared';

const card = `${panel} bg-[var(--bg-main)] p-4 space-y-3`;
const STATES = () => ({
  checked: { icon: Check, tone: 'text-[var(--success)]', name: tx('Vérifié', 'Checked') },
  unverified: { icon: CircleDot, tone: 'text-[var(--warning)]', name: tx('Non vérifié', 'Not verified') },
  hypothesis: { icon: Lightbulb, tone: 'text-[var(--text-secondary)]', name: tx('Hypothèse', 'Hypothesis') },
});
const FIRST = 12;

/** Another value for a fact, with where it comes from: written by the user, or taken from another fact of the study. */
const FactEdit: React.FC<{ fact: ResearchFact; facts: ResearchFact[]; busy: boolean; onSave: (body: object) => Promise<string>; onClose: () => void }> = ({
  fact,
  facts,
  busy,
  onSave,
  onClose,
}) => {
  const [value, setValue] = useState('');
  const [why, setWhy] = useState('');
  const [by, setBy] = useState('');
  const [error, setError] = useState('');
  const others = facts.filter((f) => f.n !== fact.n && f.value !== null && f.how !== 'sum' && f.unit === fact.unit && f.unit && f.value !== fact.value);
  const id = `fact-${fact.n}`;
  return (
    <form
      className="mt-2 space-y-2 max-w-md"
      data-testid="fact-edit"
      onSubmit={(e) => {
        e.preventDefault();
        void onSave(by ? { n: fact.n, by: Number(by) } : { n: fact.n, value, why }).then(setError);
      }}
    >
      {others.length > 0 && (
        <div>
          <label htmlFor={`${id}-by`} className="block text-xs text-[var(--text-secondary)]">
            {tx('Reprendre un fait de l’étude', 'Take a fact of the study')}
          </label>
          <select id={`${id}-by`} value={by} onChange={(e) => setBy(e.target.value)} className={field}>
            <option value="">{tx('Non, j’écris la valeur', 'No, I write the value')}</option>
            {others.map((f) => (
              <option key={f.n} value={f.n}>
                {f.shown} · {f.label.slice(0, 80)}
              </option>
            ))}
          </select>
        </div>
      )}
      {!by && (
        <>
          <div>
            <label htmlFor={`${id}-value`} className="block text-xs text-[var(--text-secondary)]">
              {tx('Nouvelle valeur', 'New value')} {fact.unit && `(${fact.unit})`}
            </label>
            <input id={`${id}-value`} value={value} onChange={(e) => setValue(e.target.value)} inputMode="decimal" autoFocus className={field} />
          </div>
          <div>
            <label htmlFor={`${id}-why`} className="block text-xs text-[var(--text-secondary)]">
              {tx('D’où vient-elle ? (devis, page, votre choix)', 'Where does it come from? (quote, page, your choice)')}
            </label>
            <input id={`${id}-why`} value={why} onChange={(e) => setWhy(e.target.value)} maxLength={300} className={field} />
          </div>
        </>
      )}
      <div className="flex flex-wrap gap-2">
        <button type="submit" disabled={busy || !(by || (value.trim() && why.trim()))} className={btn.primary} data-testid="fact-save">
          {busy && <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" />} {tx('Enregistrer', 'Save')}
        </button>
        <button type="button" onClick={onClose} className={btn.secondary}>
          {tx('Annuler', 'Cancel')}
        </button>
      </div>
      <p className="text-xs text-[var(--text-secondary)]">
        {tx(
          'Les résultats qui l’utilisent seront signalés. Aucun ne change sans votre accord.',
          'The results that use it will be marked. None changes without your agreement.'
        )}
      </p>
      {error && (
        <p role="alert" className="text-[13px] text-[var(--danger)]">
          {error}
        </p>
      )}
    </form>
  );
};

/** The facts, read when they are opened. */
const Facts: React.FC<Pick<Props, 'study' | 'busy' | 'onAct'>> = ({ study, busy, onAct }) => {
  const [edited, setEdited] = useState(0);
  const [facts, setFacts] = useState<ResearchFact[] | null>(null);
  const [error, setError] = useState('');
  const [all, setAll] = useState(false);
  const [open, setOpen] = useState(false);
  useEffect(() => {
    if (!open) return;
    let live = true;
    api
      .researchFacts(study.id)
      .then((r) => live && setFacts(r.facts))
      .catch((e) => live && setError(e.message || String(e)));
    return () => {
      live = false;
    };
  }, [open, study.id, study.updated_at]);
  const states = STATES();
  const count = (s: ResearchFact['status']) => facts?.filter((f) => f.status === s).length || 0;
  return (
    <details onToggle={(e) => setOpen(e.currentTarget.open)} className="border-t border-[var(--border-subtle)] pt-2" data-testid="facts">
      <summary className="min-h-6 cursor-pointer text-[13px] font-medium text-[var(--text-primary)]">{tx('Faits de l’étude', 'Facts of the study')}</summary>
      {error && (
        <p role="alert" className="pt-2 text-[13px] text-[var(--danger)]">
          {error}
        </p>
      )}
      {facts && !facts.length && (
        <p className="pt-2 text-[13px] text-[var(--text-secondary)]">
          {tx('Aucun fait : rien dans le rapport n’a été comparé à une source.', 'No fact: nothing in the report was compared with a source.')}
        </p>
      )}
      {facts && facts.length > 0 && (
        <>
          <p className="py-2 text-xs text-[var(--text-secondary)]">
            {tx(
              `Vérifiés : ${count('checked')}, non vérifiés : ${count('unverified')}, hypothèses : ${count('hypothesis')}. Chaque résultat reprend ces chiffres, sans les recopier à la main.`,
              `Checked: ${count('checked')}, not verified: ${count('unverified')}, hypotheses: ${count('hypothesis')}. Each result takes these figures, without copying them by hand.`
            )}
          </p>
          <ul className="divide-y divide-[var(--border-subtle)]">
            {(all ? facts : facts.slice(0, FIRST)).map((f) => {
              const { icon: Icon, tone, name } = states[f.status];
              return (
                <li key={f.n} className="py-2 grid gap-x-4 gap-y-1 sm:grid-cols-[8.5rem_1fr_auto] items-start text-[13px]" data-status={f.status}>
                  <span className="flex items-center gap-1.5 text-xs text-[var(--text-primary)] min-h-6">
                    <Icon className={`w-4 h-4 shrink-0 ${tone}`} aria-hidden="true" /> {name}
                  </span>
                  <span className="min-w-0 text-[var(--text-primary)]">
                    {f.value !== null && <strong className="font-semibold">{f.shown}</strong>}
                    {f.value !== null && ' · '}
                    {f.label}
                    {f.date && <span className="text-xs text-[var(--text-secondary)]"> ({f.date})</span>}
                    {f.why && <span className="block text-xs text-[var(--text-secondary)]">{f.why}</span>}
                    {f.was && f.was !== f.shown && (
                      <span className="block text-xs text-[var(--text-secondary)]">
                        {tx('Avant :', 'Before:')} {f.was}
                      </span>
                    )}
                    {f.passage && (
                      <details className="text-xs text-[var(--text-secondary)]">
                        <summary
                          className="min-h-6 leading-6 cursor-pointer w-fit"
                          aria-label={tx(`Passage de la source : ${f.label}`, `Passage of the source: ${f.label}`)}
                        >
                          {tx('Passage de la source', 'Passage of the source')}
                        </summary>
                        <blockquote className="border-l-2 border-[var(--border-subtle)] pl-3 whitespace-pre-line">{f.passage}</blockquote>
                      </details>
                    )}
                    {edited === f.n && (
                      <FactEdit
                        fact={f}
                        facts={facts}
                        busy={busy}
                        onClose={() => setEdited(0)}
                        onSave={async (body) => {
                          let failed = '';
                          const saved = await onAct(
                            api.changeResearch(study.id, 'fact', body).catch((e) => {
                              failed = e.message || String(e);
                              return api.getResearch(study.id);
                            })
                          );
                          if (saved && !failed) setEdited(0);
                          return failed;
                        }}
                      />
                    )}
                  </span>
                  <span className="flex items-center gap-1">
                    {f.sources.map((n) => (
                      <Cite key={n} n={n} study={study} />
                    ))}
                    {f.value !== null && f.how !== 'sum' && edited !== f.n && (
                      <button
                        type="button"
                        onClick={() => setEdited(f.n)}
                        className={btn.icon}
                        title={tx('Changer cette valeur', 'Change this value')}
                        aria-label={tx(`Changer cette valeur : ${f.shown}, ${f.label}`, `Change this value: ${f.shown}, ${f.label}`)}
                        data-testid="fact-change"
                      >
                        <Pencil className="w-4 h-4" aria-hidden="true" />
                      </button>
                    )}
                  </span>
                </li>
              );
            })}
          </ul>
          {facts.length > FIRST && !all && (
            <button type="button" onClick={() => setAll(true)} className={btn.ghost}>
              {tx(`Tout afficher (${facts.length})`, `Show all (${facts.length})`)}
            </button>
          )}
        </>
      )}
    </details>
  );
};

type Props = {
  study: ResearchStudy;
  catalog: ResearchCatalog | null;
  busy: boolean;
  onAct: (p: Promise<{ study: ResearchStudy }>) => Promise<ResearchStudy | null>;
  onOpen: (id: string) => void;
};

/** What a result lacks, each point with its own search. */
const Missing: React.FC<Props & { points: string[] }> = ({ study, busy, points, onOpen, onAct }) => {
  const [error, setError] = useState('');
  const { home } = study;
  const asked = home?.points || [];
  const working = home?.status === 'running';
  const search = async (ask: string) => {
    setError('');
    try {
      await api.changeResearch(study.id, 'point', { ask });
    } catch (e: any) {
      setError(e.message || String(e));
    }
    // The answer is the study that searches: this screen stays on the result, and is read again.
    await onAct(api.getResearch(study.id));
  };
  // The study that searches is another one: its changes are followed from here.
  useEffect(() => {
    if (!home) return;
    let wait: ReturnType<typeof setTimeout> | undefined;
    const on = (e: Event) => {
      if ((e as CustomEvent).detail !== home.id) return;
      clearTimeout(wait);
      wait = setTimeout(() => void onAct(api.getResearch(study.id)), 400);
    };
    window.addEventListener('openlab:research', on);
    return () => {
      clearTimeout(wait);
      window.removeEventListener('openlab:research', on);
    };
  }, [home?.id, study.id]);
  if (!points.length) return null;
  return (
    <div className="space-y-2" data-testid="missing">
      <h3 className="text-[13px] font-medium text-[var(--text-primary)]">{tx('Ce qui manque à ce résultat', 'What this result lacks')}</h3>
      <ul className="space-y-1.5">
        {points.map((p) => {
          const done = asked.filter((x) => x.ask === p).at(-1);
          return (
            <li key={p} className="flex flex-wrap items-center justify-between gap-2 text-[13px] text-[var(--text-primary)]">
              <span className="flex-1 basis-72">{p}</span>
              {done && !done.done ? (
                <span role="status" className="inline-flex items-center gap-1.5 text-xs text-[var(--text-secondary)]">
                  <Loader2 className="w-3.5 h-3.5 animate-spin" aria-hidden="true" /> {tx('Recherche en cours…', 'Searching…')}
                </span>
              ) : done?.facts.length ? (
                <span role="status" className="inline-flex items-center gap-1.5 text-xs text-[var(--text-primary)]">
                  <Check className="w-3.5 h-3.5 text-[var(--success)]" aria-hidden="true" />{' '}
                  {tx(`${done.facts.length} fait(s) trouvé(s)`, `${done.facts.length} fact(s) found`)}
                </span>
              ) : (
                <>
                  {done && (
                    <span role="status" className="text-xs text-[var(--text-secondary)]">
                      {tx('Aucun chiffre trouvé.', 'No figure found.')}
                    </span>
                  )}
                  {home?.searches && (
                    <button
                      type="button"
                      disabled={busy || working}
                      onClick={() => void search(p)}
                      className={btn.secondary}
                      aria-label={tx(`Chercher seulement ce point : ${p}`, `Search only this point: ${p}`)}
                      data-testid="search-point"
                    >
                      <Search className="w-4 h-4" aria-hidden="true" /> {tx('Chercher ce point', 'Search this point')}
                    </button>
                  )}
                </>
              )}
            </li>
          );
        })}
      </ul>
      {home?.searches && (
        <p className="text-xs text-[var(--text-secondary)]">
          {tx(
            'Seul ce point est cherché, là où l’étude cherche déjà. Le reste de l’étude n’est pas refait. Refaites ensuite ce résultat avec le bouton du haut.',
            'Only this point is searched, where the study already searches. The rest of the study is not done again. Then make this result again with the button at the top.'
          )}{' '}
          {asked.length > 0 && (
            <button type="button" onClick={() => onOpen(home.id)} className="min-h-6 underline text-[var(--text-primary)]">
              {tx('Voir la recherche', 'See the search')}
            </button>
          )}
        </p>
      )}
      {error && (
        <p role="alert" className="text-[13px] text-[var(--danger)]">
          {error}
        </p>
      )}
    </div>
  );
};

export const Results: React.FC<Props> = (props) => {
  const { study, catalog, busy, onAct, onOpen } = props;
  const [choice, setChoice] = useState<RecipeChoice | null>(null);
  if (!['done', 'stopped'].includes(study.status) || !(study.markdown || study.outcomes)) return null;
  const missing = study.report.build?.missing || [];
  if (study.from_id)
    return (
      <section className={card} data-testid="result-of" aria-label={tx('D’où vient ce résultat', 'Where this result comes from')}>
        <p className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[13px] text-[var(--text-primary)]">
          <span>
            {tx(
              `Fait à partir des faits de l’étude « ${study.use.from?.title} », sans nouvelle recherche.`,
              `Made from the facts of the study “${study.use.from?.title}”, without a new search.`
            )}
          </span>
          {study.home && (
            <button type="button" onClick={() => onOpen(study.home!.id)} className={btn.ghost} data-testid="open-home">
              <ArrowLeft className="w-4 h-4" aria-hidden="true" /> {tx('Ouvrir l’étude', 'Open the study')}
            </button>
          )}
        </p>
        <Missing {...props} points={missing} />
        <Facts study={study} busy={busy} onAct={onAct} />
      </section>
    );
  const recipes = (catalog?.recipes || []).filter((r) => !r.outline);
  const recipe = recipes.find((r) => r.id === choice?.id);
  const nameOf = (id: string) => catalog?.recipes?.find((r) => r.id === id)?.name || tx('Résultat', 'Result');
  // Those that were ticked have their place above.
  const made = (study.made_from || []).filter((r) => !study.outcomes?.some((o) => o.study === r.id));
  return (
    <section className={card} data-testid="results" aria-label={tx('Autres résultats de cette étude', 'Other results of this study')}>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex-1 basis-72">
          <h2 className="text-sm font-semibold text-[var(--text-primary)]">{tx('Autres résultats de cette étude', 'Other results of this study')}</h2>
          <p className="text-[13px] text-[var(--text-secondary)]">
            {tx('Les mêmes chiffres, sans nouvelle recherche.', 'The same figures, without a new search.')}
          </p>
        </div>
        {!choice && recipes.length > 0 && (
          <button
            type="button"
            onClick={() => setChoice({ id: recipes.find((r) => r.id === 'business-plan')?.id || recipes[0].id, answers: {} })}
            className={btn.primary}
            data-testid="result-new"
          >
            <FilePlus2 className="w-4 h-4" aria-hidden="true" /> {tx('Créer un autre résultat', 'Create another result')}
          </button>
        )}
      </div>
      {choice && recipe && (
        <div className="space-y-3 border-t border-[var(--border-subtle)] pt-3" data-testid="result-choice">
          <fieldset className="space-y-2">
            <legend className="text-[13px] font-medium text-[var(--text-primary)]">{tx('Que voulez-vous recevoir ?', 'What do you want to receive?')}</legend>
            <div className="grid gap-2 sm:grid-cols-2 xl:grid-cols-3">
              {recipes.map((r) => (
                <label
                  key={r.id}
                  className={`flex items-start gap-2 p-2.5 cursor-pointer rounded-[var(--radius-control)] border text-[13px] ${r.id === choice.id ? 'border-[var(--accent)]' : 'border-[var(--border-subtle)]'}`}
                >
                  <input
                    type="radio"
                    name="result"
                    value={r.id}
                    checked={r.id === choice.id}
                    onChange={() => setChoice({ id: r.id, answers: {} })}
                    className="mt-1 w-4 h-4 accent-[var(--accent)]"
                  />
                  <span>
                    <span className="block font-medium text-[var(--text-primary)]">{r.name}</span>
                    <span className="block text-xs text-[var(--text-secondary)]">{r.gives}</span>
                  </span>
                </label>
              ))}
            </div>
          </fieldset>
          <p className="text-xs text-[var(--text-secondary)]">
            {recipe.help} {recipe.limits}
          </p>
          <RecipeAsks recipe={recipe} choice={choice} onChange={setChoice} />
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              disabled={busy}
              onClick={async () => {
                const made = await onAct(api.changeResearch(study.id, 'result', { recipe: choice }));
                if (made) onOpen(made.id);
              }}
              className={btn.primary}
              data-testid="result-create"
            >
              {busy && <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" />} {tx('Créer', 'Create')}
            </button>
            <button type="button" onClick={() => setChoice(null)} className={btn.secondary}>
              {tx('Annuler', 'Cancel')}
            </button>
          </div>
        </div>
      )}
      {made.length > 0 && (
        <ul className="divide-y divide-[var(--border-subtle)] border-t border-[var(--border-subtle)]" data-testid="results-made">
          {made.map((r) => (
            <li key={r.id}>
              <button
                type="button"
                onClick={() => onOpen(r.id)}
                className="w-full min-h-6 py-2 flex flex-wrap items-center justify-between gap-2 text-left text-[13px] text-[var(--text-primary)] hover:underline"
              >
                <span className="flex flex-wrap items-center gap-x-3">
                  {nameOf(r.recipe)} {r.due && <DueMark />}
                </span>
                <span className="text-xs text-[var(--text-secondary)]">
                  {r.awaiting === 'sheet' ? tx('Fiche à valider', 'Sheet to validate') : statusLabel(r.status)}
                  {r.missing.length > 0 && ` · ${tx(`${r.missing.length} point(s) à chercher`, `${r.missing.length} point(s) to search`)}`}
                </span>
              </button>
            </li>
          ))}
        </ul>
      )}
      <Facts study={study} busy={busy} onAct={onAct} />
    </section>
  );
};

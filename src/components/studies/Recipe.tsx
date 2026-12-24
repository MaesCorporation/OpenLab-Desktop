// What the study must give. The usual report is the default; what the subject seems to want is proposed, and the user decides.
import React, { useEffect, useRef, useState } from 'react';
import { ArrowDown, ArrowUp, Loader2, Plus, X } from 'lucide-react';
import type { OutlinePart, RecipeChoice, ResearchRecipe } from '../../types';
import { api } from '../../services/api';
import { tx } from '../../i18n';
import { btn, field, panel } from '../ui';

const [LEAST, MOST] = [6, 15];
export const outlineReady = (r: ResearchRecipe | undefined, c: RecipeChoice | null) =>
  !r?.outline || (c?.outline?.filter((p) => p.title.trim()).length || 0) >= LEAST;

/** What the words of the subject want: chosen when they leave no doubt, else a question. The user's own choice is never changed. */
export function useRecipe(first = '') {
  const [choice, setChoice] = useState<RecipeChoice | null>(first ? { id: first, answers: {} } : null);
  const [doubt, setDoubt] = useState<string[]>([]);
  const asked = useRef('');
  const own = useRef(Boolean(first));
  const ask = async (question: string) => {
    if (asked.current === question.trim()) return;
    asked.current = question.trim();
    const r = await api.proposeRecipe(question).catch(() => null);
    if (asked.current !== question.trim() || own.current) return;
    setDoubt(r?.wanted && !r.wanted.sure ? r.wanted.recipes : []);
    setChoice(r?.wanted?.recipe ? { id: r.wanted.recipe, answers: {} } : null);
  };
  const choose = (c: RecipeChoice | null) => {
    own.current = true;
    setDoubt([]);
    setChoice(c);
  };
  return { choice, doubt, ask, choose };
}

const Outline: React.FC<{ parts: OutlinePart[] | undefined; busy: boolean; onChange: (p: OutlinePart[]) => void }> = ({ parts = [], busy, onChange }) => {
  const put = (i: number, patch: Partial<OutlinePart>) => onChange(parts.map((p, k) => (k === i ? { ...p, ...patch } : p)));
  const move = (i: number, by: number) => {
    const next = [...parts];
    [next[i], next[i + by]] = [next[i + by], next[i]];
    onChange(next);
  };
  if (busy)
    return (
      <p role="status" className="flex items-center gap-2 text-[13px] text-[var(--text-secondary)]" data-testid="outline-busy">
        <Loader2 className="w-4 h-4 animate-spin shrink-0" aria-hidden="true" /> {tx('Le modèle prépare un sommaire…', 'The model prepares an outline…')}
      </p>
    );
  return (
    <div className="space-y-2" data-testid="outline">
      <h3 className="text-[13px] font-medium text-[var(--text-primary)]">
        {tx('Sommaire', 'Outline')}{' '}
        <span className="font-normal text-[var(--text-secondary)]">
          {tx(`${parts.length} parties, de ${LEAST} à ${MOST}`, `${parts.length} parts, from ${LEAST} to ${MOST}`)}
        </span>
      </h3>
      <ol className="space-y-2">
        {parts.map((p, i) => (
          <li key={i} className="flex items-start gap-2">
            <span className="w-6 pt-2 text-right text-[13px] text-[var(--text-secondary)]" aria-hidden="true">
              {i + 1}.
            </span>
            <div className="flex-1 min-w-0 space-y-1">
              <input
                value={p.title}
                maxLength={90}
                onChange={(e) => put(i, { title: e.target.value })}
                aria-label={tx(`Titre de la partie ${i + 1}`, `Title of part ${i + 1}`)}
                className={field}
              />
              <input
                value={p.asks.join(' ; ')}
                maxLength={600}
                onChange={(e) => put(i, { asks: e.target.value.split(/\s*;\s?/) })}
                aria-label={tx(`Questions de la partie ${i + 1}, séparées par des points-virgules`, `Questions of part ${i + 1}, separated by semicolons`)}
                placeholder={tx('Ses questions, séparées par « ; »', 'Its questions, separated by “;”')}
                className={`${field} !py-1 !text-xs`}
              />
            </div>
            <span className="flex pt-1">
              <button
                type="button"
                disabled={!i}
                onClick={() => move(i, -1)}
                aria-label={tx(`Monter la partie ${i + 1}`, `Move part ${i + 1} up`)}
                className={btn.icon}
              >
                <ArrowUp className="w-3.5 h-3.5" aria-hidden="true" />
              </button>
              <button
                type="button"
                disabled={i === parts.length - 1}
                onClick={() => move(i, 1)}
                aria-label={tx(`Descendre la partie ${i + 1}`, `Move part ${i + 1} down`)}
                className={btn.icon}
              >
                <ArrowDown className="w-3.5 h-3.5" aria-hidden="true" />
              </button>
              <button
                type="button"
                disabled={parts.length <= LEAST}
                onClick={() => onChange(parts.filter((_p, k) => k !== i))}
                aria-label={tx(`Retirer la partie ${i + 1}`, `Remove part ${i + 1}`)}
                className={btn.icon}
              >
                <X className="w-3.5 h-3.5" aria-hidden="true" />
              </button>
            </span>
          </li>
        ))}
      </ol>
      <button
        type="button"
        disabled={parts.length >= MOST}
        onClick={() => onChange([...parts, { title: '', asks: [] }])}
        className={btn.secondary}
        data-testid="outline-add"
      >
        <Plus className="w-4 h-4" aria-hidden="true" /> {tx('Ajouter une partie', 'Add a part')}
      </button>
    </div>
  );
};

/** The two questions of a recipe, at most. */
export const RecipeAsks: React.FC<{ recipe: ResearchRecipe; choice: RecipeChoice; onChange: (c: RecipeChoice) => void }> = ({ recipe, choice, onChange }) =>
  recipe.ask.length > 0 ? (
    <div className="grid gap-3 sm:grid-cols-2">
      {recipe.ask.map((q) => (
        <label key={q.id} className="block text-[13px] font-medium text-[var(--text-primary)]">
          {q.text} <span className="font-normal text-[var(--text-secondary)]">{tx('(facultatif)', '(optional)')}</span>
          <input
            value={choice.answers[q.id] || ''}
            maxLength={300}
            placeholder={q.hint}
            onChange={(e) => onChange({ ...choice, answers: { ...choice.answers, [q.id]: e.target.value } })}
            className={`${field} mt-1.5`}
            data-testid={`recipe-ask-${q.id}`}
          />
        </label>
      ))}
    </div>
  ) : null;

export const RecipePicker: React.FC<{
  recipes: ResearchRecipe[];
  choice: RecipeChoice | null;
  doubt: string[];
  question: string;
  documents: string[];
  model: string;
  onChange: (c: RecipeChoice | null) => void;
}> = ({ recipes, choice, doubt, question, documents, model, onChange }) => {
  const [busy, setBusy] = useState(false);
  const recipe = recipes.find((r) => r.id === choice?.id);
  const now = useRef(choice);
  now.current = choice;
  useEffect(() => {
    if (!recipe?.outline || choice?.outline) return;
    let live = true;
    setBusy(true);
    api
      .proposeOutline({ question, documents, model })
      .then((r) => live && now.current?.id === recipe.id && onChange({ ...now.current, outline: r.parts }))
      .catch(() => {})
      .finally(() => live && setBusy(false));
    return () => {
      live = false;
    };
  }, [recipe?.id]);
  const names = doubt.map((id) => recipes.find((r) => r.id === id)).filter((r) => r !== undefined);
  return (
    <section className={`${panel} p-4 space-y-3`} data-testid="recipe" aria-label={tx('Ce que vous voulez recevoir', 'What you want to receive')}>
      {names.length > 0 && (
        <div className="space-y-2" role="group" aria-label={tx('Une question', 'One question')} data-testid="recipe-doubt">
          <p className="text-[13px] text-[var(--text-primary)]">{tx('Que voulez-vous recevoir à la fin ?', 'What do you want to receive at the end?')}</p>
          <div className="flex flex-wrap gap-2">
            {names.map((r) => (
              <button key={r.id} type="button" onClick={() => onChange({ id: r.id, answers: {} })} className={btn.secondary}>
                {r.name}
              </button>
            ))}
            <button type="button" onClick={() => onChange(null)} className={btn.secondary}>
              {tx('Un rapport', 'A report')}
            </button>
          </div>
        </div>
      )}
      <label className="block text-[13px] font-medium text-[var(--text-primary)] max-w-md">
        {tx('Résultat', 'Result')}
        <select
          value={choice?.id || ''}
          onChange={(e) => onChange(e.target.value ? { id: e.target.value, answers: {} } : null)}
          className={`${field} mt-1.5`}
          data-testid="recipe-choice"
        >
          <option value="">{tx('Rapport d’étude (Word, PDF)', 'Study report (Word, PDF)')}</option>
          {recipes
            .filter((r) => !r.later)
            .map((r) => (
              <option key={r.id} value={r.id}>
                {r.name} ({r.gives})
              </option>
            ))}
        </select>
      </label>
      {recipe && choice && (
        <>
          <p className="text-xs text-[var(--text-secondary)]">
            {recipe.help} {recipe.limits}
          </p>
          <RecipeAsks recipe={recipe} choice={choice} onChange={onChange} />
          {recipe.outline && <Outline parts={choice.outline} busy={busy && !choice.outline} onChange={(outline) => onChange({ ...choice, outline })} />}
        </>
      )}
    </section>
  );
};

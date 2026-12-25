// What the study must give: results to tick, all at the same level. What the subject seems to want is ticked, and the user decides.
import React, { useEffect, useRef, useState } from 'react';
import { ArrowDown, ArrowUp, Check, Loader2, Plus, X } from 'lucide-react';
import type { OutlinePart, RecipeChoice, ResearchRecipe } from '../../types';
import { api } from '../../services/api';
import { tx } from '../../i18n';
import { btn, field, panel } from '../ui';

const [LEAST, MOST] = [6, 15];
export const outlineReady = (r: ResearchRecipe | undefined, c: RecipeChoice | null) =>
  !r?.outline || (c?.outline?.filter((p) => p.title.trim()).length || 0) >= LEAST;

/** The usual report among the ticks; its form can be another recipe that gives a report. */
export const REPORT = 'report';
const isReport = (r: ResearchRecipe) => r.outline || Boolean(r.shared);
/** Several can be suggested; a suggestion never takes away what the user ticked. */
const GOALS = (recipes: ResearchRecipe[]): [string, string, string[]][] => [
  ['understand', tx('Comprendre', 'Understand'), [REPORT, 'bibliography']],
  ['decide', tx('Décider', 'Decide'), [REPORT, 'comparison']],
  ['build', tx('Construire', 'Build'), ['requirements', recipes.some((r) => r.id === 'application-complete') ? 'application-complete' : 'prototype-app']],
];

/** What must be received: ticked by the user, or suggested by the words of the subject as long as the user has touched nothing. */
export function useTicks(first = '', keep: (guessed: string[]) => string[] = (l) => (l.length ? l : [REPORT])) {
  const [ids, setIds] = useState<string[]>([REPORT]);
  const [form, setForm] = useState<RecipeChoice>({ id: first || REPORT, answers: {} });
  /** The answers to the questions of the recipes, by question: two of them can ask the same one. */
  const [answers, setAnswers] = useState<Record<string, string>>({});
  const [doubt, setDoubt] = useState<string[]>([]);
  const asked = useRef('');
  const own = useRef(Boolean(first));
  const suggested = useRef<string[]>([REPORT]);
  const ask = async (question: string) => {
    if (asked.current === question.trim()) return;
    asked.current = question.trim();
    const r = await api.proposeRecipe(question).catch(() => null);
    if (asked.current !== question.trim() || own.current) return;
    const sure = r?.wanted?.all || (r?.wanted?.recipe ? [r.wanted.recipe] : []);
    const next = [...new Set(sure.map((id) => (id === 'detailed-report' ? REPORT : id)))];
    setDoubt(!sure.length && r?.wanted ? r.wanted.recipes : []);
    setForm({ id: sure.includes('detailed-report') ? 'detailed-report' : REPORT, answers: {} });
    suggested.current = keep(next);
    setIds(suggested.current);
  };
  const touch = () => {
    own.current = true;
    setDoubt([]);
  };
  const toggle = (id: string, on: boolean) => {
    touch();
    suggested.current = suggested.current.filter((x) => x !== id);
    setIds((l) => (on ? [...l.filter((x) => x !== id), id] : l.filter((x) => x !== id)));
  };
  const suggest = (list: string[]) => {
    touch();
    const kept = ids.filter((x) => !suggested.current.includes(x));
    suggested.current = list.filter((x) => !kept.includes(x));
    setIds([...kept, ...suggested.current]);
  };
  const choices = (recipes: ResearchRecipe[]): RecipeChoice[] =>
    ids.map((id) => {
      const r = recipes.find((x) => x.id === (id === REPORT ? form.id : id));
      const said = Object.fromEntries((r?.ask || []).map((q) => [q.id, answers[q.text] || '']).filter(([, v]) => v.trim()));
      return { ...(id === REPORT ? form : { id }), answers: said };
    });
  return { ids, form, answers, doubt, ask, toggle, suggest, setForm, answer: (q: string, v: string) => setAnswers((a) => ({ ...a, [q]: v })), choices };
}
type Ticks = ReturnType<typeof useTicks>;

/** Every result, at the same level, right after the first sentence. */
export const TickList: React.FC<{ recipes: ResearchRecipe[]; ticks: Ticks }> = ({ recipes, ticks }) => {
  const rows = recipes.filter((r) => r.place).sort((a, b) => a.place! - b.place!);
  const others = recipes.filter((r) => !r.place && !isReport(r));
  const doubts = ticks.doubt.map((id) => recipes.find((r) => r.id === id)).filter((r) => r !== undefined);
  const box = (id: string, name: string, gives: string) => {
    const on = ticks.ids.includes(id);
    return (
      <label
        key={id}
        className={`flex items-start gap-2 p-2.5 cursor-pointer rounded-[var(--radius-control)] border text-[13px] ${on ? 'border-[var(--accent)]' : 'border-[var(--border-subtle)] hover:border-[var(--border-strong)]'}`}
      >
        <input
          type="checkbox"
          checked={on}
          onChange={(e) => ticks.toggle(id, e.target.checked)}
          className="mt-0.5 w-4 h-4 shrink-0 accent-[var(--accent)]"
          data-tick={id}
        />
        <span className="min-w-0">
          <span className="block font-medium text-[var(--text-primary)]">{name}</span>
          <span className="block text-xs text-[var(--text-secondary)]">{gives}</span>
        </span>
      </label>
    );
  };
  return (
    <fieldset className="space-y-2" data-testid="ticks">
      <legend className="text-[13px] font-medium text-[var(--text-primary)]">{tx('Que voulez-vous recevoir ?', 'What do you want to receive?')}</legend>
      {doubts.length > 0 && (
        <div
          className="flex flex-wrap items-center gap-2 text-[13px] text-[var(--text-primary)]"
          role="group"
          aria-label={tx('Une question', 'One question')}
          data-testid="recipe-doubt"
        >
          <span>{tx('Que voulez-vous recevoir : un rapport, ou ceci ?', 'What do you want to receive: a report, or this?')}</span>
          {doubts.map((r) => (
            <button key={r.id} type="button" onClick={() => ticks.suggest([r.id])} className={btn.secondary}>
              {r.name}
            </button>
          ))}
          <button type="button" onClick={() => ticks.suggest([REPORT])} className={btn.secondary}>
            {tx('Un rapport', 'A report')}
          </button>
        </div>
      )}
      <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
        {box(REPORT, tx('Rapport complet', 'Full report'), 'Word, PDF')}
        {rows.map((r) => box(r.id, r.name, r.gives))}
      </div>
      {others.length > 0 && (
        <details open={others.some((r) => ticks.ids.includes(r.id)) || undefined}>
          <summary className="min-h-6 leading-6 text-xs text-[var(--text-secondary)] cursor-pointer w-fit">
            {tx(`Autres résultats (${others.length})`, `Other results (${others.length})`)}
          </summary>
          <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3 pt-1">{others.map((r) => box(r.id, r.name, r.gives))}</div>
        </details>
      )}
      <div
        className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-[var(--text-secondary)]"
        role="group"
        aria-label={tx('Suggestions', 'Suggestions')}
      >
        <span>{tx('Pas sûr ? Cocher pour vous :', 'Not sure? Tick for you:')}</span>
        {GOALS(recipes).map(([id, name, list]) => (
          <button key={id} type="button" onClick={() => ticks.suggest(list)} className={`${btn.ghost} !min-h-6 !text-xs`} data-goal={id}>
            {name}
          </button>
        ))}
      </div>
    </fieldset>
  );
};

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

type Ask = ResearchRecipe['ask'][number];
/** The questions of recipes: always short, always optional. */
const Asks: React.FC<{ asks: Ask[]; value: (q: Ask) => string; onChange: (q: Ask, v: string) => void }> = ({ asks, value, onChange }) => (
  <div className="grid gap-3 sm:grid-cols-2">
    {asks.map((q) => (
      <label key={q.text} className="block text-[13px] font-medium text-[var(--text-primary)]">
        {q.text} <span className="font-normal text-[var(--text-secondary)]">{tx('(facultatif)', '(optional)')}</span>
        <input
          value={value(q)}
          maxLength={300}
          placeholder={q.hint}
          onChange={(e) => onChange(q, e.target.value)}
          className={`${field} mt-1.5`}
          data-testid={`recipe-ask-${q.id}`}
        />
      </label>
    ))}
  </div>
);
/** The two questions of one recipe, at most. */
export const RecipeAsks: React.FC<{ recipe: ResearchRecipe; choice: RecipeChoice; onChange: (c: RecipeChoice) => void }> = ({ recipe, choice, onChange }) =>
  recipe.ask.length > 0 ? (
    <Asks asks={recipe.ask} value={(q) => choice.answers[q.id] || ''} onChange={(q, v) => onChange({ ...choice, answers: { ...choice.answers, [q.id]: v } })} />
  ) : null;

/** On the launch screen: what was ticked, and what can be said of it, never asked for. */
export const Wanted: React.FC<{
  recipes: ResearchRecipe[];
  ticks: Ticks;
  question: string;
  documents: string[];
  model: string;
  onBack: () => void;
}> = ({ recipes, ticks, question, documents, model, onBack }) => {
  const [busy, setBusy] = useState(false);
  const { form, setForm } = ticks;
  const reported = ticks.ids.includes(REPORT);
  const shape = recipes.find((r) => r.id === form.id);
  const now = useRef(form);
  now.current = form;
  useEffect(() => {
    if (!reported || !shape?.outline || form.outline) return;
    let live = true;
    setBusy(true);
    api
      .proposeOutline({ question, documents, model })
      .then((r) => live && now.current.id === shape.id && setForm({ ...now.current, outline: r.parts }))
      .catch(() => {})
      .finally(() => live && setBusy(false));
    return () => {
      live = false;
    };
  }, [shape?.id, reported]);
  const list = ticks.ids.map((id) => (id === REPORT ? shape || null : recipes.find((r) => r.id === id) || null));
  const asks = [...new Map(list.flatMap((r) => r?.ask || []).map((q) => [q.text, q])).values()];
  const limits = [...new Set(list.map((r) => r?.limits).filter(Boolean))];
  const forms = recipes.filter(isReport);
  return (
    <section className={`${panel} p-4 space-y-3`} data-testid="recipe" aria-label={tx('Ce que vous recevrez', 'What you will receive')}>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="text-sm font-semibold text-[var(--text-primary)]">{tx('Ce que vous recevrez', 'What you will receive')}</h2>
        <button type="button" onClick={onBack} className={btn.ghost} data-testid="ticks-change">
          {tx('Modifier', 'Change')}
        </button>
      </div>
      <ul className="grid gap-x-6 gap-y-1.5 sm:grid-cols-2 text-[13px]" data-testid="wanted">
        {ticks.ids.map((id, i) => (
          <li key={id} className="flex items-start gap-2" data-wanted={id}>
            <Check className="w-4 h-4 mt-0.5 shrink-0 text-[var(--accent)]" aria-hidden="true" />
            <span className="min-w-0">
              <span className="font-medium text-[var(--text-primary)]">{list[i]?.name || tx('Rapport complet', 'Full report')}</span>{' '}
              <span className="text-xs text-[var(--text-secondary)]">{list[i]?.gives || 'Word, PDF'}</span>
            </span>
          </li>
        ))}
      </ul>
      {limits.map((l) => (
        <p key={l} className="text-xs text-[var(--text-secondary)]">
          {l}
        </p>
      ))}
      {(asks.length > 0 || (reported && forms.length > 0)) && (
        <details open={form.id !== REPORT || undefined} data-testid="precise">
          <summary className="min-h-6 leading-6 text-[13px] text-[var(--text-primary)] cursor-pointer w-fit">
            {tx('Préciser (facultatif)', 'Say more (optional)')}
          </summary>
          <div className="pt-2 space-y-3">
            {reported && forms.length > 0 && (
              <label className="block text-[13px] text-[var(--text-primary)] max-w-md">
                {tx('Forme du rapport', 'Form of the report')}
                <select
                  value={form.id === REPORT ? '' : form.id}
                  onChange={(e) => setForm({ id: e.target.value || REPORT, answers: {} })}
                  className={`${field} mt-1.5`}
                  data-testid="recipe-choice"
                >
                  <option value="">{tx('Rapport d’étude, le plus rapide', 'Study report, the fastest')}</option>
                  {forms.map((r) => (
                    <option key={r.id} value={r.id}>
                      {r.name} ({r.gives})
                    </option>
                  ))}
                </select>
              </label>
            )}
            {asks.length > 0 && <Asks asks={asks} value={(q) => ticks.answers[q.text] || ''} onChange={(q, v) => ticks.answer(q.text, v)} />}
          </div>
        </details>
      )}
      {reported && shape?.outline && <Outline parts={form.outline} busy={busy && !form.outline} onChange={(outline) => setForm({ ...form, outline })} />}
    </section>
  );
};

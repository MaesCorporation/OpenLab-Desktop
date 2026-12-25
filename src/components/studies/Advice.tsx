// The specialists proposed for the subject. The basic team is already there: nobody waits, and nothing joins by itself.
import React, { useRef, useState } from 'react';
import { Check, Loader2, Pencil, Plus, X } from 'lucide-react';
import type { ResearchAdvice, ResearchDraftMember, ResearchProposal, ResearchQuestion } from '../../types';
import { api } from '../../services/api';
import { tx } from '../../i18n';
import { btn, field, panel } from '../ui';
import { ExtraLines, type useExtras } from './Extras';
import { CardFields, CardMore } from './SpecialistCard';

export type AdviceState = { busy: boolean; said: string; proposals: ResearchProposal[]; questions: ResearchQuestion[] };

/** Asked once for a subject and its documents. An answer that comes after another question is dropped. */
export function useAdvice() {
  const [state, setState] = useState<AdviceState | null>(null);
  const asked = useRef('');
  const ask = async (question: string, documents: string[], model: string, shown: string[] = [], gives = '') => {
    const key = JSON.stringify([question.trim(), documents, model, shown, gives]);
    if (asked.current === key) return;
    asked.current = key;
    setState({ busy: true, said: '', proposals: [], questions: [] });
    let r: ResearchAdvice;
    try {
      r = await api.adviseTeam({ question, documents, model, asked: shown, gives });
    } catch (e: any) {
      r = {
        state: 'silent',
        said: `${tx('Pas de proposition : voici l’équipe de base.', 'No suggestion: here is the basic team.')} ${e.message || ''}`.trim(),
        proposals: [],
      };
    }
    if (asked.current === key) setState({ busy: false, said: r.said, proposals: r.proposals, questions: r.questions || [] });
  };
  const forget = () => {
    asked.current = '';
    setState(null);
  };
  const change = (i: number, p: ResearchProposal | null) =>
    setState((s) => s && { ...s, proposals: p ? s.proposals.map((x, k) => (k === i ? p : x)) : s.proposals.filter((_x, k) => k !== i) });
  return { state, ask, forget, change };
}

export type Answers = Record<string, string[]>;
/** What goes with the launch: the answers, and a hypothesis for each question left aside. Without one to suppose, it is not said. */
export const preciseOf = (questions: ResearchQuestion[], answers: Answers) =>
  questions.flatMap(({ q, answers: all }) => {
    const a = (answers[q] || []).filter((x) => x.trim()).join(', ');
    return a || all[0] ? [{ q, a: a || all[0], assumed: !a }] : [];
  });

/** A few questions, always optional: answers to tick, one's own words, or nothing. */
export const Questions: React.FC<{ questions: ResearchQuestion[]; answers: Answers; onChange: (a: Answers) => void; onSkip?: () => void }> = ({ questions, answers, onChange, onSkip }) => {
  /** The questions answered with one's own words. */
  const [own, setOwn] = useState<string[]>([]);
  return (
    <section className={`${panel} p-4 space-y-4`} aria-label={tx('Questions', 'Questions')} data-testid="advice-questions">
      <div className="flex items-center justify-between gap-3">
        <h2 className="text-sm font-semibold text-[var(--text-primary)]">
          {questions.length > 1 ? tx(`${questions.length} questions pour bien faire`, `${questions.length} questions to do it well`) : tx('Une question pour bien faire', 'One question to do it well')}
        </h2>
        {onSkip && (
          <button type="button" onClick={onSkip} className="min-h-6 text-[13px] underline underline-offset-2 text-[var(--text-secondary)]" data-testid="questions-skip">
            {tx('Passer', 'Skip')}
          </button>
        )}
      </div>
      {questions.map(({ q, answers: all }) => {
        const given = answers[q] || [];
        const said = given.find((x) => !all.includes(x)) || '';
        const free = !all.length || own.includes(q) || Boolean(said);
        const put = (list: string[]) => onChange({ ...answers, [q]: list });
        return (
          <fieldset key={q} className="space-y-2">
            <legend className="text-[13px] text-[var(--text-primary)]">{q}</legend>
            {all.length > 0 && (
              <div className="flex flex-wrap gap-2">
                {all.map((a) => (
                  <label
                    key={a}
                    className={`inline-flex items-center min-h-9 px-4 rounded-full border cursor-pointer text-[13px] focus-within:ring-2 focus-within:ring-[var(--accent)] ${given.includes(a) ? 'border-[var(--text-primary)] bg-[var(--text-primary)] text-[var(--bg-main)]' : 'border-[var(--border-subtle)] text-[var(--text-primary)] hover:border-[var(--border-strong)]'}`}
                  >
                    <input type="checkbox" checked={given.includes(a)} onChange={(e) => put(e.target.checked ? [...given, a] : given.filter((x) => x !== a))} className="sr-only" />
                    {a}
                  </label>
                ))}
                {!free && (
                  <button type="button" onClick={() => setOwn([...own, q])} className="inline-flex items-center min-h-9 px-4 rounded-full border border-[var(--border-subtle)] text-[13px] text-[var(--text-primary)] hover:border-[var(--border-strong)]">
                    {tx('Autre', 'Other')}
                  </button>
                )}
              </div>
            )}
            {free && (
              <input
                value={said}
                maxLength={300}
                onChange={(e) => put([...given.filter((x) => all.includes(x)), ...(e.target.value ? [e.target.value] : [])])}
                placeholder={tx('Votre réponse', 'Your answer')}
                aria-label={q}
                className={field}
              />
            )}
          </fieldset>
        );
      })}
      {questions.some((x) => x.answers.length && !answers[x.q]?.length) && (
        <p className="text-xs text-[var(--text-secondary)]">{tx('Sans réponse, OpenLab prend la première proposition et l’écrit dans le bilan.', 'Without an answer, OpenLab takes the first suggestion and writes it in the summary.')}</p>
      )}
    </section>
  );
};

export const Advice: React.FC<{
  state: AdviceState;
  onChange: (i: number, p: ResearchProposal | null) => void;
  taken: (m: ResearchDraftMember) => boolean;
  onAccept: (m: ResearchDraftMember) => void;
  extras: ReturnType<typeof useExtras>;
}> = ({ state, onChange, taken, onAccept, extras }) => {
  const [open, setOpen] = useState(-1);
  if (state.busy)
    return (
      <p role="status" className="flex items-center gap-2 text-[13px] text-[var(--text-secondary)]" data-testid="advice-busy">
        <Loader2 className="w-4 h-4 animate-spin shrink-0" aria-hidden="true" />
        {tx(
          'OpenLab cherche si un spécialiste serait utile. Vous pouvez continuer sans attendre.',
          'OpenLab is looking whether a specialist would help. You can go on without waiting.'
        )}
      </p>
    );
  if (!state.proposals.length)
    return state.said ? (
      <p role="status" className="text-[13px] text-[var(--text-secondary)]" data-testid="advice-said">
        {state.said}
      </p>
    ) : null;
  return (
    <section className="space-y-2" aria-label={tx('Spécialistes proposés', 'Suggested specialists')} data-testid="advice">
      <h2 className="text-[13px] font-semibold text-[var(--text-primary)]">{tx('Proposés pour ce sujet', 'Suggested for this subject')}</h2>
      <p role="status" className="text-xs text-[var(--text-secondary)]">
        {tx('Choisis par un modèle : à vous de décider. Rien n’est ajouté sans vous.', 'Chosen by a model: you decide. Nothing is added without you.')}
      </p>
      <ul className="grid gap-2.5 md:grid-cols-2">
        {state.proposals.map((p, i) => (
          <li
            key={`${p.member.role}${i}`}
            className={`${panel} bg-[var(--bg-main)] p-3 space-y-2 text-xs text-[var(--text-secondary)] ${open === i ? 'md:col-span-2' : ''}`}
            data-testid="proposal"
            data-kind={p.kind}
          >
            <div className="flex items-start gap-2">
              <div className="flex-1 min-w-0 min-h-8 flex flex-wrap items-center gap-x-2 gap-y-1">
                <span className="text-[13px] font-medium text-[var(--text-primary)] break-words min-w-0">{p.member.name}</span>
                <span className="px-1.5 py-0.5 rounded border border-[var(--border-subtle)]">
                  {p.kind === 'existing' ? tx('Existant', 'Existing') : tx('Créé pour cette étude', 'Created for this study')}
                </span>
              </div>
              <button
                type="button"
                onClick={() => (onChange(i, null), setOpen(-1))}
                aria-label={tx(`Retirer ${p.member.name}`, `Remove ${p.member.name}`)}
                title={tx('Retirer', 'Remove')}
                className={btn.icon}
                data-testid="proposal-remove"
              >
                <X className="w-4 h-4" aria-hidden="true" />
              </button>
            </div>
            {open === i ? (
              <CardFields
                card={p.member}
                onChange={(member) => onChange(i, { ...p, kind: 'created', member: { ...member, role: 'custom', spec_id: undefined } })}
              />
            ) : (
              <p>{p.member.does}</p>
            )}
            <p>
              <span className="font-medium text-[var(--text-primary)]">{tx('Pourquoi : ', 'Why: ')}</span>
              {p.why}
            </p>
            <p>
              <span className="font-medium text-[var(--text-primary)]">{tx('Sans lui, l’étude raterait : ', 'Without it, the study would miss: ')}</span>
              {p.miss}
            </p>
            {open !== i && (
              <details>
                <summary className="min-h-6 py-1 cursor-pointer w-fit">{tx('Voir sa fiche', 'See its card')}</summary>
                <div className="space-y-1.5 pt-1">
                  <p>{p.member.mission}</p>
                  <CardMore card={p.member} />
                  {p.bases && p.bases.length > 0 && (
                    <p>
                      <span className="block font-medium text-[var(--text-primary)]">{tx('Ses sources', 'Its sources')}</span>
                      {p.bases.join(', ')}
                    </p>
                  )}
                </div>
              </details>
            )}
            <div className="-mx-3">
              <ExtraLines member={p.member} extras={extras} onChange={(patch) => onChange(i, { ...p, member: { ...p.member, ...patch } })} />
            </div>
            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                disabled={taken(p.member) || !p.member.name.trim() || !p.member.mission.trim()}
                onClick={() => (onAccept(p.member.sources?.length ? p.member : { ...p.member, sources: p.sources }), onChange(i, null), setOpen(-1))}
                className={btn.secondary}
                data-testid="proposal-add"
              >
                <Plus className="w-4 h-4" aria-hidden="true" />{' '}
                {taken(p.member) ? tx('Déjà dans l’équipe', 'Already in the team') : tx('Ajouter à l’équipe', 'Add to the team')}
              </button>
              <button type="button" onClick={() => setOpen(open === i ? -1 : i)} aria-expanded={open === i} className={btn.ghost} data-testid="proposal-edit">
                {open === i ? <Check className="w-4 h-4" aria-hidden="true" /> : <Pencil className="w-4 h-4" aria-hidden="true" />}{' '}
                {open === i ? tx('Terminé', 'Done') : tx('Modifier', 'Change')}
              </button>
            </div>
          </li>
        ))}
      </ul>
    </section>
  );
};

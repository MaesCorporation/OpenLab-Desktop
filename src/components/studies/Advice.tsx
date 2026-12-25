// The specialists proposed for the subject. The basic team is already there: nobody waits, and nothing joins by itself.
import React, { useRef, useState } from 'react';
import { Check, Loader2, Pencil, Plus, X } from 'lucide-react';
import type { ResearchAdvice, ResearchDraftMember, ResearchProposal, ResearchQuestion } from '../../types';
import { api } from '../../services/api';
import { tx } from '../../i18n';
import { btn, panel } from '../ui';
import { ExtraLines, type useExtras } from './Extras';
import { CardFields, CardMore } from './SpecialistCard';

export type AdviceState = { busy: boolean; said: string; proposals: ResearchProposal[]; questions: ResearchQuestion[] };

/** Asked once for a subject and its documents. An answer that comes after another question is dropped. */
export function useAdvice() {
  const [state, setState] = useState<AdviceState | null>(null);
  const asked = useRef('');
  const ask = async (question: string, documents: string[], model: string, shown: string[] = []) => {
    const key = JSON.stringify([question.trim(), documents, model, shown]);
    if (asked.current === key) return;
    asked.current = key;
    setState({ busy: true, said: '', proposals: [], questions: [] });
    let r: ResearchAdvice;
    try {
      r = await api.adviseTeam({ question, documents, model, asked: shown });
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
/** What goes with the launch: the answers, and a hypothesis for each question left aside. */
export const preciseOf = (questions: ResearchQuestion[], answers: Answers) =>
  questions.map(({ q, answers: all }) => ({ q, a: (answers[q] || []).join(', ') || all[0], assumed: !answers[q]?.length }));

/** Three questions at most, always optional. */
/** `one`: one question at a time, the next one once this one has its answer. */
export const Questions: React.FC<{ questions: ResearchQuestion[]; answers: Answers; onChange: (a: Answers) => void; one?: boolean }> = ({ questions, answers, onChange, one }) => (
  <section className={`${panel} p-4 space-y-3`} aria-label={tx('Préciser votre demande', 'Make your request precise')} data-testid="advice-questions">
    <h2 className="text-sm font-semibold text-[var(--text-primary)]">
      {tx('Préciser votre demande', 'Make your request precise')}{' '}
      <span className="font-normal text-[var(--text-secondary)]">{tx('(facultatif)', '(optional)')}</span>
    </h2>
    {questions.slice(0, one ? questions.filter((x) => answers[x.q]?.length).length + 1 : undefined).map(({ q, answers: all }) => {
      const given = answers[q] || [];
      return (
        <fieldset key={q} className="space-y-1">
          <legend className="text-[13px] font-medium text-[var(--text-primary)]">{q}</legend>
          <div className="flex flex-wrap gap-x-5 gap-y-1">
            {all.map((a) => (
              <label key={a} className="flex items-center gap-2 min-h-6 text-[13px] text-[var(--text-primary)] cursor-pointer">
                <input
                  type="checkbox"
                  checked={given.includes(a)}
                  onChange={(e) => onChange({ ...answers, [q]: e.target.checked ? all.filter((x) => x === a || given.includes(x)) : given.filter((x) => x !== a) })}
                  className="accent-[var(--accent)]"
                />
                {a}
              </label>
            ))}
          </div>
          {!given.length && <p className="text-xs text-[var(--text-secondary)]">{tx(`Sans réponse, l’étude suppose : ${all[0]}.`, `Without an answer, the study supposes: ${all[0]}.`)}</p>}
        </fieldset>
      );
    })}
  </section>
);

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

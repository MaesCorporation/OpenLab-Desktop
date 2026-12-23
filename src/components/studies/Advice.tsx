// The specialists proposed for the subject. The basic team is already there: nobody waits, and nothing joins by itself.
import React, { useRef, useState } from 'react';
import { Check, Loader2, Pencil, Plus, X } from 'lucide-react';
import type { ResearchAdvice, ResearchDraftMember, ResearchProposal } from '../../types';
import { api } from '../../services/api';
import { tx } from '../../i18n';
import { btn, panel } from '../ui';
import { CardFields, CardMore } from './SpecialistCard';

export type AdviceState = { busy: boolean; said: string; proposals: ResearchProposal[] };

/** Asked once for a subject and its documents. An answer that comes after another question is dropped. */
export function useAdvice() {
  const [state, setState] = useState<AdviceState | null>(null);
  const asked = useRef('');
  const ask = async (question: string, documents: string[], model: string) => {
    const key = JSON.stringify([question.trim(), documents, model]);
    if (asked.current === key) return;
    asked.current = key;
    setState({ busy: true, said: '', proposals: [] });
    let r: ResearchAdvice;
    try {
      r = await api.adviseTeam({ question, documents, model });
    } catch (e: any) {
      r = {
        state: 'silent',
        said: `${tx('Pas de proposition : voici l’équipe de base.', 'No suggestion: here is the basic team.')} ${e.message || ''}`.trim(),
        proposals: [],
      };
    }
    if (asked.current === key) setState({ busy: false, said: r.said, proposals: r.proposals });
  };
  const forget = () => {
    asked.current = '';
    setState(null);
  };
  const change = (i: number, p: ResearchProposal | null) =>
    setState((s) => s && { ...s, proposals: p ? s.proposals.map((x, k) => (k === i ? p : x)) : s.proposals.filter((_x, k) => k !== i) });
  return { state, ask, forget, change };
}

export const Advice: React.FC<{
  state: AdviceState;
  onChange: (i: number, p: ResearchProposal | null) => void;
  taken: (m: ResearchDraftMember) => boolean;
  onAccept: (m: ResearchDraftMember) => void;
}> = ({ state, onChange, taken, onAccept }) => {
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
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-[13px] font-medium text-[var(--text-primary)]">{p.member.name}</span>
              <span className="px-1.5 py-0.5 rounded border border-[var(--border-subtle)]">
                {p.kind === 'existing' ? tx('Existant', 'Existing') : tx('Créé pour cette étude', 'Created for this study')}
              </span>
              <button
                type="button"
                onClick={() => (onChange(i, null), setOpen(-1))}
                aria-label={tx(`Retirer ${p.member.name}`, `Remove ${p.member.name}`)}
                title={tx('Retirer', 'Remove')}
                className={`${btn.icon} ml-auto`}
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
                </div>
              </details>
            )}
            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                disabled={taken(p.member) || !p.member.name.trim() || !p.member.mission.trim()}
                onClick={() => (onAccept(p.member), onChange(i, null), setOpen(-1))}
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

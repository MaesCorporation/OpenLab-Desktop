// A figure changed: what it touches in this document, and three choices. Nothing is written before the user has agreed.
import React, { useEffect, useState } from 'react';
import { ArrowRight, Loader2, RefreshCw } from 'lucide-react';
import type { ResearchDifference, ResearchDueChange, ResearchStudy } from '../../types';
import { api } from '../../services/api';
import { tx } from '../../i18n';
import { btn, panel } from '../ui';
import { Cite } from './Coverage';

export const dueLabel = () => tx('À mettre à jour', 'To be updated');
/** A small quiet sign, in a list. */
export const DueMark: React.FC = () => (
  <span className="inline-flex items-center gap-1 text-xs text-[var(--text-primary)]" data-testid="due-mark">
    <RefreshCw className="w-3.5 h-3.5 text-[var(--warning)]" aria-hidden="true" /> {dueLabel()}
  </span>
);

const Change: React.FC<{ c: ResearchDueChange; study: ResearchStudy }> = ({ c, study }) => (
  <li className="py-1.5 text-[13px] text-[var(--text-primary)]">
    <span>{c.label}</span>
    <span className="flex flex-wrap items-center gap-x-1.5 font-medium">
      <span className="sr-only">{tx('Avant :', 'Before:')}</span>
      <span className="text-[var(--text-secondary)] line-through">{c.old}</span>
      <ArrowRight className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
      <span className="sr-only">{tx('Maintenant :', 'Now:')}</span>
      <span>{c.now}</span>
      {c.sources.map((n) => (
        <Cite key={n} n={n} study={study} />
      ))}
    </span>
    <span className="block text-xs text-[var(--text-secondary)]">{[c.why, c.date].filter(Boolean).join(' · ')}</span>
  </li>
);

type Choices = Record<string, 'mine' | 'new'>;

/** Place by place: before, after, and what the user must choose. */
const Difference: React.FC<{ difference: ResearchDifference; choices: Choices; onChoose: (c: Choices) => void }> = ({ difference, choices, onChoose }) => (
  <div className="space-y-3 border-t border-[var(--border-subtle)] pt-3" data-testid="difference">
    {difference.files.map((f) => (
      <section key={`${f.kind}:${f.name}`} aria-label={f.name} className="space-y-1.5">
        <h3 className="text-[13px] font-medium text-[var(--text-primary)]">{f.name}</h3>
        {f.broken && <p className="text-xs text-[var(--text-secondary)]">{tx('Illisible : il restera tel quel.', 'Cannot be read: it will stay as it is.')}</p>}
        {f.asks.map((a) => (
          <fieldset key={a.id} className={`${panel} p-3 space-y-2`} data-testid="conflict">
            <legend className="px-1 text-xs text-[var(--text-primary)]">
              {a.why === 'hand'
                ? tx('Vous aviez changé cet endroit. Que garder ?', 'You had changed this place. What should be kept?')
                : tx(
                    'OpenLab n’est pas sûr que ce chiffre soit celui-là. Que garder ?',
                    'OpenLab is not sure that this figure is that one. What should be kept?'
                  )}
              {a.where && ` (${a.where})`}
            </legend>
            {(['mine', 'new'] as const).map((k) => (
              <label key={k} className="flex items-start gap-2 min-h-6 text-[13px] text-[var(--text-primary)] cursor-pointer">
                <input
                  type="radio"
                  name={a.id}
                  checked={choices[a.id] === k}
                  onChange={() => onChoose({ ...choices, [a.id]: k })}
                  className="mt-1 w-4 h-4 accent-[var(--accent)]"
                />
                <span>
                  <span className="block text-xs text-[var(--text-secondary)]">
                    {k === 'mine' ? tx('Le texte actuel', 'The text as it is') : tx('Avec le nouveau chiffre', 'With the new figure')}
                  </span>
                  {k === 'mine' ? a.mine : a.now}
                </span>
              </label>
            ))}
          </fieldset>
        ))}
        {f.places.length > 0 && (
          <ul className="divide-y divide-[var(--border-subtle)]">
            {f.places.map((p, i) => (
              <li key={i} className="py-1.5 text-[13px] text-[var(--text-primary)]">
                {p.where && <span className="block text-xs text-[var(--text-secondary)]">{p.where}</span>}
                <del className="block text-[var(--text-secondary)]">{p.before}</del>
                <ins className="block no-underline">{p.after}</ins>
                {p.read && (
                  <span className="block text-xs text-[var(--text-secondary)]">
                    {tx('Le sens a pu changer : le modèle relira cette phrase.', 'The meaning may have changed: the model will read this sentence again.')}
                  </span>
                )}
              </li>
            ))}
          </ul>
        )}
      </section>
    ))}
  </div>
);

/** The notice of a study or of a result, when one of its figures changed; then what is left to read. */
export const Due: React.FC<{ study: ResearchStudy; busy: boolean; onAct: (p: Promise<{ study: ResearchStudy }>) => Promise<ResearchStudy | null> }> = ({
  study,
  busy,
  onAct,
}) => {
  const [difference, setDifference] = useState<ResearchDifference | null>(null);
  const [choices, setChoices] = useState<Choices>({});
  const [error, setError] = useState('');
  const [work, setWork] = useState('');
  const { due, last } = study.report.living || {};
  const mark = due?.changes.map((c) => `${c.n}:${c.version}`).join();
  useEffect(() => {
    setDifference(null);
    setChoices({});
    setError('');
  }, [mark]);
  if (!['done', 'stopped'].includes(study.status)) return null;
  const read = async () => {
    try {
      const r = await api.researchDifference(study.id);
      setDifference(r.difference);
      return r.difference;
    } catch (e: any) {
      setError(e.message || String(e));
      return null;
    }
  };
  const update = async () => {
    setError('');
    setWork('update');
    const now = await read();
    const open = now?.files.flatMap((f) => f.asks).filter((a) => !choices[a.id]) || [];
    if (open.length)
      setError(tx(`${open.length} endroit(s) à choisir ci-dessous avant la mise à jour.`, `${open.length} place(s) to choose below before the update.`));
    else if (now) await onAct(api.changeResearch(study.id, 'update', { choices }));
    setWork('');
  };
  if (!due) {
    const left = [
      ...(last?.notes || []),
      ...(last?.lost.length
        ? [
            tx(
              `Totaux que OpenLab n’a pas pu refaire : ${last.lost.join(' ; ')}. Refaites ce résultat pour les avoir à jour.`,
              `Totals OpenLab could not work out again: ${last.lost.join('; ')}. Make this result again to have them up to date.`
            ),
          ]
        : []),
    ];
    const mended = last?.mended || [];
    if (!last || (!last.read.length && !left.length && !mended.length)) return null;
    return (
      <section className={`${panel} bg-[var(--bg-main)] p-4 space-y-2`} aria-label={tx('Après la mise à jour', 'After the update')} data-testid="due-left">
        {left.map((l) => (
          <p key={l} className="text-[13px] text-[var(--text-primary)]">
            {l}
          </p>
        ))}
        {[
          {
            list: last.read,
            title: tx(
              'Les chiffres sont à jour. Relisez ces phrases : leur sens a pu changer.',
              'The figures are up to date. Read these sentences again: their meaning may have changed.'
            ),
          },
          {
            list: mended,
            title: tx(
              'Phrases corrigées par le modèle. Leurs chiffres viennent d’OpenLab.',
              'Sentences corrected by the model. Their figures come from OpenLab.'
            ),
          },
        ]
          .filter((x) => x.list.length)
          .map((x) => (
            <div key={x.title}>
              <p className="text-[13px] text-[var(--text-primary)]">{x.title}</p>
              <ul className="list-disc pl-5 text-[13px] text-[var(--text-primary)]">
                {x.list.map((l) => (
                  <li key={l}>{l}</li>
                ))}
              </ul>
            </div>
          ))}
      </section>
    );
  }
  const own = due.changes.filter((c) => !c.sum);
  const sums = due.changes.filter((c) => c.sum);
  const waiting = busy || Boolean(work);
  return (
    <section className={`${panel} bg-[var(--bg-main)] p-4 space-y-3`} aria-label={dueLabel()} data-testid="due">
      <div>
        <h2 className="flex items-center gap-2 text-sm font-semibold text-[var(--text-primary)]">
          <RefreshCw className="w-4 h-4 text-[var(--warning)]" aria-hidden="true" /> {dueLabel()}
        </h2>
        <p className="text-[13px] text-[var(--text-secondary)]">
          {tx('Un chiffre utilisé ici a changé. Rien n’a été modifié.', 'A figure used here changed. Nothing was modified.')}{' '}
          {due.files.map((f) => `${f.name}${tx(' : ', ': ')}${tx(`${f.count} endroit(s)`, `${f.count} place(s)`)}`).join(' · ')}
        </p>
      </div>
      <ul className="divide-y divide-[var(--border-subtle)]">
        {own.map((c) => (
          <Change key={c.n} c={c} study={study} />
        ))}
      </ul>
      {sums.length > 0 && (
        <details>
          <summary className="min-h-6 cursor-pointer text-[13px] text-[var(--text-primary)]">
            {tx(`Totaux recalculés par OpenLab (${sums.length})`, `Totals worked out again by OpenLab (${sums.length})`)}
          </summary>
          <ul className="divide-y divide-[var(--border-subtle)]">
            {sums.map((c) => (
              <Change key={c.n} c={{ ...c, why: '', date: '' }} study={study} />
            ))}
          </ul>
        </details>
      )}
      <div className="flex flex-wrap gap-2">
        <button type="button" disabled={waiting} onClick={() => void update()} className={btn.primary} data-testid="due-update">
          {work === 'update' && <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" />} {tx('Mettre à jour', 'Update')}
        </button>
        <button
          type="button"
          disabled={waiting}
          onClick={() => void onAct(api.changeResearch(study.id, 'keep-old'))}
          className={btn.secondary}
          data-testid="due-keep"
        >
          {tx('Garder les anciennes valeurs', 'Keep the old values')}
        </button>
        <button
          type="button"
          disabled={waiting}
          aria-expanded={Boolean(difference)}
          onClick={async () => {
            setError('');
            if (difference) return setDifference(null);
            setWork('read');
            await read();
            setWork('');
          }}
          className={btn.ghost}
          data-testid="due-see"
        >
          {work === 'read' && <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" />}{' '}
          {difference ? tx('Cacher la différence', 'Hide the difference') : tx('Voir la différence', 'See the difference')}
        </button>
      </div>
      <p className="text-xs text-[var(--text-secondary)]">
        {tx(
          'La mise à jour crée une nouvelle version de chaque fichier. Vos changements à la main sont gardés, et les versions d’avant aussi.',
          'The update makes a new version of each file. Your changes by hand are kept, and so are the earlier versions.'
        )}
      </p>
      {error && (
        <p role="alert" className="text-[13px] text-[var(--danger)]">
          {error}
        </p>
      )}
      {difference && <Difference difference={difference} choices={choices} onChoose={setChoices} />}
    </section>
  );
};

// The results that were ticked: where each one stands, its files as soon as they are there, and why one is not. A page that a
// result builds is shown and tried here, so that nobody has to open its own screen for that.
import React, { useEffect, useState } from 'react';
import { AlertTriangle, CheckCircle2, Circle, ClipboardCheck, ExternalLink, Loader2, Pause, XCircle } from 'lucide-react';
import type { ResearchOutcome, ResearchStudy } from '../../types';
import { api } from '../../services/api';
import { tx } from '../../i18n';
import { MadeFiles } from '../MadeFiles';
import { btn, panel } from '../ui';
import { Application } from './Application';
import { Build } from './Build';
import { DueMark } from './Due';

/** Decided by the code, never by a model: see `_verdict` (server/research/ticked.mjs). */
const VERDICT = (): Record<string, string> => ({
  verified: tx('Vérifié', 'Verified'),
  partial: tx('Partiel', 'Partial'),
  unproved: tx('Fait, non vérifié', 'Made, not verified'),
  blocked: tx('Bloqué', 'Blocked'),
});
const LOOK: Record<ResearchOutcome['state'], [typeof Circle, string]> = {
  waiting: [Circle, 'text-[var(--text-muted)]'],
  running: [Loader2, 'text-[var(--accent)] animate-spin'],
  sheet: [ClipboardCheck, 'text-[var(--warning)]'],
  paused: [Pause, 'text-[var(--warning)]'],
  done: [CheckCircle2, 'text-[var(--success)]'],
  part: [AlertTriangle, 'text-[var(--warning)]'],
  failed: [XCircle, 'text-[var(--danger)]'],
  left: [AlertTriangle, 'text-[var(--warning)]'],
};
const label = (s: ResearchOutcome['state']) =>
  ({
    waiting: tx('À venir', 'To come'),
    running: tx('En cours', 'In progress'),
    sheet: tx('Fiche à valider', 'Sheet to validate'),
    paused: tx('En pause', 'Paused'),
    done: tx('Prêt', 'Ready'),
    part: tx('Prêt, incomplet', 'Ready, incomplete'),
    failed: tx('Échec', 'Failed'),
    left: tx('Pas fait', 'Not made'),
  })[s];
/** What a result is doing, in plain words. */
const doing = (kind: string) =>
  ({
    sheet: tx('écrit sa fiche', 'writes its sheet'),
    build: tx('se construit', 'is being built'),
    try: tx('est essayé pour de vrai', 'is really tried'),
    fix: tx('est corrigé', 'is being corrected'),
    section: tx('s’écrit', 'is being written'),
  })[kind] || '';

/** The page of a result, while the study waits for somebody to show it. */
const Trial: React.FC<{ id: string }> = ({ id }) => {
  const [study, setStudy] = useState<ResearchStudy | null>(null);
  useEffect(() => {
    let live = true;
    const load = () =>
      api
        .getResearch(id)
        .then((r) => live && setStudy(r.study))
        .catch(() => {});
    void load();
    const on = (e: Event) => (e as CustomEvent).detail === id && void load();
    window.addEventListener('openlab:research', on);
    return () => {
      live = false;
      window.removeEventListener('openlab:research', on);
    };
  }, [id]);
  if (study?.report.build?.trial?.state !== 'wait') return null;
  return <Build study={study} busy={false} onStudy={(p) => void p.then((r) => setStudy(r.study)).catch(() => {})} />;
};

export const Outcomes: React.FC<{
  study: ResearchStudy;
  onOpen: (id: string) => void;
  /** Reads the result on the screen, when it has words of its own. */
  onRead?: () => void;
  /** What it cost and how long it took, beside the title. */
  children?: React.ReactNode;
}> = ({ study, onOpen, onRead, children }) => {
  const list = study.outcomes;
  if (!list) return null;
  const ready = list.filter((o) => ['done', 'part'].includes(o.state)).length;
  return (
    <section className={`${panel} bg-[var(--bg-main)] p-4 space-y-3`} data-testid="outcomes" aria-label={tx('Vos résultats', 'Your results')}>
      <div className="flex flex-wrap items-baseline justify-between gap-x-6 gap-y-1">
        <h2 className="text-sm font-semibold text-[var(--text-primary)]">
          {tx('Vos résultats', 'Your results')}{' '}
          <span className="font-normal text-[var(--text-secondary)]" role="status">
            {tx(`${ready} sur ${list.length}`, `${ready} of ${list.length}`)}
          </span>
        </h2>
        {children}
      </div>
      <ul className="divide-y divide-[var(--border-subtle)]">
        {list.map((o) => {
          const [Icon, tone] = LOOK[o.state];
          const small = o.study && o.study !== study.id;
          return (
            <li key={o.id} className="py-2.5 first:pt-0 last:pb-0 space-y-1.5" data-result={o.id} data-state={o.state}>
              <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[13px]">
                <Icon className={`w-4 h-4 shrink-0 ${tone}`} aria-hidden="true" />
                <span className="font-medium text-[var(--text-primary)]">{o.name}</span>
                <span className="text-xs text-[var(--text-secondary)]">
                  {o.verdict ? VERDICT()[o.verdict] : label(o.state)}
                  {o.verdict && o.lines ? ` · ${tx(`${o.lines.done} sur ${o.lines.total} vérifiés`, `${o.lines.done} of ${o.lines.total} verified`)}` : ''}
                  {o.state === 'running' && doing(o.doing) && ` · ${doing(o.doing)}`}
                </span>
                {o.due && <DueMark />}
                <span className="ml-auto flex flex-wrap gap-1">
                  {small && o.state === 'sheet' && (
                    <button type="button" onClick={() => onOpen(o.study)} className={btn.primary} data-testid="outcome-sheet">
                      <ClipboardCheck className="w-4 h-4" aria-hidden="true" /> {tx('Lire et valider la fiche', 'Read and validate the sheet')}
                    </button>
                  )}
                  {small && o.page && (
                    <button type="button" onClick={() => onOpen(o.study)} className={btn.secondary} data-testid="outcome-page">
                      <ExternalLink className="w-4 h-4" aria-hidden="true" /> {tx(`Ouvrir « ${o.page.title} »`, `Open “${o.page.title}”`)}
                    </button>
                  )}
                  {small && !['sheet', 'waiting'].includes(o.state) && !o.page && (
                    <button
                      type="button"
                      onClick={() => onOpen(o.study)}
                      className={btn.ghost}
                      aria-label={tx(`Détail : ${o.name}`, `Detail: ${o.name}`)}
                      data-testid="outcome-open"
                    >
                      {tx('Détail', 'Detail')}
                    </button>
                  )}
                  {!small && onRead && o.study === study.id && (
                    <button type="button" onClick={onRead} className={btn.ghost} data-testid="outcome-read">
                      <ExternalLink className="w-4 h-4" aria-hidden="true" /> {tx('Lire ici', 'Read here')}
                    </button>
                  )}
                </span>
              </div>
              {o.progress.length > 0 && (
                <ul className="pl-7 text-xs text-[var(--text-secondary)]" data-testid="outcome-progress">
                  {o.progress.map((p) => (
                    <li key={p}>{p}</li>
                  ))}
                </ul>
              )}
              {o.verdict && o.lines && o.lines.left.length > 0 && (
                <details className="pl-7 text-xs text-[var(--text-secondary)]" data-testid="outcome-left">
                  <summary className="min-h-6 leading-6 cursor-pointer w-fit">{tx('Ce qui n’est pas vérifié', 'What is not verified')}</summary>
                  <ul className="list-disc pl-4 space-y-0.5">
                    {o.lines.left.map((x) => (
                      <li key={x} className="break-words">
                        {x}
                      </li>
                    ))}
                  </ul>
                </details>
              )}
              {o.why && <p className={`pl-7 text-[13px] ${o.state === 'failed' ? 'text-[var(--danger)]' : 'text-[var(--text-secondary)]'}`}>{o.why}</p>}
              {o.application && (
                <div className="pl-7">
                  <Application id={o.study} app={o.application} busy={o.state === 'running'} />
                </div>
              )}
              {o.files.length > 0 && (
                <div className="pl-7">
                  <MadeFiles files={o.files} label={o.name} />
                </div>
              )}
              {small && o.doing === 'try' && <Trial id={o.study} />}
            </li>
          );
        })}
      </ul>
    </section>
  );
};

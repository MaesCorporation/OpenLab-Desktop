// Under an answer: what OpenLab checked by itself. The state is decided by the code; each source gives the passage that
// was found in it, as it is written there.
import React, { useState } from 'react';
import { ChevronRight, CircleAlert, CircleCheck, CircleDashed, CircleX } from 'lucide-react';
import type { VerifiedMeta } from '../types';
import { tx } from '../i18n';
import { hostOf } from '../lib/actions';

const STATE = {
  verified: { Icon: CircleCheck, color: 'text-[var(--success)]', label: () => tx('Vérifié', 'Checked') },
  partial: { Icon: CircleAlert, color: 'text-[var(--warning)]', label: () => tx('En partie vérifié', 'Partly checked') },
  unchecked: { Icon: CircleDashed, color: 'text-[var(--text-secondary)]', label: () => tx('Fait, mais non vérifié', 'Done, but not checked') },
  blocked: { Icon: CircleX, color: 'text-[var(--danger)]', label: () => tx('Bloqué', 'Blocked') },
};

const Shell: React.FC<{ state: VerifiedMeta['state']; summary: string; testId: string; children?: React.ReactNode }> = ({ state, summary, testId, children }) => {
  const [open, setOpen] = useState(false);
  const { Icon, color, label } = STATE[state];
  return (
    <div className="mt-2 text-[13px]" data-testid={testId} data-state={state}>
      <button type="button" disabled={!children} aria-expanded={children ? open : undefined} onClick={() => setOpen(!open)} className="max-w-full min-h-7 flex items-center gap-1.5 text-left text-[var(--text-secondary)] enabled:hover:text-[var(--text-primary)]">
        <Icon className={`w-4 h-4 shrink-0 ${color}`} aria-hidden="true" />
        <span className="font-medium text-[var(--text-primary)] shrink-0">{label()}</span>
        <span className="truncate">· {summary}</span>
        {children && <ChevronRight className={`w-3.5 h-3.5 shrink-0 ${open ? 'rotate-90' : ''}`} aria-hidden="true" />}
      </button>
      {open && children}
    </div>
  );
};

/** What a session of code really gave. */
export const SessionCheck: React.FC<{ check?: { state: VerifiedMeta['state']; items: { ok: boolean; text: string }[] } }> = ({ check }) =>
  check ? (
    <Shell state={check.state} testId="session-check" summary={check.items.map((i) => i.text).join(' · ') || (check.state === 'blocked' ? tx('le travail s’est arrêté avant la fin', 'the work stopped before the end') : tx('rien ici ne permet de le contrôler', 'nothing here can check it'))}>
      {check.items.length > 1 && (
        <ul className="pl-6 pt-1 space-y-0.5 text-[var(--text-secondary)]">
          {check.items.map((i) => (
            <li key={i.text} className="flex gap-1.5">
              {i.ok ? <CircleCheck className="w-3.5 h-3.5 mt-0.5 shrink-0 text-[var(--success)]" aria-label={tx('Bon', 'Good')} /> : <CircleX className="w-3.5 h-3.5 mt-0.5 shrink-0 text-[var(--danger)]" aria-label={tx('Défaut', 'Defect')} />}
              <span className="break-words min-w-0">{i.text}</span>
            </li>
          ))}
        </ul>
      )}
    </Shell>
  ) : null;

export const VerifiedAnswer: React.FC<{ v?: VerifiedMeta }> = ({ v }) => {
  if (!v) return null;
  const good = v.claims.filter((c) => c.state === 'verified').length;
  const wrong = v.sums.filter((s) => !s.ok);
  const summary = v.sources.length
    ? [tx(`${good} affirmation${good > 1 ? 's' : ''} sur ${v.claims.length} retrouvée${good > 1 ? 's' : ''} dans les sources`, `${good} of ${v.claims.length} statements found in the sources`), wrong.length && tx(`${wrong.length} calcul${wrong.length > 1 ? 's' : ''} faux`, `${wrong.length} wrong calculation${wrong.length === 1 ? '' : 's'}`)].filter(Boolean).join(' · ')
    : tx('aucune source', 'no source');
  const stateOf = { verified: tx('passage retrouvé', 'passage found'), opened: tx('source accessible', 'source reachable'), closed: tx('page non ouverte', 'page not opened') };
  return (
    <Shell state={v.state} testId="verified-answer" summary={summary}>
      {v.sources.length > 0 && (
        <div className="pl-6 pt-1 space-y-2">
          {wrong.map((s) => (
            <p key={s.text} className="text-[var(--danger)]">
              {s.text} → {tx(`OpenLab trouve ${s.is.toLocaleString('fr-FR')}`, `OpenLab finds ${s.is.toLocaleString('en-US')}`)}
            </p>
          ))}
          <ol className="space-y-2">
            {v.sources.map((s) => {
              const found = v.claims.filter((c) => c.source === s.id && c.state === 'verified' && c.passage);
              return (
                <li key={s.id} data-testid="verified-source" data-state={s.state}>
                  <span className="text-[var(--text-secondary)]">[S{s.id}] </span>
                  <a href={s.url} target="_blank" rel="noreferrer noopener" title={s.url} className="text-[var(--text-primary)] underline underline-offset-2 break-words">
                    {s.title}
                  </a>
                  <span className="text-[var(--text-secondary)]">
                    {' '}
                    · {hostOf(s.url)} · <span className={s.state === 'verified' ? 'text-[var(--success)]' : ''}>{stateOf[s.state]}</span>
                  </span>
                  {found.slice(0, 3).map((c) => (
                    <blockquote key={c.text} className="mt-1 pl-2 border-l-2 border-[var(--border-strong)] text-xs text-[var(--text-secondary)] line-clamp-3" title={c.passage}>
                      {c.passage}
                    </blockquote>
                  ))}
                </li>
              );
            })}
          </ol>
        </div>
      )}
    </Shell>
  );
};

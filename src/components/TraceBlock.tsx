// Above an answer: how long the model thought, in its own words, and what OpenLab really did. Two parts, never mixed:
// the first is what the model gave, the second comes from the calls OpenLab recorded.
import React, { useEffect, useState } from 'react';
import { AlertTriangle, Ban, Check, ChevronDown, ChevronLeft, ChevronRight, CircleSlash, Loader2, X } from 'lucide-react';
import type { AnswerTrace, ToolCallRecord, Unconfirmed } from '../types';
import { describeAction, spell } from '../lib/actions';
import { useAppStore } from '../store/appStore';
import { tx } from '../i18n';
import { btn } from './ui';

const STATE = {
  ok: { Icon: Check, color: 'text-[var(--success)]', label: () => tx('Fait', 'Done') },
  failed: { Icon: X, color: 'text-[var(--danger)]', label: () => tx('Échec', 'Failed') },
  refused: { Icon: Ban, color: 'text-[var(--warning)]', label: () => tx('Refusé', 'Refused') },
  stopped: { Icon: CircleSlash, color: 'text-[var(--text-secondary)]', label: () => tx('Non envoyé', 'Not sent') },
};
const PRE =
  'mt-0.5 p-2 rounded-lg bg-[var(--bg-sidebar)] text-[var(--text-primary)] font-mono-code text-[11px] whitespace-pre-wrap break-words max-h-48 overflow-y-auto';

const Raw: React.FC<{ tc: ToolCallRecord }> = ({ tc }) => (
  <div className="space-y-2">
    <div>
      {tx('Demandé', 'Asked')} (<span className="font-mono-code">{tc.name}</span>)
      <pre tabIndex={0} className={PRE}>
        {JSON.stringify(tc.args, null, 2)}
      </pre>
    </div>
    {tc.output && (
      <div>
        {tx('Reçu', 'Received')}
        <pre tabIndex={0} className={PRE}>
          {tc.output}
        </pre>
      </div>
    )}
  </div>
);

const Line: React.FC<{ tc: ToolCallRecord; detailed: boolean; running?: boolean }> = ({ tc, detailed, running }) => {
  const a = describeAction(tc);
  const s = STATE[a.state];
  return (
    <li className="flex gap-2" data-testid="trace-action" data-state={running ? 'running' : a.state}>
      {running ? (
        <Loader2 className="w-3.5 h-3.5 mt-0.5 shrink-0 animate-spin text-[var(--accent)]" aria-hidden="true" />
      ) : (
        <s.Icon className={`w-3.5 h-3.5 mt-0.5 shrink-0 ${s.color}`} role="img" aria-label={s.label()} />
      )}
      <div className="min-w-0 flex-1 space-y-1">
        <p className="text-[var(--text-primary)] break-words">
          {a.text}
          {!running && (tc.ms ?? 0) >= 1000 && <span className="text-[var(--text-secondary)]"> · {spell(tc.ms!)}</span>}
        </p>
        {!running && a.notes.length > 0 && <p className="text-[var(--text-secondary)] break-words">{a.notes.join(' ')}</p>}
        {!running && a.links.length > 0 && (
          <p className="flex flex-wrap gap-x-3 gap-y-1">
            {a.links.map((l) => (
              <a
                key={l.url}
                href={l.url}
                target="_blank"
                rel="noreferrer noopener"
                title={l.url}
                className="min-h-6 inline-block leading-6 underline underline-offset-2 text-[var(--text-secondary)] hover:text-[var(--text-primary)] truncate max-w-64"
              >
                {l.title}
              </a>
            ))}
          </p>
        )}
        {!running && detailed && (
          <details>
            <summary className="cursor-pointer min-h-6 text-[var(--text-secondary)]">{tx('Voir le détail', 'Show the details')}</summary>
            <Raw tc={tc} />
          </details>
        )}
      </div>
    </li>
  );
};

/** The recorded actions again, one at a time, in their order. Nothing is done a second time. */
const Replay: React.FC<{ tools: ToolCallRecord[]; onClose: () => void }> = ({ tools, onClose }) => {
  const [at, setAt] = useState(0);
  return (
    <div className="p-3 rounded-lg border border-[var(--border-subtle)] space-y-2" data-testid="trace-replay">
      <div className="flex items-center gap-2">
        <button
          type="button"
          disabled={at === 0}
          onClick={() => setAt(at - 1)}
          aria-label={tx('Étape précédente', 'Previous step')}
          className={`${btn.secondary} !min-h-7 !px-2`}
        >
          <ChevronLeft className="w-3.5 h-3.5" aria-hidden="true" />
        </button>
        <span aria-live="polite" className="font-medium text-[var(--text-primary)]">
          {tx(`Étape ${at + 1} sur ${tools.length}`, `Step ${at + 1} of ${tools.length}`)}
        </span>
        <button
          type="button"
          disabled={at === tools.length - 1}
          onClick={() => setAt(at + 1)}
          aria-label={tx('Étape suivante', 'Next step')}
          className={`${btn.secondary} !min-h-7 !px-2`}
        >
          <ChevronRight className="w-3.5 h-3.5" aria-hidden="true" />
        </button>
        <button type="button" onClick={onClose} className="ml-auto min-h-6 underline underline-offset-2">
          {tx('Revenir à la liste', 'Back to the list')}
        </button>
      </div>
      <ul>
        <Line key={at} tc={tools[at]} detailed={false} />
      </ul>
      <Raw tc={tools[at]} />
    </div>
  );
};

interface Props {
  /** Absent for an answer older than the traces: nothing is said about its thinking. */
  trace?: AnswerTrace | null;
  tools?: ToolCallRecord[];
  /** While the answer is being made. */
  live?: { answering: boolean };
  /** Studies: the whole is read when the block is opened. */
  load?: () => Promise<AnswerTrace>;
}

export const TraceBlock: React.FC<Props> = ({ trace: given, tools: list = [], live, load }) => {
  const level = useAppStore((s) => s.traces);
  const [open, setOpen] = useState(false);
  const [replay, setReplay] = useState(false);
  const [full, setFull] = useState<AnswerTrace | null>(null);
  const [error, setError] = useState('');
  const [since] = useState(() => Date.now());
  const [now, setNow] = useState(since);
  const busy = Boolean(live && !live.answering);
  useEffect(() => {
    if (!busy) return;
    const t = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(t);
  }, [busy]);

  const trace = full || given;
  const tools = full?.tools || list;
  const count = tools.length || given?.actions || 0;
  const detailed = level === 'detailed';
  if (level === 'hidden') return null;
  if (!trace?.thinking && !count && !(detailed && trace)) return null;

  const actions = count ? tx(`${count} action${count > 1 ? 's' : ''}`, `${count} action${count > 1 ? 's' : ''}`) : '';
  const running = busy ? tools.find((t) => !t.output) : undefined;
  const title = running
    ? describeAction(running).text
    : busy
      ? tx(`Le modèle réfléchit depuis ${spell(now - since)}…`, `The model has been thinking for ${spell(now - since)}…`)
      : trace?.thinking
        ? [
            tx(
              `Réflexion pendant ${spell(trace.thinking.ms || (live ? now - since : 0))}`,
              `Thought for ${spell(trace.thinking.ms || (live ? now - since : 0))}`
            ),
            actions,
          ]
            .filter(Boolean)
            .join(' · ')
        : `${actions || tx('Réponse directe', 'Direct answer')}${trace?.ms ? tx(` en ${spell(trace.ms)}`, ` in ${spell(trace.ms)}`) : ''}`;

  const toggle = () => {
    setOpen(!open);
    if (!open && load && !full)
      load()
        .then(setFull)
        .catch((e) => setError(e.message || String(e)));
  };
  return (
    <div
      className="mb-2 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-elevated)] text-xs text-[var(--text-secondary)]"
      data-testid="thinking-block"
    >
      <button
        type="button"
        onClick={toggle}
        aria-expanded={open}
        className="w-full min-h-8 flex items-center gap-2 px-3 py-2 text-left hover:text-[var(--text-primary)]"
      >
        {busy && <Loader2 className="w-3.5 h-3.5 shrink-0 animate-spin text-[var(--accent)]" aria-hidden="true" />}
        <span className="font-medium truncate">{title}</span>
        {open ? (
          <ChevronDown className="w-3.5 h-3.5 ml-auto shrink-0" aria-hidden="true" />
        ) : (
          <ChevronRight className="w-3.5 h-3.5 ml-auto shrink-0" aria-hidden="true" />
        )}
      </button>
      {open && (
        <div className="px-3 pb-3 space-y-4">
          {error && (
            <p role="alert" className="text-[var(--danger)]">
              {error}
            </p>
          )}
          {trace && (trace.thinking || !live) && (
            <section data-testid="trace-thinking" className="space-y-1.5">
              <h4 className="font-semibold text-[var(--text-primary)]">{tx('Ce que le modèle s’est dit', 'What the model told itself')}</h4>
              {trace.thinking ? (
                <>
                  <p>
                    {tx(
                      'Ses mots, tels quels. Ils peuvent contenir des erreurs et ne prouvent aucune action.',
                      'Its words, as they are. They can hold mistakes and prove no action.'
                    )}
                  </p>
                  <div
                    tabIndex={0}
                    className="max-h-80 overflow-y-auto whitespace-pre-wrap break-words leading-relaxed text-[var(--text-primary)] border-l-2 border-[var(--border-strong)] pl-3"
                  >
                    {trace.thinking.text ?? tx('Lecture…', 'Reading…')}
                  </div>
                  {trace.thinking.cut && <p>{tx('La fin, trop longue, n’est pas gardée.', 'The end, too long, is not kept.')}</p>}
                </>
              ) : (
                <p>{tx('Ce modèle n’a pas donné sa réflexion.', 'This model did not give its thinking.')}</p>
              )}
            </section>
          )}
          {tools.length > 0 && (
            <section data-testid="trace-actions" className="space-y-1.5">
              <div className="flex items-baseline justify-between gap-2">
                <h4 className="font-semibold text-[var(--text-primary)]">{tx('Ce qu’OpenLab a fait', 'What OpenLab did')}</h4>
                {detailed && !live && !replay && (
                  <button type="button" onClick={() => setReplay(true)} className="min-h-6 underline underline-offset-2">
                    {tx('Revoir pas à pas', 'Go through step by step')}
                  </button>
                )}
              </div>
              {replay ? (
                <Replay tools={tools} onClose={() => setReplay(false)} />
              ) : (
                <ul className="space-y-2">
                  {tools.map((tc, i) => (
                    <Line key={`${tc.id}-${i}`} tc={tc} detailed={detailed} running={tc === running} />
                  ))}
                </ul>
              )}
            </section>
          )}
        </div>
      )}
    </div>
  );
};

const CLAIMED: Record<Unconfirmed['kind'], () => string> = {
  search: () => tx('OpenLab n’a trace d’aucune recherche pour cette réponse.', 'OpenLab recorded no search for this answer.'),
  file: () => tx('OpenLab n’a trace d’aucun changement de fichier pour cette réponse.', 'OpenLab recorded no change to a file for this answer.'),
  run: () => tx('OpenLab n’a rien exécuté pour cette réponse.', 'OpenLab ran nothing for this answer.'),
  'missing-file': () => tx('Ce fichier n’existe pas dans OpenLab : rien n’a été créé sous ce nom.', 'This file does not exist in OpenLab: nothing was made under this name.'),
  link: () => tx('OpenLab n’a trouvé ce lien dans aucune source lue : il peut être inventé.', 'OpenLab found this link in none of the sources read: it may be made up.'),
  figure: () => tx('Ce chiffre n’est dans rien de ce qui a été lu ou calculé : à vérifier.', 'This figure is in nothing that was read or worked out: check it.'),
  send: () => tx('OpenLab n’a rien envoyé pour cette réponse.', 'OpenLab sent nothing for this answer.'),
};

/** Shown whatever the setting of the traces: the answer says something that did not happen. */
export const TruthBox: React.FC<{ claims?: Unconfirmed[] }> = ({ claims }) =>
  claims?.length ? (
    <div
      role="note"
      data-testid="truth-box"
      className="mt-2 px-3 py-2 flex gap-2 rounded-[var(--radius-control)] border border-[var(--border-subtle)] text-[13px] text-[var(--text-primary)]"
    >
      <AlertTriangle className="w-4 h-4 mt-0.5 shrink-0 text-[var(--warning)]" aria-hidden="true" />
      <ul className="space-y-1">
        {claims.map((c) => (
          <li key={c.kind}>
            {tx(`Le modèle écrit « ${c.quote} ».`, `The model writes “${c.quote}”.`)} {CLAIMED[c.kind]()}
          </li>
        ))}
      </ul>
    </div>
  ) : null;

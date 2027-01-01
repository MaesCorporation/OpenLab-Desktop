// Above an answer: how long the model thought, then, in order, what it told itself and what OpenLab really did. Its
// words come from the model; the lines with an icon come from the calls OpenLab recorded. Neither is ever made up.
import React, { useEffect, useMemo, useState } from 'react';
import { AlertTriangle, Ban, Check, ChevronDown, ChevronRight, CircleSlash, FileMinus2, FilePen, FilePlus2, FileText, Globe, Loader2, Search, X } from 'lucide-react';
import type { AnswerTrace, DiffView, ShellView, ToolCallRecord, TraceStep, Unconfirmed } from '../types';
import { describeAction, hostOf, pageOf, spell, webLink } from '../lib/actions';
import { api } from '../services/api';
import { useAppStore } from '../store/appStore';
import { tx } from '../i18n';
import { LiveSandbox, SandboxCard } from './SandboxCard';
import { runsOf } from '../lib/sandbox';

const PRE = 'p-2 rounded-lg bg-[var(--bg-sidebar)] text-[var(--text-primary)] font-mono-code text-[11px] whitespace-pre-wrap break-words max-h-64 overflow-y-auto';
const SHOWN_PAGES = 5;

type Row =
  | { kind: 'think'; text: string }
  | { kind: 'search'; calls: ToolCallRecord[] }
  | { kind: 'pages'; calls: ToolCallRecord[] }
  | { kind: 'created'; calls: ToolCallRecord[] }
  | { kind: 'action'; call: ToolCallRecord };

const outputOf = (tc: ToolCallRecord): any => {
  try {
    return JSON.parse(tc.output || '');
  } catch {
    return null;
  }
};
const worked = (tc: ToolCallRecord) => !tc.isError && !tc.guard;

/** Searches in a row are one line, pages read in a row too, and many new files. */
export function rowsOf(steps: TraceStep[], tools: ToolCallRecord[]): Row[] {
  const rows: Row[] = [];
  const byId = new Map(tools.map((t) => [t.id, t]));
  for (const s of steps) {
    if (s.think !== undefined) {
      if (s.think.trim()) rows.push({ kind: 'think', text: s.think.trim() });
      continue;
    }
    const call = byId.get(s.tool!);
    if (!call) continue;
    const kind = !worked(call) ? 'action' : call.name === 'connector_web_search' ? 'search' : pageOf(call) ? 'pages' : call.view?.kind === 'diff' && call.view.status === 'created' ? 'created' : 'action';
    const last = rows.at(-1);
    if (kind !== 'action' && last?.kind === kind) (last as { calls: ToolCallRecord[] }).calls.push(call);
    else rows.push(kind === 'action' ? { kind, call } : { kind, calls: [call] });
  }
  return rows;
}

/** The names of the pages that were found, by their address. */
export function titlesOf(tools: ToolCallRecord[]): Map<string, string> {
  const names = new Map<string, string>();
  for (const c of tools) if (c.name === 'connector_web_search') for (const r of outputOf(c)?.results || []) if (r.title && webLink(r.url)) names.set(webLink(r.url), String(r.title));
  return names;
}

/** The little picture of a site, from the site itself, through OpenLab. Its first letter until then, or without it. */
const Favicon: React.FC<{ host: string }> = ({ host }) => {
  const [src, setSrc] = useState('');
  useEffect(() => {
    let gone = false;
    api.favicon(host).then((u) => !gone && setSrc(u));
    return () => {
      gone = true;
    };
  }, [host]);
  return (
    <span title={host} className="w-4 h-4 -ml-1 first:ml-0 inline-flex items-center justify-center rounded-full overflow-hidden bg-[var(--bg-surface)] ring-1 ring-[var(--bg-main)] text-[9px] font-semibold uppercase text-[var(--text-secondary)]">
      {src ? <img src={src} alt="" className="w-full h-full object-cover" /> : host[0]}
    </span>
  );
};

const Item: React.FC<{ icon: React.ReactNode; children: React.ReactNode; testId?: string; state?: string }> = ({ icon, children, testId, state }) => (
  <li className="relative flex gap-2.5 pb-3 last:pb-0" data-testid={testId} data-state={state}>
    {/* The thin line that joins a step to the next. */}
    <span className="trace-line absolute left-[7px] top-5 bottom-0 w-px bg-[var(--border-subtle)]" aria-hidden="true" />
    <span className="relative w-[15px] h-5 shrink-0 flex items-center justify-center text-[var(--text-secondary)]">{icon}</span>
    <div className="min-w-0 flex-1 leading-5">{children}</div>
  </li>
);

const Bullet = () => <span className="w-1.5 h-1.5 rounded-full bg-[var(--text-muted)]" aria-hidden="true" />;

const Pages: React.FC<{ links: { title: string; url: string }[] }> = ({ links }) => {
  const [all, setAll] = useState(false);
  return (
    <>
      <span className="mr-2">{tx(`Parcourir ${links.length} page${links.length > 1 ? 's' : ''}`, `Read ${links.length} page${links.length === 1 ? '' : 's'}`)}</span>
      {(all ? links : links.slice(0, SHOWN_PAGES)).map((l) => (
        <a key={l.url} href={l.url} target="_blank" rel="noreferrer noopener" title={l.url} className="inline-block max-w-64 truncate align-bottom mr-3 underline decoration-dotted underline-offset-4 text-[var(--text-secondary)] hover:text-[var(--text-primary)]">
          {l.title}
          <span aria-hidden="true"> ↗</span>
        </a>
      ))}
      {links.length > SHOWN_PAGES && !all && (
        <button type="button" onClick={() => setAll(true)} className="px-1.5 rounded bg-[var(--bg-surface)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]">
          {tx('Voir tout', 'Show all')}
        </button>
      )}
    </>
  );
};

/** The lines changed, green and red. The first ones, then all of them. */
export const DiffLines: React.FC<{ view: DiffView; short?: boolean }> = ({ view, short = true }) => {
  const [all, setAll] = useState(!short);
  const changed = view.hunks.flatMap((h) => h.lines).filter((l) => l.type !== 'context');
  const lines = all ? view.hunks.flatMap((h, i) => [...(i ? [{ type: 'gap' as const, text: '⋯' }] : []), ...h.lines]) : changed.slice(0, 4);
  const color = { add: 'bg-[var(--success)]/10 text-[var(--success)]', remove: 'bg-[var(--danger)]/10 text-[var(--danger)]', context: 'text-[var(--text-secondary)]', gap: 'text-[var(--text-muted)]' };
  if (!changed.length) return null;
  return (
    <div className="mt-1 rounded-md overflow-hidden font-mono-code text-[11px]" data-testid="trace-diff">
      <div className="max-h-96 overflow-auto">
        {lines.map((l, i) => (
          <div key={i} className={`px-2 whitespace-pre-wrap break-all ${color[l.type]}`}>
            {{ add: '+ ', remove: '- ', context: '  ', gap: '' }[l.type]}
            {l.text}
          </div>
        ))}
      </div>
      {!all && changed.length > 4 && (
        <button type="button" onClick={() => setAll(true)} className="w-full px-2 py-0.5 text-left font-sans text-[var(--text-secondary)] hover:text-[var(--text-primary)] bg-[var(--bg-surface)]">
          {tx(`Voir les ${changed.length} lignes`, `Show the ${changed.length} lines`)}
        </button>
      )}
    </div>
  );
};

export const testsLabel = ({ passed, failed }: { passed: number; failed: number }) =>
  [failed && tx(`${failed} test${failed > 1 ? 's' : ''} en échec`, `${failed} failed test${failed === 1 ? '' : 's'}`), (passed || !failed) && tx(`${passed} test${passed > 1 ? 's' : ''} réussi${passed > 1 ? 's' : ''}`, `${passed} passed test${passed === 1 ? '' : 's'}`)].filter(Boolean).join(', ');

const Shell: React.FC<{ tc: ToolCallRecord; running: boolean }> = ({ tc, running }) => {
  const view = tc.view?.kind === 'shell' ? (tc.view as ShellView) : null;
  const out = outputOf(tc);
  const [open, setOpen] = useState(false);
  const text = view?.output || out?.error || out?.stdout || '';
  const last = tc.isError ? '' : view?.tests ? testsLabel(view.tests) : text.trim().split('\n').filter(Boolean).at(-1) || '';
  return (
    <>
      <button type="button" disabled={!text} aria-expanded={open} onClick={() => setOpen(!open)} className="max-w-full text-left font-mono-code text-[12px] text-[var(--text-primary)]">
        <span className="break-all">$ {String((tc.args as { command?: string }).command || '')}</span>
        {!open && !running && last && <span className="text-[var(--text-secondary)]"> — {last.slice(0, 90)}</span>}
      </button>
      {view?.url && (
        <a href={view.url} target="_blank" rel="noreferrer noopener" className="ml-2 underline underline-offset-2 text-[var(--text-secondary)]">
          {view.url}
        </a>
      )}
      {open && (
        <pre tabIndex={0} className={`mt-1 ${PRE}`} data-testid="trace-output">
          {text}
        </pre>
      )}
    </>
  );
};

const ActionRow: React.FC<{ tc: ToolCallRecord; running: boolean; code: boolean; detailed: boolean; owner?: string }> = ({ tc, running, code, detailed, owner }) => {
  const a = describeAction(tc);
  const shell = /^(code_shell|connector_shell_exec)$/.test(tc.name);
  const diff = tc.view?.kind === 'diff' ? (tc.view as DiffView) : null;
  const box = runsOf([tc])[0];
  const failed = tc.view?.kind === 'shell' && tc.view.code !== 0 && tc.view.code !== null;
  const icon = running ? (
    <Loader2 className="w-3.5 h-3.5 animate-spin text-[var(--accent)]" aria-hidden="true" />
  ) : a.state === 'refused' ? (
    <Ban className="w-3.5 h-3.5 text-[var(--warning)]" role="img" aria-label={tx('Refusé', 'Refused')} />
  ) : a.state === 'stopped' ? (
    <CircleSlash className="w-3.5 h-3.5" role="img" aria-label={tx('Non envoyé', 'Not sent')} />
  ) : a.state === 'failed' || failed ? (
    <X className="w-3.5 h-3.5 text-[var(--danger)]" role="img" aria-label={tx('Échec', 'Failed')} />
  ) : diff ? (
    React.createElement({ created: FilePlus2, changed: FilePen, deleted: FileMinus2 }[diff.status], { className: 'w-3.5 h-3.5', 'aria-hidden': true })
  ) : tc.name.startsWith('code_') && !shell ? (
    <FileText className="w-3.5 h-3.5" aria-hidden="true" />
  ) : tc.name.startsWith('browser_') ? (
    <Globe className="w-3.5 h-3.5" aria-hidden="true" />
  ) : (
    <Check className="w-3.5 h-3.5 text-[var(--success)]" role="img" aria-label={tx('Fait', 'Done')} />
  );
  return (
    <Item icon={icon} testId="trace-action" state={running ? 'running' : a.state}>
      {shell && code ? (
        <Shell tc={tc} running={running} />
      ) : (
        <span className="text-[var(--text-primary)] break-words">
          {a.text}
          {diff && diff.added + diff.removed > 0 && (
            <span className="ml-2 text-[11px]">
              <span className="text-[var(--success)]">+{diff.added}</span> <span className="text-[var(--danger)]">−{diff.removed}</span>
            </span>
          )}
          {!running && (tc.ms ?? 0) >= 2000 && <span className="text-[var(--text-secondary)]"> · {spell(tc.ms!)}</span>}
        </span>
      )}
      {code && diff && <DiffLines view={diff} />}
      {!running && a.notes.length > 0 && <p className="text-[var(--text-secondary)] break-words">{a.notes.join(' ')}</p>}
      {running && owner && tc.name === 'sandbox_run' && (
        <details>
          <summary className="w-fit cursor-pointer text-[var(--text-secondary)] hover:text-[var(--text-primary)]">{tx('Suivre ou arrêter ce programme', 'Follow or stop this program')}</summary>
          <LiveSandbox owner={owner} />
        </details>
      )}
      {!running && box && (
        <details className="group/box">
          <summary className="w-fit cursor-pointer text-[var(--text-secondary)] hover:text-[var(--text-primary)]">{tx('Voir ce programme', 'See this program')}</summary>
          <SandboxCard runId={box} joined={() => true} redone />
        </details>
      )}
      {!running && detailed && code && (
        <details>
          <summary className="w-fit cursor-pointer text-[var(--text-secondary)]">{tx('Voir le détail', 'Show the details')}</summary>
          <pre tabIndex={0} className={`mt-1 ${PRE}`}>
            {JSON.stringify(tc.args, null, 2)}
            {tc.output && `\n\n${tc.output}`}
          </pre>
        </details>
      )}
    </Item>
  );
};

const RowView: React.FC<{ row: Row; running?: ToolCallRecord; code: boolean; detailed: boolean; owner?: string; titles?: Map<string, string> }> = ({ row, running, code, detailed, owner, titles }) => {
  if (row.kind === 'think')
    return (
      <Item icon={<Bullet />} testId="trace-think">
        <p className="whitespace-pre-wrap break-words text-[var(--text-secondary)]">{code ? row.text : withoutCode(row.text)}</p>
      </Item>
    );
  if (row.kind === 'action') return <ActionRow tc={row.call} running={row.call === running} code={code} detailed={detailed} owner={owner} />;
  const icon = { search: <Search className="w-3.5 h-3.5" aria-hidden="true" />, pages: <FileText className="w-3.5 h-3.5" aria-hidden="true" />, created: <FilePlus2 className="w-3.5 h-3.5" aria-hidden="true" /> }[row.kind];
  if (row.kind === 'created' && row.calls.length < 4)
    return (
      <>
        {row.calls.map((c) => (
          <ActionRow key={c.id} tc={c} running={c === running} code={code} detailed={detailed} />
        ))}
      </>
    );
  if (row.kind === 'created')
    return (
      <Item icon={icon} testId="trace-action" state="ok">
        <details>
          <summary className="cursor-pointer text-[var(--text-primary)]">{tx(`Fichiers créés : ${row.calls.length}`, `Files created: ${row.calls.length}`)}</summary>
          <ul className="pt-1 font-mono-code text-[11px] text-[var(--text-secondary)]">
            {row.calls.map((c) => (
              <li key={c.id} className="break-all">
                {(c.view as DiffView).file} <span className="text-[var(--success)]">+{(c.view as DiffView).added}</span>
              </li>
            ))}
          </ul>
        </details>
      </Item>
    );
  if (row.kind === 'search') {
    const found = new Map<string, string>();
    for (const c of row.calls) for (const r of outputOf(c)?.results || []) if (webLink(r.url)) found.set(webLink(r.url), hostOf(r.url));
    const waiting = row.calls.includes(running as ToolCallRecord);
    const hosts = [...new Set(found.values())].slice(0, 6);
    return (
      <Item icon={waiting ? <Loader2 className="w-3.5 h-3.5 animate-spin text-[var(--accent)]" aria-hidden="true" /> : icon} testId="trace-action" state={waiting ? 'running' : 'ok'}>
        <span className="text-[var(--text-primary)]" title={row.calls.map((c) => (c.args as { query?: string }).query).join('\n')}>
          {waiting && !found.size ? tx('Recherche sur le Web…', 'Searching the Web…') : tx(`${found.size} page${found.size > 1 ? 's' : ''} Web trouvée${found.size > 1 ? 's' : ''}`, `${found.size} Web page${found.size === 1 ? '' : 's'} found`)}
        </span>
        {hosts.length > 0 && (
          <span className="ml-2 inline-flex align-text-bottom">
            {hosts.map((h) => (
              <Favicon key={h} host={h} />
            ))}
          </span>
        )}
      </Item>
    );
  }
  const links = [...new Map(row.calls.map((c) => pageOf(c)!).map((p) => [p.url, { ...p, title: p.title === hostOf(p.url) ? titles?.get(p.url) || p.title : p.title }])).values()];
  return (
    <Item icon={icon} testId="trace-action" state="ok">
      <Pages links={links} />
    </Item>
  );
};

/** In Chat, what the model told itself is read, not its code. */
const withoutCode = (text: string) => text.replace(/```[\s\S]*?(```|$)/g, '…').replace(/\n{3,}/g, '\n\n');

interface Props {
  /** Absent for an answer older than the traces: nothing is said about its thinking. */
  trace?: AnswerTrace | null;
  tools?: ToolCallRecord[];
  steps?: TraceStep[];
  /** In Code, the lines changed and what the commands printed are there; in Chat, no code. */
  code?: boolean;
  /** While the answer is being made. */
  live?: { answering: boolean };
  /** Whose programs these are, to follow the one in progress. */
  owner?: string;
}

/** Opened or folded by the user, by its first action: a finished answer is drawn again, and stays as they left it. */
const kept = new Map<string, boolean>();

export const TraceBlock: React.FC<Props> = ({ trace, tools = [], steps: lived, code = false, live, owner }) => {
  const level = useAppStore((s) => s.traces);
  /** Followed while it works, folded once it answers; a click of the user decides after that. */
  const key = tools[0]?.id || '';
  const [chosen, setChosen] = useState<boolean | null>(() => kept.get(key) ?? null);
  const choose = (v: boolean) => {
    setChosen(v);
    if (!key) return;
    kept.set(key, v);
    if (kept.size > 50) kept.delete(kept.keys().next().value!);
  };
  const [since] = useState(() => Date.now());
  const [now, setNow] = useState(since);
  const busy = Boolean(live && !live.answering);
  useEffect(() => {
    if (!busy) return;
    const t = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(t);
  }, [busy]);

  const steps = lived || trace?.steps;
  const rows = useMemo(
    // An answer from before the steps were kept: its thinking first, then what was done.
    () => rowsOf(steps?.length ? steps : [...(trace?.thinking?.text ? [{ think: trace.thinking.text }] : []), ...tools.map((t) => ({ tool: t.id }))], tools),
    [steps, trace, tools]
  );
  /** A page read after a search has the name that the search gave it. */
  const titles = useMemo(() => titlesOf(tools), [tools]);
  if (level === 'hidden') return null;
  if (!trace?.thinking && !rows.length) return null;

  const open = chosen ?? busy;
  const running = live ? tools.find((t) => !t.output) : undefined;
  const ms = live ? now - since : (tools.length ? trace?.ms : trace?.thinking?.ms) || trace?.ms || 0;
  const title = busy ? tx(`Réflexion depuis ${spell(ms)}`, `Thinking for ${spell(ms)}`) : tx(`Réfléchi pendant ${spell(ms)}`, `Thought for ${spell(ms)}`);
  return (
    <div className="mb-3 text-[13px] text-[var(--text-secondary)]" data-testid="thinking-block">
      <button type="button" onClick={() => choose(!open)} aria-expanded={open} className="min-h-7 flex items-center gap-1.5 text-left text-[var(--text-secondary)] hover:text-[var(--text-primary)]">
        <span className={busy ? 'animate-pulse' : ''} aria-live="polite">
          {title}
        </span>
        {open ? <ChevronDown className="w-3.5 h-3.5 shrink-0" aria-hidden="true" /> : <ChevronRight className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />}
      </button>
      {open && (
        <ol className="mt-2 [&>li:last-child>.trace-line]:hidden" data-testid="trace-steps">
          {rows.map((r, i) => (
            <RowView key={i} row={r} running={running} code={code} detailed={level === 'detailed'} owner={owner} titles={titles} />
          ))}
          {trace?.thinking?.cut && <Item icon={<Bullet />}>{tx('La fin, trop longue, n’est pas gardée.', 'The end, too long, is not kept.')}</Item>}
        </ol>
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

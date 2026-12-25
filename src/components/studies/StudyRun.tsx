// A study at work: who does what, the shared journal, what comes in, what it costs, and the report being written.
import React, { useEffect, useMemo, useRef, useState } from 'react';
import { BookOpen,
  AlertTriangle,
  ArrowUp,
  Check,
  CheckCircle2,
  ChevronDown,
  Circle,
  Clock,
  Download,
  ExternalLink,
  FileText,
  Globe,
  Loader2,
  Pause,
  Pencil,
  Play,
  Plus,
  RotateCcw,
  ShieldCheck,
  Square,
  Trash2,
  Wallet,
  Workflow,
  X,
} from 'lucide-react';
import type { Agent, AIModel, Project, ResearchCatalog, ResearchEvent, ResearchMember, ResearchStudy } from '../../types';
import { api } from '../../services/api';
import { useAppStore } from '../../store/appStore';
import { tx } from '../../i18n';
import { Sure, useDialog } from '../dialog';
import { MessageMarkdown } from '../MessageMarkdown';
import { MoneyField } from '../MoneyField';
import { ModelPicker } from '../ModelPicker';
import { SandboxCard } from '../SandboxCard';
import { MadeFiles } from '../MadeFiles';
import { TraceBlock } from '../TraceBlock';
import { btn, field, panel } from '../ui';
import { JournalPanel, LevelChoice, levelText } from '../agents/Freedom';
import { useToolGroups } from '../agents/shared';
import { toolLabel } from '../proactive/ApprovalCard';
import { AddSpecialist } from './AddSpecialist';
import { Application } from './Application';
import { Build } from './Build';
import { Coverage } from './Coverage';
import { Due } from './Due';
import { Follow } from './Follow';
import { Outcomes } from './Outcomes';
import { Results } from './Results';
import { KeepSpecialists } from './KeepSpecialists';
import { leaving } from './Filing';
import { filesToDocuments } from './NewStudy';
import { Passage, SENTENCES, sentenceParts } from './Passage';
import { Bilan, Spending } from './Bilan';
import { Path } from './Path';
import { about, BASE, duration, Face, measureText, memberState, money, nameOf, stateLabel, statusLabel, type MemberState } from './shared';

type Filter = 'all' | 'exchanges' | 'disagreements' | 'checks';
/** The last version of each file the team made. */
const madeIn = (study: ResearchStudy) => [...new Map(study.events.flatMap((e) => e.data.files || []).map((f) => [f.name, f])).values()];

const IN: Record<Filter, ResearchEvent['kind'][] | null> = {
  all: null,
  exchanges: ['instruction', 'answer', 'user'],
  disagreements: ['disagreement'],
  checks: ['check'],
};
const time = (iso: string) => new Date(iso).toLocaleTimeString(tx('fr-FR', 'en-US'), { hour: '2-digit', minute: '2-digit' });
const card = `${panel} bg-[var(--bg-main)]`;

function save(name: string, body: string, type: string) {
  const url = URL.createObjectURL(new Blob([body], { type }));
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
/** Past this time on one step, the user is told, and can start it again or change its model. */
const SLOW = 10 * 60_000;
const fileName = (title: string) => title.replace(/[^\p{L}\p{N}_-]+/gu, '-').slice(0, 60) || 'etude';

/** The words of a member, with its sources as links. */
const Words: React.FC<{ body: string; study: ResearchStudy }> = ({ body, study }) => {
  const by = new Map(study.sources.map((s) => [s.n, s]));
  const linked = body.replace(/\[\s*(?:S\s*)?\d+(?:\s*[,;]\s*(?:S\s*)?\d+)*\s*\]/gi, (c) =>
    [...c.matchAll(/\d+/g)]
      .map((d) => by.get(Number(d[0])))
      .filter(Boolean)
      .map((s) => (s!.url ? `[\\[${s!.n}\\]](${s!.url})` : `\\[${s!.n}\\]`))
      .join(' ')
  );
  return (
    <div className="prose-note text-[13px] leading-relaxed text-[var(--text-secondary)] [&_p]:my-1 [&_ul]:my-1 break-words">
      <MessageMarkdown content={linked} />
    </div>
  );
};

/** « [[3]] »: the number of a source, kept as it is written. */
const NUMBERS = /\[\[(\d+)\]\]/g;
/** The text of a report, and its list of sources, which is folded on the screen. */
const apart = (md: string) => {
  const title = '\n## Sources\n';
  const at = md.indexOf(title);
  if (at < 0) return [md, ''];
  const after = md.indexOf('\n## ', at + title.length);
  return [md.slice(0, at) + (after < 0 ? '' : md.slice(after)), md.slice(at + title.length, after < 0 ? undefined : after)];
};

const Report: React.FC<{ study: ResearchStudy; onClose: () => void; onTask: (d: { name: string; prompt: string }) => void }> = ({ study, onClose, onTask }) => {
  const ref = useDialog(true, onClose);
  const [error, setError] = useState('');
  const [opened, setOpened] = useState<number>();
  const checks = study.report.checks || [];
  const parts = useMemo(() => sentenceParts(setOpened), []);
  const [told, listed] = apart(study.marked || study.markdown);
  const pdf = async () => {
    setError('');
    try {
      const { html } = await api.researchReport(study.id);
      const bridge = (window as any).electronAPI;
      if (bridge?.savePdf) await bridge.savePdf(html, fileName(study.title));
      else save(`${fileName(study.title)}.html`, html, 'text/html');
    } catch (e: any) {
      setError(e.message || String(e));
    }
  };
  const brief = study.report.sections?.find((s) => s.key === 'brief')?.body || study.question;
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4" onClick={(e) => e.target === e.currentTarget && onClose()}>
      {opened !== undefined && checks[opened] && <Passage check={checks[opened]} sources={study.sources} onClose={() => setOpened(undefined)} />}
      <div
        ref={ref}
        role="dialog"
        aria-modal="true"
        aria-label={tx('Rapport', 'Report')}
        data-testid="study-report"
        className="w-full max-w-3xl max-h-[92vh] flex flex-col rounded-[var(--radius-dialog)] bg-[var(--bg-elevated)] border border-[var(--border-subtle)] shadow-lg"
      >
        <header className="flex flex-wrap items-center gap-2 p-4 border-b border-[var(--border-subtle)]">
          <span className="flex-1 text-sm font-medium text-[var(--text-primary)]">
            {study.use.quiet
              ? tx('Résultat', 'Result')
              : (study.status === 'done' && !study.steps.some((x) => x.kind !== 'result' && x.state === 'skipped')) || study.steps.some((x) => x.kind === 'hand' && x.state === 'done')
                ? tx('Rapport', 'Report')
                : tx('Brouillon du rapport', 'Draft of the report')}
          </span>
          <button type="button" onClick={pdf} className={btn.secondary} data-testid="report-pdf">
            <Download className="w-4 h-4" aria-hidden="true" /> PDF
          </button>
          <button
            type="button"
            onClick={async () => save(`${fileName(study.title)}.html`, (await api.researchReport(study.id)).html, 'text/html')}
            className={btn.secondary}
          >
            {tx('Page', 'Page')}
          </button>
          <button type="button" onClick={() => save(`${fileName(study.title)}.md`, study.markdown, 'text/markdown')} className={btn.secondary}>
            Markdown
          </button>
          <button type="button" onClick={onClose} aria-label={tx('Fermer', 'Close')} className={btn.icon}>
            <X className="w-4 h-4" aria-hidden="true" />
          </button>
        </header>
        {error && (
          <p role="alert" className="px-4 pt-2 text-xs text-[var(--danger)]">
            {error}
          </p>
        )}
        <div className="prose-chat prose-doc flex-1 overflow-y-auto p-6" tabIndex={0}>
          {study.marked && (
            <p className="text-xs text-[var(--text-secondary)]">
              {tx('Une phrase soulignée en pointillés s’ouvre : vous lisez le passage de sa source.', 'A sentence with a dotted line opens: you read the passage of its source.')}
            </p>
          )}
          <MessageMarkdown content={told.replace(NUMBERS, '[\\[$1\\]]')} plugins={SENTENCES} parts={parts} />
          {listed && (
            <details className="border-t border-[var(--border-subtle)] pt-3" data-testid="report-sources">
              <summary className="min-h-8 leading-8 cursor-pointer font-semibold text-[var(--text-primary)]">
                Sources <span className="font-normal text-[var(--text-secondary)]">{study.sources.length}</span>
              </summary>
              <MessageMarkdown content={listed.replace(NUMBERS, '[\\[$1\\]]')} />
            </details>
          )}
          <MadeFiles files={madeIn(study)} label={tx('Fichiers de l’étude', 'Files of the study')} />
        </div>
        <footer className="flex flex-wrap items-center justify-between gap-2 p-4 border-t border-[var(--border-subtle)]">
          <span className="text-xs text-[var(--text-secondary)]">
            {tx('Rien n’est envoyé ni publié : le rapport reste chez vous.', 'Nothing is sent or published: the report stays with you.')}
          </span>
          <button
            type="button"
            onClick={() =>
              onTask({
                name: study.title.slice(0, 80),
                prompt: tx(
                  `À partir de cette conclusion d’étude, dis-moi ce qui a changé et ce que je dois faire :\n\n${brief}`,
                  `From this study’s conclusion, tell me what changed and what I should do:\n\n${brief}`
                ),
              })
            }
            className={btn.secondary}
            data-testid="report-task"
          >
            {tx('En faire une tâche d’agent', 'Make it a task for an agent')}
          </button>
        </footer>
      </div>
    </div>
  );
};

/** Another model for a member, during the study. */
const MemberDialog: React.FC<{
  study: ResearchStudy;
  member: ResearchMember;
  models: AIModel[];
  onChange: (p: Promise<{ study: ResearchStudy }>) => void;
  onClose: () => void;
}> = ({ study, member, models, onChange, onClose }) => {
  const ref = useDialog(true, onClose);
  const mine = study.steps.filter((s) => s.member === member.key);
  const groups = useToolGroups() || [];
  const level = member.level || study.freedom.level;
  const held = member.tools ?? (level === 'free' ? groups.map((g) => g.id) : ['sandbox_']);
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4" onClick={(e) => e.target === e.currentTarget && onClose()}>
      <div
        ref={ref}
        role="dialog"
        aria-modal="true"
        aria-label={member.name}
        className="w-full max-w-md rounded-[var(--radius-dialog)] bg-[var(--bg-elevated)] border border-[var(--border-subtle)] shadow-lg p-5 space-y-3"
      >
        <h2 className="text-base font-semibold text-[var(--text-primary)]">{member.name}</h2>
        <p className="text-[13px] text-[var(--text-secondary)]">{member.mission || member.does}</p>
        {mine.some((s) => s.state === 'running') && (
          <button
            type="button"
            onClick={() => (onChange(api.changeResearch(study.id, 'retry', { member: member.key })), onClose())}
            className={btn.secondary}
            data-testid="member-retry"
          >
            <RotateCcw className="w-4 h-4" aria-hidden="true" /> {tx('Relancer son travail maintenant, consigne plus courte', 'Start its work again now, shorter instruction')}
          </button>
        )}
        {mine.some((s) => s.error) && <p className="text-xs text-[var(--danger)]">{mine.find((s) => s.error)!.error}</p>}
        <ModelPicker
          label={tx('Son modèle, pour la suite', 'Its model, from now on')}
          models={models}
          value={member.model}
          onChange={(model) => onChange(api.changeResearch(study.id, 'model', { member: member.key, model }))}
          empty="default"
        />
        <label className="block text-[13px] font-medium text-[var(--text-primary)]">
          {tx('Sa liberté', 'Its freedom')}
          <select
            value={member.level || ''}
            data-testid="member-level"
            onChange={(e) => onChange(api.changeResearch(study.id, 'freedom', { member: member.key, level: e.target.value }))}
            className={`${field} mt-1.5`}
          >
            <option value="">
              {tx(
                `Celle de l’étude : ${levelText(study.freedom.level)[0].toLowerCase()}`,
                `The one of the study: ${levelText(study.freedom.level)[0].toLowerCase()}`
              )}
            </option>
            {(['read', 'ask', 'free'] as const).map((l) => (
              <option key={l} value={l}>
                {levelText(l)[0]}
              </option>
            ))}
          </select>
        </label>
        {!member.agent_id && level !== 'read' && (
          <fieldset data-testid="member-tools">
            <legend className="mb-1 text-[13px] font-medium text-[var(--text-primary)]">{tx('Ses outils', 'Its tools')}</legend>
            {groups.map((g) => (
              <div key={g.id} className="flex flex-wrap items-center justify-between gap-2 py-0.5">
                <label className="flex items-center gap-2 text-[13px] text-[var(--text-primary)]">
                  <input
                    type="checkbox"
                    className="accent-[var(--accent)]"
                    checked={held.includes(g.id)}
                    onChange={(e) =>
                      onChange(
                        api.changeResearch(study.id, 'freedom', {
                          member: member.key,
                          level: member.level,
                          tools: e.target.checked ? [...held, g.id] : held.filter((x) => x !== g.id),
                        })
                      )
                    }
                  />
                  {g.label}
                </label>
              </div>
            ))}
          </fieldset>
        )}
        <div className="flex justify-end">
          <button type="button" onClick={onClose} className={btn.primary}>
            {tx('Fermer', 'Close')}
          </button>
        </div>
      </div>
    </div>
  );
};

/** How far the team goes alone: changed at any time, taken back in one click. */
const FreedomDialog: React.FC<{
  study: ResearchStudy;
  onChange: (p: Promise<{ study: ResearchStudy }>) => void;
  onReload: () => void;
  onClose: () => void;
}> = ({ study, onChange, onReload, onClose }) => {
  const ref = useDialog(true, onClose);
  const [f, setF] = useState(study.freedom);
  const over = ['done', 'stopped'].includes(study.status);
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4" onClick={(e) => e.target === e.currentTarget && onClose()}>
      <div
        ref={ref}
        role="dialog"
        aria-modal="true"
        aria-label={tx('Liberté de l’équipe', 'Freedom of the team')}
        data-testid="study-freedom"
        className="w-full max-w-lg max-h-[88vh] overflow-y-auto rounded-[var(--radius-dialog)] bg-[var(--bg-elevated)] border border-[var(--border-subtle)] shadow-lg p-5 space-y-4"
      >
        <h2 className="text-base font-semibold text-[var(--text-primary)]">{tx('Liberté de l’équipe', 'Freedom of the team')}</h2>
        {!over && (
          <LevelChoice
            name="run-freedom"
            legend={tx('Jusqu’où elle va seule', 'How far it goes alone')}
            value={f.level}
            onChange={(level) => setF({ ...f, level })}
          />
        )}
        <JournalPanel kind="study" id={study.id} freedom={study.freedom} rules={study.team.filter((m) => m.level === 'free').length} onTakenBack={onReload} />
        <div className="flex justify-end gap-2">
          <button type="button" onClick={onClose} className={btn.secondary}>
            {tx('Fermer', 'Close')}
          </button>
          {!over && (
            <button
              type="button"
              disabled={JSON.stringify(f) === JSON.stringify(study.freedom)}
              onClick={() => (onChange(api.changeResearch(study.id, 'freedom', { freedom: f })), onClose())}
              className={btn.primary}
              data-testid="study-freedom-save"
            >
              {tx('Appliquer', 'Apply')}
            </button>
          )}
        </div>
      </div>
    </div>
  );
};

export const StudyRun: React.FC<{
  id: string;
  catalog: ResearchCatalog | null;
  onCatalog: (c: ResearchCatalog) => void;
  agents: Agent[];
  models: AIModel[];
  projects: Project[];
  onBack: () => void;
  onOpen: (id: string) => void;
  onRecipe: (from: string) => void;
  onTask: (d: { name: string; prompt: string }) => void;
}> = ({ id, catalog, onCatalog, agents, models, projects, onBack, onOpen, onRecipe, onTask }) => {
  const [study, setStudy] = useState<ResearchStudy | null>(null);
  const [error, setError] = useState('');
  const [filter, setFilter] = useState<Filter>('all');
  const [adding, setAdding] = useState(false);
  const [reading, setReading] = useState('');
  const [refused, setRefused] = useState<string[]>([]);
  const [steering, setSteering] = useState(false);
  const [report, setReport] = useState(false);
  /** The list of sources: open while they come in, folded once the study is over, unless the user chose. */
  const [folded, setFolded] = useState(() => localStorage.getItem('openlab.study.sources') || '');
  const foldSources = (open: boolean) => {
    setFolded(open ? 'open' : 'closed');
    localStorage.setItem('openlab.study.sources', open ? 'open' : 'closed');
  };
  /** Who worked and from which sources: one click away when results were ticked. */
  const [detailed, setDetailed] = useState(() => localStorage.getItem('openlab.study.details') === 'open');
  const [member, setMember] = useState('');
  const [said, setSaid] = useState('');
  const [to, setTo] = useState('');
  const [more, setMore] = useState(0);
  const [extra, setExtra] = useState<number | null>(null);
  const [other, setOther] = useState('');
  const [busy, setBusy] = useState('');
  /** When the study was last read, and the time now: the clock goes on between two readings. */
  const [clock, setClock] = useState({ read: 0, now: 0 });
  const end = useRef<HTMLDivElement>(null);
  /** The small studies of its results: what they do is seen here too. */
  const led = useRef<string[]>([]);
  const put = (s: ResearchStudy) => {
    const now = Date.now();
    setClock({ read: now, now });
    led.current = s.outcomes?.map((o) => o.study) || [];
    setStudy(s);
  };

  useEffect(() => {
    let live = true;
    let wait: ReturnType<typeof setTimeout> | undefined;
    const load = () =>
      api
        .getResearch(id)
        .then((r) => live && put(r.study))
        .catch((e) => live && setError(e.message || String(e)));
    load();
    // Several events can come at once: one reading is enough.
    const on = (e: Event) => {
      if ((e as CustomEvent).detail !== id && !led.current.includes((e as CustomEvent).detail)) return;
      clearTimeout(wait);
      wait = setTimeout(load, 150);
    };
    window.addEventListener('openlab:research', on);
    window.addEventListener('openlab:files', load);
    return () => {
      live = false;
      clearTimeout(wait);
      window.removeEventListener('openlab:files', load);
      window.removeEventListener('openlab:research', on);
    };
  }, [id]);
  const running = study?.status === 'running';
  const sourcesOpen = folded ? folded === 'open' : running;
  /** The engine of the settings: a study searches with it, like everything else. */
  const web = useAppStore((x) => x.connectors).find((c) => c.id === 'web_search');
  const chosenEngine = web?.engines?.find((e) => e.id === (web.config.engine || 'browser'));
  const engine = chosenEngine?.needsBrowser ? web?.browserEngines?.find((b) => b.id === (web.config.browserEngine || 'duckduckgo'))?.label || '' : chosenEngine?.label || '';
  useEffect(() => {
    if (!running) return;
    const t = setInterval(() => setClock((c) => ({ ...c, now: Date.now() })), 1000);
    return () => clearInterval(t);
  }, [running]);

  const events = useMemo(() => {
    const kinds = IN[filter];
    // The answer to a disagreement is shown inside it.
    return (study?.events || []).filter((e) => (!kinds || kinds.includes(e.kind)) && !(e.kind === 'answer' && e.data.event));
  }, [study, filter]);
  const last = events.at(-1)?.id;
  useEffect(() => {
    if (running) end.current?.scrollIntoView({ block: 'nearest' });
  }, [last]);
  // Over: its answer, with its files, is what is read first.
  const answered = !running && events.at(-1)?.kind === 'report' ? last : 0;
  useEffect(() => {
    const list = end.current?.parentElement;
    const box = list?.closest<HTMLElement>('.overflow-y-auto');
    const answer = list?.querySelector<HTMLElement>('[data-kind=report]:last-of-type');
    if (answered && box && answer) box.scrollTop += answer.getBoundingClientRect().top - box.getBoundingClientRect().top - 12;
  }, [answered]);

  if (!study)
    return (
      <div className="flex-1 p-8 text-[13px] text-[var(--text-secondary)]" role={error ? 'alert' : undefined}>
        {error || tx('Chargement…', 'Loading…')}
      </div>
    );

  const act = async (p: Promise<{ study: ResearchStudy }>, what = 'x') => {
    setBusy(what);
    setError('');
    try {
      const r = await p;
      // The answer can be another study: this screen stays on its own until the other one is opened.
      if (r.study.id === id) put(r.study);
      return r.study;
    } catch (e: any) {
      setError(e.message || String(e));
      return null;
    } finally {
      setBusy('');
    }
  };
  const over = ['done', 'stopped'].includes(study.status);
  // What the end of the time or of the budget left undone can still be done, without doing the rest again.
  const undone = over && study.steps.some((x) => x.state === 'skipped' || x.state === 'failed');
  const idle = study.team.filter((m) => ['untreated', 'failed'].includes(memberState(study, m.key))).map((m) => m.name);
  const elapsed = study.elapsed_ms + (running ? Math.max(0, clock.now - clock.read) : 0);
  // Only the limits the user chose, from where the study went on if it had already ended once.
  const from = study.report.from || { ms: 0, usd: 0 };
  const timeUsed = study.max_minutes > 0 ? (elapsed - from.ms) / (study.max_minutes * 60_000 - from.ms) : 0;
  const moneyUsed = study.cap_usd > 0 ? (study.spent_usd - from.usd) / (study.cap_usd - from.usd) : 0;
  const mainSteps = study.steps.filter((x) => !['verify', 'section', 'change'].includes(x.kind));
  const lateFor = study.team.filter((m) => mainSteps.some((x) => x.member === m.key && ['waiting', 'running', 'skipped'].includes(x.state))).map((m) => m.name);
  const near = !over && Math.max(timeUsed, moneyUsed) >= 0.5 && lateFor.length > 0;
  const same = study.max_minutes > 0 ? Math.max(10, Math.min(60, Math.round(study.max_minutes / 10) * 5)) : 15;
  // A member at the same work for a long time: the user decides, nothing is cut.
  const slow = running ? study.steps.find((x) => x.state === 'running' && x.at && x.member !== 'openlab' && clock.now - Date.parse(x.at) > SLOW) : undefined;
  const finished = study.steps.filter((x) => x.state === 'done').length;
  const progress = (key: string) => {
    const mine = study.steps.filter((x) => x.member === key);
    const now = mine.find((x) => x.state === 'running');
    if (running && now?.at) return tx(`depuis ${duration(clock.now - Date.parse(now.at))}`, `for ${duration(clock.now - Date.parse(now.at))}`);
    return mine.length > 1 ? tx(`${mine.filter((x) => x.state === 'done').length} sur ${mine.length} étapes`, `${mine.filter((x) => x.state === 'done').length} of ${mine.length} steps`) : '';
  };
  const used = study.cap_usd > 0 ? Math.min(100, Math.round((study.spent_usd / study.cap_usd) * 100)) : 0;
  const sections = study.report.sections || [];
  const written = sections.filter((s) => s.state === 'done' && !s.missing).length;
  const halted = study.status === 'paused' && !study.awaiting && study.steps.some((x) => x.state === 'done');
  const made = madeIn(study);
  // A check nobody answered can still be answered while the study is not over.
  const asks = study.report.human?.at(-1);
  const check = asks && !asks.over && (!asks.end || asks.end === 'none') && ['running', 'paused'].includes(study.status) ? asks : null;
  // Studies made before the files were joined to the journal.
  const oldFiles = study.files.filter((f) => !made.some((m) => m.name === f.name));
  const lead = running ? 'running' : over ? (undone ? 'partial' : 'done') : 'waiting';
  const open = study.events.filter((e) => e.kind === 'disagreement' && e.data.status !== 'settled').length;
  const who = study.team.find((m) => m.key === member);
  const { outcomes } = study;
  const missing = (outcomes || []).filter((o) => !['done', 'part'].includes(o.state));

  /** What this member thought and did for these words, read when it is opened. */
  const told = (e: ResearchEvent) => e.data.trace && <TraceBlock trace={e.data.trace} load={() => api.researchTrace(study.id, e.id).then((r) => r.trace)} />;

  const entry = (e: ResearchEvent) => {
    const name = nameOf(study.team, e.author || 'orchestrator');
    const target = e.target && e.kind !== 'status' ? nameOf(study.team, e.target) : '';
    const sources = (e.data.sources || []).map((n) => study.sources.find((s) => s.n === n)).filter(Boolean);
    if (e.kind === 'disagreement') {
      const reply = study.events.find((x) => x.kind === 'answer' && x.data.event === e.id);
      const settled = e.data.status === 'settled';
      return (
        <li
          key={e.id}
          data-kind={e.kind}
          className="rounded-[var(--radius-control)] border border-[var(--warning)] bg-[color-mix(in_oklab,var(--warning)_8%,transparent)] p-3 space-y-1"
        >
          <div className="flex flex-wrap items-center gap-2 text-[13px]">
            <AlertTriangle className="w-4 h-4 text-[var(--warning)]" aria-hidden="true" />
            <span className="font-medium text-[var(--text-primary)] flex-1">{tx('Désaccord', 'Disagreement')}</span>
            <span className="text-xs text-[var(--text-primary)]">{settled ? tx('Tranché', 'Settled') : tx('À trancher', 'To be settled')}</span>
            <time className="text-xs text-[var(--text-secondary)]">{time(e.at)}</time>
          </div>
          <div className="text-xs font-medium text-[var(--text-primary)]">
            {name} → {target}
          </div>
          {told(e)}
          <Words body={e.body} study={study} />
          {reply && (
            <>
              <div className="text-xs font-medium text-[var(--text-primary)]">{nameOf(study.team, reply.author)}</div>
              {told(reply)}
              <Words body={reply.body} study={study} />
            </>
          )}
          {settled ? (
            <Words body={`**${tx('Décision', 'Decision')} (${nameOf(study.team, e.data.by || '')})${tx(' : ', ': ')}** ${e.data.decision || ''}`} study={study} />
          ) : (
            <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
              <span className="text-xs text-[var(--text-secondary)]">
                {tx('Sans décision, les deux avis restent dans le rapport.', 'Without a decision, both opinions stay in the report.')}
              </span>
              <button
                type="button"
                onClick={() => act(api.changeResearch(id, 'settle', { event: e.id, decision: '' }))}
                className={`${btn.secondary} !min-h-7 !text-xs`}
                data-testid="settle"
              >
                <Check className="w-3.5 h-3.5" aria-hidden="true" /> {tx('Marquer comme tranché', 'Mark as settled')}
              </button>
            </div>
          )}
        </li>
      );
    }
    const title =
      e.kind === 'plan'
        ? tx('Plan de travail', 'Work plan')
        : e.kind === 'search'
          ? tx('Recherches', 'Searches')
          : e.kind === 'check'
            ? tx('Vérification', 'Check')
            : e.kind === 'run'
              ? tx('Programme', 'Program')
              : e.kind === 'report'
                ? tx('Réponse de l’étude', 'Answer of the study')
                : e.kind === 'action'
                  ? toolLabel(e.data.tool || '')
                  : '';
    return (
      <li key={e.id} data-kind={e.kind} className="flex gap-2.5">
        <Face name={name} size={28} />
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-baseline gap-x-2 text-[13px]">
            <span className="font-medium text-[var(--text-primary)]">
              {name}
              {target && <span className="font-normal text-[var(--text-secondary)]"> → {target}</span>}
            </span>
            {title && <span className="text-xs text-[var(--text-secondary)]">{title}</span>}
            <time className="ml-auto text-xs text-[var(--text-secondary)]">{time(e.at)}</time>
          </div>
          {told(e)}
          {e.kind === 'run' && e.data.run_id && (
            <SandboxCard
              runId={e.data.run_id}
              joined={(name) => events.some((x) => ['file', 'report'].includes(x.kind) && x.data.files?.some((f: { name: string }) => f.name === name))}
            />
          )}
          {e.kind === 'search' ? (
            <p className="text-[13px] text-[var(--text-secondary)]">
              {e.body
                .split('\n')
                .map((q) => `« ${q} »`)
                .join(', ')}{' '}
              · {e.data.state === 'unsent' ? tx('non envoyée', 'not sent') : e.data.state === 'failed' ? tx('sans réponse', 'no answer') : tx(`${e.data.results} résultats`, `${e.data.results} results`)}
              {e.data.bases && (
                <span className="block text-xs" data-testid="search-bases">
                  {/* « A répondu » only when a real answer came: see SearchState. */}
                  {[
                    [tx('Ont répondu', 'Answered'), e.data.bases.filter((b) => (b.state || (b.error ? 'failed' : 'answered')) === 'answered').map((b) => `${b.name} (${b.results})`)],
                    [tx('Interrogées, sans réponse', 'Asked, no answer'), e.data.bases.filter((b) => (b.state || (b.error ? 'failed' : 'answered')) === 'failed').map((b) => b.name)],
                    [tx('Prévues, non interrogées', 'Planned, not asked'), e.data.bases.filter((b) => b.state === 'unsent').map((b) => b.name)],
                  ]
                    .filter(([, names]) => names.length)
                    .map(([what, names]) => `${what}${tx('\u00a0: ', ': ')}${(names as string[]).join(', ')}`)
                    .join(' · ')}
                </span>
              )}
              {[e.data.error, ...(e.data.bases || []).filter((b) => b.id !== 'web').map((b) => b.error)].filter(Boolean).map((t) => (
                <span key={t} className="block text-[var(--warning)]">
                  {t}
                </span>
              ))}
            </p>
          ) : e.kind === 'error' ? (
            <div data-testid="study-error">
              <p className="text-[13px] text-[var(--warning)]">{e.body}</p>
              {e.data.detail && (
                <details>
                  <summary className="min-h-6 text-xs text-[var(--text-secondary)] cursor-pointer">{tx('Détail technique', 'Technical detail')}</summary>
                  <code className="block text-[11px] font-mono-code break-all whitespace-pre-wrap text-[var(--text-secondary)]">{e.data.detail}</code>
                </details>
              )}
            </div>
          ) : (
            e.body && <Words body={e.body} study={study} />
          )}
          {(e.kind === 'file' || e.kind === 'report') && <MadeFiles files={e.data.files} />}
          {e.kind === 'report' && (outcomes || []).some((o) => o.page && o.study !== study.id) && (
            <div className="flex flex-wrap gap-2 pt-1">
              {outcomes!
                .filter((o) => o.page && o.study !== study.id)
                .map((o) => (
                  <button key={o.id} type="button" onClick={() => onOpen(o.study)} className={btn.secondary}>
                    <ExternalLink className="w-4 h-4" aria-hidden="true" /> {tx(`Ouvrir « ${o.page!.title} »`, `Open “${o.page!.title}”`)}
                  </button>
                ))}
            </div>
          )}
          {e.kind === 'report' && study.markdown && (
            <button type="button" onClick={() => setReport(true)} className={`${btn.secondary} mt-2`} data-testid="open-report-here">
              <ExternalLink className="w-4 h-4" aria-hidden="true" /> {tx('Ouvrir le rapport', 'Open the report')}
            </button>
          )}
          {(e.kind === 'source' ? sources : []).length > 0 && (
            <div className="flex flex-wrap gap-1.5 pt-1">
              {sources.map((s) => (
                <SourceChip key={s!.n} s={s!} />
              ))}
            </div>
          )}
          {e.kind === 'check' && (e.data.claims?.length || 0) > 0 && (
            <details className="pt-1">
              <summary className="min-h-6 text-xs text-[var(--text-secondary)] cursor-pointer">{tx('Voir les affirmations', 'Show the claims')}</summary>
              <ul className="space-y-1 pt-1">
                {e.data.claims!.map((c) => (
                  <li key={c.text} className="text-xs text-[var(--text-secondary)]">
                    <span
                      className={
                        c.status === 'verified' ? 'text-[var(--success)]' : c.status === 'contradicted' ? 'text-[var(--danger)]' : 'text-[var(--warning)]'
                      }
                    >
                      {c.status === 'verified'
                        ? tx('Confirmée', 'Confirmed')
                        : c.status === 'contradicted'
                          ? tx('Contredite', 'Contradicted')
                          : tx('Non vérifiée', 'Not verified')}
                    </span>{' '}
                    {c.text} {c.why && `(${c.why})`}
                  </li>
                ))}
              </ul>
            </details>
          )}
        </div>
      </li>
    );
  };

  /** Those whose own work failed for good: said while the report is still to come. */
  const lost = [...new Set(study.steps.filter((x) => x.state === 'failed' && x.member !== 'openlab').map((x) => nameOf(study.team, x.member)))];
  /** The report can be ready while the other results are still being made. */
  const given = over || Boolean(outcomes?.some((o) => o.study === study.id && ['done', 'part'].includes(o.state)));
  const reportCard = !study.use.quiet && (
    <section className={`${card} p-4 space-y-3`} data-testid="report-card" aria-label={tx('Rapport', 'Report')}>
      <div className="flex items-center justify-between gap-2">
        <h2 className="text-sm font-semibold text-[var(--text-primary)]">
          {given ? tx('Rapport', 'Report') : tx('Rapport en construction', 'Report in progress')}
        </h2>
        <span className="text-xs text-[var(--text-secondary)]">
          {written} / {sections.length}
        </span>
      </div>
      <div
        className="h-1.5 rounded-full bg-[var(--bg-surface-hover)] overflow-hidden"
        role="progressbar"
        aria-label={tx('Avancement du rapport', 'Progress of the report')}
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={sections.length ? Math.round((written / sections.length) * 100) : 0}
      >
        <div className="h-full bg-[var(--accent)]" style={{ width: `${sections.length ? (written / sections.length) * 100 : 0}%` }} />
      </div>
      <ul className="space-y-2">
        {sections.map((s) => (
          <li key={s.key} className="flex items-center gap-2 text-[13px]">
            {s.missing || (halted && s.state !== 'done') ? (
              <AlertTriangle className="w-4 h-4 text-[var(--warning)] shrink-0" aria-hidden="true" />
            ) : s.state === 'done' ? (
              <CheckCircle2 className="w-4 h-4 text-[var(--success)] shrink-0" aria-hidden="true" />
            ) : s.state === 'writing' ? (
              <Pencil className="w-4 h-4 text-[var(--accent)] shrink-0" aria-hidden="true" />
            ) : (
              <Circle className="w-4 h-4 text-[var(--text-muted)] shrink-0" aria-hidden="true" />
            )}
            <span className="flex-1 text-[var(--text-primary)]">{s.title}</span>
            <span className="text-xs text-[var(--text-secondary)]">
              {s.missing || (halted && s.state !== 'done') ? tx('Non traité', 'Not covered') : s.state === 'done' ? (s.assembled ? tx('Assemblé', 'Put together') : tx('Terminé', 'Finished')) : s.state === 'writing' ? tx('En rédaction', 'Being written') : tx('À venir', 'To come')}
            </span>
          </li>
        ))}
        <li className="flex items-center gap-2 text-[13px]">
          <FileText className="w-4 h-4 text-[var(--text-secondary)] shrink-0" aria-hidden="true" />
          <span className="flex-1 text-[var(--text-primary)]">Sources</span>
          <span className="text-xs text-[var(--text-secondary)]">{study.sources.length}</span>
        </li>
      </ul>
      <button
        type="button"
        disabled={!study.markdown}
        onClick={() => setReport(true)}
        className={`${btn.primary} w-full justify-center`}
        data-testid="open-report"
      >
        <ExternalLink className="w-4 h-4" aria-hidden="true" />{' '}
        {given ? tx('Ouvrir le rapport', 'Open the report') : tx('Ouvrir le brouillon', 'Open the draft')}
      </button>
      {!given && (
        <p className="text-xs text-[var(--text-secondary)]" data-testid="report-why">
          {written
            ? tx('Vous pouvez déjà lire les parties écrites.', 'You can already read the parts written.')
            : tx(
                `Le rapport s’écrit à la fin, quand l’équipe a travaillé : ${study.steps.filter((x) => ['done', 'failed', 'skipped'].includes(x.state)).length} étapes sur ${study.steps.length}.`,
                `The report is written at the end, once the team has worked: ${study.steps.filter((x) => ['done', 'failed', 'skipped'].includes(x.state)).length} steps out of ${study.steps.length}.`
              )}
          {lost.length > 0 && (
            <span className="block text-[var(--warning)]">
              {tx(
                `${lost.join(', ')} : pas de réponse. Le rapport se fera avec le reste, et vous pourrez continuer l’étude ensuite.`,
                `${lost.join(', ')}: no answer. The report will be made with the rest, and you can continue the study afterwards.`
              )}
            </span>
          )}
        </p>
      )}
      {!outcomes && made.length > 0 && (
        <div className="pt-1 border-t border-[var(--border-subtle)]">
          <h3 className="text-xs font-medium text-[var(--text-secondary)] pt-2">{tx('Fichiers de l’étude', 'Files of the study')}</h3>
          <MadeFiles files={made} label={tx('Fichiers de l’étude', 'Files of the study')} />
        </div>
      )}
      {oldFiles.length > 0 && (
        <div className="space-y-1 pt-1 border-t border-[var(--border-subtle)]">
          <h3 className="text-xs font-medium text-[var(--text-secondary)] pt-2">
            {tx('Fichiers écrits par l’équipe, non exécutés', 'Files written by the team, not run')}
          </h3>
          {oldFiles.map((f) => (
            <button
              key={f.name}
              type="button"
              onClick={async () => save(f.name, (await api.researchFile(id, f.name)).content, 'text/plain')}
              className={`${btn.ghost} w-full !justify-start`}
            >
              <Download className="w-4 h-4" aria-hidden="true" /> {f.name}
            </button>
          ))}
        </div>
      )}
    </section>
  );

  const undoneCard = undone && (
      <div className={`${card} !border-[var(--warning)] p-4 space-y-3`} data-testid="study-undone">
        <p className="text-[13px] text-[var(--text-primary)]">
          {outcomes && missing.length > 0
            ? tx(
                `Il manque : ${missing.map((o) => o.name).join(', ')}. Ce qui est fait est gardé et n’est pas refait.`,
                `Missing: ${missing.map((o) => o.name).join(', ')}. What is made is kept and is not done again.`
              )
            : idle.length
            ? tx(
                `N’ont pas pu travailler : ${idle.join(', ')}. Continuez l’étude : ce qui est fait est gardé, eux seuls travaillent, puis la vérification et la synthèse sont refaites dans une nouvelle version du rapport.`,
                `Could not work: ${idle.join(', ')}. Continue the study: what is done is kept, only they work, then the checking and the summary are done again in a new version of the report.`
              )
            : tx(
                'Il manque des étapes à cette étude. Continuez-la : ce qui est fait est gardé, seules ces étapes sont faites, puis la vérification et la synthèse sont refaites dans une nouvelle version du rapport.',
                'Some steps of this study are missing. Continue it: what is done is kept, only these steps are done, then the checking and the summary are done again in a new version of the report.'
              )}
        </p>
        <div className="flex flex-wrap items-end gap-3">
          <label className="space-y-1.5 text-[13px] font-medium text-[var(--text-primary)]">
            <span className="block">{tx('Temps', 'Time')}</span>
            <select value={more} onChange={(e) => setMore(Number(e.target.value))} className={`${field} !w-40`} data-testid="study-more">
              <option value={0}>{tx('Sans limite', 'No limit')}</option>
              {[15, 30, 60, 120].map((n) => (
                <option key={n} value={n}>
                  {tx(`${about(n)} au plus`, `${about(n)} at most`)}
                </option>
              ))}
            </select>
          </label>
          <label className="space-y-1.5 text-[13px] font-medium text-[var(--text-primary)]">
            <span className="block">{tx('Budget (vide : sans limite)', 'Budget (empty: no limit)')}</span>
            <MoneyField usd={extra ?? study.cap_usd - from.usd} onChange={setExtra} testId="study-extra" />
          </label>
          <div className="flex-1 basis-56">
            <ModelPicker label={tx('Modèle pour ce qui reste', 'Model for what is left')} models={models} value={other} onChange={setOther} empty={{ label: tx('Le même', 'The same') }} />
          </div>
          <button
            type="button"
            disabled={Boolean(busy)}
            onClick={() => act(api.changeResearch(id, 'continue', { minutes: more, usd: extra ?? study.cap_usd - from.usd, model: other }))}
            className={btn.primary}
            data-testid="study-continue"
          >
            <Play className="w-4 h-4" aria-hidden="true" /> {outcomes && missing.length > 0 ? tx('Continuer ce qui manque', 'Continue what is missing') : tx('Continuer l’étude', 'Continue the study')}
          </button>
        </div>
      </div>
  );
  const teamCard = (
    <section className={`${card} p-4`} aria-label={tx('Équipe', 'Team')} data-testid="team">
      <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
        <h2 className="text-sm font-semibold text-[var(--text-primary)]">{tx('Équipe', 'Team')}</h2>
        <div className="flex flex-wrap gap-2">
          <button type="button" onClick={() => setSteering(true)} className={btn.secondary} data-testid="run-freedom">
            <ShieldCheck className="w-4 h-4" aria-hidden="true" /> {levelText(study.freedom.level)[0]}
          </button>
          {!over && (
            <button type="button" onClick={() => setAdding(true)} className={btn.secondary} data-testid="run-add-specialist">
              <Plus className="w-4 h-4" aria-hidden="true" /> {tx('Ajouter un spécialiste', 'Add a specialist')}
            </button>
          )}
        </div>
      </div>
      <ul className="grid grid-cols-[repeat(auto-fill,minmax(8.5rem,1fr))] gap-3">
        <li className="flex flex-col items-center text-center gap-1.5 p-2" data-member="orchestrator">
          <span className="w-10 h-10 rounded-full bg-[var(--bg-surface-hover)] text-[var(--accent)] flex items-center justify-center">
            <Workflow className="w-5 h-5" aria-hidden="true" />
          </span>
          <span className="text-[13px] font-medium text-[var(--text-primary)]">{tx('Orchestrateur', 'Orchestrator')}</span>
          <State state={lead} />
        </li>
        {study.team.map((m) => {
          const st = memberState(study, m.key);
          return (
            <li key={m.key} className="contents">
              <button
                type="button"
                onClick={() => setMember(m.key)}
                title={m.does}
                data-member={m.key}
                data-state={st}
                className="flex flex-col items-center text-center gap-1.5 p-2 rounded-[var(--radius-control)] hover:bg-[var(--bg-surface)]"
              >
                <Face name={m.name} state={st} size={40} />
                <span className="text-[13px] font-medium text-[var(--text-primary)] break-words max-w-full">{m.name}</span>
                <State state={st} />
                {progress(m.key) && <span className="text-xs text-[var(--text-secondary)]">{progress(m.key)}</span>}
              </button>
            </li>
          );
        })}
      </ul>
    </section>
  );
  const foundCards = (
    <>
      <Coverage study={study} />

      <section className={`${card} p-4`} data-testid="sources" aria-label={tx('Sources entrantes', 'Incoming sources')}>
        <h2>
          <button
            type="button"
            onClick={() => foldSources(!sourcesOpen)}
            aria-expanded={sourcesOpen}
            aria-controls="study-sources"
            className="w-full min-h-8 flex items-center gap-2 text-left text-sm font-semibold text-[var(--text-primary)]"
            data-testid="sources-fold"
          >
            <ChevronDown className={`w-4 h-4 shrink-0 text-[var(--text-secondary)] ${sourcesOpen ? '' : '-rotate-90'}`} aria-hidden="true" />
            {running ? tx('Sources entrantes', 'Incoming sources') : 'Sources'} <span className="font-normal text-[var(--text-secondary)]">{study.sources.length}</span>
            <span className="ml-auto text-xs font-normal text-[var(--text-secondary)]">{sourcesOpen ? tx('Replier', 'Fold') : tx('Déplier', 'Unfold')}</span>
          </button>
        </h2>
        <ul id="study-sources" hidden={!sourcesOpen} className="mt-2 divide-y divide-[var(--border-subtle)]">
          {study.sources.map((s) => (
            <li key={s.n} className="flex items-center gap-3 py-2 text-[13px]">
              {s.kind === 'web' ? (
                <Globe className="w-4 h-4 text-[var(--text-secondary)] shrink-0" aria-hidden="true" />
              ) : (
                <FileText className="w-4 h-4 text-[var(--text-secondary)] shrink-0" aria-hidden="true" />
              )}
              <span className="min-w-0 flex-1">
                {s.url ? (
                  <a href={s.url} target="_blank" rel="noreferrer" className="block truncate leading-6 text-[var(--text-primary)] hover:underline">
                    [{s.n}] {s.title}
                  </a>
                ) : (
                  <span className="block truncate text-[var(--text-primary)]">
                    [{s.n}] {s.title}
                  </span>
                )}
                <span className="block text-xs text-[var(--text-secondary)]">
                  {[
                    s.base || (s.kind === 'web' ? hostOf(s.url) : tx('Document', 'Document')),
                    s.published && tx(`publié ${s.published}`, `published ${s.published}`),
                    (s.library_id || 0) > 0 && tx('de votre bibliothèque', 'from your library'),
                    s.read_at && tx(`lue le ${s.read_at.slice(0, 10)}`, `read on ${s.read_at.slice(0, 10)}`),
                    s.extent === 'summary' && tx('résumé seulement', 'summary only'),
                    nameOf(study.team, s.found_by),
                    s.kind === 'web' && !s.was_read && tx('extrait seulement', 'extract only'),
                  ]
                    .filter(Boolean)
                    .join(' · ')}
                </span>
              </span>
              <time className="text-xs text-[var(--text-secondary)]">{time(s.at)}</time>
              <span
                className={`text-xs w-20 text-right ${s.status === 'checked' ? 'text-[var(--success)]' : s.status === 'doubtful' ? 'text-[var(--warning)]' : 'text-[var(--text-secondary)]'}`}
              >
                {s.status === 'checked' ? tx('Vérifiée', 'Checked') : s.status === 'doubtful' ? tx('À vérifier', 'To check') : tx('Ajoutée', 'Added')}
              </span>
            </li>
          ))}
          {!study.sources.length && (
            <li className="py-2 text-[13px] text-[var(--text-secondary)]">{tx('Aucune source pour l’instant.', 'No source yet.')}</li>
          )}
        </ul>
      </section>
    </>
  );

  return (
    <div className="flex-1 min-w-0 overflow-y-auto px-5 sm:px-8 py-5" data-testid="study-run" data-status={study.status}>
      <div className="max-w-[1500px] mx-auto space-y-4">
        <nav aria-label={tx('Fil', 'Breadcrumb')} className="flex items-center gap-2 text-[13px] text-[var(--text-secondary)]">
          <button type="button" onClick={onBack} className="min-h-6 hover:text-[var(--text-primary)] hover:underline" data-testid="studies-back">
            {tx('Études', 'Studies')}
          </button>
          <span aria-hidden="true">›</span>
          {study.home && (
            <>
              <button type="button" onClick={() => onOpen(study.home!.id)} className="min-h-6 min-w-0 truncate hover:text-[var(--text-primary)] hover:underline" data-testid="crumb-home">
                {study.home.title}
              </button>
              <span aria-hidden="true">›</span>
            </>
          )}
          <span className="truncate text-[var(--text-primary)]">{study.title}</span>
        </nav>
        <header className="flex flex-wrap items-start justify-between gap-3">
          <div className="min-w-0 flex-1 basis-80">
            <h1 className="text-xl font-semibold tracking-tight text-[var(--text-primary)]">{study.title}</h1>
            <p className="text-[13px] text-[var(--text-secondary)] max-w-3xl">{study.question.replace(/[\s?!.]+$/, '') !== study.title && study.question}</p>
            <p className="flex flex-wrap items-center gap-x-3 gap-y-1 pt-1 text-xs text-[var(--text-secondary)]">
              <span className="inline-flex items-center gap-1.5 text-[var(--text-primary)]" role="status">
                <span
                  className={`w-2 h-2 rounded-full ${running ? 'bg-[var(--success)]' : over && !undone ? 'bg-[var(--accent)]' : 'bg-[var(--warning)]'}`}
                  aria-hidden="true"
                />
                {study.awaiting === 'sheet' ? tx('Fiche à valider', 'Sheet to validate') : statusLabel(study.status, undone)}
              </span>
              {study.started_at && (
                <span>
                  {tx(
                    `Lancée le ${new Date(study.started_at).toLocaleString('fr-FR', { dateStyle: 'medium', timeStyle: 'short' })}`,
                    `Started ${new Date(study.started_at).toLocaleString('en-US', { dateStyle: 'medium', timeStyle: 'short' })}`
                  )}
                </span>
              )}
              {study.use?.web !== false && engine && (
                <span data-testid="study-engine" title={tx('Celui de Plug-ins › Connecteurs › Recherche web, le même partout.', 'The one of Plug-ins › Connectors › Web search, the same everywhere.')}>
                  {tx(`Recherche web : ${engine}`, `Web search: ${engine}`)}
                </span>
              )}
              <label className="inline-flex items-center gap-1">
                {tx('Projet :', 'Project:')}
                <select
                  value={study.project_id}
                  onChange={(e) => act(api.changeResearch(id, 'project', { project_id: e.target.value }))}
                  className="bg-transparent text-[var(--text-primary)] min-h-6"
                  data-testid="study-attach"
                >
                  <option value="">{tx('aucun', 'none')}</option>
                  {projects.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.name}
                    </option>
                  ))}
                </select>
              </label>
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {running && (
              <button
                type="button"
                disabled={busy === 'pause'}
                onClick={() => act(api.changeResearch(id, 'pause'), 'pause')}
                className={btn.secondary}
                data-testid="study-pause"
              >
                <Pause className="w-4 h-4" aria-hidden="true" /> {tx('Interrompre', 'Pause')}
              </button>
            )}
            {study.status === 'paused' && !study.awaiting && (
              <button type="button" onClick={() => act(api.changeResearch(id, 'start'))} className={btn.primary} data-testid="study-resume">
                <Play className="w-4 h-4" aria-hidden="true" /> {tx('Reprendre', 'Resume')}
              </button>
            )}
            {!over && (
              <label className={`${btn.secondary} cursor-pointer`}>
                <Plus className="w-4 h-4" aria-hidden="true" /> {tx('Ajouter un document', 'Add a document')}
                <input
                  type="file"
                  className="sr-only"
                  data-testid="study-add-doc"
                  onChange={async (e) => {
                    const { documents, refused } = await filesToDocuments(e.target.files, study.team[0]?.model || '', setReading);
                    for (const d of documents) await act(api.changeResearch(id, 'document', d));
                    setRefused(refused);
                  }}
                />
              </label>
            )}
            {(reading || refused.length > 0) && (
              <span
                role="status"
                className={`text-xs whitespace-pre-line ${reading ? 'text-[var(--text-secondary)]' : 'text-[var(--danger)]'}`}
                data-testid="study-reading"
              >
                {reading ? tx(`Lecture : ${reading}`, `Reading: ${reading}`) : refused.join('\n')}
              </span>
            )}
            {!over && (
              <Sure
                label={tx('Arrêter', 'Stop')}
                icon={<Square className="w-3.5 h-3.5 fill-current" aria-hidden="true" />}
                consequence={
                  outcomes
                    ? tx('Tout s’arrête. Les résultats déjà faits sont gardés, et vous pourrez continuer ce qui manque.', 'Everything stops. The results already made are kept, and you can continue what is missing.')
                    : tx('L’équipe s’arrête et le rapport garde seulement ce qui est fait.', 'The team stops and the report only keeps what is done.')
                }
                onConfirm={async () => void (await act(api.changeResearch(id, 'stop')))}
              />
            )}
            {over && (
              <>
                <button
                  type="button"
                  onClick={async () => onOpen((await act(api.changeResearch(id, 'relaunch')))?.id || id)}
                  className={btn.secondary}
                  data-testid="study-relaunch"
                >
                  <RotateCcw className="w-4 h-4" aria-hidden="true" />{' '}
                  {study.from_id ? tx('Refaire avec les faits d’aujourd’hui', 'Make again with the facts of today') : tx('Relancer pour voir ce qui a changé', 'Run again to see what changed')}
                </button>
                {!study.from_id && !study.use.recipe && !study.use.quiet && (study.use.web || study.use.bases?.length) && <Follow study={{ id, title: study.title }} />}
                {study.status === 'done' && !study.from_id && !study.use.quiet && (
                  <button type="button" onClick={() => onRecipe(id)} className={btn.secondary} data-testid="study-to-recipe">
                    <BookOpen className="w-4 h-4" aria-hidden="true" /> {tx('En faire une recette', 'Make a recipe of it')}
                  </button>
                )}
                <Sure
                  label={tx('Supprimer', 'Delete')}
                  icon={<Trash2 className="w-3.5 h-3.5" aria-hidden="true" />}
                  consequence={leaving(study)}
                  onConfirm={async () => (await api.deleteResearch(id), onBack())}
                />
              </>
            )}
          </div>
        </header>
        {error && (
          <p role="alert" className="text-[13px] text-[var(--danger)]">
            {error}
          </p>
        )}
        {study.awaiting === 'plan' && (
          <div className={`${card} !border-[var(--accent)] p-4 flex flex-wrap items-center justify-between gap-3`} data-testid="plan-ready">
            <p className="text-[13px] text-[var(--text-primary)] flex-1 basis-72">
              {tx(
                'Le modèle a écrit son plan : lisez les consignes dans le journal. Rien n’a encore été cherché.',
                'The model wrote its plan: read the instructions in the journal. Nothing was searched yet.'
              )}
            </p>
            <button type="button" onClick={() => act(api.changeResearch(id, 'start'))} className={btn.primary}>
              <Play className="w-4 h-4" aria-hidden="true" /> {tx('Lancer ce plan', 'Run this plan')}
            </button>
          </div>
        )}

        <Build study={study} busy={Boolean(busy)} onStudy={(p) => void act(p)} />
        {!outcomes && study.application?.done && (
          <section className={`${card} p-4`} aria-label={tx('Votre application', 'Your application')}>
            <Application id={study.id} app={study.application} busy={study.status === 'running'} />
          </section>
        )}
        <Path
          study={study}
          busy={Boolean(busy)}
          onOpen={onOpen}
          onNext={(id) => void api.changeResearch(study.path!.steps[0].id, 'result', { recipe: { id, answers: {} } }).then((r) => onOpen(r.study.id)).catch((e) => setError(e.message || String(e)))}
        />
        {over && <Bilan study={study} />}
        <Outcomes study={study} onOpen={onOpen} onRead={study.use.quiet && study.markdown && over ? () => setReport(true) : undefined}>
          <span className="text-xs text-[var(--text-secondary)]" data-testid="outcomes-used">
            {study.cost_unknown ? tx('coût en partie inconnu', 'cost partly unknown') : money(study.spent_usd)} · {duration(elapsed)}
          </span>
        </Outcomes>
        {outcomes && undoneCard}
        <Due study={study} busy={Boolean(busy)} onAct={act} />
        <Results
          study={study}
          catalog={catalog}
          busy={Boolean(busy)}
          onOpen={onOpen}
          onAct={act}
        />

        {check && (
          <div className={`${card} !border-[var(--warning)] p-4 space-y-3`} role="status" data-testid="study-check">
            <p className="text-[13px] text-[var(--text-primary)]">
              <span className="font-semibold">{tx(`${check.name} demande de prouver que vous êtes humain.`, `${check.name} asks to prove that you are human.`)}</span>{' '}
              {check.end === 'none'
                ? tx('Sans réponse de votre part, l’étude continue avec ce qu’elle a, sans nouvelle recherche web.', 'Without an answer from you, the study goes on with what it has, without a new web search.')
                : tx('Que voulez-vous faire ? Sans réponse dans cinq minutes, l’étude continue avec ce qu’elle a.', 'What do you want to do? Without an answer in five minutes, the study goes on with what it has.')}
            </p>
            <div className="flex flex-wrap gap-2">
              <button type="button" onClick={() => void api.showBrowser().catch((e) => setError(e.message || String(e)))} className={btn.primary} data-testid="check-open">
                {tx('Faire la vérification', 'Do the check')}
              </button>
              <button type="button" disabled={Boolean(busy)} onClick={() => act(api.changeResearch(id, 'check', { choice: 'done' }))} className={btn.secondary} data-testid="check-done">
                {tx('C’est fait', 'It is done')}
              </button>
              {check.others.map((x) => (
                <button key={x.id} type="button" disabled={Boolean(busy)} onClick={() => act(api.changeResearch(id, 'check', { choice: 'other', engine: x.id }))} className={btn.secondary} data-testid="check-other">
                  {tx(`Utiliser ${x.name} pour cette étude`, `Use ${x.name} for this study`)}
                </button>
              ))}
              <button type="button" disabled={Boolean(busy)} onClick={() => act(api.changeResearch(id, 'check', { choice: 'without' }))} className={btn.ghost} data-testid="check-without">
                {tx('Continuer sans le web', 'Go on without the web')}
              </button>
            </div>
          </div>
        )}

        {near && (
          <div className={`${card} !border-[var(--warning)] p-4 flex flex-wrap items-center justify-between gap-3`} role="status" data-testid="study-near">
            <p className="text-[13px] text-[var(--text-primary)] flex-1 basis-72">
              {timeUsed >= moneyUsed
                ? tx(
                    `Il reste ${duration(Math.max(0, study.max_minutes * 60_000 - elapsed))} avant la limite que vous avez choisie.`,
                    `${duration(Math.max(0, study.max_minutes * 60_000 - elapsed))} left before the limit you chose.`
                  )
                : tx(
                    `${money(study.spent_usd)} utilisés sur les ${money(study.cap_usd)} que vous avez choisis.`,
                    `${money(study.spent_usd)} used out of the ${money(study.cap_usd)} you chose.`
                  )}{' '}
              {tx(`Doivent encore travailler : ${lateFor.join(', ')}.`, `Still have to work: ${lateFor.join(', ')}.`)}
            </p>
            {timeUsed >= moneyUsed ? (
              <>
                <button type="button" disabled={Boolean(busy)} onClick={() => act(api.changeResearch(id, 'extend', { minutes: same }))} className={btn.primary} data-testid="study-extend">
                  <Plus className="w-4 h-4" aria-hidden="true" /> {tx(`Ajouter ${same} min`, `Add ${same} min`)}
                </button>
                <button type="button" disabled={Boolean(busy)} onClick={() => act(api.changeResearch(id, 'extend', { none: 'time' }))} className={btn.secondary} data-testid="study-unlimit">
                  {tx('Aller jusqu’au bout', 'Go to the end')}
                </button>
              </>
            ) : (
              <button
                type="button"
                disabled={Boolean(busy)}
                onClick={() => act(api.changeResearch(id, 'extend', { usd: study.cap_usd - from.usd }))}
                className={btn.primary}
                data-testid="study-extend"
              >
                <Plus className="w-4 h-4" aria-hidden="true" /> {tx(`Ajouter ${money(study.cap_usd - from.usd)}`, `Add ${money(study.cap_usd - from.usd)}`)}
              </button>
            )}
          </div>
        )}
        {slow && (
          <div className={`${card} p-4 flex flex-wrap items-center justify-between gap-3`} role="status" data-testid="study-slow">
            <p className="text-[13px] text-[var(--text-primary)] flex-1 basis-72">
              {tx(
                `${nameOf(study.team, slow.member)} travaille sur la même étape depuis ${duration(clock.now - Date.parse(slow.at!))}. Vous pouvez attendre : rien n’est coupé.`,
                `${nameOf(study.team, slow.member)} has been on the same step for ${duration(clock.now - Date.parse(slow.at!))}. You can wait: nothing is cut.`
              )}
            </p>
            <button type="button" disabled={Boolean(busy)} onClick={() => act(api.changeResearch(id, 'retry', { member: slow.member }))} className={btn.secondary} data-testid="study-retry">
              <RotateCcw className="w-4 h-4" aria-hidden="true" /> {tx('Relancer, consigne plus courte', 'Start again, shorter instruction')}
            </button>
            <button type="button" onClick={() => setMember(slow.member)} className={btn.secondary}>
              {tx('Changer son modèle', 'Change its model')}
            </button>
          </div>
        )}
        {!outcomes && undoneCard}

        {over && catalog && <KeepSpecialists study={study} catalog={catalog} onCatalog={onCatalog} onStudy={put} />}

        {!outcomes && teamCard}

        <div className="grid gap-4 items-start lg:grid-cols-[minmax(0,1fr)_20rem] 2xl:grid-cols-[minmax(0,1fr)_15rem_21rem]">
          <section className={`${card} flex flex-col lg:row-span-3 2xl:row-span-1`} data-testid="journal" aria-label={tx('Journal partagé', 'Shared journal')}>
            <header className="flex flex-wrap items-center justify-between gap-2 px-4 pt-3 pb-2 border-b border-[var(--border-subtle)]">
              <h2 className="flex items-center gap-2 text-sm font-semibold text-[var(--text-primary)]">
                {tx('Journal partagé', 'Shared journal')}
                {running && (
                  <span className="flex items-center gap-1 text-xs font-normal text-[var(--text-secondary)]">
                    <span className="w-2 h-2 rounded-full bg-[var(--success)]" aria-hidden="true" /> {tx('en direct', 'live')}
                  </span>
                )}
              </h2>
              <div role="tablist" aria-label={tx('Ce que montre le journal', 'What the journal shows')} className="flex flex-wrap gap-1">
                {(
                  [
                    ['all', tx('Tous', 'All')],
                    ['exchanges', tx('Échanges', 'Exchanges')],
                    ['disagreements', `${tx('Désaccords', 'Disagreements')}${open ? ` (${open})` : ''}`],
                    ['checks', tx('Vérifications', 'Checks')],
                  ] as const
                ).map(([k, l]) => (
                  <button
                    key={k}
                    type="button"
                    role="tab"
                    aria-selected={filter === k}
                    onClick={() => setFilter(k)}
                    className={`px-2 py-1 min-h-6 rounded-md text-xs ${filter === k ? 'bg-[var(--bg-surface-hover)] text-[var(--text-primary)] font-medium' : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'}`}
                  >
                    {l}
                  </button>
                ))}
              </div>
            </header>
            <div className="max-h-[34rem] overflow-y-auto p-4" tabIndex={0} aria-label={tx('Messages de l’équipe', 'Messages of the team')}>
              <ul className="space-y-4">{events.map(entry)}</ul>
              {!events.length && <p className="text-[13px] text-[var(--text-secondary)]">{tx('Rien ici pour l’instant.', 'Nothing here for now.')}</p>}
              <div ref={end} />
            </div>
            <form
              className="flex items-center gap-2 p-3 border-t border-[var(--border-subtle)]"
              onSubmit={async (e) => {
                e.preventDefault();
                if (said.trim() && (await act(api.changeResearch(id, 'say', { text: said, to: to || undefined }), 'say'))) setSaid('');
              }}
            >
              <select value={to} onChange={(e) => setTo(e.target.value)} aria-label={tx('À qui', 'To whom')} className={`${field} !w-36 !py-1.5 !text-xs`}>
                <option value="">{tx('À l’équipe', 'To the team')}</option>
                {study.team.map((m) => (
                  <option key={m.key} value={m.key}>
                    {m.name}
                  </option>
                ))}
              </select>
              <input
                value={said}
                onChange={(e) => setSaid(e.target.value)}
                maxLength={2000}
                placeholder={
                  study.status === 'done'
                    ? tx('Une question, ou un changement : « raccourcis En bref »…', 'A question, or a change: “shorten In short”…')
                    : tx('Poser une question, ou « creusez ce point »…', 'Ask a question, or “dig into this”…')
                }
                aria-label={tx('Message à l’équipe', 'Message to the team')}
                className={`${field} !py-1.5`}
                data-testid="study-say"
              />
              <button type="submit" disabled={!said.trim() || busy === 'say'} aria-label={tx('Envoyer', 'Send')} className={`${btn.primary} !px-2`}>
                {busy === 'say' ? <Loader2 className="w-4 h-4 animate-spin" /> : <ArrowUp className="w-4 h-4" aria-hidden="true" />}
              </button>
            </form>
          </section>

          <div className="grid grid-cols-2 lg:grid-cols-1 gap-4">
            <section className={`${card} p-4 space-y-1.5`} data-testid="budget-card" aria-label={tx('Budget utilisé', 'Budget used')}>
              <h2 className="flex items-center gap-1.5 text-xs text-[var(--text-secondary)]">
                <Wallet className="w-4 h-4" aria-hidden="true" /> {tx('Budget utilisé', 'Budget used')}
              </h2>
              <p className="text-lg font-semibold text-[var(--text-primary)]">
                {money(study.spent_usd)}{' '}
                <span className="text-xs font-normal text-[var(--text-secondary)]">
                  {study.cap_usd > 0 ? tx(`sur ${money(study.cap_usd)}`, `of ${money(study.cap_usd)}`) : tx('sans maximum', 'no maximum')}
                </span>
              </p>
              {study.cap_usd > 0 && (
                <div className="h-1.5 rounded-full bg-[var(--bg-surface-hover)] overflow-hidden" aria-hidden="true">
                  <div className="h-full bg-[var(--accent)]" style={{ width: `${used}%` }} />
                </div>
              )}
              {study.cost_unknown && (
                <p className="text-xs text-[var(--warning)]">{tx('Un modèle n’a pas donné son prix.', 'A model did not give its price.')}</p>
              )}
            </section>
            <section className={`${card} p-4 space-y-1.5`} data-testid="time-card" aria-label={tx('Temps écoulé', 'Time elapsed')}>
              <h2 className="flex items-center gap-1.5 text-xs text-[var(--text-secondary)]">
                <Clock className="w-4 h-4" aria-hidden="true" /> {tx('Temps écoulé', 'Time elapsed')}
              </h2>
              <p className="text-lg font-semibold text-[var(--text-primary)]">{duration(elapsed)}</p>
              <p className="text-xs text-[var(--text-secondary)]">
                {study.max_minutes > 0 ? tx(`sur ${about(study.max_minutes)} au plus`, `of ${about(study.max_minutes)} at most`) : tx('sans limite', 'no limit')}
                {study.steps.length > 0 && ` · ${tx(`${finished} étape${finished > 1 ? 's' : ''} sur ${study.steps.length}`, `${finished} of ${study.steps.length} steps`)}`}
              </p>
            </section>
          </div>
          {study.measure && (
            <p className="px-1 text-xs text-[var(--text-secondary)]" data-testid="study-measure">
              {measureText({ ...study.measure, ms: elapsed })}
            </p>
          )}
          {!over && <Spending rows={study.spending} />}
          {reportCard}
        </div>

        {outcomes ? (
          <section className={card} aria-label={tx('Spécialistes et sources', 'Specialists and sources')}>
            <button
              type="button"
              onClick={() => (setDetailed(!detailed), localStorage.setItem('openlab.study.details', detailed ? 'closed' : 'open'))}
              aria-expanded={detailed}
              className="w-full min-h-10 flex flex-wrap items-center gap-2 px-4 py-2 text-left text-sm"
              data-testid="study-details"
            >
              <ChevronDown className={`w-4 h-4 shrink-0 text-[var(--text-secondary)] ${detailed ? '' : '-rotate-90'}`} aria-hidden="true" />
              <span className="font-semibold text-[var(--text-primary)]">{tx('Spécialistes et sources', 'Specialists and sources')}</span>
              <span className="text-xs text-[var(--text-secondary)]">
                {study.team.map((m) => m.name).join(', ')} · {tx(`${study.sources.length} source(s)`, `${study.sources.length} source(s)`)}
              </span>
            </button>
            {detailed && (
              <div className="space-y-4 px-4 pb-4">
                {teamCard}
                {foundCards}
              </div>
            )}
          </section>
        ) : (
          foundCards
        )}
      </div>

      {adding && catalog && (
        <AddSpecialist
          experts={catalog.experts}
          mine={catalog.mine}
          agents={agents.filter((a) => a.status !== 'archived')}
          models={models}
          model=""
          level={study.level}
          freedom={study.freedom.level}
          taken={study.team.flatMap((m) => (BASE.includes(m.role) ? [] : [m.spec_id || (m.role === 'agent' ? m.agent_id! : m.role)])).filter((k) => k !== 'custom')}
          onClose={() => setAdding(false)}
          onAdd={async (m) => {
            put((await api.changeResearch(id, 'member', m)).study);
            setAdding(false);
          }}
        />
      )}
      {steering && (
        <FreedomDialog
          key={JSON.stringify(study.freedom)}
          study={study}
          onChange={act}
          onReload={() => void act(api.getResearch(id))}
          onClose={() => setSteering(false)}
        />
      )}
      {who && <MemberDialog study={study} member={who} models={models} onChange={act} onClose={() => setMember('')} />}
      {report && <Report study={study} onClose={() => setReport(false)} onTask={onTask} />}
    </div>
  );
};

const hostOf = (url: string) => {
  try {
    return new URL(url).hostname.replace(/^www\./, '');
  } catch {
    return '';
  }
};
const State: React.FC<{ state: MemberState }> = ({ state }) => (
  <span
    className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-[var(--bg-surface)] text-xs ${state === 'failed' ? 'text-[var(--danger)]' : ['untreated', 'partial'].includes(state) ? 'text-[var(--warning)]' : 'text-[var(--text-secondary)]'}`}
  >
    {state === 'running' ? (
      <span className="w-1.5 h-1.5 rounded-full bg-[var(--success)]" aria-hidden="true" />
    ) : ['untreated', 'partial'].includes(state) ? (
      <AlertTriangle className="w-3 h-3" aria-hidden="true" />
    ) : state === 'done' ? (
      <Check className="w-3 h-3" aria-hidden="true" />
    ) : (
      <Clock className="w-3 h-3" aria-hidden="true" />
    )}
    {stateLabel(state)}
  </span>
);
const SourceChip: React.FC<{ s: ResearchStudy['sources'][number] }> = ({ s }) => {
  const inside = (
    <>
      {s.kind === 'web' ? <Globe className="w-3 h-3 shrink-0" aria-hidden="true" /> : <FileText className="w-3 h-3 shrink-0" aria-hidden="true" />}
      <span className="truncate">
        [{s.n}] {s.kind === 'web' ? `${hostOf(s.url)} — ${s.title}` : s.title}
      </span>
    </>
  );
  const look =
    'inline-flex items-center gap-1 max-w-72 min-h-6 px-1.5 py-0.5 rounded border border-[var(--border-subtle)] text-xs text-[var(--text-secondary)]';
  return s.url ? (
    <a href={s.url} target="_blank" rel="noreferrer" className={`${look} hover:text-[var(--text-primary)]`}>
      {inside}
    </a>
  ) : (
    <span className={look}>{inside}</span>
  );
};

// Making an agent, or changing one: a sentence is enough, and the same agent can be opened at three levels.
import React, { useEffect, useRef, useState } from 'react';
import { ArrowRight, ChevronRight, Loader2, Mic, Paperclip, Save, Sparkles, Square, X } from 'lucide-react';
import type { Agent, AgentTrial, AIModel, MCPServer, Project, Skill } from '../../../types';
import { api } from '../../../services/api';
import { tx } from '../../../i18n';
import { startRecording, type Recording } from '../../../lib/recorder';
import { useAppStore } from '../../../store/appStore';
import { isSmall, makerFor, modelLabel } from '../../../lib/models';
import { ModelPicker } from '../../ModelPicker';
import { btn, field, panel, Tabs } from '../../ui';
import { AgentWarnings } from '../AgentWarnings';
import { emptyOptions, sourceValue } from '../AgentFields';
import { templates } from '../templates';
import { AdvancedPage } from './advanced/AdvancedPage';
import type { Hold } from './advanced/files';
import type { Entry, SectionId } from './advanced/find';
import { MediumTab } from './MediumTab';
import { SettingSearch } from './SettingSearch';
import { SimpleTab, type SimplePart } from './SimpleTab';
import { emptySpec, fromAgent, fromTemplate, giving, type Level, type Place, type Spec } from './shared';

const toBase64 = (f: File) =>
  new Promise<string>((resolve, reject) => {
    const r = new FileReader();
    r.onload = () => resolve(String(r.result).split(',')[1] || '');
    r.onerror = () => reject(r.error);
    r.readAsDataURL(f);
  });
/** Where each thing that can stop a save is changed, at each level. */
const WHERE: Record<'name' | 'model' | 'when', { line: SimplePart; place: Place; entry: { id: string; section: SectionId } }> = {
  name: { line: 'name', place: { id: 'agent', part: 'mission' }, entry: { id: 'who', section: 'mission' } },
  model: { line: 'model', place: { id: 'agent', part: 'model' }, entry: { id: 'model', section: 'model' } },
  when: { line: 'task', place: { id: 'trigger', part: 'task' }, entry: { id: 'schedule', section: 'when' } },
};
/** The settings that Simple and Medium have too: a search stays there. The others open in Advanced. */
const IN_SIMPLE: Record<string, SimplePart> = { who: 'name', mission: 'mission', model: 'model', local: 'model', reasoning: 'model', tools: 'tools', shared: 'memory', schedule: 'task', level: 'freedom', day_cap: 'budget' };
const IN_MEDIUM: Record<string, Place> = {
  who: { id: 'agent', part: 'mission' },
  mission: { id: 'agent', part: 'mission' },
  personality: { id: 'agent', part: 'mission' },
  model: { id: 'agent', part: 'model' },
  local: { id: 'agent', part: 'model' },
  reasoning: { id: 'agent', part: 'model' },
  spare: { id: 'agent', part: 'model' },
  tools: { id: 'agent', part: 'tools' },
  max_searches: { id: 'agent', part: 'tools' },
  level: { id: 'agent', part: 'freedom' },
  day_cap: { id: 'agent', part: 'budget' },
  shared: { id: 'agent', part: 'memory' },
  projects: { id: 'agent', part: 'memory' },
  folders: { id: 'agent', part: 'memory' },
  schedule: { id: 'trigger', part: 'task' },
  events: { id: 'trigger', part: 'events' },
  initiative: { id: 'trigger', part: 'by-itself' },
};

/** With an online model, an agent made from a sentence starts with a small limit. */
const FIRST_CAP = 1;

export const AgentBuilder: React.FC<{
  models: AIModel[];
  projects: Project[];
  skills: Skill[];
  agents: Agent[];
  /** An agent to change, or a draft to go on with. Neither: a new one. */
  agentId?: string;
  draftId?: string;
  onClose: () => void;
  /** Its conversation, when it has just been created. */
  onDone: (conversationId: string) => void;
  onOpenSkills: () => void;
  onOpenChannels: () => void;
  /** An imported agent waits as a draft: it opens like any draft. */
  onOpenDraft: (id: string) => void;
  servers: MCPServer[];
  onUpdateServers: (s: MCPServer[]) => void;
  onUpdateSkills: (s: Skill[]) => void;
  /** Moves when something about the agents changes elsewhere. */
  stamp: number;
}> = ({
  models,
  projects,
  skills,
  agents,
  agentId: given = '',
  draftId: opened = '',
  onClose,
  onDone,
  onOpenSkills,
  onOpenChannels,
  onOpenDraft,
  servers,
  onUpdateServers,
  onUpdateSkills,
  stamp,
}) => {
  const [spec, setSpec] = useState<Spec>(emptySpec);
  /** The same, readable at once by what comes back later. */
  const now = useRef(spec);
  const put = (s: Spec) => {
    now.current = s;
    setSpec(s);
  };
  const [agentId, setAgentId] = useState(given);
  const [draftId, setDraftId] = useState(opened);
  const [level, setLevel] = useState<Level>('simple');
  const [ready, setReady] = useState(!given && !opened);
  const [made, setMade] = useState(Boolean(given || opened));
  const [wish, setWish] = useState('');
  const [file, setFile] = useState<{ name: string; text: string } | null>(null);
  const [mic, setMic] = useState<'idle' | 'recording' | 'working'>('idle');
  const recording = useRef<Recording | null>(null);
  const [writing, setWriting] = useState(false);
  /** What the sentence leaves open, and what the user says about it. */
  const [open, setOpen] = useState<{ id: string; text: string; choices: string[]; answer: string }[] | null>(null);
  const [chosen, setChosen] = useState('');
  const [choosing, setChoosing] = useState(false);
  const [trial, setTrial] = useState<AgentTrial | null>(null);
  const [testing, setTesting] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [note, setNote] = useState('');
  const unsaved = useRef<{ id: string; spec: object } | null>(null);
  const [dirty, setDirty] = useState(false);
  const version = useRef('');
  /** Words of a Markdown file still being typed: read before anything is saved. */
  const typing = useRef(new Map<string, () => Promise<void>>());
  const hold: Hold = (key, read) => void (read ? typing.current.set(key, read) : typing.current.delete(key));
  const flush = () => Promise.all([...typing.current.values()].map((read) => read()));
  const [first, setFirst] = useState<string>();
  /** A setting to show in Advanced, asked by the search or by what stops a save. */
  const [goal, setGoal] = useState<Entry | null>(null);
  /** The line open in Simple. */
  const [line, setLine] = useState<SimplePart | ''>('');
  const [again, setAgain] = useState(0);
  const [place, setPlace] = useState<Place>({ id: 'agent' });
  const [key] = useState(() => `trial-${Math.random().toString(36).slice(2)}`);
  const picker = useRef<HTMLInputElement>(null);
  const defaults = useAppStore((s) => s.modelDefaults);
  const providers = useAppStore((s) => s.providerStatus);

  const advised = makerFor(models, defaults.any);
  const maker = chosen || advised;
  const making = models.find((m) => m.fullId === maker);

  const load = async (id: string) => {
    const d = await api.agent(id);
    version.current = d.agent.version;
    put(fromAgent(d));
    setDirty(false);
    unsaved.current = null;
  };
  useEffect(() => {
    let alive = true;
    (async () => {
      try {
        if (opened) {
          const d = (await api.agentDrafts()).drafts.find((x) => x.id === opened);
          if (d && alive) {
            const { agentId: of = '', ...s } = d.spec;
            let versions = s.versions || {};
            if (of) {
              const { agent } = await api.agent(of);
              version.current = agent.version;
              versions = s.versions || agent.versions;
              setAgentId(of);
            }
            put({ ...emptySpec(), ...s, versions, options: { ...emptyOptions(), ...s.options } });
          }
        } else if (given) await load(given);
        if (alive) setReady(true);
      } catch (e: any) {
        setError(e.message || String(e));
      }
    })();
    return () => {
      alive = false;
      recording.current?.cancel();
      // Gone to another screen: what was written waits as a draft.
      if (unsaved.current) void api.saveAgentDraft(unsaved.current.id, unsaved.current.spec).catch(() => {});
      void api.stopTrial(key).catch(() => {});
    };
  }, []);

  useEffect(() => {
    unsaved.current = dirty && spec.name.trim() ? { id: draftId, spec: { ...spec, ...(agentId ? { agentId } : {}) } } : null;
  }, [dirty, spec, draftId, agentId]);

  const set = (patch: Partial<Spec>) => {
    setDirty(true);
    put({ ...now.current, ...patch });
    setMade(true);
    setNote('');
    setError('');
    // Tried before this change: it says nothing about it any more.
    setTrial(null);
  };
  /** What was changed elsewhere: followed, and nothing to save. */
  const follow = (patch: Partial<Spec>) => put({ ...now.current, ...patch });

  /** `answers` null: what the sentence leaves open is asked first; {}: the user has nothing to add. */
  const describe = async (answers: Record<string, string> | null = null) => {
    if (wish.trim().length < 8) return setError(tx('Dites en une phrase ce que l’agent doit faire.', 'Say in one sentence what the agent must do.'));
    setWriting(true);
    setError('');
    setNote('');
    try {
      const { by, agent, questions } = await api.describeAgent({ text: wish, file, model: maker, ask: true, answers });
      if (questions) return setOpen(questions.map((q) => ({ ...q, answer: '' })));
      setOpen(null);
      const { task, missing, ...fields } = agent;
      const online = models.find((m) => m.fullId === defaults.any)?.isLocal === false;
      const base = emptySpec();
      put({
        ...base,
        ...fields,
        options: { ...base.options, ...fields.options },
        task: task ? { ...base.task, ...task } : base.task,
        daily_cap_usd: online ? FIRST_CAP : 0,
      });
      setMade(true);
      setDirty(true);
      setTrial(null);
      setNote(
        [
          by === 'rules'
            ? tx(
                'Aucun modèle n’a répondu : OpenLab a fait cet agent avec votre phrase. Vérifiez-le.',
                'No model answered: OpenLab made this agent from your sentence. Check it.'
              )
            : by === 'mixed'
              ? tx(
                  'Le modèle n’a pas tout rempli : OpenLab a complété avec votre phrase. Relisez la carte.',
                  'The model did not fill in everything: OpenLab completed it from your sentence. Read the card again.'
                )
              : '',
          missing?.length ? tx('Un outil utile à cet agent n’est pas activé dans Plug-ins.', 'A tool useful to this agent is not turned on in Plug-ins.') : '',
        ]
          .filter(Boolean)
          .join(' ')
      );
    } catch (e: any) {
      setError(e.message || String(e));
    } finally {
      setWriting(false);
    }
  };

  const attach = async (f?: File) => {
    if (!f) return;
    setError('');
    try {
      const { text } = await api.attachmentText({ filename: f.name, mimeType: f.type, dataBase64: await toBase64(f) });
      if (!text.trim()) throw new Error(tx('Ce fichier ne contient pas de texte lisible.', 'This file holds no readable text.'));
      setFile({ name: f.name, text });
    } catch (e: any) {
      setError(e.message || String(e));
    }
  };

  const dictate = async () => {
    setError('');
    try {
      if (recording.current) {
        const rec = recording.current;
        recording.current = null;
        setMic('working');
        const wav = await rec.stop();
        const heard = wav ? (await api.transcribe(wav)).text : '';
        if (heard) setWish((w) => (w.trim() ? `${w.trimEnd()} ${heard}` : heard));
        else setError(tx('Je n’ai rien entendu. Vérifiez le micro.', 'I heard nothing. Check the microphone.'));
        setMic('idle');
      } else {
        if (!(await api.transcribeReady()).ready)
          throw new Error(tx('Installez d’abord la dictée : Paramètres › Modèles locaux.', 'Install dictation first: Settings › Local models.'));
        recording.current = await startRecording();
        setMic('recording');
      }
    } catch (e: any) {
      recording.current = null;
      setMic('idle');
      setError(e.message || String(e));
    }
  };

  const test = async (prompt?: string) => {
    await flush();
    const spec = now.current;
    setTesting(true);
    setError('');
    setTrial(null);
    try {
      setTrial(await api.testAgent({ key: key, spec: { ...spec, id: agentId || undefined }, prompt: prompt || spec.task.prompt || spec.mission }));
    } catch (e: any) {
      if (!/abort/i.test(e.message || '')) setError(e.message || String(e));
    } finally {
      setTesting(false);
    }
  };

  const keepDraft = async () => {
    await flush();
    const r = await api.saveAgentDraft(draftId, { ...now.current, ...(agentId ? { agentId } : {}) });
    setDraftId(r.id);
    setDirty(false);
    unsaved.current = null;
    return r.id;
  };
  const saveDraft = async () => {
    setError('');
    try {
      await keepDraft();
      setNote(tx('Brouillon enregistré. Il vous attend dans Agents.', 'Draft saved. It is waiting for you in Agents.'));
    } catch (e: any) {
      setError(e.message || String(e));
    }
  };
  /** Another screen is opened from here: what was written waits as a draft. */
  const leave = async (go: () => void) => {
    try {
      if (unsaved.current) await keepDraft();
      go();
    } catch (e: any) {
      setError(e.message || String(e));
    }
  };

  const save = async () => {
    setError('');
    await flush();
    const spec = now.current;
    // Where it is put right, without leaving the level in use. A block is only written in Medium.
    const stop = (message: string, what: keyof typeof WHERE | '' = '', block = '') => {
      if (block) {
        setLevel('medium');
        setPlace({ id: block });
      } else if (what && level === 'simple') setLine(WHERE[what].line);
      else if (what && level === 'medium') setPlace(WHERE[what].place);
      else if (what) setGoal({ ...WHERE[what].entry, label: '', words: '' });
      setError(message);
    };
    if (!spec.name.trim()) return stop(tx('Donnez-lui un nom.', 'Give it a name.'), 'name');
    const id = spec.model || defaults[spec.locality];
    if (!id)
      return stop(
        spec.locality === 'local' ? tx('Choisissez un modèle local.', 'Choose a local model.') : tx('Choisissez un modèle.', 'Choose a model.'),
        'model'
      );
    // Its server answers and does not have it: the agent could never speak. A stopped server is only a wait.
    const name = id.split(':').slice(1).join(':');
    if (!models.some((m) => m.fullId === id) && providers.find((x) => x.id === id.split(':')[0])?.status === 'online')
      return stop(
        tx(`Le modèle « ${name} » n’est pas installé : choisissez-en un autre.`, `The model “${name}” is not installed: choose another one.`),
        'model'
      );
    const blank = spec.flow.find((b) => !b.text.trim());
    if (blank) return stop(tx('Un bloc est vide : écrivez ce qu’il fait, ou retirez-le.', 'A block is empty: write what it does, or remove it.'), '', blank.id);
    setBusy(true);
    try {
      const { goal, task, sources, memories, ...fields } = spec;
      let planned;
      if (task.on && task.prompt.trim()) {
        const timezone = spec.options.zone || Intl.DateTimeFormat().resolvedOptions().timeZone;
        const p = await api.previewSchedule(task.schedule, timezone);
        if (!p.ok)
          return stop(p.error || tx('Planification non comprise : utilisez une phrase simple.', 'Schedule not understood: use a simple sentence.'), 'when');
        planned = { name: task.name.trim() || spec.name, prompt: task.prompt, cron_expr: p.cron, timezone };
      }
      if (agentId) {
        await api.saveAgent({ ...fields, id: agentId, version: version.current });
        if (planned || task.id) await api.saveTask({ ...(task.id ? { id: task.id } : {}), agent_id: agentId, ...(planned || {}), enabled: Boolean(planned) });
        if (draftId) await api.removeAgentDraft(draftId);
        unsaved.current = null;
        if (level !== 'advanced') return onDone('');
        // There, one setting follows another: the page stays, and shows what was saved.
        setDraftId('');
        await load(agentId);
        setNote(tx('Enregistré : une nouvelle version est gardée.', 'Saved: a new version is kept.'));
      } else {
        // With an initiative, the agent sorts what is new. Without one, each news is told.
        const action = spec.proactivity.enabled ? 'inbox' : 'notify';
        const r = await api.saveAgent({
          ...fields,
          ...(goal.trim() ? { goal: { title: goal.trim() } } : {}),
          ...(planned ? { task: planned } : {}),
          sources: sources.filter(sourceValue).map((s) => ({ ...s, action })),
          memories: memories
            .split('\n')
            .map((l) => l.replace(/^\s*(?:[-*]\s+|#+\s.*)/, '').trim())
            .filter(Boolean),
          draft: draftId || undefined,
        });
        unsaved.current = null;
        onDone(r.agent.conversation_id);
      }
    } catch (e: any) {
      // A file was changed on the disk about the same thing: both versions are shown, nothing is written.
      if (e.data?.conflicts?.length) {
        setLevel('advanced');
        setFirst(e.data.conflicts[0].key);
        setAgain((n) => n + 1);
      }
      setError(e.message || String(e));
    } finally {
      setBusy(false);
    }
  };

  const seek = (e: Entry) => {
    if (level === 'simple' && IN_SIMPLE[e.id]) return setLine(IN_SIMPLE[e.id]);
    if (level === 'medium' && IN_MEDIUM[e.id]) return setPlace(IN_MEDIUM[e.id]);
    setGoal(e);
    setLevel('advanced');
  };
  const title = agentId ? tx(`Modifier « ${spec.name} »`, `Change “${spec.name}”`) : tx('Créer un agent', 'Create an agent');
  const examples = [
    tx('Surveille les prix des trains pour Lyon et préviens-moi si ça baisse.', 'Watch train prices to Lyon and tell me when they drop.'),
    tx('Chaque lundi à 9h, résume les nouvelles de mon secteur.', 'Every monday at 9am, summarise the news of my sector.'),
    tx('Lis mes factures et dis-moi celles qui arrivent à échéance.', 'Read my invoices and tell me which ones are due.'),
  ];

  return (
    <div className="flex-1 min-w-0 overflow-y-auto px-5 sm:px-8 py-6" data-testid="agent-builder">
      <div className="max-w-6xl mx-auto space-y-5">
        <header className="flex flex-wrap items-start gap-x-4 gap-y-3">
          <div className="flex-1 min-w-64">
            <nav aria-label={tx('Fil d’Ariane', 'Breadcrumb')} className="flex items-center gap-1.5 text-[13px] text-[var(--text-secondary)]">
              <button type="button" onClick={() => void leave(onClose)} className="py-1 hover:text-[var(--text-primary)]" data-testid="builder-back">
                Agents
              </button>
              <ChevronRight className="w-3.5 h-3.5" aria-hidden="true" />
              <span aria-current="page" className="text-[var(--text-primary)]">
                {title}
              </span>
            </nav>
            <h1 className="mt-2 text-xl font-semibold tracking-tight text-[var(--text-primary)]">{title}</h1>
            <p className="mt-1 text-[13px] text-[var(--text-secondary)]">
              {level === 'medium'
                ? tx('Le chemin à gauche, ses réglages à droite. Cliquez sur un bloc.', 'The path on the left, its settings on the right. Click on a block.')
                : level === 'advanced'
                  ? tx(
                      'Tout régler soi-même. Chaque changement enregistré crée une nouvelle version.',
                      'Set everything yourself. Each saved change makes a new version.'
                    )
                  : tx(
                      'Décrivez ce que vous voulez faire, OpenLab s’occupe du reste. Simple et sans réglage technique.',
                      'Describe what you want to do, OpenLab takes care of the rest. Simple, without technical settings.'
                    )}
            </p>
          </div>
          {level !== 'simple' && (
            <div className="flex flex-wrap gap-2">
              <button type="button" onClick={() => ((unsaved.current = null), onClose())} className={btn.ghost}>
                {tx('Annuler', 'Cancel')}
              </button>
              {dirty && (
                <button type="button" onClick={saveDraft} className={btn.ghost} data-testid="builder-draft">
                  <Save className="w-4 h-4" aria-hidden="true" /> {tx('Enregistrer le brouillon', 'Save the draft')}
                </button>
              )}
              {level === 'advanced' && (
                <button type="button" onClick={save} disabled={busy} className={btn.primary} data-testid="agent-create">
                  {agentId ? (
                    tx('Enregistrer', 'Save')
                  ) : (
                    <>
                      {tx('Créer l’agent', 'Create the agent')} <ArrowRight className="w-4 h-4" aria-hidden="true" />
                    </>
                  )}
                </button>
              )}
            </div>
          )}
        </header>

        {level === 'simple' && !agentId && (
          <section className={`${panel} p-4`} data-testid="builder-wish">
            <label htmlFor="agent-wish" className="flex items-center gap-2 text-sm font-semibold text-[var(--text-primary)]">
              <Sparkles className="w-4 h-4 text-[var(--accent)]" aria-hidden="true" /> {tx('Que doit faire votre agent ?', 'What must your agent do?')}
            </label>
            <textarea
              id="agent-wish"
              data-testid="agent-wish"
              rows={3}
              maxLength={2000}
              autoFocus={!made}
              value={wish}
              onChange={(e) => (setWish(e.target.value), setOpen(null))}
              onKeyDown={(e) => e.key === 'Enter' && (e.ctrlKey || e.metaKey) && void describe()}
              placeholder={examples[0]}
              className={`${field} mt-3`}
            />
            {!made && (
              <div className="mt-2 flex flex-wrap items-center gap-1.5" role="group" aria-label={tx('Exemples', 'Examples')}>
                {examples.slice(1).map((e) => (
                  <button key={e} type="button" onClick={() => setWish(e)} className={`${btn.ghost} text-xs text-left`}>
                    {e}
                  </button>
                ))}
              </div>
            )}
            <div className="mt-3 flex flex-wrap items-center gap-2">
              <input ref={picker} type="file" hidden onChange={(e) => (void attach(e.target.files?.[0]), (e.target.value = ''))} />
              <button type="button" onClick={() => picker.current?.click()} className={btn.secondary}>
                <Paperclip className="w-4 h-4" aria-hidden="true" /> {tx('Joindre un fichier', 'Attach a file')}
              </button>
              <button type="button" onClick={dictate} disabled={mic === 'working'} aria-pressed={mic === 'recording'} className={btn.secondary}>
                {mic === 'recording' ? (
                  <Square className="w-4 h-4 text-[var(--danger)]" aria-hidden="true" />
                ) : mic === 'working' ? (
                  <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" />
                ) : (
                  <Mic className="w-4 h-4" aria-hidden="true" />
                )}
                {mic === 'recording' ? tx('Arrêter', 'Stop') : tx('Dicter', 'Dictate')}
              </button>
              {file && (
                <span className="flex items-center gap-1 text-xs text-[var(--text-secondary)]">
                  {file.name}
                  <button type="button" onClick={() => setFile(null)} aria-label={`${tx('Retirer', 'Remove')} ${file.name}`} className={btn.icon}>
                    <X className="w-3.5 h-3.5" aria-hidden="true" />
                  </button>
                </span>
              )}
              <button
                type="button"
                onClick={() => void describe()}
                disabled={writing}
                className={`${made ? btn.secondary : btn.primary} ml-auto`}
                data-testid="builder-describe"
              >
                {writing ? (
                  <>
                    <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" /> {tx('OpenLab prépare votre agent…', 'OpenLab is preparing your agent…')}
                  </>
                ) : (
                  <>
                    {made ? tx('Refaire à partir de cette phrase', 'Start over from this sentence') : tx('Créer mon agent', 'Create my agent')}{' '}
                    <ArrowRight className="w-4 h-4" aria-hidden="true" />
                  </>
                )}
              </button>
            </div>
            <div className="mt-2 text-xs text-[var(--text-secondary)]" data-testid="builder-maker">
              {choosing ? (
                <ModelPicker
                  label={tx('Modèle qui fabrique l’agent', 'Model that makes the agent')}
                  models={models}
                  value={maker}
                  onChange={(v) => (setChosen(v), setChoosing(false))}
                  empty="default"
                />
              ) : (
                <p>
                  {tx('Fabriqué par', 'Made by')}{' '}
                  <span className="text-[var(--text-primary)]">{making ? modelLabel(making) : tx('OpenLab, sans modèle', 'OpenLab, without a model')}</span>
                  {making && maker === advised && making.isLocal && tx(' · conseillé pour cet ordinateur', ' · advised for this computer')}{' '}
                  <button type="button" onClick={() => setChoosing(true)} className="underline text-[var(--text-primary)]">
                    {tx('Changer', 'Change')}
                  </button>
                </p>
              )}
              {isSmall(making) && (
                <p>
                  {tx(
                    'Petit modèle : il remplit un agent simple, OpenLab construit le reste. Pour un agent long et précis, un modèle plus grand aide.',
                    'Small model: it fills in a simple agent, OpenLab builds the rest. For a long and precise agent, a larger model helps.'
                  )}
                </p>
              )}
            </div>
            {open && (
              <form
                data-testid="builder-questions"
                className="mt-4 pt-4 border-t border-[var(--border-subtle)] space-y-4"
                onSubmit={(e) => {
                  e.preventDefault();
                  void describe(Object.fromEntries(open.map((q) => [q.id, q.answer])));
                }}
              >
                {open.map((q, i) => {
                  const answer = (v: string) => setOpen(open.map((x, k) => (k === i ? { ...x, answer: v } : x)));
                  return (
                    <div key={q.id} className="space-y-1.5">
                      <label htmlFor={`ask-${q.id}`} className="block text-[13px] font-medium text-[var(--text-primary)]">
                        {q.text}
                      </label>
                      <div className="flex flex-wrap gap-1.5">
                        {q.choices.map((c) => (
                          <button
                            key={c}
                            type="button"
                            aria-pressed={q.answer === c}
                            onClick={() => answer(c)}
                            className={`${btn.secondary} ${q.answer === c ? '!border-[var(--accent)]' : ''}`}
                          >
                            {c}
                          </button>
                        ))}
                      </div>
                      <input
                        id={`ask-${q.id}`}
                        value={q.answer}
                        onChange={(e) => answer(e.target.value)}
                        placeholder={tx('Ou avec vos mots', 'Or in your own words')}
                        maxLength={200}
                        className={field}
                      />
                    </div>
                  );
                })}
                <div className="flex flex-wrap justify-end gap-2">
                  <button type="button" onClick={() => void describe({})} className={btn.ghost} disabled={writing}>
                    {tx('Passer', 'Skip')}
                  </button>
                  <button type="submit" className={btn.primary} disabled={writing || open.some((q) => !q.answer.trim())}>
                    {tx('Continuer', 'Continue')} <ArrowRight className="w-4 h-4" aria-hidden="true" />
                  </button>
                </div>
              </form>
            )}
          </section>
        )}

        {level !== 'simple' && !agentId && (
          <section className={`${panel} flex flex-wrap items-center gap-x-3 gap-y-1 px-4 py-2.5`} data-testid="builder-sentence">
            <Sparkles className="w-4 h-4 shrink-0 text-[var(--accent)]" aria-hidden="true" />
            <p className="flex-1 min-w-48 truncate text-[13px] text-[var(--text-primary)]" title={wish}>
              {wish.trim() || tx('Que doit faire votre agent ?', 'What must your agent do?')}
            </p>
            <button type="button" onClick={() => setLevel('simple')} className={btn.ghost}>
              {wish.trim() ? tx('Changer la phrase', 'Change the sentence') : tx('L’écrire en une phrase', 'Write it in one sentence')}
            </button>
          </section>
        )}

        {(error || note) && level !== 'medium' && (
          <p
            role={error ? 'alert' : 'status'}
            data-testid="builder-note"
            className={`text-[13px] ${error ? 'text-[var(--danger)]' : 'text-[var(--text-secondary)]'}`}
          >
            {error || note}
          </p>
        )}

        {/* Nothing to set before there is an agent: a beginner sees one sentence, and the rest when they want it. */}
        {!agentId && !made && level === 'simple' ? (
          <button type="button" onClick={() => setLevel('medium')} className={btn.ghost} data-testid="builder-by-hand">
            {tx('Tout régler moi-même', 'Set everything myself')}
          </button>
        ) : (
          <Tabs
            tabs={[
              { id: 'simple', label: tx('Simple', 'Simple') },
              { id: 'medium', label: 'Medium' },
              { id: 'advanced', label: tx('Avancé', 'Advanced') },
            ]}
            value={level}
            onChange={setLevel}
            label={tx('Niveaux de réglage', 'Levels of detail')}
          />
        )}

        {ready && (made || level !== 'simple') && <SettingSearch made={Boolean(agentId)} onGo={seek} />}

        {!ready ? (
          !error && <Loader2 className="w-5 h-5 mx-auto animate-spin text-[var(--text-secondary)]" aria-label={tx('Chargement', 'Loading')} />
        ) : level === 'simple' ? (
          made ? (
            <SimpleTab
              spec={spec}
              set={set}
              open={line}
              onOpen={setLine}
              models={models}
              existing={Boolean(agentId)}
              trial={trial}
              testing={testing}
              busy={busy}
              onTest={() => void test()}
              onStop={() => void api.stopTrial(key)}
              onActivate={save}
              onMore={() => (setPlace({ id: 'agent' }), setLevel('medium'))}
            />
          ) : (
            <div className="py-2 text-[13px] text-[var(--text-secondary)]">
              {tx('Ou partez d’un modèle :', 'Or start from a template:')}{' '}
              {templates()
                .filter((t) => t.id !== 'blank')
                .map((t) => (
                  <button key={t.id} type="button" data-template={t.id} onClick={() => set(fromTemplate(t))} className={btn.ghost}>
                    {t.label}
                  </button>
                ))}
            </div>
          )
        ) : level === 'medium' ? (
          <MediumTab
            spec={spec}
            set={set}
            agent={agents.find((a) => a.id === agentId)}
            models={models}
            projects={projects}
            skills={skills}
            existing={Boolean(agentId)}
            dirty={dirty}
            place={place}
            onPlace={setPlace}
            trial={trial}
            testing={testing}
            busy={busy}
            said={
              (error || note) && (
                <span role={error ? 'alert' : 'status'} data-testid="builder-note" className={`text-[13px] ${error ? 'text-[var(--danger)]' : ''}`}>
                  {error || note}
                </span>
              )
            }
            onTest={() => void test()}
            onStop={() => void api.stopTrial(key)}
            onForget={() => setTrial(null)}
            onActivate={save}
            onOpenChannels={() => void leave(onOpenChannels)}
            onOpenSkills={() => void leave(onOpenSkills)}
          />
        ) : (
          <AdvancedPage
            spec={spec}
            set={set}
            now={now}
            follow={follow}
            hold={hold}
            flush={flush}
            first={first}
            goal={goal}
            onShown={() => setGoal(null)}
            agentId={agentId}
            agent={agents.find((a) => a.id === agentId)}
            agents={agents}
            models={models}
            projects={projects}
            skills={skills}
            servers={servers}
            stamp={stamp + again}
            dirty={dirty}
            trial={trial}
            testing={testing}
            onTest={(prompt) => void test(prompt)}
            onStop={() => void api.stopTrial(key)}
            onTrySkill={(id, prompt) => {
              const skill = skills.find((x) => x.id === id);
              return api.testAgent({
                key: `${key}-skill`,
                spec: { ...now.current, id: agentId || undefined, ...(skill ? giving(now.current, skill) : { skill_ids: [...now.current.skill_ids, id] }) },
                prompt,
              });
            }}
            onTaken={({ agent: a }) => {
              version.current = a.version;
              follow({ freedom: a.freedom, perms: a.perms, execution_mode: a.execution_mode });
            }}
            onRestored={() => void load(agentId)}
            onOpenBlocks={() => (setPlace({ id: now.current.flow[0]?.id || 'agent' }), setLevel('medium'))}
            onOpenSkills={() => void leave(onOpenSkills)}
            onOpenChannels={() => void leave(onOpenChannels)}
            onUpdateSkills={onUpdateSkills}
            onUpdateServers={onUpdateServers}
            onImported={onOpenDraft}
          />
        )}
        {made && level !== 'advanced' && <AgentWarnings agent={spec} />}
      </div>
    </div>
  );
};

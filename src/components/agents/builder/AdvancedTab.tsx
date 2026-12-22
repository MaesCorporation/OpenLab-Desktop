// For those who want to decide everything. All of it is optional: an agent works without opening this tab.
import React, { useEffect, useState } from 'react';
import {
  BookOpen,
  CheckCircle2,
  Cpu,
  Download,
  FileCog,
  FlaskConical,
  GitBranch,
  History,
  Info,
  Lock,
  Plus,
  ShieldCheck,
  Trash2,
  UserPlus,
  Users,
  Wrench,
  X,
} from 'lucide-react';
import type { Agent, AgentBlock, AgentEvaluation, AgentHelper, AgentVersion, AIModel, FreedomLevel, ResearchRole, Skill, ToolRule } from '../../../types';
import { api } from '../../../services/api';
import { tx } from '../../../i18n';
import { useAppStore } from '../../../store/appStore';
import { MessageMarkdown } from '../../MessageMarkdown';
import { ModelPicker } from '../../ModelPicker';
import { AddSpecialist } from '../../studies/AddSpecialist';
import { btn, field } from '../../ui';
import { ago, useToolGroups } from '../shared';
import { JournalPanel, LevelChoice, LimitFields, RuleSelect } from '../Freedom';
import { useSkillGate } from './SettingsTab';
import { Card, download, KIND_ICON, kindLabel, Switch, type TabProps } from './shared';

/** A text without its hidden notes, read once from start to end: what is left holds no opening mark. */
const withoutComments = (t: string) =>
  t
    .split('<!--')
    .map((part, k) => (k ? part.split('-->').slice(1).join('-->') : part))
    .join('');

const chip =
  'px-2 py-0.5 rounded-[var(--radius-control)] border border-[var(--border-subtle)] bg-[var(--bg-surface)] text-xs text-[var(--text-secondary)] whitespace-nowrap';
const row = 'flex flex-wrap items-center gap-x-3 gap-y-2 px-4 py-2.5 border-b border-[var(--border-subtle)] last:border-0';
const MAX_SYSTEM = 8000;

/** What would surprise at the first run. Nothing here forbids to save. */
export function graphNotes(flow: AgentBlock[], level: FreedomLevel = 'ask'): string[] {
  const out: string[] = [];
  if (!flow.length) return [tx('Aucun bloc : l’agent suit seulement sa mission.', 'No block: the agent only follows its mission.')];
  flow.forEach((b, i) => {
    if (!b.text.trim()) out.push(tx(`Le bloc ${i + 1} est vide : il ne sera pas gardé.`, `Block ${i + 1} is empty: it will not be kept.`));
    if (b.kind === 'act' && flow[i - 1]?.kind !== 'ask')
      out.push(
        level === 'free'
          ? tx(`Le bloc ${i + 1} agit seul, dans les limites que vous avez fixées.`, `Block ${i + 1} acts alone, within the limits you set.`)
          : tx(
          `Le bloc ${i + 1} agit sans bloc « Demander accord » avant : l’accord vous sera demandé au moment de l’action.`,
          `Block ${i + 1} acts without an “Ask for consent” block before: you will be asked at the time of the action.`
        )
      );
    if (b.kind === 'decide' && i === flow.length - 1)
      out.push(tx(`Le bloc ${i + 1} décide, mais rien ne suit.`, `Block ${i + 1} decides, but nothing follows.`));
  });
  if (flow.at(-1)?.kind !== 'tell')
    out.push(
      tx('Le dernier bloc n’est pas « Prévenir » : sa réponse brute vous sera envoyée.', 'The last block is not “Tell”: its raw answer will be sent to you.')
    );
  return out;
}

export const AdvancedTab: React.FC<
  TabProps & {
    agentId: string;
    agents: Agent[];
    models: AIModel[];
    skills: Skill[];
    onRestored: () => void;
    onOpenBlocks: () => void;
    onOpenSkills: () => void;
  }
> = ({ spec, set, agentId, agents, models, skills, onRestored, onOpenBlocks, onOpenSkills }) => {
  const [note, setNote] = useState(true);
  return (
    <div className="space-y-5" data-testid="builder-advanced">
      {note && (
        <div className="flex items-start gap-3 px-4 py-3 rounded-[var(--radius-panel)] border border-[var(--accent)] bg-[var(--bg-surface)]">
          <Info className="w-4 h-4 mt-0.5 shrink-0 text-[var(--accent)]" aria-hidden="true" />
          <p className="flex-1 text-[13px] text-[var(--text-secondary)]">
            <strong className="block font-semibold text-[var(--text-primary)]">{tx('Ces réglages sont optionnels.', 'These settings are optional.')}</strong>
            {tx(
              'Vous pouvez créer un agent qui marche sans les toucher, et les changer plus tard.',
              'You can create an agent that works without touching them, and change them later.'
            )}
          </p>
          <button type="button" onClick={() => setNote(false)} aria-label={tx('Fermer', 'Close')} className={btn.icon}>
            <X className="w-4 h-4" aria-hidden="true" />
          </button>
        </div>
      )}
      <div className="grid grid-cols-1 xl:grid-cols-2 gap-5">
        <SystemCard spec={spec} set={set} agentId={agentId} />
        <FreedomCard spec={spec} set={set} agentId={agentId} onTakenBack={onRestored} />
        <StepsCard spec={spec} set={set} models={models} onOpenBlocks={onOpenBlocks} />
        <ToolsCard spec={spec} set={set} skills={skills} onOpenSkills={onOpenSkills} />
        <MemoryCard spec={spec} set={set} agentId={agentId} />
        <HelpersCard spec={spec} set={set} agents={agents} models={models} />
        <GraphCard spec={spec} models={models} onOpenBlocks={onOpenBlocks} />
      </div>
      <div className="grid grid-cols-1 xl:grid-cols-3 gap-5">
        <Measured agentId={agentId} onRestored={onRestored} />
      </div>
    </div>
  );
};

const SystemCard: React.FC<TabProps & { agentId: string }> = ({ spec, set, agentId }) => {
  const [shown, setShown] = useState('');
  const look = async () => setShown(shown ? '' : (await api.previewAgent({ ...spec, id: agentId || undefined })).text);
  return (
    <Card
      icon={FileCog}
      testId="adv-system"
      title={tx('Consigne système', 'System instructions')}
      help={tx('Son rôle, sa conduite, ses limites. S’ajoute à sa mission.', 'Its role, its conduct, its limits. Added to its mission.')}
      action={<span className={chip}>{tx('Éditable', 'Editable')}</span>}
      foot={
        <>
          <span>
            {spec.system.length} / {MAX_SYSTEM}
          </span>
          <button type="button" onClick={() => set({ system: '' })} disabled={!spec.system} className={`${btn.ghost} ml-auto`}>
            {tx('Réinitialiser', 'Reset')}
          </button>
          <button type="button" onClick={look} aria-expanded={Boolean(shown)} className={btn.secondary}>
            {tx('Aperçu', 'Preview')}
          </button>
        </>
      }
    >
      {shown ? (
        <pre className="h-56 overflow-auto p-4 text-xs whitespace-pre-wrap break-words text-[var(--text-primary)]" data-testid="system-preview" tabIndex={0}>
          {shown}
        </pre>
      ) : (
        <textarea
          aria-label={tx('Consigne système', 'System instructions')}
          data-testid="agent-system"
          value={spec.system}
          maxLength={MAX_SYSTEM}
          onChange={(e) => set({ system: e.target.value })}
          placeholder={tx(
            'Règles :\n- Cite toujours tes sources.\n- Dis quand tu n’es pas sûr.\n- N’invente aucune donnée.',
            'Rules:\n- Always cite your sources.\n- Say when you are not sure.\n- Invent no data.'
          )}
          className="block w-full h-56 p-4 resize-none bg-transparent font-mono text-xs text-[var(--text-primary)] placeholder-[var(--text-muted)]"
        />
      )}
    </Card>
  );
};

const StepsCard: React.FC<TabProps & { models: AIModel[]; onOpenBlocks: () => void }> = ({ spec, set, models, onOpenBlocks }) => {
  const defaults = useAppStore((s) => s.modelDefaults);
  const [own, setOwn] = useState(spec.flow.some((b) => b.model || b.temperature !== null));
  const change = (id: string, patch: Partial<AgentBlock>) => set({ flow: spec.flow.map((b) => (b.id === id ? { ...b, ...patch } : b)) });
  const main = spec.model || defaults[spec.locality];
  return (
    <Card
      icon={Cpu}
      testId="adv-models"
      title={tx('Modèle par étape', 'Model for each step')}
      help={tx('Un modèle local ou en ligne pour chaque bloc.', 'A local or online model for each block.')}
      action={
        <span className="flex items-center gap-2 text-xs text-[var(--text-secondary)]">
          {tx('Modèle de l’agent partout', 'The agent’s model everywhere')}
          <Switch
            on={!own}
            testId="models-default"
            label={tx('Modèle de l’agent partout', 'The agent’s model everywhere')}
            onChange={(same) => {
              setOwn(!same);
              if (same) set({ flow: spec.flow.map((b) => ({ ...b, model: '', temperature: null })) });
            }}
          />
        </span>
      }
      foot={
        <>
          <button type="button" onClick={onOpenBlocks} className={btn.ghost}>
            <Plus className="w-4 h-4" aria-hidden="true" /> {tx('Ajouter une étape', 'Add a step')}
          </button>
          <span className="ml-auto flex items-center gap-1.5">
            <Lock className="w-3.5 h-3.5" aria-hidden="true" /> {tx('Clés API dans le coffre, jamais montrées.', 'API keys in the vault, never shown.')}
          </span>
        </>
      }
    >
      <ol className="max-h-72 overflow-y-auto" tabIndex={0} aria-label={tx('Étapes', 'Steps')}>
        {spec.flow.map((b, i) => {
          const id = b.model || spec.helpers.find((h) => h.id === b.helper)?.model || main;
          const m = models.find((x) => x.fullId === id);
          const thinks = b.kind !== 'ask';
          return (
            <li key={b.id} className={row} data-testid="step-model">
              <span className="w-5 h-5 shrink-0 rounded-full bg-[var(--accent)] text-[var(--accent-fg)] text-[11px] flex items-center justify-center">
                {i + 1}
              </span>
              <span className="flex-1 min-w-32">
                <span className="block text-[13px] text-[var(--text-primary)]">
                  {kindLabel(b.kind)} {thinks && m && <span className={chip}>{m.isLocal ? 'Local' : 'API'}</span>}
                </span>
                <span className="block text-xs text-[var(--text-secondary)] truncate">{b.text}</span>
              </span>
              {!thinks ? (
                <span className="text-xs text-[var(--text-secondary)]">{tx('sans modèle', 'no model')}</span>
              ) : own ? (
                <>
                  <span className="w-48">
                    <ModelPicker
                      bare
                      label={tx(`Modèle de l’étape ${i + 1}`, `Model of step ${i + 1}`)}
                      models={models}
                      value={b.model}
                      onChange={(model) => change(b.id, { model })}
                      where={spec.locality}
                      empty="default"
                    />
                  </span>
                  <label className="flex items-center gap-1.5 text-xs text-[var(--text-secondary)]">
                    <input
                      type="range"
                      min={0}
                      max={1.5}
                      step={0.1}
                      value={b.temperature ?? 0.7}
                      aria-label={tx(`Température de l’étape ${i + 1}`, `Temperature of step ${i + 1}`)}
                      onChange={(e) => change(b.id, { temperature: Number(e.target.value) })}
                      className="w-20 accent-[var(--accent)]"
                    />
                    <span className="w-6 text-right">{(b.temperature ?? 0.7).toLocaleString(tx('fr-FR', 'en-US'), { minimumFractionDigits: 1 })}</span>
                  </label>
                </>
              ) : (
                <span className="text-xs text-[var(--text-secondary)] truncate max-w-48">{m?.name || id.split(':').slice(1).join(':')}</span>
              )}
            </li>
          );
        })}
        {!spec.flow.length && (
          <li className="p-4 text-[13px] text-[var(--text-secondary)]">
            {tx('Ajoutez des blocs pour donner un modèle à chacun.', 'Add blocks to give each one a model.')}
          </li>
        )}
      </ol>
    </Card>
  );
};

const FreedomCard: React.FC<TabProps & { agentId: string; onTakenBack: () => void }> = ({ spec, set, agentId, onTakenBack }) => {
  const rules = Object.values(spec.perms).filter((r) => typeof r === 'object').length;
  return (
    <Card
      icon={ShieldCheck}
      testId="adv-freedom"
      title={tx('Sa liberté', 'Its freedom')}
      help={tx('Jusqu’où il va seul, et dans quelles limites.', 'How far it goes alone, and within which limits.')}
    >
      <div className="p-4 space-y-5">
        <LevelChoice
          name="adv-freedom"
          value={spec.freedom.level}
          onChange={(level) => set({ freedom: { ...spec.freedom, level }, execution_mode: level === 'read' ? 'Plan' : 'Auto' })}
        />
        {(spec.freedom.level === 'free' || rules > 0) && <LimitFields id="adv-free" value={spec.freedom} onChange={(freedom) => set({ freedom })} />}
        {agentId && <JournalPanel kind="agent" id={agentId} freedom={spec.freedom} rules={rules} onTakenBack={onTakenBack} />}
      </div>
    </Card>
  );
};

const ToolsCard: React.FC<TabProps & { skills: Skill[]; onOpenSkills: () => void }> = ({ spec, set, skills, onOpenSkills }) => {
  const groups = useToolGroups() || [];
  const { change, gate } = useSkillGate(skills, spec, set);
  const has = (id: string) => spec.tools === null || spec.tools.includes(id);
  const give = (id: string, on: boolean) => {
    const now = spec.tools === null ? groups.map((g) => g.id) : spec.tools;
    set({ tools: on ? [...now, id] : now.filter((x) => x !== id) });
  };
  const rule = (id: string, v: ToolRule | '') => {
    const { [id]: _, ...rest } = spec.perms;
    set({ perms: v ? { ...rest, [id]: v } : rest });
  };
  const usable = skills.filter((s) => s.enabled && (!s.is_builtin || spec.skill_ids.includes(s.id)));
  return (
    <Card
      icon={Wrench}
      testId="adv-tools"
      title={tx('Outils MCP et skills', 'MCP tools and skills')}
      help={tx('Ce qu’il peut utiliser, et jusqu’où, outil par outil.', 'What it can use, and how far, tool by tool.')}
      action={
        <button type="button" onClick={onOpenSkills} className={btn.secondary}>
          {tx('Gérer', 'Manage')}
        </button>
      }
      foot={tx(
        'Une permission donnée ici vaut pour cet agent seulement, et se révoque en un clic. Un paiement suit toujours le plafond et les sites choisis dans sa liberté.',
        'A permission given here is for this agent only, and is revoked in one click. A payment always follows the cap and the sites chosen in its freedom.'
      )}
    >
      <ul className="max-h-72 overflow-y-auto" tabIndex={0} aria-label={tx('Outils', 'Tools')}>
        {groups.map((g) => (
          <li key={g.id} className={row} data-tool={g.id}>
            <span className="flex-1 min-w-32">
              <span className="block text-[13px] text-[var(--text-primary)]">{g.label}</span>
              <span className="block text-xs text-[var(--text-secondary)]">{g.help}</span>
            </span>
            {has(g.id) && <RuleSelect value={spec.perms[g.id]} onChange={(v) => rule(g.id, v)} label={g.label} level={spec.freedom.level} />}
            <Switch on={has(g.id)} onChange={(on) => give(g.id, on)} label={g.label} />
          </li>
        ))}
        {usable.map((s) => (
          <li key={s.id} className={row} data-skill={s.id}>
            <span className="flex-1 min-w-32">
              <span className="block text-[13px] text-[var(--text-primary)]">{s.name} · skill</span>
              <span className="block text-xs text-[var(--text-secondary)] truncate">{s.description}</span>
            </span>
            {s.external && <span className={chip}>{s.external.scripts.length ? tx('avec scripts', 'with scripts') : tx('instructions', 'instructions')}</span>}
            <Switch
              on={spec.skill_ids.includes(s.id)}
              onChange={(on) => change({ skill_ids: on ? [...spec.skill_ids, s.id] : spec.skill_ids.filter((x) => x !== s.id) })}
              label={s.name}
            />
          </li>
        ))}
      </ul>
      {gate}
    </Card>
  );
};

const MemoryCard: React.FC<TabProps & { agentId: string }> = ({ spec, set, agentId }) => {
  const path = `agents/${agentId}/MEMORY.md`;
  const [file, setFile] = useState<{ content: string; hash: string } | null>(null);
  const [text, setText] = useState('');
  const [state, setState] = useState('');
  const load = () =>
    api
      .openFile(path)
      .then((f: any) => (setFile(f), setText(f.content)))
      .catch((e) => setState(e.message));
  useEffect(() => {
    if (agentId) void load();
  }, [agentId]);
  const save = async () => {
    try {
      const r: any = await api.saveFile(path, text, file!.hash);
      if (r.conflict) setState(tx('Le fichier a changé entre-temps. Le voici, à jour.', 'The file changed meanwhile. Here it is, up to date.'));
      else setState(tx('Enregistré.', 'Saved.'));
      await load();
    } catch (e: any) {
      setState(e.message);
    }
  };
  const value = agentId ? text : spec.memories;
  // Without its comments, and its titles smaller than those of this page.
  const seen = withoutComments(value).replace(/^#{1,2} /gm, '### ');
  return (
    <Card
      icon={BookOpen}
      testId="adv-memory"
      title={tx('Mémoire Markdown', 'Markdown memory')}
      help={tx('Ce qu’il retient, dans un fichier à vous.', 'What it remembers, in a file of yours.')}
      action={<span className={chip}>MEMORY.md</span>}
      foot={
        <>
          <span role="status">
            {state ||
              (agentId
                ? tx('Les autres agents ne la lisent pas.', 'The other agents do not read it.')
                : tx('Une ligne par souvenir, gardée à la création.', 'One line for each memory, kept at creation.'))}
          </span>
          {agentId && file && (
            <button type="button" onClick={save} disabled={text === file.content} className={`${btn.secondary} ml-auto`}>
              {tx('Enregistrer la mémoire', 'Save the memory')}
            </button>
          )}
        </>
      }
    >
      <div className="grid grid-cols-1 sm:grid-cols-2 h-56">
        <textarea
          aria-label="MEMORY.md"
          data-testid="agent-memory"
          value={value}
          disabled={Boolean(agentId) && !file}
          onChange={(e) => (agentId ? setText(e.target.value) : set({ memories: e.target.value }))}
          placeholder={tx('- Préfère les réponses courtes\n- Habite à Nantes', '- Prefers short answers\n- Lives in Nantes')}
          className="h-full p-4 resize-none bg-transparent font-mono text-xs text-[var(--text-primary)] placeholder-[var(--text-muted)]"
        />
        <div
          className="hidden sm:block h-full overflow-y-auto p-4 border-l border-[var(--border-subtle)] text-[13px]"
          tabIndex={0}
          aria-label={tx('Aperçu de la mémoire', 'Preview of the memory')}
        >
          <MessageMarkdown content={seen} />
        </div>
      </div>
    </Card>
  );
};

const HelpersCard: React.FC<TabProps & { agents: Agent[]; models: AIModel[] }> = ({ spec, set, agents, models }) => {
  const defaults = useAppStore((s) => s.modelDefaults);
  const [experts, setExperts] = useState<ResearchRole[] | null>(null);
  const [adding, setAdding] = useState(false);
  const change = (id: string, patch: Partial<AgentHelper>) => set({ helpers: spec.helpers.map((h) => (h.id === id ? { ...h, ...patch } : h)) });
  const add = async () => {
    if (!experts) {
      const c = await api.researchRoles();
      setExperts([...c.base, ...c.experts]);
    }
    setAdding(true);
  };
  return (
    <Card
      icon={Users}
      testId="adv-helpers"
      title={tx('Sous-agents et spécialistes', 'Sub-agents and specialists')}
      help={tx(
        'Il leur confie une partie du travail quand il travaille seul. Ils lisent seulement.',
        'It hands them part of the work when it works by itself. They only read.'
      )}
      action={
        <button type="button" onClick={add} disabled={spec.helpers.length >= 8} className={btn.secondary} data-testid="add-helper">
          <UserPlus className="w-4 h-4" aria-hidden="true" /> {tx('Ajouter', 'Add')}
        </button>
      }
    >
      <ul className="max-h-72 overflow-y-auto" tabIndex={0} aria-label={tx('Spécialistes', 'Specialists')}>
        {spec.helpers.map((h) => (
          <li key={h.id} className={row} data-testid="helper">
            <span className="flex-1 min-w-32">
              <span className="block text-[13px] text-[var(--text-primary)]">{h.name}</span>
              <span className="block text-xs text-[var(--text-secondary)]">{h.does}</span>
            </span>
            <span className="w-44">
              <ModelPicker
                bare
                label={tx(`Modèle de ${h.name}`, `Model of ${h.name}`)}
                models={models}
                value={h.model}
                onChange={(model) => change(h.id, { model })}
                where={spec.locality}
                empty="default"
              />
            </span>
            <select
              value={h.context}
              onChange={(e) => change(h.id, { context: e.target.value as AgentHelper['context'] })}
              aria-label={tx(`Ce que voit ${h.name}`, `What ${h.name} sees`)}
              className={`${field} !w-40`}
            >
              <option value="shared">{tx('Voit tout le travail', 'Sees all the work')}</option>
              <option value="isolated">{tx('Voit sa consigne seule', 'Sees its instruction only')}</option>
            </select>
            <Switch on={h.on} onChange={(on) => change(h.id, { on })} label={h.name} />
            <button
              type="button"
              aria-label={`${tx('Retirer', 'Remove')} ${h.name}`}
              onClick={() =>
                set({ helpers: spec.helpers.filter((x) => x.id !== h.id), flow: spec.flow.map((b) => (b.helper === h.id ? { ...b, helper: '' } : b)) })
              }
              className={btn.icon}
            >
              <Trash2 className="w-4 h-4" aria-hidden="true" />
            </button>
          </li>
        ))}
        {!spec.helpers.length && (
          <li className="p-4 text-[13px] text-[var(--text-secondary)]">{tx('Aucun : il fait tout lui-même.', 'None: it does everything itself.')}</li>
        )}
      </ul>
      {adding && experts && (
        <AddSpecialist
          experts={experts}
          agents={agents.filter((a) => a.status !== 'archived')}
          models={models}
          model={spec.model || defaults[spec.locality]}
          level="balanced"
          freedom={spec.freedom.level}
          ofAgent
          taken={spec.helpers.map((h) => h.name)}
          onClose={() => setAdding(false)}
          onAdd={(m) => {
            set({
              helpers: [
                ...spec.helpers,
                { id: Math.random().toString(36).slice(2, 10), name: m.name, does: m.does, mission: m.mission, model: '', context: 'shared', on: true },
              ],
            });
            setAdding(false);
          }}
        />
      )}
    </Card>
  );
};

const GraphCard: React.FC<{ spec: TabProps['spec']; models: AIModel[]; onOpenBlocks: () => void }> = ({ spec, models, onOpenBlocks }) => {
  const defaults = useAppStore((s) => s.modelDefaults);
  const [list, setList] = useState(false);
  const [checked, setChecked] = useState<string[] | null>(null);
  const groups: AgentBlock[][] = [];
  for (const b of spec.flow)
    if (b.together && groups.length) groups.at(-1)!.push(b);
    else groups.push([b]);
  const modelOf = (b: AgentBlock) => {
    const id = b.model || spec.helpers.find((h) => h.id === b.helper)?.model || spec.model || defaults[spec.locality];
    return b.kind === 'ask' ? tx('vous', 'you') : models.find((m) => m.fullId === id)?.name || id.split(':').slice(1).join(':');
  };
  const notes = checked && graphNotes(spec.flow, spec.freedom.level);
  const node = (b: AgentBlock) => {
    const Icon = KIND_ICON[b.kind];
    const helper = spec.helpers.find((h) => h.id === b.helper);
    return (
      <button
        key={b.id}
        type="button"
        onClick={onOpenBlocks}
        title={b.text}
        data-testid="graph-node"
        className="w-44 px-3 py-2 text-left rounded-[var(--radius-control)] border border-[var(--border-strong)] bg-[var(--bg-main)] hover:border-[var(--accent)]"
      >
        <span className="flex items-center gap-2 text-[13px] text-[var(--text-primary)]">
          <Icon className="w-4 h-4 shrink-0 text-[var(--accent)]" aria-hidden="true" /> {kindLabel(b.kind)}
        </span>
        <span className="block text-[11px] text-[var(--text-secondary)] truncate">{[helper?.name, modelOf(b)].filter(Boolean).join(' · ')}</span>
      </button>
    );
  };
  return (
    <Card
      icon={GitBranch}
      testId="adv-graph"
      title={tx('Orchestration en graphe', 'Orchestration as a graph')}
      help={tx('L’enchaînement des blocs, tel qu’OpenLab le suit.', 'The order of the blocks, as OpenLab follows it.')}
      action={
        <div role="group" aria-label={tx('Vue', 'View')} className="flex rounded-[var(--radius-control)] border border-[var(--border-subtle)] overflow-hidden">
          {[false, true].map((l) => (
            <button
              key={String(l)}
              type="button"
              aria-pressed={list === l}
              onClick={() => setList(l)}
              className={`px-2.5 py-1.5 text-xs ${list === l ? 'bg-[var(--bg-surface)] text-[var(--text-primary)] font-medium' : 'text-[var(--text-secondary)]'}`}
            >
              {l ? tx('Liste', 'List') : tx('Graphe', 'Graph')}
            </button>
          ))}
        </div>
      }
      foot={
        <>
          <span className="flex-1 min-w-40">
            {notes
              ? ''
              : tx(
                  'L’un après l’autre ; deux lectures peuvent se faire ensemble ; un « non » arrête tout.',
                  'One after the other; two readings can run together; a “no” stops everything.'
                )}
          </span>
          <button type="button" onClick={() => setChecked(checked ? null : [])} className={btn.ghost} data-testid="graph-check">
            {tx('Vérifier', 'Check')}
          </button>
          <button
            type="button"
            onClick={() => download(`${spec.name || 'agent'}-blocs.json`, JSON.stringify(spec.flow, null, 2))}
            disabled={!spec.flow.length}
            className={btn.ghost}
          >
            {tx('Exporter JSON', 'Export JSON')}
          </button>
        </>
      }
    >
      {notes && (
        <ul className="px-4 py-3 border-b border-[var(--border-subtle)] space-y-1 text-xs text-[var(--text-primary)]" role="status" data-testid="graph-notes">
          {notes.length ? (
            notes.map((n) => <li key={n}>{n}</li>)
          ) : (
            <li>{tx('Rien à signaler : le graphe est complet.', 'Nothing to report: the graph is complete.')}</li>
          )}
        </ul>
      )}
      <div className="max-h-72 overflow-auto p-4" tabIndex={0} aria-label={tx('Graphe', 'Graph')}>
        {!spec.flow.length ? (
          <p className="text-[13px] text-[var(--text-secondary)]">{tx('Aucun bloc pour le moment.', 'No block yet.')}</p>
        ) : list ? (
          <ol className="space-y-1.5 text-[13px] text-[var(--text-primary)] list-decimal pl-5">
            {spec.flow.map((b) => (
              <li key={b.id}>
                {kindLabel(b.kind)} : <span className="text-[var(--text-secondary)]">{b.text}</span>
              </li>
            ))}
          </ol>
        ) : (
          <div className="flex flex-col items-center min-w-max">
            {groups.map((g, i) => (
              <React.Fragment key={g[0].id}>
                {i > 0 && (
                  <span className="flex items-center h-6 text-[11px] text-[var(--text-secondary)]">
                    <span className="w-px h-full bg-[var(--border-strong)]" />
                    {groups[i - 1][0].kind === 'decide' && <span className="ml-1.5">{tx('oui', 'yes')}</span>}
                  </span>
                )}
                <div className="flex gap-3">{g.map(node)}</div>
              </React.Fragment>
            ))}
          </div>
        )}
      </div>
    </Card>
  );
};

/** What needs an agent that exists: measured, versioned, exported. */
const Measured: React.FC<{ agentId: string; onRestored: () => void }> = ({ agentId, onRestored }) => {
  const [versions, setVersions] = useState<AgentVersion[]>([]);
  const [evaluation, setEvaluation] = useState<AgentEvaluation | null>(null);
  const [cases, setCases] = useState([{ question: '', check: 'contains', expected: '' }]);
  const [editing, setEditing] = useState(false);
  const [running, setRunning] = useState(false);
  const [error, setError] = useState('');
  const [exported, setExported] = useState('');
  const load = () => api.agentBuilder(agentId).then((r) => (setVersions(r.versions), setEvaluation(r.evaluation)));
  useEffect(() => {
    if (agentId) load().catch((e) => setError(e.message));
  }, [agentId]);
  const act = async (fn: () => Promise<unknown>) => {
    setError('');
    try {
      await fn();
    } catch (e: any) {
      setError(e.message || String(e));
    }
  };
  const later = (
    <p className="p-4 text-[13px] text-[var(--text-secondary)]">{tx('Disponible une fois l’agent créé.', 'Available once the agent is created.')}</p>
  );
  const last = evaluation?.results[0];
  const writing = Boolean(agentId) && (editing || !evaluation);
  const patch = (i: number, p: object) => setCases(cases.map((c, k) => (k === i ? { ...c, ...p } : c)));

  return (
    <>
      <Card
        icon={FlaskConical}
        testId="adv-eval"
        title={tx('Évaluation sur étude gelée', 'Evaluation on a frozen set')}
        help={tx(
          'Les mêmes questions à chaque version. Le code compare, aucun modèle ne note.',
          'The same questions for each version. The code compares, no model gives a mark.'
        )}
        foot={
          agentId &&
          (writing ? (
            <>
              <button
                type="button"
                onClick={() => setCases([...cases, { question: '', check: 'contains', expected: '' }])}
                disabled={cases.length >= 30}
                className={btn.ghost}
              >
                <Plus className="w-4 h-4" aria-hidden="true" /> {tx('Question', 'Question')}
              </button>
              <button
                type="button"
                onClick={() => act(async () => (setEvaluation((await api.freezeAgent(agentId, cases)).evaluation), setEditing(false)))}
                className={`${btn.primary} ml-auto`}
                data-testid="eval-freeze"
              >
                <Lock className="w-4 h-4" aria-hidden="true" /> {tx('Geler', 'Freeze')}
              </button>
            </>
          ) : (
            <>
              <button
                type="button"
                data-testid="eval-run"
                className={btn.secondary}
                onClick={() =>
                  running
                    ? api.stopTrial(agentId)
                    : act(async () => {
                        setRunning(true);
                        try {
                          setEvaluation((await api.evaluateAgent(agentId)).evaluation);
                        } finally {
                          setRunning(false);
                        }
                      })
                }
              >
                {running ? tx('Arrêter', 'Stop') : tx('Lancer l’évaluation', 'Run the evaluation')}
              </button>
              <button type="button" onClick={() => setEditing(true)} className={`${btn.ghost} ml-auto`}>
                {tx('Autres questions', 'Other questions')}
              </button>
            </>
          ))
        }
      >
        {!agentId ? (
          later
        ) : writing ? (
          <ol className="max-h-64 overflow-y-auto p-4 space-y-3" tabIndex={0} aria-label={tx('Questions', 'Questions')}>
            {cases.map((c, i) => (
              <li key={i} className="space-y-1.5">
                <input
                  value={c.question}
                  onChange={(e) => patch(i, { question: e.target.value })}
                  placeholder={tx('Question', 'Question')}
                  aria-label={`${tx('Question', 'Question')} ${i + 1}`}
                  className={field}
                />
                <div className="flex gap-1.5">
                  <select
                    value={c.check}
                    onChange={(e) => patch(i, { check: e.target.value })}
                    aria-label={tx('Comparaison', 'Comparison')}
                    className={`${field} !w-36`}
                  >
                    <option value="contains">{tx('contient', 'contains')}</option>
                    <option value="absent">{tx('ne contient pas', 'does not contain')}</option>
                    <option value="equals">{tx('est exactement', 'is exactly')}</option>
                    <option value="number">{tx('donne le nombre', 'gives the number')}</option>
                  </select>
                  <input
                    value={c.expected}
                    onChange={(e) => patch(i, { expected: e.target.value })}
                    placeholder={tx('réponse attendue', 'expected answer')}
                    aria-label={tx('Réponse attendue', 'Expected answer')}
                    className={field}
                  />
                </div>
              </li>
            ))}
          </ol>
        ) : (
          <div className="p-4 space-y-3 text-[13px] text-[var(--text-primary)]">
            <p className="flex items-center gap-2">
              <span className="flex-1">
                {tx(`${evaluation!.cases.length} question(s)`, `${evaluation!.cases.length} question(s)`)}
                <span className="block text-xs text-[var(--text-secondary)]">
                  {tx('gelées le', 'frozen on')} {new Date(evaluation!.frozen_at).toLocaleDateString(tx('fr-FR', 'en-US'), { dateStyle: 'medium' })} ·{' '}
                  {evaluation!.hash}
                </span>
              </span>
              <span className={chip}>{tx('Figée', 'Frozen')}</span>
            </p>
            {last ? (
              <div data-testid="eval-result">
                <p>
                  {tx(
                    `Version ${last.version} : ${last.ok} bonne(s) réponse(s) sur ${last.total}`,
                    `Version ${last.version}: ${last.ok} right answer(s) out of ${last.total}`
                  )}
                </p>
                <progress
                  max={last.total}
                  value={last.ok}
                  aria-label={tx('Bonnes réponses', 'Right answers')}
                  className="w-full h-1.5 accent-[var(--accent)]"
                />
                {evaluation!.results.slice(1, 4).map((r) => (
                  <p key={r.at} className="text-xs text-[var(--text-secondary)]">
                    {tx(`Avant, version ${r.version} : ${r.ok} sur ${r.total}`, `Before, version ${r.version}: ${r.ok} out of ${r.total}`)}
                  </p>
                ))}
              </div>
            ) : (
              <p className="text-xs text-[var(--text-secondary)]">
                {running ? tx('Il répond…', 'It is answering…') : tx('Pas encore lancée.', 'Not run yet.')}
              </p>
            )}
          </div>
        )}
        {error && (
          <p role="alert" className="px-4 pb-3 text-xs text-[var(--danger)]">
            {error}
          </p>
        )}
      </Card>

      <Card
        icon={History}
        testId="adv-versions"
        title={tx('Versions et retour arrière', 'Versions and going back')}
        help={tx('Chaque changement enregistré garde la version d’avant.', 'Each saved change keeps the version before.')}
        action={versions[0] && <span className={chip}>v{versions[0].n}</span>}
        foot={agentId && tx('Revenir en arrière crée une nouvelle version : rien n’est perdu.', 'Going back makes a new version: nothing is lost.')}
      >
        {!agentId ? (
          later
        ) : (
          <ol className="max-h-64 overflow-y-auto" tabIndex={0} aria-label={tx('Versions', 'Versions')}>
            {versions.map((v, i) => (
              <li key={v.n} className={row}>
                <span className="flex-1 min-w-24 text-[13px] text-[var(--text-primary)]">
                  v{v.n} {i === 0 && <span className={chip}>{tx('Actuelle', 'Current')}</span>}
                  <span className="block text-xs text-[var(--text-secondary)]">{[ago(v.created_at), v.note].filter(Boolean).join(' · ')}</span>
                </span>
                {i > 0 && (
                  <button
                    type="button"
                    onClick={() => act(async () => (await api.rollbackAgent(agentId, v.n), await load(), onRestored()))}
                    className={btn.secondary}
                  >
                    {tx('Restaurer', 'Restore')}
                  </button>
                )}
              </li>
            ))}
          </ol>
        )}
      </Card>

      <Card
        icon={Download}
        testId="adv-export"
        title={tx('Export sans secrets', 'Export without secrets')}
        help={tx('Un fichier à partager, ou à garder.', 'A file to share, or to keep.')}
        foot={
          agentId && (
            <>
              <button
                type="button"
                data-testid="agent-export"
                className={btn.secondary}
                onClick={() =>
                  act(async () => {
                    const f = await api.exportAgent(agentId);
                    download(f.filename, f.content);
                    setExported(f.filename);
                  })
                }
              >
                <Download className="w-4 h-4" aria-hidden="true" /> {tx('Exporter (.json)', 'Export (.json)')}
              </button>
              <span role="status" className="min-w-0 truncate">
                {exported}
              </span>
            </>
          )
        }
      >
        {!agentId ? (
          later
        ) : (
          <ul className="p-4 space-y-2 text-[13px] text-[var(--text-primary)]">
            {[
              [
                tx('Sa fiche, ses blocs, ses spécialistes', 'Its page, its blocks, its specialists'),
                tx('Et sa tâche, s’il en a une', 'And its task, if it has one'),
              ],
              [tx('Aucune clé, aucun jeton, aucun mot de passe', 'No key, no token, no password'), tx('Vérifié avant l’export', 'Checked before the export')],
              [tx('Ni mémoire, ni dossiers, ni conversations', 'No memory, no folders, no conversations'), tx('Ils restent chez vous', 'They stay with you')],
            ].map(([a, b]) => (
              <li key={a} className="flex items-start gap-2">
                <CheckCircle2 className="w-4 h-4 mt-0.5 shrink-0 text-[var(--success)]" aria-hidden="true" />
                <span>
                  {a}
                  <span className="block text-xs text-[var(--text-secondary)]">{b}</span>
                </span>
              </li>
            ))}
          </ul>
        )}
      </Card>
    </>
  );
};

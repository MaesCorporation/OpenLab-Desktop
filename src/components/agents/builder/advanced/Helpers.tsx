// Who helps it, and in which order the work is done. None by default: it does everything itself.
import React, { useState } from 'react';
import { ChevronRight, GitBranch, Repeat, Trash2, UserPlus, Users } from 'lucide-react';
import type { AgentBlock, AgentHelper, FreedomLevel, ResearchRole } from '../../../../types';
import { api } from '../../../../services/api';
import { tx } from '../../../../i18n';
import { useAppStore } from '../../../../store/appStore';
import { ModelPicker } from '../../../ModelPicker';
import { AddSpecialist } from '../../../studies/AddSpecialist';
import { btn, field, panel } from '../../../ui';
import { Check, Label } from '../../AgentFields';
import { useToolGroups } from '../../shared';
import { download, KIND_ICON, kindLabel, Switch, type Spec } from '../shared';
import { FileLink } from './files';
import { useOptions } from './Mission';
import type { SectionProps } from './types';
import { Group, note, Num, Row } from './ui';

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

/** What a helper can hold: it reads and computes, nothing else. */
const READS = ['connector_web_search', 'connector_http_fetch', 'connector_fs_', 'connector_sqlite_query', 'sandbox_'];

const Helper: React.FC<SectionProps & { h: AgentHelper }> = ({ h, spec, set, models }) => {
  const groups = (useToolGroups() || []).filter((g) => READS.includes(g.id) && (spec.tools === null || spec.tools.includes(g.id)));
  const change = (patch: Partial<AgentHelper>) => set({ helpers: spec.helpers.map((x) => (x.id === h.id ? { ...x, ...patch } : x)) });
  const all = !h.tools;
  const steps = spec.flow.flatMap((b, i) => (b.helper === h.id ? [i + 1] : []));
  return (
    <li className={panel} data-testid="helper" data-helper={h.id}>
      <details className="group/helper">
        <summary className="flex flex-wrap items-center gap-x-3 gap-y-2 px-3.5 py-3 cursor-pointer list-none [&::-webkit-details-marker]:hidden">
          <ChevronRight className="w-4 h-4 shrink-0 text-[var(--text-secondary)] group-open/helper:rotate-90" aria-hidden="true" />
          <span className="flex-1 min-w-40">
            <span className="block text-[13px] text-[var(--text-primary)]">{h.name}</span>
            <span className={`block ${note}`}>{h.does}</span>
          </span>
          {steps.length > 0 && <span className={note}>{tx(`étape ${steps.join(', ')}`, `step ${steps.join(', ')}`)}</span>}
          <Switch on={h.on} onChange={(on) => change({ on })} label={h.name} />
        </summary>
        <div className="px-3.5 pb-4 pt-1 space-y-4">
          <Label label={tx('Sa mission', 'Its mission')}>
            <textarea rows={3} maxLength={2000} value={h.mission} onChange={(e) => change({ mission: e.target.value })} className={field} />
          </Label>
          <Label
            label={tx('Quand lui confier un travail', 'When to hand it work')}
            help={tx('Vide : l’agent en juge d’après ce qu’il sait faire.', 'Empty: the agent judges by what it can do.')}
          >
            <input
              value={h.when || ''}
              maxLength={300}
              onChange={(e) => change({ when: e.target.value })}
              placeholder={tx('Dès qu’il y a un calcul', 'As soon as there is a calculation')}
              className={field}
            />
          </Label>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <span className="block mb-1.5 text-[13px] font-medium text-[var(--text-primary)]">{tx('Modèle', 'Model')}</span>
              <ModelPicker
                bare
                label={tx(`Modèle de ${h.name}`, `Model of ${h.name}`)}
                models={models}
                value={h.model}
                onChange={(model) => change({ model })}
                where={spec.locality}
                empty="default"
              />
            </div>
            <Label label={tx('Ce qu’il voit', 'What it sees')}>
              <select value={h.context} onChange={(e) => change({ context: e.target.value as AgentHelper['context'] })} className={field}>
                <option value="shared">{tx('Partagé : tout le travail', 'Shared: all the work')}</option>
                <option value="isolated">{tx('Isolé : sa consigne seule', 'Isolated: its instruction only')}</option>
              </select>
            </Label>
          </div>
          <Label label={tx('Personnalité', 'Personality')}>
            <input value={h.personality || ''} maxLength={4000} onChange={(e) => change({ personality: e.target.value })} className={field} />
          </Label>
          <fieldset className="space-y-2">
            <legend className="mb-1.5 text-[13px] font-medium text-[var(--text-primary)]">{tx('Ses outils', 'Its tools')}</legend>
            <Check
              checked={all}
              onChange={(on) => change({ tools: on ? null : groups.map((g) => g.id) })}
              label={tx('Ceux de l’agent, pour lire et calculer', 'Those of the agent, to read and compute')}
              help={tx('Un sous-agent n’envoie, ne paie et ne supprime jamais rien.', 'A sub-agent never sends, pays or deletes anything.')}
            />
            {!all &&
              groups.map((g) => (
                <Check
                  key={g.id}
                  checked={h.tools!.includes(g.id)}
                  onChange={(on) => change({ tools: on ? [...h.tools!, g.id] : h.tools!.filter((x) => x !== g.id) })}
                  label={g.label}
                />
              ))}
          </fieldset>
          <FileLink files={[`${h.id}/AGENT`, `${h.id}/SOUL`]} />
          <button
            type="button"
            onClick={() =>
              set({ helpers: spec.helpers.filter((x) => x.id !== h.id), flow: spec.flow.map((b) => (b.helper === h.id ? { ...b, helper: '' } : b)) })
            }
            className={btn.ghost}
          >
            <Trash2 className="w-4 h-4" aria-hidden="true" /> {tx(`Retirer ${h.name}`, `Remove ${h.name}`)}
          </button>
        </div>
      </details>
    </li>
  );
};

const Graph: React.FC<{ spec: Spec; models: SectionProps['models']; onOpenBlocks: () => void }> = ({ spec, models, onOpenBlocks }) => {
  const defaults = useAppStore((s) => s.modelDefaults);
  const [list, setList] = useState(false);
  const [checked, setChecked] = useState(false);
  const groups: AgentBlock[][] = [];
  for (const b of spec.flow)
    if (b.together && groups.length) groups.at(-1)!.push(b);
    else groups.push([b]);
  const at = (id: string) => spec.flow.findIndex((b) => b.id === id) + 1;
  const modelOf = (b: AgentBlock) => {
    const id = b.model || spec.helpers.find((h) => h.id === b.helper)?.model || spec.model || defaults[spec.locality];
    return b.kind === 'ask' ? tx('vous', 'you') : models.find((m) => m.fullId === id)?.name || id.split(':').slice(1).join(':');
  };
  /** What a “no” does, in words. */
  const no = (b: AgentBlock) =>
    b.back && at(b.back)
      ? tx(`non : retour au bloc ${at(b.back)}, ${b.times || 1} fois au plus`, `no: back to block ${at(b.back)}, ${b.times || 1} time(s) at most`)
      : tx('non : le travail s’arrête', 'no: the work stops');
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
        className="w-52 px-3 py-2 text-left rounded-[var(--radius-control)] border border-[var(--border-strong)] bg-[var(--bg-main)] hover:border-[var(--accent)]"
      >
        <span className="flex items-center gap-2 text-[13px] text-[var(--text-primary)]">
          <Icon className="w-4 h-4 shrink-0 text-[var(--accent)]" aria-hidden="true" /> {at(b.id)}. {kindLabel(b.kind)}
        </span>
        <span className="block text-[11px] text-[var(--text-primary)] truncate">{b.text}</span>
        <span className="block text-[11px] text-[var(--text-secondary)] truncate">{[helper?.name, modelOf(b)].filter(Boolean).join(' · ')}</span>
      </button>
    );
  };
  return (
    <Group
      id="graph"
      testId="adv-graph"
      icon={GitBranch}
      value={spec.flow.length ? tx(`${spec.flow.length} bloc(s)`, `${spec.flow.length} block(s)`) : tx('aucun bloc', 'no block')}
      title={tx('Graphe des étapes', 'Graph of the steps')}
      help={tx(
        'L’enchaînement des blocs, tel qu’OpenLab le suit : l’un après l’autre, ou deux lectures ensemble.',
        'The order of the blocks, as OpenLab follows it: one after the other, or two readings together.'
      )}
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
    >
      <div className="max-h-[28rem] overflow-auto" tabIndex={0} aria-label={tx('Graphe', 'Graph')}>
        {!spec.flow.length ? (
          <p className={note}>{tx('Aucun bloc pour le moment : il suit sa mission.', 'No block yet: it follows its mission.')}</p>
        ) : list ? (
          <ol className="space-y-1.5 text-[13px] text-[var(--text-primary)] list-decimal pl-5">
            {spec.flow.map((b) => (
              <li key={b.id}>
                {kindLabel(b.kind)}
                {tx(' :', ':')} <span className="text-[var(--text-secondary)]">{b.text}</span>
                {b.kind === 'decide' && <span className={`block ${note}`}>{no(b)}</span>}
              </li>
            ))}
          </ol>
        ) : (
          <div className="flex flex-col items-start min-w-max">
            {groups.map((g, i) => (
              <React.Fragment key={g[0].id}>
                {i > 0 && (
                  <span className="flex items-center h-6 ml-26 text-[11px] text-[var(--text-secondary)]">
                    <span className="w-px h-full bg-[var(--border-strong)]" />
                    {groups[i - 1][0].kind === 'decide' && <span className="ml-1.5">{tx('oui', 'yes')}</span>}
                  </span>
                )}
                <div className="flex items-center gap-3">
                  {g.map(node)}
                  {g[0].kind === 'decide' && <span className={note}>→ {no(g[0])}</span>}
                </div>
              </React.Fragment>
            ))}
          </div>
        )}
      </div>
      {notes && (
        <ul className={`${panel} px-4 py-3 space-y-1 text-xs text-[var(--text-primary)]`} role="status" data-testid="graph-notes">
          {notes.length ? (
            notes.map((n) => <li key={n}>{n}</li>)
          ) : (
            <li>{tx('Rien à signaler : le graphe est complet.', 'Nothing to report: the graph is complete.')}</li>
          )}
        </ul>
      )}
      <div className="flex flex-wrap gap-1">
        <button type="button" onClick={onOpenBlocks} className={btn.ghost}>
          {tx('Changer l’ordre dans Medium', 'Change the order in Medium')}
        </button>
        <button type="button" onClick={() => setChecked(!checked)} aria-pressed={checked} className={btn.ghost} data-testid="graph-check">
          {tx('Vérifier', 'Check')}
        </button>
        {spec.flow.length > 0 && (
          <button type="button" onClick={() => download(`${spec.name || 'agent'}-blocs.json`, JSON.stringify(spec.flow, null, 2))} className={btn.ghost}>
            {tx('Exporter JSON', 'Export JSON')}
          </button>
        )}
      </div>
    </Group>
  );
};

/** What a block that decides does after a no. */
export const IfNo: React.FC<{ flow: AgentBlock[]; b: AgentBlock; onChange: (patch: Partial<AgentBlock>) => void }> = ({ flow, b, onChange }) => {
  const i = flow.indexOf(b);
  return (
    <span className="flex flex-wrap items-center gap-x-3 gap-y-2" data-testid="if-no">
      <select
        value={b.back || ''}
        aria-label={tx(`Si non, au bloc ${i + 1}`, `If no, at block ${i + 1}`)}
        onChange={(e) => onChange({ back: e.target.value, times: e.target.value ? b.times || 1 : 0 })}
        className={`${field} !w-60`}
      >
        <option value="">{tx('Si non : s’arrêter', 'If no: stop')}</option>
        {flow.slice(0, i).map((x, k) => (
          <option key={x.id} value={x.id}>
            {tx(`Si non : revenir au bloc ${k + 1}`, `If no: go back to block ${k + 1}`)}
          </option>
        ))}
      </select>
      {b.back && (
        <Num
          value={b.times || 1}
          onChange={(v) => onChange({ times: v || 1 })}
          min={1}
          max={5}
          unit={tx('fois au plus', 'times at most')}
          label={tx(`Retours du bloc ${i + 1}, au plus`, `Returns of block ${i + 1}, at most`)}
        />
      )}
    </span>
  );
};

export const Helpers: React.FC<SectionProps> = (p) => {
  const { spec, set, agents, models, onOpenBlocks } = p;
  const { o, change } = useOptions(p);
  const defaults = useAppStore((s) => s.modelDefaults);
  const [experts, setExperts] = useState<ResearchRole[] | null>(null);
  const [adding, setAdding] = useState(false);
  const [error, setError] = useState('');
  const decides = spec.flow.filter((b) => b.kind === 'decide');
  const block = (id: string, patch: Partial<AgentBlock>) => set({ flow: spec.flow.map((b) => (b.id === id ? { ...b, ...patch } : b)) });
  const add = async () => {
    setError('');
    try {
      if (!experts) {
        const c = await api.researchRoles();
        setExperts([...c.base, ...c.experts]);
      }
      setAdding(true);
    } catch (e: any) {
      setError(e.message || String(e));
    }
  };
  return (
    <>
      <Group
        id="helpers"
        icon={Users}
        value={spec.helpers.filter((h) => h.on).map((h) => h.name).join(', ') || tx('aucun', 'none')}
        title={tx('Sous-agents', 'Sub-agents')}
        help={tx(
          'Il leur confie une partie du travail. Facultatif : sans eux, il fait tout lui-même.',
          'It hands them part of the work. Optional: without them, it does everything itself.'
        )}
        action={
          <button type="button" onClick={add} disabled={spec.helpers.length >= 8} className={btn.secondary} data-testid="add-helper">
            <UserPlus className="w-4 h-4" aria-hidden="true" /> {tx('Ajouter', 'Add')}
          </button>
        }
      >
        {spec.helpers.length ? (
          <ul className="space-y-2" aria-label={tx('Sous-agents', 'Sub-agents')}>
            {spec.helpers.map((h) => (
              <Helper key={h.id} {...p} h={h} />
            ))}
          </ul>
        ) : (
          <p className={note}>{tx('Aucun.', 'None.')}</p>
        )}
        {error && (
          <p role="alert" className="text-xs text-[var(--danger)]">
            {error}
          </p>
        )}
        <Row
          id="delegations"
          label={tx('Travaux confiés, au plus', 'Work handed over, at most')}
          help={tx('Pour chaque travail. Au-delà, il finit lui-même.', 'For each piece of work. Beyond that, it finishes by itself.')}
        >
          <Num value={o.delegations || null} onChange={(v) => change({ delegations: v || 0 })} min={1} max={20} placeholder="3" testId="opt-delegations" />
        </Row>
      </Group>
      <Graph spec={spec} models={models} onOpenBlocks={onOpenBlocks} />
      <Group
        id="loops"
        icon={Repeat}
        value={decides.length ? tx(`${decides.length} condition(s)`, `${decides.length} condition(s)`) : tx('aucune', 'none')}
        title={tx('Conditions et boucles', 'Conditions and loops')}
        help={tx(
          'Un bloc « Décider » répond oui ou non. Non : le travail s’arrête proprement, ou revient en arrière un nombre de fois fixé.',
          'A “Decide” block answers yes or no. No: the work stops cleanly, or goes back a set number of times.'
        )}
      >
        {decides.length ? (
          <ul className="divide-y divide-[var(--border-subtle)]">
            {decides.map((b) => {
              const i = spec.flow.indexOf(b);
              return (
                <li key={b.id} className="flex flex-wrap items-center gap-x-3 gap-y-2 py-2.5" data-testid="loop">
                  <span className="flex-1 min-w-40 text-[13px] text-[var(--text-primary)]">
                    {i + 1}. {b.text || kindLabel('decide')}
                  </span>
                  <IfNo flow={spec.flow} b={b} onChange={(patch) => block(b.id, patch)} />
                </li>
              );
            })}
          </ul>
        ) : (
          <p className={note}>{tx('Aucun bloc « Décider » : ajoutez-en un dans Medium.', 'No “Decide” block: add one in Medium.')}</p>
        )}
      </Group>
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
    </>
  );
};

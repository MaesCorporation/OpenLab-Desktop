// Which model thinks, and how. A setting its model does not take is said here, before anything is sent.
import React, { useEffect, useState } from 'react';
import { Cpu, LifeBuoy, ListOrdered, Lock, SlidersHorizontal, StickyNote } from 'lucide-react';
import type { AgentBlock, AgentKnobs } from '../../../../types';
import { api } from '../../../../services/api';
import { tx } from '../../../../i18n';
import { modelLabel } from '../../../../lib/models';
import { useAppStore } from '../../../../store/appStore';
import { ModelPicker } from '../../../ModelPicker';
import { TemperatureChoice, temperatureText } from '../../../TemperatureChoice';
import { btn, field } from '../../../ui';
import { ModelFields, OnlineOnly, SpareFields } from '../../AgentFields';
import { kindLabel, Switch } from '../shared';
import { useOptions } from './Mission';
import type { SectionProps } from './types';
import { Group, note, Num, Row, Setting } from './ui';

export const chip =
  'px-2 py-0.5 rounded-[var(--radius-control)] border border-[var(--border-subtle)] bg-[var(--bg-surface)] text-xs text-[var(--text-secondary)] whitespace-nowrap';

const Steps: React.FC<SectionProps> = ({ spec, set, models, onOpenBlocks }) => {
  const defaults = useAppStore((s) => s.modelDefaults);
  const [own, setOwn] = useState(spec.flow.some((b) => b.model || b.temperature !== null));
  const change = (id: string, patch: Partial<AgentBlock>) => set({ flow: spec.flow.map((b) => (b.id === id ? { ...b, ...patch } : b)) });
  const main = spec.model || defaults[spec.locality];
  return (
    <Group
      id="steps"
      testId="adv-models"
      icon={ListOrdered}
      value={own ? tx('choisi étape par étape', 'chosen step by step') : tx('celui de l’agent partout', 'the agent’s everywhere')}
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
    >
      <ol className="divide-y divide-[var(--border-subtle)]" aria-label={tx('Étapes', 'Steps')}>
        {spec.flow.map((b, i) => {
          const id = b.model || spec.helpers.find((h) => h.id === b.helper)?.model || main;
          const m = models.find((x) => x.fullId === id);
          const thinks = b.kind !== 'ask';
          return (
            <li key={b.id} className="flex flex-wrap items-start gap-x-3 gap-y-2 py-3" data-testid="step-model">
              <span className="w-5 h-5 shrink-0 rounded-full bg-[var(--accent)] text-[var(--accent-fg)] text-[11px] flex items-center justify-center">
                {i + 1}
              </span>
              <span className="flex-1 min-w-32">
                <span className="block text-[13px] text-[var(--text-primary)]">
                  {kindLabel(b.kind)} {thinks && m && <span className={chip}>{m.isLocal ? 'Local' : 'API'}</span>}
                </span>
                <span className={`block truncate ${note}`}>{b.text}</span>
              </span>
              {!thinks ? (
                <span className={note}>{tx('sans modèle', 'no model')}</span>
              ) : own ? (
                <div className="basis-full pl-8 space-y-3">
                  <ModelPicker
                    bare
                    label={tx(`Modèle de l’étape ${i + 1}`, `Model of step ${i + 1}`)}
                    models={models}
                    value={b.model}
                    onChange={(model) => change(b.id, { model })}
                    where={spec.locality}
                    empty="default"
                  />
                  <TemperatureChoice
                    label={tx(`Style de l’étape ${i + 1}`, `Style of step ${i + 1}`)}
                    value={b.temperature}
                    onChange={(temperature) => change(b.id, { temperature })}
                    usual={tx('Celui de l’agent', 'The agent’s')}
                  />
                </div>
              ) : (
                <span className={`truncate max-w-48 ${note}`}>{m?.name || id.split(':').slice(1).join(':')}</span>
              )}
            </li>
          );
        })}
        {!spec.flow.length && <li className={note}>{tx('Aucun bloc : son modèle fait tout.', 'No block: its model does everything.')}</li>}
      </ol>
      <button type="button" onClick={onOpenBlocks} className={btn.ghost}>
        {spec.flow.length ? tx('Modifier les étapes dans Medium', 'Change the steps in Medium') : tx('Ajouter des étapes dans Medium', 'Add steps in Medium')}
      </button>
    </Group>
  );
};

export const Brain: React.FC<SectionProps> = (p) => {
  const { spec, set, agentId, models } = p;
  const { o, change } = useOptions(p);
  const [knobs, setKnobs] = useState<AgentKnobs | null>(null);
  const asked = JSON.stringify([spec.model, spec.fallback_model, spec.locality, spec.reasoning, o.auto, spec.flow.map((b) => b.model)]);
  useEffect(() => {
    let on = true;
    api
      .agentKnobs({
        id: agentId || undefined,
        model: spec.model,
        fallback_model: spec.fallback_model,
        locality: spec.locality,
        reasoning: spec.reasoning,
        flow: spec.flow,
        options: o,
        daily_cap_usd: spec.daily_cap_usd,
      })
      .then((r) => on && setKnobs(r))
      .catch(() => on && setKnobs(null));
    return () => {
      on = false;
    };
  }, [asked]);

  const defaults = useAppStore((s) => s.modelDefaults);
  const main = spec.model || defaults[spec.locality];
  const nameOf = (id: string) => {
    const m = models.find((x) => x.fullId === id);
    return m ? modelLabel(m) : id.split(':').slice(1).join(':');
  };
  /** Said for each of its models that does not take it, or whose server does not say. */
  const warning = (what: 'temperature' | 'seed') => {
    const list = Object.entries(knobs?.models || {});
    const no = list.filter(([, k]) => k[what] === false);
    if (no.length)
      return no.map(([id, k]) => `${nameOf(id)}${tx(' :', ':')} ${k.why[what] || tx('ne prend pas ce réglage.', 'does not take this setting.')}`).join(' ');
    const unsure = list.filter(([, k]) => k[what] === null);
    return unsure.length && (what === 'temperature' ? o.temperature !== null : o.seed !== null)
      ? tx(
          `Le serveur de ${unsure.map(([id]) => nameOf(id)).join(', ')} ne dit pas s’il prend ce réglage : il est envoyé, sans garantie.`,
          `The server of ${unsure.map(([id]) => nameOf(id)).join(', ')} does not say whether it takes this setting: it is sent, without guarantee.`
        )
      : '';
  };
  return (
    <>
      <Group
        id="model"
        icon={Cpu}
        title={tx('Modèle de l’agent', 'Model of the agent')}
        help={tx('Celui qui réfléchit et répond.', 'The one that thinks and answers.')}
        value={nameOf(main) || tx('à choisir', 'to choose')}
        warn={!main}
      >
        <div data-setting="reasoning">
          <div data-setting="local">
            <ModelFields draft={spec} set={set} models={models} />
            <OnlineOnly draft={spec} set={set} models={models} />
          </div>
        </div>
        <Row
          id="auto"
          label={tx('Choix automatique', 'Automatic choice')}
          help={
            spec.model && !o.auto
              ? tx(
                  'Laisse OpenLab choisir à chaque travail, à la place du modèle ci-dessus.',
                  'Lets OpenLab choose for each piece of work, instead of the model above.'
                )
              : tx(
                  'Parmi les modèles que vous avez. Un modèle payant n’est pris que si un budget est fixé.',
                  'Among the models you have. A paid model is only taken when a budget is set.'
                )
          }
        >
          <select
            value={o.auto}
            data-testid="opt-auto"
            onChange={(e) => {
              const auto = e.target.value as typeof o.auto;
              set({ options: { ...o, auto }, ...(auto ? { model: '' } : {}) });
            }}
            className={`${field} !w-56`}
          >
            <option value="">{tx('Non : le modèle choisi', 'No: the model chosen')}</option>
            <option value="cost">{tx('Le moins cher', 'The cheapest')}</option>
            <option value="speed">{tx('Le plus rapide', 'The fastest')}</option>
            <option value="quality">{tx('Le meilleur', 'The best')}</option>
          </select>
        </Row>
        {o.auto && (
          <p className={note} role="status" data-testid="auto-picked">
            {spec.model
              ? tx('Un modèle est choisi ci-dessus : il passe avant le choix automatique.', 'A model is chosen above: it comes before the automatic choice.')
              : knobs?.picked
                ? `${tx('En ce moment', 'Right now')}${tx(' :', ':')} ${nameOf(knobs.picked.model)}. ${knobs.picked.reason}`
                : tx('Aucun modèle ne convient pour l’instant : le modèle par défaut répond.', 'No model fits for now: the default model answers.')}
          </p>
        )}
      </Group>
      <Group
        id="spare"
        icon={LifeBuoy}
        title={tx('Modèle de secours', 'Spare model')}
        help={tx('Celui qui prend le relais en cas de panne.', 'The one that takes over when the first fails.')}
        value={nameOf(spec.fallback_model) || tx('aucun : il attend', 'none: it waits')}
      >
        <SpareFields draft={spec} set={set} models={models} />
      </Group>
      <Group
        id="fine"
        icon={SlidersHorizontal}
        title={tx('Réglages fins', 'Finer settings')}
        help={tx('Style, longueur et répétition des réponses.', 'Style, length and repetition of the answers.')}
        value={
          [
            o.temperature !== null && temperatureText(o.temperature),
            o.max_tokens > 0 && tx(`${o.max_tokens} jetons`, `${o.max_tokens} tokens`),
            o.seed !== null && tx(`graine ${o.seed}`, `seed ${o.seed}`),
          ]
            .filter(Boolean)
            .join(' · ') || tx('ceux du modèle', 'those of the model')
        }
      >
        <Setting id="temperature">
          <TemperatureChoice value={o.temperature} onChange={(temperature) => change({ temperature })} testId="opt-temperature" />
          {warning('temperature') && (
            <p role="status" data-testid="warn-temperature" className="mt-1.5 text-xs text-[var(--warning)]">
              {warning('temperature')}
            </p>
          )}
        </Setting>
        <Row
          id="max_tokens"
          label={tx('Longueur maximum d’une réponse', 'Longest answer')}
          help={tx('Mille jetons font environ 750 mots.', 'A thousand tokens are about 750 words.')}
        >
          <Num
            value={o.max_tokens || null}
            onChange={(v) => change({ max_tokens: v || 0 })}
            min={64}
            max={200000}
            step={100}
            unit={tx('jetons', 'tokens')}
            testId="opt-max-tokens"
            placeholder="—"
          />
        </Row>
        <Row
          id="seed"
          label={tx('Graine', 'Seed')}
          help={tx('Le même nombre redonne la même réponse, si le modèle le permet.', 'The same number gives the same answer again, when the model allows it.')}
          warn={warning('seed')}
        >
          <Num value={o.seed} onChange={(seed) => change({ seed })} min={0} max={2147483647} testId="opt-seed" placeholder="—" />
        </Row>
      </Group>
      <Steps {...p} />
      <Group
        id="model_note"
        icon={StickyNote}
        value={o.model_note.split('\n')[0] || tx('aucune', 'none')}
        title={tx('Note sur le modèle', 'Note on the model')}
        help={tx(
          'Pour vous seulement : jamais envoyée au modèle. Elle est gardée dans AGENT.md.',
          'For you only: never sent to the model. It is kept in AGENT.md.'
        )}
      >
        <textarea
          rows={2}
          maxLength={2000}
          value={o.model_note}
          data-testid="opt-model-note"
          aria-label={tx('Note sur le modèle', 'Note on the model')}
          onChange={(e) => change({ model_note: e.target.value })}
          className={field}
        />
        <Setting id="keys">
          <p className={`flex items-center gap-1.5 ${note}`}>
            <Lock className="w-3.5 h-3.5" aria-hidden="true" />{' '}
            {tx('Vos clés API restent dans le coffre chiffré, jamais dans un fichier.', 'Your API keys stay in the encrypted vault, never in a file.')}
          </p>
        </Setting>
      </Group>
    </>
  );
};

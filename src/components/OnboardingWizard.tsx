import React, { useCallback, useEffect, useState } from 'react';
import { Cpu, Cloud, RefreshCw, Check, ExternalLink } from 'lucide-react';
import { api } from '../services/api';
import { LocalModelsPanel } from './LocalModelsPanel';
import type { AppSettings, ModelFit, ProviderConfig, WorkspaceStatus } from '../types';

import { getLang, tx, useTx, type Lang } from '../i18n';
import { LanguageChoice } from './LanguageChoice';
import { ModelsHelp, ModelsText } from './ModelsExplained';
import { speedText, sizeText } from '../lib/hardware';
import { catalog } from './agents/catalog';
import { SwitchRow, useDialog } from './dialog';
import { MoneyField } from './MoneyField';
import { btn, field } from './ui';

/** What the second step asks. Nothing in it turns an agent, a channel or a check on. */
export interface FirstChoices {
  quiet: { enabled: boolean; from: string; to: string };
  monthlyCapUsd: number;
  /** The personal assistant, as the user wants it; null: not now. */
  assistant: { name: string; personality: string; level: 'discreet' | 'balanced' | 'eager'; morning: boolean } | null;
}

interface Detected {
  id: string;
  name: string;
  type: string;
  base_url: string;
  enabled: boolean;
  online: boolean;
  models: string[];
  details: { id: string; sizeBytes: number; tools: boolean | null; vision: boolean | null; fit: ModelFit | null }[];
}

interface Props {
  providers: ProviderConfig[];
  /** Called with the chosen model id ("provider:model"), or null when skipped. */
  onDone: (defaultModel: string | null, providers?: ProviderConfig[], choices?: FirstChoices) => void;
  settings: AppSettings;
  onLanguage: (lang: Lang) => void;
}

/**
 * First launch: finds the local AI servers that answer on this computer (Ollama,
 * LM Studio, llama.cpp…) and lets the user pick a model, or add a cloud key.
 * Nothing is enabled without a click; everything can be changed later in Settings.
 */
export const OnboardingWizard: React.FC<Props> = ({ providers, settings, onDone, onLanguage }) => {
  useTx(); // the screen follows the language as soon as it is chosen
  /** Before the choice of a model: the language, and what a model is. */
  const [explained, setExplained] = useState(false);
  /** The model is chosen: what is left is optional. */
  const [chosen, setChosen] = useState<{ model: string | null; list?: ProviderConfig[] } | null>(null);
  const dialog = useDialog(true, () => (chosen ? onDone(chosen.model, chosen.list) : onDone(null)));
  const [detected, setDetected] = useState<Detected[] | null>(null);
  const [choice, setChoice] = useState('');
  const [tab, setTab] = useState<'local' | 'cloud'>('local');
  const [cloudId, setCloudId] = useState('');
  const [key, setKey] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const cloud = providers.filter((p) => !detected?.some((d) => d.id === p.id) && !/127\.0\.0\.1|localhost/.test(p.base_url));

  const detect = useCallback(async () => {
    setDetected(null);
    try {
      const r = await api.detectLocalProviders();
      setDetected(r.local);
      const first = r.local.find((d) => d.online && d.models.length);
      setChoice((c) => c || (first ? `${first.id}:${first.models[0]}` : ''));
    } catch (e: any) {
      setDetected([]);
      setError(e?.message || String(e));
    }
  }, []);

  useEffect(() => {
    detect();
  }, [detect]);

  const takeLocal = async (id = choice) => {
    if (!id) return;
    setBusy(true);
    setError('');
    try {
      const [pid] = id.split(':');
      const d = detected?.find((x) => x.id === pid);
      let list: ProviderConfig[] | undefined;
      if (d && !d.enabled) list = (await api.saveProvider({ id: d.id, name: d.name, type: d.type, base_url: d.base_url, enabled: true })).providers;
      setChosen({ model: id, list });
    } catch (e: any) {
      setError(e?.message || String(e));
    } finally {
      setBusy(false);
    }
  };

  const useCloud = async () => {
    const p = providers.find((x) => x.id === cloudId);
    if (!p || !key.trim()) return;
    setBusy(true);
    setError('');
    try {
      const list = (await api.saveProvider({ ...p, api_key: key.trim(), enabled: true })).providers;
      setChosen({ model: null, list });
    } catch (e: any) {
      setError(e?.message || String(e));
    } finally {
      setBusy(false);
    }
  };

  if (chosen) return <FirstSettings settings={settings} onDone={(choices) => onDone(chosen.model, chosen.list, choices)} />;

  const online = (detected || []).filter((d) => d.online);
  /** The best model already here that runs well: nothing to download. */
  const ready = online
    .flatMap((d) => (d.details || []).map((m) => ({ ...m, provider: d.name, full: `${d.id}:${m.id}` })))
    .filter((m) => m.fit?.verdict === 'fits' && m.fit.speed !== 'slow' && m.tools !== false)
    .sort((a, b) => b.sizeBytes - a.sizeBytes)[0];

  if (!explained)
    return (
      <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4" ref={dialog} role="dialog" aria-modal="true" aria-labelledby="ob-title" data-testid="onboarding">
        <div className="w-full max-w-lg max-h-[92vh] overflow-y-auto rounded-[var(--radius-dialog)] bg-[var(--bg-elevated)] border border-[var(--border-subtle)] shadow-lg p-6 space-y-4" data-testid="onboarding-explained">
          <LanguageChoice onChange={onLanguage} />
          <h2 id="ob-title" className="text-lg font-semibold text-[var(--text-primary)]" lang={getLang()}>
            {tx('Bienvenue dans OpenLab', 'Welcome to OpenLab')}
          </h2>
          <ModelsText />
          <div className="flex justify-between items-center pt-1">
            <button type="button" onClick={() => setExplained(true)} className={btn.ghost} data-testid="onboarding-pass">
              {tx('Passer', 'Skip')}
            </button>
            <button type="button" onClick={() => setExplained(true)} className={btn.primary} data-testid="onboarding-next">
              {tx('Choisir mon modèle', 'Choose my model')}
            </button>
          </div>
        </div>
      </div>
    );

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4"
      ref={dialog}
      role="dialog"
      aria-modal="true"
      aria-labelledby="ob-title"
      data-testid="onboarding"
    >
      <div className="w-full max-w-lg rounded-[var(--radius-dialog)] bg-[var(--bg-elevated)] border border-[var(--border-subtle)] shadow-lg p-6 space-y-4">
        <div>
          <h2 id="ob-title" className="text-lg font-semibold text-[var(--text-primary)]">
            {tx('Choisissons un modèle', 'Let’s pick a model')}
          </h2>
          <p className="text-sm text-[var(--text-secondary)] mt-1">
            {tx(
              'OpenLab fonctionne avec un modèle sur votre ordinateur (rien ne sort de la machine) ou avec un service en ligne, avec votre propre clé.',
              'OpenLab works with a model on your computer (nothing leaves the machine) or with an online service, using your own key.'
            )}{' '}
            <ModelsHelp />
          </p>
        </div>

        <div role="tablist" className="flex gap-1 p-1 rounded-lg bg-[var(--bg-surface)]">
          {(
            [
              ['local', Cpu],
              ['cloud', Cloud],
            ] as const
          ).map(([id, Icon]) => (
            <button
              key={id}
              role="tab"
              aria-selected={tab === id}
              onClick={() => setTab(id)}
              className={`flex-1 flex items-center justify-center gap-1.5 py-1.5 rounded-md text-sm ${
                tab === id ? 'bg-[var(--bg-elevated)] text-[var(--text-primary)] shadow-sm' : 'text-[var(--text-secondary)]'
              }`}
            >
              <Icon size={14} /> {id === 'local' ? tx('Sur cet ordinateur', 'On this computer') : tx('En ligne', 'Online')}
            </button>
          ))}
        </div>

        {tab === 'local' && (
          <div className="space-y-3 max-h-[60vh] overflow-y-auto">
            {ready && (
              <div className="p-3 rounded-[var(--radius-control)] bg-[var(--bg-surface)] border border-[var(--border-strong)] flex flex-wrap items-center gap-2" data-testid="onboarding-ready">
                <Check size={14} className="text-[var(--success)] shrink-0" />
                <div className="min-w-0 flex-1 basis-56">
                  <div className="text-xs font-medium text-[var(--text-primary)]">{tx('Déjà sur votre ordinateur, et adapté', 'Already on your computer, and it fits')}</div>
                  <div className="text-sm font-medium text-[var(--text-primary)] break-all">{ready.id}</div>
                  <div className="text-xs text-[var(--text-secondary)]">
                    {[ready.provider, sizeText(ready.sizeBytes), speedText(ready.fit), tx('rien à télécharger', 'nothing to download')].filter(Boolean).join(' · ')}
                  </div>
                </div>
                <button type="button" disabled={busy} onClick={() => takeLocal(ready.full)} className={btn.primary}>
                  {tx('Utiliser', 'Use')}
                </button>
              </div>
            )}
            <LocalModelsPanel compact onUse={(id) => setChosen({ model: id })} />
            {detected === null ? (
              <p className="text-sm text-[var(--text-secondary)]" aria-busy="true">
                {tx('Recherche des serveurs locaux (Ollama, LM Studio, llama.cpp)…', 'Looking for local servers (Ollama, LM Studio, llama.cpp)…')}
              </p>
            ) : online.length === 0 ? (
              <div className="text-sm text-[var(--text-secondary)] space-y-2" data-testid="onboarding-none">
                <p className="text-xs">
                  {tx('Vous préférez un autre logiciel ? Installez', 'Prefer another app? Install')}{' '}
                  <a href="https://ollama.com" target="_blank" rel="noreferrer" className="underline text-[var(--text-primary)]">
                    Ollama <ExternalLink size={11} className="inline" />
                  </a>{' '}
                  {tx('ou', 'or')}{' '}
                  <a href="https://lmstudio.ai" target="_blank" rel="noreferrer" className="underline text-[var(--text-primary)]">
                    LM Studio <ExternalLink size={11} className="inline" />
                  </a>
                  {tx(', téléchargez un modèle, puis cliquez sur « Rechercher à nouveau ».', ', download a model, then click “Search again”.')}
                </p>
              </div>
            ) : (
              <ul className="space-y-2 max-h-64 overflow-y-auto" data-testid="onboarding-detected">
                {online.map((d) => (
                  <li key={d.id} className="rounded-[var(--radius-control)] border border-[var(--border-subtle)] p-3">
                    <div className="flex items-center gap-2 text-sm font-medium text-[var(--text-primary)]">
                      <Check size={14} className="text-[var(--success)]" /> {d.name}
                      <span className="text-xs font-normal text-[var(--text-muted)]">{d.base_url}</span>
                    </div>
                    {d.models.length === 0 ? (
                      <p className="text-xs text-[var(--text-secondary)] mt-1">
                        {tx('Le serveur répond mais n’a aucun modèle chargé.', 'The server answers but has no model loaded.')}
                      </p>
                    ) : (
                      <div className="mt-2 flex flex-wrap gap-1.5" role="radiogroup" aria-label={tx(`Modèles de ${d.name}`, `${d.name} models`)}>
                        {d.models.map((m) => {
                          const id = `${d.id}:${m}`;
                          return (
                            <button
                              key={m}
                              role="radio"
                              aria-checked={choice === id}
                              onClick={() => setChoice(id)}
                              className={`px-2 py-1 rounded-md text-xs border ${
                                choice === id
                                  ? 'border-[var(--accent)] bg-[var(--accent)] text-[var(--accent-fg)]'
                                  : 'border-[var(--border-subtle)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                              }`}
                            >
                              {m}
                            </button>
                          );
                        })}
                      </div>
                    )}
                  </li>
                ))}
              </ul>
            )}
            <button onClick={detect} className="flex items-center gap-1.5 text-xs text-[var(--text-secondary)] hover:text-[var(--text-primary)]">
              <RefreshCw size={12} /> {tx('Rechercher à nouveau', 'Search again')}
            </button>
          </div>
        )}

        {tab === 'cloud' && (
          <div className="space-y-3">
            <label className="block text-sm text-[var(--text-secondary)]">
              {tx('Service', 'Service')}
              <select
                value={cloudId}
                onChange={(e) => setCloudId(e.target.value)}
                className={`${field} mt-1`}
              >
                <option value="">{tx('Choisir…', 'Choose…')}</option>
                {cloud.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name}
                  </option>
                ))}
              </select>
            </label>
            <label className="block text-sm text-[var(--text-secondary)]">
              {tx('Clé d’API', 'API key')}
              <input
                type="password"
                autoComplete="off"
                value={key}
                onChange={(e) => setKey(e.target.value)}
                className={`${field} mt-1`}
              />
            </label>
            <p className="text-xs text-[var(--text-muted)]">
              {tx(
                'La clé reste sur cet ordinateur et n’est envoyée qu’à ce service. Les modèles apparaîtront ensuite dans le sélecteur.',
                'The key stays on this computer and is only sent to this service. Its models will then show up in the picker.'
              )}
            </p>
          </div>
        )}

        {error && (
          <p role="alert" className="text-xs text-[var(--danger)]">
            {error}
          </p>
        )}

        <div className="flex justify-between items-center pt-1">
          <button onClick={() => onDone(null)} className={btn.ghost} data-testid="onboarding-skip">
            {tx('Plus tard', 'Later')}
          </button>
          {tab === 'local' ? (
            <button
              disabled={!choice || busy}
              onClick={() => takeLocal()}
              className={btn.primary}
            >
              {tx('Utiliser ce modèle', 'Use this model')}
            </button>
          ) : (
            <button
              disabled={!cloudId || !key.trim() || busy}
              onClick={useCloud}
              className={btn.primary}
            >
              {tx('Enregistrer la clé', 'Save the key')}
            </button>
          )}
        </div>
      </div>
    </div>
  );
};

const FirstSettings: React.FC<{ settings: AppSettings; onDone: (c: FirstChoices) => void }> = ({ settings, onDone }) => {
  const [quiet, setQuiet] = useState(settings.proactivity?.notify.quiet || { enabled: false, from: '22:00', to: '08:00' });
  const [cap, setCap] = useState(settings.budget?.monthlyCapUsd || 0);
  const [files, setFiles] = useState<WorkspaceStatus | null>(null);
  useEffect(() => {
    api
      .workspace()
      .then(setFiles)
      .catch(() => {});
  }, []);
  const star = catalog()[0];
  const tones: Record<string, string> = {
    warm: star.personality,
    short: tx('Bref et factuel. Des réponses courtes, sans politesse inutile. Dit quand il n’est pas sûr.', 'Brief and factual. Short answers, no needless politeness. Says when it is not sure.'),
    formal: tx('Professionnel et soigné, au vouvoiement. Dit quand il n’est pas sûr.', 'Professional and careful. Says when it is not sure.'),
  };
  const [name, setName] = useState(star.name);
  const [tone, setTone] = useState('warm');
  const [level, setLevel] = useState<'discreet' | 'balanced' | 'eager'>('balanced');
  const [morning, setMorning] = useState(true);
  const [busy, setBusy] = useState(false);
  const done = (create: boolean) => {
    setBusy(true);
    onDone({ quiet, monthlyCapUsd: cap, assistant: create ? { name, personality: tones[tone], level, morning } : null });
  };
  const ref = useDialog(true, () => done(false));
  return (
    <div ref={ref} className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4" role="dialog" aria-modal="true" aria-labelledby="ob-title" data-testid="onboarding-settings">
      <div className="w-full max-w-lg max-h-[92vh] overflow-y-auto rounded-[var(--radius-dialog)] bg-[var(--bg-elevated)] border border-[var(--border-subtle)] shadow-lg p-6 space-y-4">
        <div>
          <h2 id="ob-title" data-autofocus tabIndex={-1} className="text-lg font-semibold text-[var(--text-primary)] outline-none">
            {tx('OpenNova, votre assistant personnel', 'OpenNova, your personal assistant')}
          </h2>
          <p className="text-sm text-[var(--text-secondary)] mt-1">{tx('Il vous aide pour tout, se souvient de ce qui compte et vous relance à temps. Il prépare, vous décidez. Tout se change ensuite.', 'It helps with anything, remembers what matters and reminds you in time. It prepares, you decide. Everything can be changed later.')}</p>
        </div>
        <div className="space-y-3">
          <label className="block text-sm text-[var(--text-primary)] space-y-1">
            {tx('Son nom', 'Its name')}
            <input value={name} maxLength={80} onChange={(e) => setName(e.target.value)} className={field} data-testid="assistant-name" />
          </label>
          <label className="block text-sm text-[var(--text-primary)] space-y-1">
            {tx('Son ton', 'Its tone')}
            <select value={tone} onChange={(e) => setTone(e.target.value)} className={field}>
              <option value="warm">{tx('Chaleureux et direct', 'Warm and direct')}</option>
              <option value="short">{tx('Bref et factuel', 'Brief and factual')}</option>
              <option value="formal">{tx('Professionnel', 'Professional')}</option>
            </select>
          </label>
          <label className="block text-sm text-[var(--text-primary)] space-y-1">
            {tx('Son initiative', 'Its initiative')}
            <select value={level} onChange={(e) => setLevel(e.target.value as typeof level)} className={field} data-testid="assistant-level">
              <option value="discreet">{tx('Prudent : deux messages par jour au plus', 'Careful: two messages a day at most')}</option>
              <option value="balanced">{tx('Équilibré : cinq messages par jour au plus', 'Balanced: five messages a day at most')}</option>
              <option value="eager">{tx('Hyper actif : douze messages par jour au plus', 'Hyperactive: twelve messages a day at most')}</option>
            </select>
          </label>
          <SwitchRow label={tx('Point du matin à 8 h', 'Morning brief at 8am')} help={tx('Échéances, avancées et trois priorités, en cinq lignes.', 'Deadlines, progress and three priorities, in five lines.')} checked={morning} onChange={setMorning} testId="assistant-morning" />
        </div>
        <div>
          <SwitchRow label={tx('Heures de silence', 'Quiet hours')} help={tx('Aucune notification pendant ces heures, sauf une urgence.', 'No notification during these hours, except for an emergency.')} checked={quiet.enabled} onChange={(enabled) => setQuiet({ ...quiet, enabled })} />
          {quiet.enabled && (
            <div className="flex items-center gap-2 py-3 text-[13px] text-[var(--text-secondary)]">
              {tx('De', 'From')}
              <input type="time" aria-label={tx('Début', 'Start')} value={quiet.from} onChange={(e) => setQuiet({ ...quiet, from: e.target.value })} className={`${field} !w-auto`} />
              {tx('à', 'to')}
              <input type="time" aria-label={tx('Fin', 'End')} value={quiet.to} onChange={(e) => setQuiet({ ...quiet, to: e.target.value })} className={`${field} !w-auto`} />
            </div>
          )}
          <label className="flex flex-wrap items-center justify-between gap-3 py-3 border-b border-[var(--border-subtle)] text-sm text-[var(--text-primary)]">
            <span className="flex-1 basis-56">
              {tx('Budget par mois', 'Budget per month')}
              <span className="block text-[13px] text-[var(--text-secondary)]">{tx('Pour les modèles payants. Vide : aucune limite.', 'For paid models. Empty: no limit.')}</span>
            </span>
            <MoneyField usd={cap} onChange={setCap} />
          </label>
        </div>
        <div className="text-[13px] text-[var(--text-secondary)] space-y-2">
          {files?.enabled && (
            <p>
              {tx('Votre profil, vos objectifs et vos souvenirs sont dans des fichiers que vous pouvez lire et modifier :', 'Your profile, goals and memories are in files you can read and edit:')}{' '}
              <code className="font-mono-code text-xs break-all text-[var(--text-primary)]">{files.path}</code>
            </p>
          )}
          <p>{tx('Pour parler à vos agents depuis Telegram : Paramètres › Messageries.', 'To talk to your agents from Telegram: Settings › Messaging.')}</p>
        </div>
        <div className="flex flex-wrap justify-end gap-2 pt-1">
          <button onClick={() => done(false)} disabled={busy} className={btn.secondary} data-testid="onboarding-finish">
            {tx('Sans assistant', 'Without an assistant')}
          </button>
          <button onClick={() => done(true)} disabled={busy || !name.trim()} className={btn.primary} data-testid="onboarding-agent">
            {tx('Créer mon assistant', 'Create my assistant')}
          </button>
        </div>
      </div>
    </div>
  );
};

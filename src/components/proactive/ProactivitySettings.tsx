import React, { useEffect, useState } from 'react';
import type { AIModel, AppSettings, ProactivitySettings as Settings, TelegramStatus } from '../../types';
import { api } from '../../services/api';
import { tx } from '../../i18n';

const card = 'p-4 rounded-2xl bg-[var(--bg-surface)] border border-[var(--border-subtle)] space-y-3';
const input = 'px-2.5 py-1.5 rounded-lg bg-[var(--bg-main)] border border-[var(--border-subtle)] text-xs text-[var(--text-primary)]';
const button = 'px-3 py-1.5 rounded-lg border border-[var(--border-subtle)] text-xs text-[var(--text-primary)] hover:bg-[var(--bg-surface-hover)] disabled:opacity-50';

export const Title: React.FC<{ children: React.ReactNode; help?: string }> = ({ children, help }) => (
  <div>
    <h3 className="text-sm font-medium text-[var(--text-primary)]">{children}</h3>
    {help && <p className="text-xs text-[var(--text-secondary)] mt-1">{help}</p>}
  </div>
);

export const Toggle: React.FC<{ checked: boolean; onChange: (on: boolean) => void; label: string; help?: string; testId?: string }> = ({ checked, onChange, label, help, testId }) => (
  <label className="flex items-start justify-between gap-4 cursor-pointer">
    <span>
      <span className="block text-xs text-[var(--text-primary)]">{label}</span>
      {help && <span className="block text-[11px] text-[var(--text-secondary)] mt-0.5">{help}</span>}
    </span>
    <input type="checkbox" checked={checked} data-testid={testId} onChange={(e) => onChange(e.target.checked)} className="mt-0.5 w-4 h-4 shrink-0 accent-[var(--accent)]" />
  </label>
);

export const Field: React.FC<{ label: string; children: React.ReactNode }> = ({ label, children }) => (
  <label className="flex items-center justify-between gap-4 text-xs text-[var(--text-primary)]">
    {label}
    {children}
  </label>
);

const NumberField: React.FC<{ label: string; value: number; min: number; max: number; onChange: (n: number) => void }> = ({ label, value, min, max, onChange }) => (
  <Field label={label}>
    <input
      type="number"
      min={min}
      max={max}
      value={value}
      onChange={(e) => onChange(Math.min(max, Math.max(min, Number(e.target.value) || min)))}
      className={`${input} w-20`}
    />
  </Field>
);

export const ModelSelect: React.FC<{ models: AIModel[]; value: string; onChange: (id: string) => void; empty: string }> = ({ models, value, onChange, empty }) => (
  <select value={value} onChange={(e) => onChange(e.target.value)} className={`${input} max-w-64`}>
    <option value="">{empty}</option>
    {value && !models.some((m) => m.fullId === value) && <option value={value}>{value}</option>}
    {[...models]
      .sort((a, b) => Number(b.isLocal) - Number(a.isLocal) || a.name.localeCompare(b.name))
      .map((m) => (
        <option key={m.fullId} value={m.fullId}>
          {m.name} · {m.providerName}
        </option>
      ))}
  </select>
);

/** Settings › Proactive agent: when it may work, interrupt, and what needs the user. */
export const ProactivitySettings: React.FC<{ settings: AppSettings; models: AIModel[]; onChange: (next: Settings) => Promise<void> }> = ({ settings, models, onChange }) => {
  const p = settings.proactivity;
  if (!p) return null;
  const set = (patch: Partial<Settings>) => onChange({ ...p, ...patch });
  const n = p.notify;
  const hb = p.heartbeat;
  const setHeartbeat = (patch: Partial<Settings['heartbeat']>) => set({ heartbeat: { ...hb, ...patch } });
  const setRouting = (patch: Partial<Settings['routing']>) => set({ routing: { ...p.routing, ...patch } });
  const setNotify = (patch: Partial<Settings['notify']>) => set({ notify: { ...n, ...patch } });

  return (
    <div className="space-y-4" data-testid="proactivity-settings">
      <div className={card}>
        <Toggle
          checked={p.paused}
          testId="pause-agent"
          onChange={(paused) => api.setPaused({ paused })}
          label={tx('Tout mettre en pause', 'Pause everything')}
          help={tx(
            'Rien ne démarre plus tout seul et ce qui tourne s’arrête. Verrouiller OpenLab ne l’arrête pas : les tâches continuent.',
            'Nothing starts by itself any more and what runs stops. Locking OpenLab does not stop it: tasks go on.'
          )}
        />
        <NumberField label={tx('Exécutions en même temps', 'Runs at the same time')} value={p.maxParallel} min={1} max={6} onChange={(maxParallel) => set({ maxParallel })} />
      </div>

      <div className={card} data-testid="heartbeat">
        <Toggle
          checked={hb.enabled}
          onChange={(enabled) => setHeartbeat({ enabled })}
          label={tx('Vérification périodique', 'Periodic check')}
          help={tx(
            'OpenLab regarde seul ce qui a changé : échéances, objectifs sans mouvement, échecs, événements. Il interroge un modèle seulement s’il y a du nouveau.',
            'OpenLab looks by itself at what changed: deadlines, goals standing still, failures, events. It asks a model only when something is new.'
          )}
        />
        {hb.enabled && (
          <>
            <NumberField label={tx('Toutes les (minutes)', 'Every (minutes)')} value={hb.intervalMinutes} min={5} max={1440} onChange={(intervalMinutes) => setHeartbeat({ intervalMinutes })} />
            <div className="flex items-center gap-2 text-xs text-[var(--text-secondary)]">
              {tx('De', 'From')}
              <input type="time" aria-label={tx('Début', 'Start')} value={hb.from} onChange={(e) => setHeartbeat({ from: e.target.value })} className={input} />
              {tx('à', 'to')}
              <input type="time" aria-label={tx('Fin', 'End')} value={hb.to} onChange={(e) => setHeartbeat({ to: e.target.value })} className={input} />
            </div>
            <Field label={tx('Modèle', 'Model')}>
              <ModelSelect models={models} value={hb.model} onChange={(model) => setHeartbeat({ model })} empty={tx('Modèle par défaut', 'Default model')} />
            </Field>
            <Field label={tx('Ce qu’il fait de ses idées', 'What it does with its ideas')}>
              <select value={hb.mode} onChange={(e) => setHeartbeat({ mode: e.target.value as 'observe' | 'act' })} className={input}>
                <option value="observe">{tx('Il les propose dans Activité', 'Suggests them in Activity')}</option>
                <option value="act">{tx('Il les lance, et demande avant d’agir', 'Starts them, and asks before acting')}</option>
              </select>
            </Field>
            <Field label={tx('Coût maximal par jour (USD)', 'Cost limit per day (USD)')}>
              <input type="number" min="0" step="0.05" value={hb.maxCostPerDayUsd} onChange={(e) => setHeartbeat({ maxCostPerDayUsd: Math.max(0, Number(e.target.value) || 0) })} className={`${input} w-20`} />
            </Field>
          </>
        )}
      </div>

      <div className={card}>
        <Title help={tx('Le reste va dans Activité, et dans un résumé une fois par jour.', 'The rest goes to Activity, and to a summary once a day.')}>{tx('Quand vous interrompre', 'When to interrupt you')}</Title>
        <Toggle checked={n.quiet.enabled} onChange={(enabled) => setNotify({ quiet: { ...n.quiet, enabled } })} label={tx('Heures de silence', 'Quiet hours')} />
        {n.quiet.enabled && (
          <>
            <div className="flex items-center gap-2 text-xs text-[var(--text-secondary)]">
              {tx('De', 'From')}
              <input type="time" aria-label={tx('Début', 'Start')} value={n.quiet.from} onChange={(e) => setNotify({ quiet: { ...n.quiet, from: e.target.value } })} className={input} />
              {tx('à', 'to')}
              <input type="time" aria-label={tx('Fin', 'End')} value={n.quiet.to} onChange={(e) => setNotify({ quiet: { ...n.quiet, to: e.target.value } })} className={input} />
            </div>
            <Toggle checked={n.urgentBypass} onChange={(urgentBypass) => setNotify({ urgentBypass })} label={tx('Laisser passer ce qui est urgent', 'Let urgent messages through')} />
          </>
        )}
        <NumberField label={tx('Notifications par heure, au plus', 'Notifications per hour, at most')} value={n.maxPerHour} min={1} max={60} onChange={(maxPerHour) => setNotify({ maxPerHour })} />
        <NumberField label={tx('Notifications par jour, au plus', 'Notifications per day, at most')} value={n.maxPerDay} min={1} max={500} onChange={(maxPerDay) => setNotify({ maxPerDay })} />
        <NumberField label={tx('Heure du résumé', 'Hour of the summary')} value={n.digestHour} min={1} max={23} onChange={(digestHour) => setNotify({ digestHour })} />
      </div>

      <div className={card} data-testid="routing">
        <Title help={tx('Le modèle choisi dans une tâche passe toujours avant.', 'The model chosen in a task always comes first.')}>{tx('Modèles et budget', 'Models and budget')}</Title>
        <Field label={tx('Choix du modèle', 'Choice of the model')}>
          <select value={p.routing.mode} onChange={(e) => setRouting({ mode: e.target.value as Settings['routing']['mode'] })} className={input}>
            <option value="manual">{tx('Celui du projet, sinon celui par défaut', 'The project’s, else the default one')}</option>
            <option value="local">{tx('Toujours local', 'Always local')}</option>
            <option value="cloud">{tx('Toujours en ligne', 'Always online')}</option>
            <option value="hybrid">{tx('Les deux : local pour trier et pour les projets', 'Both: local for sorting and for projects')}</option>
          </select>
        </Field>
        {p.routing.mode !== 'manual' && (
          <>
            {p.routing.mode !== 'cloud' && (
              <Field label={tx('Modèle local', 'Local model')}>
                <ModelSelect models={models.filter((m) => m.isLocal)} value={p.routing.localModel} onChange={(localModel) => setRouting({ localModel })} empty={tx('Le modèle par défaut, s’il est local', 'The default one, if it is local')} />
              </Field>
            )}
            {p.routing.mode !== 'local' && (
              <Field label={tx('Modèle en ligne', 'Online model')}>
                <ModelSelect models={models.filter((m) => !m.isLocal)} value={p.routing.cloudModel} onChange={(cloudModel) => setRouting({ cloudModel })} empty={tx('Le modèle par défaut, s’il est en ligne', 'The default one, if it is online')} />
              </Field>
            )}
          </>
        )}
        <Toggle
          checked={p.routing.fallback}
          onChange={(fallback) => setRouting({ fallback })}
          label={tx('Utiliser un autre modèle si le premier ne répond pas', 'Use another model when the first does not answer')}
          help={tx('Ce qui doit rester sur l’ordinateur n’est jamais envoyé en ligne pour autant.', 'What must stay on the computer is never sent online because of this.')}
        />
        <Field label={tx('Dépense maximale de l’agent par jour (USD, 0 : aucune limite)', 'Most the agent may spend per day (USD, 0: no limit)')}>
          <input type="number" min="0" step="0.1" value={p.dailyCapUsd} onChange={(e) => set({ dailyCapUsd: Math.max(0, Number(e.target.value) || 0) })} className={`${input} w-20`} />
        </Field>
        <Toggle
          checked={p.delegation.enabled}
          onChange={(enabled) => set({ delegation: { ...p.delegation, enabled } })}
          label={tx('Laisser une tâche confier des lectures à des assistants', 'Let a task hand reading to helpers')}
          help={tx(
            `${p.delegation.maxPerRun} au plus par tâche. Ils ne peuvent que lire.`,
            `${p.delegation.maxPerRun} at most per task. They can only read.`
          )}
        />
        <NumberField label={tx('Garder l’historique de l’agent (jours)', 'Keep the history of the agent (days)')} value={p.retentionDays} min={7} max={3650} onChange={(retentionDays) => set({ retentionDays })} />
      </div>

      <div className={card}>
        <Title>{tx('Votre accord', 'Your consent')}</Title>
        <NumberField label={tx('Attendre votre réponse pendant (heures)', 'Wait for your answer for (hours)')} value={p.approvalHours} min={1} max={168} onChange={(approvalHours) => set({ approvalHours })} />
        <Field label={tx('Un appareil appairé peut autoriser', 'A paired device can allow')}>
          <select value={p.deviceApprovals} onChange={(e) => set({ deviceApprovals: e.target.value as Settings['deviceApprovals'] })} className={input}>
            <option value="all">{tx('Toutes les actions, une fois', 'Any action, once')}</option>
            <option value="read">{tx('Les lectures seulement', 'Reading only')}</option>
            <option value="none">{tx('Rien', 'Nothing')}</option>
          </select>
        </Field>
        <HostList hosts={p.egressHosts} onChange={(egressHosts) => set({ egressHosts })} />
      </div>

      <TelegramPanel />
    </div>
  );
};

const HostList: React.FC<{ hosts: string[]; onChange: (h: string[]) => void }> = ({ hosts, onChange }) => {
  const [text, setText] = useState(hosts.join('\n'));
  return (
    <label className="block text-xs text-[var(--text-primary)] space-y-1">
      {tx('Sites lisibles sans demander', 'Sites that can be read without asking')}
      <span className="block text-[11px] text-[var(--text-secondary)]">
        {tx(
          'Une tâche qui connaît vos documents vous demande avant de lire un site : une adresse peut emporter des données. Un site par ligne.',
          'A task that knows your documents asks before it reads a site: an address can carry data away. One site per line.'
        )}
      </span>
      <textarea
        rows={2}
        value={text}
        onChange={(e) => setText(e.target.value)}
        onBlur={() => onChange(text.split(/[\s,]+/).map((h) => h.trim().toLowerCase().replace(/^https?:\/\//, '').replace(/\/.*$/, '')).filter(Boolean))}
        placeholder="example.com"
        className={`${input} w-full font-mono-code`}
      />
    </label>
  );
};

const TelegramPanel: React.FC = () => {
  const [s, setS] = useState<TelegramStatus | null>(null);
  const [token, setToken] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    const load = () => {
      api
        .telegram()
        .then(setS)
        .catch(() => setS(null));
    };
    load();
    window.addEventListener('openlab:telegram', load);
    return () => window.removeEventListener('openlab:telegram', load);
  }, []);

  // Only the computer can set it up.
  if (!s) return null;
  const act = async (action: '' | 'token' | 'link' | 'forget', body: object = {}) => {
    setBusy(true);
    setError('');
    try {
      setS(await api.changeTelegram(action, body));
      setToken('');
    } catch (e: any) {
      setError(e.message || String(e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className={card} data-testid="telegram">
      <Title
        help={tx(
          'Recevez les messages de l’agent sur votre téléphone et répondez à ses demandes. Telegram peut lire ce qui passe par lui.',
          'Get the agent’s messages on your phone and answer its requests. Telegram can read what goes through it.'
        )}
      >
        Telegram
      </Title>
      {!s.hasToken ? (
        <form
          onSubmit={(e) => {
            e.preventDefault();
            act('token', { token });
          }}
          className="space-y-2"
        >
          <p className="text-xs text-[var(--text-secondary)]">
            {tx('Dans Telegram, écrivez /newbot à @BotFather, puis collez ici le jeton qu’il vous donne.', 'In Telegram, send /newbot to @BotFather, then paste here the token it gives you.')}
          </p>
          <div className="flex gap-2">
            <input
              type="password"
              autoComplete="off"
              value={token}
              onChange={(e) => setToken(e.target.value)}
              aria-label={tx('Jeton du bot Telegram', 'Telegram bot token')}
              placeholder={tx('Jeton du bot', 'Bot token')}
              className={`${input} flex-1 min-w-0 font-mono-code`}
            />
            <button type="submit" disabled={busy || !token} className={button}>
              {tx('Relier', 'Link')}
            </button>
          </div>
        </form>
      ) : (
        <>
          <p className="text-xs text-[var(--text-secondary)]">
            @{s.botName} · {s.linked ? tx(`relié à ${s.chatName}`, `linked to ${s.chatName}`) : tx('pas encore relié', 'not linked yet')}
          </p>
          {s.link ? (
            <p className="text-xs text-[var(--text-primary)]">
              {tx('Ouvrez ce lien dans Telegram dans les dix minutes, puis touchez Démarrer :', 'Open this link in Telegram within ten minutes, then tap Start:')}{' '}
              <a href={s.link.url} target="_blank" rel="noreferrer" className="text-[var(--accent)] underline break-all">
                {s.link.url}
              </a>
            </p>
          ) : (
            <button onClick={() => act('link')} disabled={busy} className={button}>
              {s.linked ? tx('Relier un autre téléphone', 'Link another phone') : tx('Nouveau lien', 'New link')}
            </button>
          )}
          <Toggle checked={s.enabled} onChange={(enabled) => act('', { enabled })} label={tx('Envoyer sur Telegram', 'Send to Telegram')} />
          <Toggle checked={s.approve} onChange={(approve) => act('', { approve })} label={tx('Pouvoir autoriser une action depuis Telegram', 'Allow actions from Telegram')} />
          <Toggle
            checked={s.details}
            onChange={(details) => act('', { details })}
            label={tx('Joindre un extrait du résultat', 'Add an extract of the result')}
            help={tx('Sinon, seul le titre est envoyé.', 'Otherwise only the title is sent.')}
          />
          {s.ignored > 0 && (
            <p className="text-[11px] text-[var(--text-muted)]">
              {tx(`${s.ignored} message(s) d’inconnus ignoré(s) depuis le démarrage.`, `${s.ignored} message(s) from strangers ignored since startup.`)}
            </p>
          )}
          <button onClick={() => act('forget')} disabled={busy} className="text-xs text-[var(--danger)] hover:underline">
            {tx('Supprimer le bot d’OpenLab', 'Remove the bot from OpenLab')}
          </button>
        </>
      )}
      {(error || s.error) && (
        <p role="alert" className="text-xs text-[var(--danger)]">
          {error || s.error}
        </p>
      )}
    </div>
  );
};

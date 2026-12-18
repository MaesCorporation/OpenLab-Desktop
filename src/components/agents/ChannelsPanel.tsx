// Messaging applications: linked from the computer, with one owner, the groups they allow, and a journal.
import React, { useEffect, useState } from 'react';
import type { Agent, ChannelsData, ChannelStatus } from '../../types';
import { api } from '../../services/api';
import { tx, txMap } from '../../i18n';
import { btn, field } from '../ui';
import { fmtDate } from '../proactive/RunCard';
import { Check, Label } from './AgentFields';

interface Setup {
  /** Where to create the bot, and what to copy from there. */
  steps: string[];
  fields: { id: string; label: string; secret?: boolean; placeholder?: string; optional?: boolean }[];
  /** What the user should know before turning it on. */
  note: string;
}

const setups = (): Record<string, Setup> => ({
  telegram: {
    steps: [tx('Dans Telegram, écrivez /newbot à @BotFather et choisissez un nom.', 'In Telegram, send /newbot to @BotFather and choose a name.'), tx('Collez ici le jeton qu’il vous donne.', 'Paste here the token it gives you.')],
    fields: [{ id: 'token', label: tx('Jeton du bot', 'Bot token'), secret: true, placeholder: '123456789:AA…' }],
    note: tx('OpenLab interroge Telegram : aucun port n’est ouvert sur cet ordinateur. Telegram peut lire les messages qui passent par lui.', 'OpenLab asks Telegram for news: no port is opened on this computer. Telegram can read the messages that go through it.'),
  },
  discord: {
    steps: [
      tx('Sur discord.com/developers/applications, créez une application, puis ouvrez Bot.', 'On discord.com/developers/applications, create an application, then open Bot.'),
      tx('Invitez-la sur un serveur à vous avec Installation : portée « bot », droits « Envoyer des messages » et « Joindre des fichiers ».', 'Invite it to a server of yours with Installation: “bot” scope, “Send Messages” and “Attach Files” permissions.'),
      tx('Copiez le jeton du bot ici. Aucune « intention privilégiée » n’est nécessaire.', 'Copy the bot token here. No “privileged intent” is needed.'),
    ],
    fields: [{ id: 'token', label: tx('Jeton du bot', 'Bot token'), secret: true }],
    note: tx('OpenLab se connecte à Discord : aucun port n’est ouvert. Les commandes commencent par « ! », par exemple !agents. Discord peut lire les messages qui passent par lui.', 'OpenLab connects to Discord: no port is opened. Commands start with “!”, for example !agents. Discord can read the messages that go through it.'),
  },
  slack: {
    steps: [
      tx('Sur api.slack.com/apps, créez une application, puis activez Socket Mode et créez un jeton d’application avec connections:write.', 'On api.slack.com/apps, create an app, then turn on Socket Mode and create an app-level token with connections:write.'),
      tx('Droits du bot : chat:write, im:history, app_mentions:read, files:read, files:write, users:read.', 'Bot scopes: chat:write, im:history, app_mentions:read, files:read, files:write, users:read.'),
      tx('Événements du bot : message.im et app_mention. Activez l’onglet Messages dans App Home, puis installez l’application.', 'Bot events: message.im and app_mention. Turn on the Messages tab in App Home, then install the app.'),
    ],
    fields: [
      { id: 'botToken', label: tx('Jeton du bot', 'Bot token'), secret: true, placeholder: 'xoxb-…' },
      { id: 'appToken', label: tx('Jeton d’application', 'App-level token'), secret: true, placeholder: 'xapp-…' },
    ],
    note: tx('OpenLab se connecte à Slack : aucun port n’est ouvert. Les commandes commencent par « ! ». Slack et les administrateurs de votre espace peuvent lire les messages.', 'OpenLab connects to Slack: no port is opened. Commands start with “!”. Slack and the administrators of your workspace can read the messages.'),
  },
  whatsapp: {
    steps: [
      tx('Il faut un compte WhatsApp Business et un numéro dédié, différent du vôtre, créés sur developers.facebook.com.', 'You need a WhatsApp Business account and a dedicated number, different from yours, created on developers.facebook.com.'),
      tx('Copiez ici le jeton d’accès permanent, la clé secrète de l’application et l’identifiant du numéro.', 'Copy here the permanent access token, the app secret and the phone number ID.'),
      tx('Meta doit pouvoir joindre OpenLab : il faut un relais ou un tunnel HTTPS vers cet ordinateur. L’adresse à donner s’affiche ensuite.', 'Meta must be able to reach OpenLab: a relay or an HTTPS tunnel to this computer is needed. The address to give shows up next.'),
    ],
    fields: [
      { id: 'token', label: tx('Jeton d’accès', 'Access token'), secret: true, placeholder: 'EAA…' },
      { id: 'appSecret', label: tx('Clé secrète de l’application', 'App secret'), secret: true },
      { id: 'phoneId', label: tx('Identifiant du numéro', 'Phone number ID') },
      { id: 'template', label: tx('Modèle de message approuvé, pour écrire après 24 h (facultatif)', 'Approved template, to write after 24 h (optional)'), optional: true },
    ],
    note: tx(
      'Attention : depuis janvier 2026, les conditions de WhatsApp Business n’autorisent les assistants d’IA généralistes que dans certains pays, et Meta facture les messages au-delà de 1 000 par mois. Vérifiez que votre usage est permis. Telegram est plus simple et gratuit.',
      'Beware: since January 2026, the WhatsApp Business terms only allow general-purpose AI assistants in some countries, and Meta charges for messages beyond 1,000 a month. Check that your use is allowed. Telegram is simpler and free.'
    ),
  },
  signal: {
    steps: [
      tx('Signal n’a pas de bots : il faut un numéro dédié à l’agent et le service libre signal-cli-rest-api lancé sur cet ordinateur (par exemple avec Docker).', 'Signal has no bots: you need a number for the agent and the free signal-cli-rest-api service running on this computer (for example with Docker).'),
      tx('Enregistrez le numéro dans ce service (mode normal ou natif), puis donnez ici son adresse locale et le numéro.', 'Register the number in that service (normal or native mode), then give here its local address and the number.'),
    ],
    fields: [
      { id: 'url', label: tx('Adresse du service', 'Service address'), placeholder: 'http://localhost:8080' },
      { id: 'number', label: tx('Numéro de l’agent', 'Number of the agent'), placeholder: '+33612345678' },
    ],
    note: tx('Seule une adresse de cet ordinateur est acceptée. Les choix (autoriser, refuser) se font en répondant par un numéro.', 'Only an address of this computer is accepted. Choices (allow, refuse) are made by answering with a number.'),
  },
  matrix: {
    steps: [
      tx('Créez un compte Matrix pour l’agent (sur matrix.org ou votre serveur), puis copiez son jeton d’accès (Element › Paramètres › Aide et à propos).', 'Create a Matrix account for the agent (on matrix.org or your server), then copy its access token (Element › Settings › Help & About).'),
      tx('Donnez ici l’adresse du serveur et ce jeton. Invitez ensuite l’agent dans un salon privé avec vous.', 'Give here the server address and that token. Then invite the agent to a private room with you.'),
    ],
    fields: [
      { id: 'homeserver', label: tx('Serveur Matrix', 'Matrix server'), placeholder: 'https://matrix.org' },
      { id: 'token', label: tx('Jeton d’accès', 'Access token'), secret: true },
    ],
    note: tx('Aucun port ouvert. Les salons chiffrés de bout en bout ne sont pas lisibles par OpenLab : utilisez un salon non chiffré avec l’agent.', 'No port opened. End-to-end encrypted rooms are not readable by OpenLab: use an unencrypted room with the agent.'),
  },
  teams: {
    steps: [
      tx('Dans le portail Azure, créez un « Azure Bot » pour l’agent et un secret client ; activez le canal Microsoft Teams.', 'In the Azure portal, create an “Azure Bot” for the agent and a client secret; turn on the Microsoft Teams channel.'),
      tx('Collez ici l’ID d’application, le secret, et l’ID de locataire pour un bot à locataire unique.', 'Paste here the app ID, the secret, and the tenant ID for a single-tenant bot.'),
      tx('Microsoft doit pouvoir joindre OpenLab : donnez comme point de terminaison l’adresse HTTPS de votre relais suivie du chemin affiché ensuite.', 'Microsoft must reach OpenLab: give as messaging endpoint the HTTPS address of your relay followed by the path shown next.'),
    ],
    fields: [
      { id: 'appId', label: tx('ID d’application', 'App ID'), placeholder: '00000000-0000-0000-0000-000000000000' },
      { id: 'secret', label: tx('Secret client', 'Client secret'), secret: true },
      { id: 'tenant', label: tx('ID de locataire (facultatif)', 'Tenant ID (optional)'), optional: true },
    ],
    note: tx('Chaque message doit être signé par Microsoft pour ce bot, sinon il est refusé. Les choix se font en répondant par un numéro.', 'Each message must be signed by Microsoft for this bot, otherwise it is refused. Choices are made by answering with a number.'),
  },
  googlechat: {
    steps: [
      tx('Dans Google Cloud, activez l’API Google Chat, créez un compte de service et sa clé JSON, puis configurez l’application Chat avec une URL de point de terminaison HTTP.', 'In Google Cloud, turn on the Google Chat API, create a service account and its JSON key, then set up the Chat app with an HTTP endpoint URL.'),
      tx('Collez ici la clé JSON entière et le numéro du projet. L’URL à donner est l’adresse HTTPS de votre relais suivie du chemin affiché ensuite.', 'Paste here the whole JSON key and the project number. The URL to give is the HTTPS address of your relay followed by the path shown next.'),
    ],
    fields: [
      { id: 'key', label: tx('Clé JSON du compte de service', 'Service account JSON key'), secret: true },
      { id: 'project', label: tx('Numéro du projet', 'Project number') },
    ],
    note: tx('Chaque événement doit être signé par Google pour ce projet, sinon il est refusé. La clé va au coffre chiffré.', 'Each event must be signed by Google for this project, otherwise it is refused. The key goes to the encrypted vault.'),
  },
  email: {
    steps: [
      tx('Créez une boîte e-mail pour l’agent et, si votre fournisseur le propose, un mot de passe d’application.', 'Create a mailbox for the agent and, if your provider offers it, an app password.'),
      tx('Donnez ici l’adresse, le mot de passe et les serveurs IMAP et SMTP (ports chiffrés). Envoyez ensuite le code depuis votre propre adresse, en objet.', 'Give here the address, the password and the IMAP and SMTP servers (encrypted ports). Then send the code from your own address, as the subject.'),
    ],
    fields: [
      { id: 'address', label: tx('Adresse de l’agent', 'Address of the agent'), placeholder: 'agent@exemple.fr' },
      { id: 'password', label: tx('Mot de passe', 'Password'), secret: true },
      { id: 'imapHost', label: tx('Serveur IMAP (port 993)', 'IMAP server (port 993)'), placeholder: 'imap.exemple.fr' },
      { id: 'smtpHost', label: tx('Serveur SMTP', 'SMTP server'), placeholder: 'smtp.exemple.fr' },
      { id: 'smtpPort', label: tx('Port SMTP (465 ou 587)', 'SMTP port (465 or 587)'), placeholder: '465', optional: true },
    ],
    note: tx('Seuls vos e-mails sont lus, et seulement si le serveur de réception confirme qu’ils viennent bien de vous (DKIM, SPF ou DMARC) : une adresse se falsifie facilement. Les autres restent non lus. Vérifié chaque minute.', 'Only your e-mails are read, and only when the receiving server confirms they really come from you (DKIM, SPF or DMARC): an address is easy to forge. Others stay unread. Checked every minute.'),
  },
});

const EVENT = txMap({
  linked: ['appareil relié', 'device linked'],
  message: ['message reçu', 'message received'],
  command: ['commande', 'command'],
  approval: ['bouton', 'button'],
  answer: ['réponse envoyée', 'answer sent'],
  failed: ['envoi refusé', 'sending refused'],
  group_refused: ['groupe pas encore autorisé', 'group not allowed yet'],
});

export const ChannelsPanel: React.FC<{ agents: Agent[] }> = ({ agents }) => {
  const [data, setData] = useState<ChannelsData | null>(null);
  const [error, setError] = useState('');
  useEffect(() => {
    const load = () => {
      api
        .channels()
        .then(setData)
        .catch((e) => setError(e.message));
    };
    load();
    window.addEventListener('openlab:channels', load);
    return () => window.removeEventListener('openlab:channels', load);
  }, []);
  const act = async (p: Promise<ChannelsData>) => {
    setError('');
    try {
      setData(await p);
      return true;
    } catch (e: any) {
      setError(e.message || String(e));
      return false;
    }
  };
  if (!data) return error ? <p className="text-sm text-[var(--danger)]">{error}</p> : null;
  const groups = data.sessions.filter((s) => s.kind === 'group');
  const label = (id: string) => data.channels.find((c) => c.id === id)?.label || id;

  return (
    <div className="space-y-7" data-testid="channels">
      <section className="space-y-1 text-[13px] text-[var(--text-secondary)]" data-testid="channels-howto">
        <h2 className="text-sm font-medium text-[var(--text-primary)]">{tx('Parler à vos agents depuis votre téléphone', 'Talk to your agents from your phone')}</h2>
        <p>{tx('Un bot = un jeton, que vous créez dans l’application de messagerie et collez ici. Le mieux : un bot par agent (plus bas), qui a son nom et ne répond que comme cet agent. Le bot principal de chaque canal, lui, sert tous vos agents : en privé, /agents montre la liste et /use suivi du nom change d’agent.', 'One bot = one token, which you create in the messaging app and paste here. Best: one bot per agent (below), with its own name, answering only as that agent. The main bot of each channel serves all your agents: in private, /agents shows the list and /use followed by the name switches.')}</p>
        <p>{tx('Le jeton va au coffre chiffré, jamais au modèle ni aux journaux. Un seul ordinateur peut répondre à un bot à la fois : si OpenLab tourne sur deux ordinateurs, configurez le bot sur un seul.', 'The token goes to the encrypted vault, never to the model or the logs. Only one computer can answer a bot at a time: if OpenLab runs on two computers, set the bot up on only one.')}</p>
      </section>
      {error && (
        <p role="alert" className="text-sm text-[var(--danger)]">
          {error}
        </p>
      )}
      {data.channels
        .filter((c) => !c.agentId)
        .map((c) => (
          <Channel key={c.id} channel={c} act={act} />
        ))}
      <AgentBots agents={agents} bots={data.channels.filter((c) => c.agentId)} act={act} />

      <section className="space-y-1">
        <h2 className="text-sm font-medium text-[var(--text-primary)]">{tx('Groupes', 'Groups')}</h2>
        <p className="text-[13px] text-[var(--text-secondary)]">
          {tx('Un agent ne répond dans un groupe que si vous l’avez autorisé ici et si on le mentionne. Il n’y a accès ni à votre mémoire, ni à vos fichiers, ni à vos projets.', 'An agent only answers in a group you allowed here, when it is mentioned. There it has no access to your memory, files or projects.')}
        </p>
        {groups.length === 0 && <p className="text-[13px] text-[var(--text-secondary)]">{tx('Pour en ajouter un : invitez le bot dans le groupe, puis mentionnez-le. Le groupe apparaîtra ici.', 'To add one: invite the bot to the group, then mention it. The group will show up here.')}</p>}
        <ul>
          {groups.map((s) => (
            <li key={s.id} data-testid="channel-group" className="py-2.5 flex flex-wrap items-center gap-3 border-b border-[var(--border-subtle)] last:border-0 text-[13px]">
              <span className="min-w-0 flex-1 basis-40 text-[var(--text-primary)]">
                {s.title || tx('Groupe sans nom', 'Unnamed group')} <span className="text-[var(--text-secondary)]">· {label(s.channel)}</span>
              </span>
              {s.allowed && (
                <>
                  <select value={s.agent_id} onChange={(e) => act(api.changeSession({ id: s.id, agent_id: e.target.value }))} aria-label={tx('Agent qui répond', 'Agent that answers')} className={`${field} !w-auto !py-1`}>
                    <option value="">{tx('Agent principal', 'Main agent')}</option>
                    {agents.map((a) => (
                      <option key={a.id} value={a.id}>
                        {a.name}
                      </option>
                    ))}
                  </select>
                  <select value={s.members} onChange={(e) => act(api.changeSession({ id: s.id, members: e.target.value as 'owner' | 'all' }))} aria-label={tx('Qui peut lui parler', 'Who can talk to it')} className={`${field} !w-auto !py-1`}>
                    <option value="owner">{tx('Moi seulement', 'Only me')}</option>
                    <option value="all">{tx('Tout le groupe', 'The whole group')}</option>
                  </select>
                </>
              )}
              <button onClick={() => act(api.changeSession({ id: s.id, allowed: !s.allowed }))} className={s.allowed ? btn.danger : btn.primary}>
                {s.allowed ? tx('Retirer', 'Remove') : tx('Autoriser', 'Allow')}
              </button>
            </li>
          ))}
        </ul>
      </section>

      <section className="space-y-1">
        <h2 className="text-sm font-medium text-[var(--text-primary)]">{tx('Journal', 'Journal')}</h2>
        <p className="text-[13px] text-[var(--text-secondary)]">
          {tx('Ce qui s’est passé, sans le contenu des messages.', 'What happened, without the content of the messages.')}
          {data.waiting > 0 && ` ${tx(`${data.waiting} message(s) partiront quand le canal répondra.`, `${data.waiting} message(s) will go when the channel answers.`)}`}
        </p>
        <ul className="max-h-60 overflow-y-auto text-xs text-[var(--text-secondary)]">
          {data.log.map((l, i) => (
            <li key={i} className="py-1">
              {fmtDate(l.at)} · {label(l.channel)} · <span className="text-[var(--text-primary)]">{EVENT[l.event] || l.event}</span>
              {l.detail && ` · ${l.detail}`}
            </li>
          ))}
        </ul>
      </section>
    </div>
  );
};

/** One bot per agent: created here, then set up like any channel; it answers as that agent only. */
const AgentBots: React.FC<{ agents: Agent[]; bots: ChannelStatus[]; act: (p: Promise<ChannelsData>) => Promise<boolean> }> = ({ agents, bots, act }) => {
  const [agentId, setAgentId] = useState('');
  const [kind, setKind] = useState('telegram');
  const names: Record<string, string> = { telegram: 'Telegram', discord: 'Discord', slack: 'Slack', whatsapp: 'WhatsApp', signal: 'Signal', matrix: 'Matrix', teams: 'Microsoft Teams', googlechat: 'Google Chat', email: 'E-mail' };
  return (
    <section className="space-y-3" data-testid="agent-bots">
      <div className="space-y-1">
        <h2 className="text-sm font-medium text-[var(--text-primary)]">{tx('Un bot pour un agent', 'A bot for one agent')}</h2>
        <p className="text-[13px] text-[var(--text-secondary)]">{tx('Chaque agent peut avoir son propre bot : il a son nom, sa conversation, et ne répond que comme cet agent. Créez un bot dans l’application de messagerie, puis collez son jeton ci-dessous.', 'Each agent can have its own bot: it has its name, its conversation, and answers only as that agent. Create a bot in the messaging app, then paste its token below.')}</p>
      </div>
      <div className="flex flex-wrap items-center gap-2">
        <select value={agentId} onChange={(e) => setAgentId(e.target.value)} aria-label="Agent" className={`${field} !w-auto`}>
          <option value="">{tx('Choisir un agent', 'Choose an agent')}</option>
          {agents.map((a) => (
            <option key={a.id} value={a.id}>
              {a.name}
            </option>
          ))}
        </select>
        <select value={kind} onChange={(e) => setKind(e.target.value)} aria-label={tx('Canal', 'Channel')} className={`${field} !w-auto`}>
          {Object.entries(names).map(([id, n]) => (
            <option key={id} value={id}>
              {n}
            </option>
          ))}
        </select>
        <button type="button" disabled={!agentId || bots.some((b) => b.id === `${kind}@${agentId}`)} onClick={() => act(api.addChannelBot(kind, agentId))} className={btn.primary} data-testid="agent-bot-add">
          {tx('Créer son bot', 'Create its bot')}
        </button>
      </div>
      {bots.map((c) => (
        <Channel key={c.id} channel={c} act={act} />
      ))}
    </section>
  );
};

const Channel: React.FC<{ channel: ChannelStatus; act: (p: Promise<ChannelsData>) => Promise<boolean> }> = ({ channel: c, act }) => {
  const setup = setups()[c.kind || c.id];
  const [open, setOpen] = useState(false);
  const [values, setValues] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);
  const run = async (p: Promise<ChannelsData>) => {
    setBusy(true);
    const ok = await act(p);
    setBusy(false);
    return ok;
  };
  const state = !c.configured ? tx('pas configuré', 'not set up') : !c.enabled ? tx('arrêté', 'off') : c.error ? c.error : c.linked ? tx(`relié à ${c.ownerName || tx('vous', 'you')}`, `linked to ${c.ownerName || 'you'}`) : tx('en attente de votre premier message', 'waiting for your first message');
  return (
    <section data-testid={`channel-${c.id}`} className="pb-5 border-b border-[var(--border-subtle)] space-y-3">
      <div className="flex flex-wrap items-center gap-3">
        <div className="min-w-0 flex-1">
          <h2 className="text-sm font-medium text-[var(--text-primary)]">
            {c.label}
            {c.agentId && <span className="font-normal"> · {tx(`bot de ${c.agentName || 'l’agent'}`, `bot of ${c.agentName || 'the agent'}`)}</span>}{' '}
            {c.botName && <span className="font-normal text-[var(--text-secondary)]">@{c.botName}</span>}
          </h2>
          <p className={`text-xs ${c.error && c.enabled ? 'text-[var(--danger)]' : 'text-[var(--text-secondary)]'}`}>{state}</p>
        </div>
        {!c.configured && (
          <button onClick={() => setOpen(!open)} aria-expanded={open} className={btn.secondary}>
            {tx('Configurer', 'Set up')}
          </button>
        )}
        {c.configured && (
          <button onClick={() => run(api.changeChannel(c.id, 'code'))} disabled={busy} className={btn.secondary}>
            {c.linked ? tx('Relier un autre compte', 'Link another account') : tx('Nouveau code', 'New code')}
          </button>
        )}
      </div>

      {open && !c.configured && (
        <form
          className="space-y-3"
          onSubmit={async (e) => {
            e.preventDefault();
            if (await run(api.changeChannel(c.id, 'setup', values))) {
              setValues({});
              setOpen(false);
            }
          }}
        >
          <ol className="list-decimal pl-5 text-[13px] text-[var(--text-secondary)] space-y-1">
            {setup?.steps.map((s) => (
              <li key={s}>{s}</li>
            ))}
          </ol>
          {setup?.fields.map((f) => (
            <Label key={f.id} label={f.label}>
              <input type={f.secret ? 'password' : 'text'} autoComplete="off" value={values[f.id] || ''} onChange={(e) => setValues({ ...values, [f.id]: e.target.value })} placeholder={f.placeholder} className={`${field} font-mono-code`} />
            </Label>
          ))}
          <p className="text-xs text-[var(--text-secondary)]">{setup?.note}</p>
          <button type="submit" disabled={busy || setup?.fields.some((f) => !f.optional && !values[f.id]?.trim())} className={btn.primary}>
            {tx('Enregistrer', 'Save')}
          </button>
        </form>
      )}

      {c.code && (
        <div className="p-3 rounded-[var(--radius-panel)] bg-[var(--bg-surface)] text-[13px] text-[var(--text-primary)] space-y-1" data-testid="channel-code">
          <p>
            {tx('Envoyez ce code au bot, en message privé, dans les dix minutes :', 'Send this code to the bot, in a private message, within ten minutes:')} <strong className="font-mono-code tracking-wider select-all">{c.code.value}</strong>
          </p>
          {c.link && (
            <p>
              {tx('Ou ouvrez ce lien sur le téléphone :', 'Or open this link on the phone:')}{' '}
              <a href={c.link.url} target="_blank" rel="noreferrer" className="underline break-all">
                {c.link.url}
              </a>
            </p>
          )}
        </div>
      )}
      {c.webhook && (
        <p className="text-xs text-[var(--text-secondary)]">
          {tx('Chemin à ajouter après l’adresse HTTPS de votre relais :', 'Path to add after the HTTPS address of your relay:')} <code className="select-all">{c.webhook.path}</code>
          {c.webhook.verifyToken && (
            <>
              {' '}
              · {tx('jeton de vérification', 'verify token')} <code className="select-all">{c.webhook.verifyToken}</code>
            </>
          )}
        </p>
      )}

      {c.configured && (
        <div className="space-y-2">
          <Check checked={c.enabled} onChange={(enabled) => run(api.changeChannel(c.id, '', { enabled }))} label={tx(`Utiliser ${c.label}`, `Use ${c.label}`)} />
          <Check checked={c.approve} onChange={(approve) => run(api.changeChannel(c.id, '', { approve }))} label={tx('Pouvoir autoriser une action depuis là', 'Allow actions from there')} help={tx('En privé seulement, une action à la fois. Une autorisation durable se donne sur l’ordinateur.', 'In private only, one action at a time. A lasting permission is given on the computer.')} />
          <Check checked={c.details} onChange={(details) => run(api.changeChannel(c.id, '', { details }))} label={tx('Joindre un extrait des résultats', 'Add an extract of the results')} help={tx('Sinon, seul le titre est envoyé.', 'Otherwise only the title is sent.')} />
          {c.ignored > 0 && <p className="text-xs text-[var(--text-secondary)]">{tx(`${c.ignored} message(s) d’inconnus ignoré(s) depuis le démarrage.`, `${c.ignored} message(s) from strangers ignored since startup.`)}</p>}
          <button onClick={() => window.confirm(tx(`Supprimer ${c.label} d’OpenLab ? La clé et les groupes autorisés sont effacés.`, `Remove ${c.label} from OpenLab? Its key and allowed groups are erased.`)) && run(api.changeChannel(c.id, 'forget'))} className={btn.danger}>
            {tx('Supprimer', 'Remove')}
          </button>
        </div>
      )}
      {c.agentId && (
        <button onClick={() => window.confirm(tx(`Retirer le bot ${c.label} de ${c.agentName} ? Sa clé, son lien et ses discussions sur ce canal sont effacés.`, `Remove the ${c.label} bot of ${c.agentName}? Its key, link and chats on this channel are erased.`)) && run(api.changeChannel(c.id, 'remove'))} className={btn.secondary} data-testid="channel-bot-remove">
          {tx('Retirer ce bot', 'Remove this bot')}
        </button>
      )}
    </section>
  );
};

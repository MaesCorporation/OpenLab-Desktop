// One door for every messaging application: who is speaking, to which agent, and what they may ask.
// A channel only carries messages. Agents, memory and consent do not know which one is used.
//
// In private, the owner talks to their agents, in the same conversation as on the computer.
// In a group, the agent has a conversation of its own, without memory, files or projects.
import { oggToWav } from '../voice/ogg.mjs';
import crypto from 'node:crypto';
import { cleanAttachments } from '../ai/attachments.mjs';
import { extractArtifactsFromMarkdown } from '../artifact/extract.mjs';
import { extractDocumentText } from '../rag/extract.mjs';
import { previewSchedule } from '../scheduler/cron.mjs';
import { proactivity, redactText } from '../proactive/policy.mjs';
import { getServerLang, tr } from '../i18n.mjs';
import { approvalCard, httpError, pressCard } from './base.mjs';

const HOUR = 3600_000;
/** Waits between the tries of one answer: a channel can be away for a day. */
const RETRY_MS = [2_000, 15_000, 60_000, 5 * 60_000, 30 * 60_000, HOUR, 3 * HOUR, 6 * HOUR, 12 * HOUR];
const GROUP_PER_HOUR = 20;
const MAX_FILE = 20 * 1024 * 1024;
const LOG_KEPT = 300;
const iso = (ms = Date.now()) => new Date(ms).toISOString();
const when = (d) => (d ? new Date(d).toLocaleString(getServerLang() === 'en' ? 'en-US' : 'fr-FR', { dateStyle: 'short', timeStyle: 'short' }) : '—');

/** Markdown of a model, as plain text that reads well on a phone. */
export const phoneText = (md) =>
  String(md)
    .replace(/^#{1,6}\s+(.*)$/gm, '$1')
    .replace(/\*\*([^*\n]+)\*\*/g, '$1')
    .replace(/^(\s*)[*-]\s+/gm, '$1• ')
    .replace(/\[([^\]\n]+)\]\((https?:[^)\s]+)\)/g, '$1 ($2)')
    .replace(/\n{3,}/g, '\n\n')
    .trim();

/** Cut between paragraphs, else between lines, else anywhere. */
export function splitText(text, max) {
  const out = [];
  let rest = text;
  while (rest.length > max) {
    const part = rest.slice(0, max);
    const at = Math.max(part.lastIndexOf('\n\n'), part.lastIndexOf('\n') - max / 4, 0) || Math.max(part.lastIndexOf('\n'), part.lastIndexOf(' '), 0) || max;
    const cut = at > max / 3 ? Math.floor(at) : max;
    out.push(rest.slice(0, cut).trimEnd());
    rest = rest.slice(cut).trimStart();
  }
  if (rest) out.push(rest);
  return out;
}

export class ChannelGateway {
  /**
   * @param {object} deps
   * @param {import('../agents/registry.mjs').AgentRegistry} deps.agents
   * @param {(id:string, status:string) => object} deps.setAgentStatus
   * @param {(p:{paused:boolean}) => void} deps.setPaused
   * @param {() => Promise<{fullId:string, name:string, isLocal:boolean}[]>} deps.models
   * @param {() => string[]} deps.secrets
   */
  constructor({ db, agents, queue, approvals, memory, scheduler, workspace = null, setAgentStatus, setPaused, models = async () => [], secrets = () => [], onChange = () => {}, retryMs = RETRY_MS }) {
    Object.assign(this, { store: db, sql: db.db, agents, queue, approvals, memory, scheduler, workspace, setAgentStatus, setPaused, models, secrets, onChange, retryMs });
    this.adapters = new Map();
    this.flushing = null;
    this.stopped = false;
  }

  add(adapter) {
    adapter.gateway = this;
    this.adapters.set(adapter.id, adapter);
  }

  /** Set by the assembly: makes the bot of one agent on a kind of channel. */
  makeBot = null;
  static KINDS = ['telegram', 'discord', 'slack', 'whatsapp', 'signal', 'matrix', 'teams', 'googlechat', 'email'];
  /** The bots of single agents, kept in the settings (their keys are in the encrypted store). */
  botList() {
    return (this.store.getSetting('channelBots', []) || []).filter((b) => ChannelGateway.KINDS.includes(b.kind) && this.agents.raw(b.agentId));
  }
  /** Brings back the bots of single agents at start. */
  restoreBots() {
    for (const b of this.botList()) if (!this.adapters.has(`${b.kind}@${b.agentId}`)) this.add(this.makeBot(b.kind, b.agentId));
  }
  /** A bot for one agent: it answers as that agent only, in its own conversations. Set up like any channel. */
  addBot(kind, agentId) {
    if (!ChannelGateway.KINDS.includes(kind)) throw httpError(400, tr('Canal inconnu.', 'Unknown channel.'));
    const agent = this.agents.need(agentId);
    const id = `${kind}@${agent.id}`;
    if (!this.adapters.has(id)) {
      const bot = this.makeBot(kind, agent.id);
      this.add(bot);
      this.store.setSetting('channelBots', [...this.botList().filter((b) => `${b.kind}@${b.agentId}` !== id), { kind, agentId: agent.id }]);
      if (!this.stopped) bot.start();
    }
    this.onChange();
    return id;
  }
  /** Removes the bot of an agent: its keys, its link and its conversations on that channel are forgotten. */
  removeBot(id) {
    const bot = this.adapters.get(id);
    if (!bot?.agentId) throw httpError(404, tr('Canal inconnu.', 'Unknown channel.'));
    bot.forget();
    bot.stop();
    this.adapters.delete(id);
    this.store.setSetting('channelBots', this.botList().filter((b) => `${b.kind}@${b.agentId}` !== id));
    this.onChange();
  }
  start() {
    this.stopped = false;
    for (const a of this.adapters.values()) a.start();
    this.flush();
  }
  /** The message being sent is finished first, else it would go out again at the next start. */
  async stop() {
    this.stopped = true;
    for (const a of this.adapters.values()) a.stop();
    clearTimeout(this.timer);
    await Promise.race([this.flushing, new Promise((r) => setTimeout(r, 2000).unref?.())]);
  }

  // --- Journal: what happened, never what was said ---

  log(channel, direction, event, detail = '') {
    this.sql.prepare('INSERT INTO channel_log (channel, at, direction, event, detail) VALUES (?, ?, ?, ?, ?)').run(channel, iso(), direction, event, redactText(detail, this.secrets()).slice(0, 200));
    this.sql.prepare('DELETE FROM channel_log WHERE channel = ? AND id <= (SELECT id FROM channel_log WHERE channel = ? ORDER BY id DESC LIMIT 1 OFFSET ?)').run(channel, channel, LOG_KEPT);
  }

  // --- Sessions ---

  _session(m) {
    return this.sql.prepare('SELECT * FROM channel_sessions WHERE channel = ? AND chat_id = ? AND thread_id = ?').get(m.channel, String(m.chatId), String(m.threadId || ''));
  }
  _open(m, fields = {}) {
    const before = this._session(m);
    if (before) return before;
    this.sql
      .prepare('INSERT INTO channel_sessions (id, channel, chat_id, thread_id, kind, title, agent_id, allowed, members, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)')
      .run(crypto.randomUUID(), m.channel, String(m.chatId), String(m.threadId || ''), m.kind, String(m.title || '').slice(0, 120), fields.agent_id || '', fields.allowed ? 1 : 0, 'owner', iso(), iso());
    this.onChange();
    return this._session(m);
  }
  /** Linked by its user: an agent can write to them at once, without waiting for a first message. */
  linked(adapter, name) {
    this.log(adapter.id, 'in', 'linked', name);
    this._open({ channel: adapter.id, chatId: adapter.ownerTarget().chatId, kind: 'private', title: name }, { allowed: true });
  }
  _setSession(id, fields) {
    const row = { ...fields, updated_at: iso() };
    const cols = Object.keys(row);
    this.sql.prepare(`UPDATE channel_sessions SET ${cols.map((c) => `${c} = ?`).join(', ')} WHERE id = ?`).run(...Object.values(row), id);
    this.onChange();
  }

  /** The agent that answers here: the one chosen, else the main one, else the first. */
  agentOf(session) {
    const list = this.agents.list();
    // The bot of one agent speaks as that agent, whatever was chosen before.
    const bound = this.adapters.get(session?.channel)?.agentId;
    if (bound) return list.find((a) => a.id === bound) || null;
    return list.find((a) => a.id === session?.agent_id) || list.find((a) => a.template === 'main') || list[0] || null;
  }

  // --- Receiving ------------------------------------------------------------------------------

  /**
   * @param {object} m
   * @param {string} m.channel
   * @param {'private'|'group'} m.kind
   * @param {string} m.chatId
   * @param {string} [m.threadId]
   * @param {string} [m.title]     name of the group
   * @param {string} m.userId
   * @param {string} [m.userName]
   * @param {string} m.text        without the mention of the bot
   * @param {boolean} [m.mentioned] someone speaks to the bot
   * @param {{name:string, mime:string, size:number, read:() => Promise<Buffer>}[]} [m.files]
   */
  async receive(m) {
    const adapter = this.adapters.get(m.channel);
    const owner = adapter.isOwner(m.userId);
    const target = { channel: m.channel, chatId: String(m.chatId), threadId: String(m.threadId || '') };
    let session;
    if (m.kind === 'private') {
      if (!owner) return adapter.ignore();
      session = this._open(m, { allowed: true });
    } else {
      session = this._session(m) || this.sql.prepare("SELECT * FROM channel_sessions WHERE channel = ? AND chat_id = ? AND allowed = 1 ORDER BY created_at LIMIT 1").get(m.channel, String(m.chatId));
      if (!session?.allowed) {
        // Only the owner makes a group appear in the list to allow.
        if (!owner || !m.mentioned) return adapter.ignore();
        this._open(m);
        this.log(m.channel, 'in', 'group_refused', m.title);
        return this.say(target, tr('Ce groupe n’est pas encore autorisé. Autorisez-le sur l’ordinateur, dans Agents › Canaux.', 'This group is not allowed yet. Allow it on the computer, in Agents › Channels.'));
      }
      if (!m.mentioned) return;
      if (!owner && session.members !== 'all') return adapter.ignore();
      // Each thread of an allowed group is its own discussion.
      session = this._open(m, { allowed: true, agent_id: session.agent_id });
    }
    const command = /^[/!]([a-z]+)(?:@\w+)?(?:\s+([\s\S]*))?$/i.exec(String(m.text || '').trim());
    if (command) {
      this.log(m.channel, 'in', 'command', command[1].toLowerCase());
      if (m.kind === 'group') return this.say(target, tr('Les commandes s’utilisent en privé.', 'Commands are used in private.'));
      let out;
      try {
        out = await this.command(session, command[1].toLowerCase(), (command[2] || '').trim(), adapter);
      } catch (err) {
        out = { text: err.message };
      }
      for (const msg of [].concat(out)) this.say(target, msg.text, { buttons: msg.buttons });
      return;
    }
    return this.talk(m, session, target, adapter);
  }

  async talk(m, session, target, adapter) {
    const group = m.kind === 'group';
    const agent = this.agentOf(session);
    if (!agent) return this.say(target, tr('Vous n’avez pas encore d’agent. Créez-en un sur l’ordinateur, dans Agents.', 'You have no agent yet. Create one on the computer, in Agents.'));
    if (proactivity(this.store).paused) return this.say(target, tr('OpenLab est en pause. Relancez-le depuis l’ordinateur, puis écrivez-moi de nouveau.', 'OpenLab is paused. Start it again from the computer, then write to me again.'));
    if (group) {
      const n = this.sql.prepare("SELECT COUNT(*) AS n FROM agent_runs WHERE kind = 'channel_message' AND conversation_id = ? AND conversation_id != '' AND created_at > ?").get(session.conversation_id, iso(Date.now() - HOUR)).n;
      if (n >= GROUP_PER_HOUR) return this.say(target, tr('Trop de messages dans ce groupe pour cette heure.', 'Too many messages in this group for this hour.'));
    }
    const refused = [];
    const isVoice = (f) => /^audio\/(ogg|opus)/.test(f.mime);
    const files = group ? [] : m.files || [];
    const heard = await this._voice(files.filter(isVoice), refused);
    const attachments = await this._files(files.filter((f) => !isVoice(f)), refused);
    if (refused.length) this.say(target, refused.join('\n'));
    // What was understood is shown first: a wrong word is easier to correct there than in an answer.
    if (heard) this.say(target, tr(`J’ai entendu : « ${heard} »`, `I heard: “${heard}”`));
    const text = [String(m.text || '').trim(), heard].filter(Boolean).join('\n').slice(0, 20_000);
    if (!text && !attachments.length) return;

    const conversationId = group ? this._groupConversation(session, agent) : this.agents.conversation(agent.id);
    const content = group ? `${String(m.userName || tr('Participant', 'Member')).replace(/[\r\n:]+/g, ' ').slice(0, 60)} : ${text}` : text;
    const message = this.store.addMessage({ conversation_id: conversationId, role: 'user', content, attachments, meta: { channel: m.channel, ...(heard ? { voice: true } : {}) } });
    if (!group) this.agents.onSaid(conversationId, message);
    this.log(m.channel, 'in', 'message', agent.name);
    this.queue.enqueue({
      kind: 'channel_message',
      title: `${adapter.label} · ${agent.name}`,
      trigger: 'channel',
      agentId: agent.id,
      conversationId,
      priority: 2,
      input: { prompt: text || attachments.map((a) => a.name).join(', '), audience: m.kind, reply: target },
    });
    Promise.resolve(adapter.typing(target)).catch(() => {});
  }

  _groupConversation(session, agent) {
    const current = session.conversation_id && this.sql.prepare('SELECT agent_id FROM conversations WHERE id = ?').get(session.conversation_id);
    if (current?.agent_id === agent.id) return session.conversation_id;
    const conv = this.store.createConversation({ title: session.title || this.adapters.get(session.channel).label, agent_id: agent.id, hidden: true, icon_type: 'agent' });
    this._setSession(session.id, { conversation_id: conv.id });
    session.conversation_id = conv.id;
    return conv.id;
  }

  /** Set by the assembly: speech to text on this computer. */
  transcribe = { ready: () => false, run: async () => '' };

  /** Voice messages, as text. The sound is not stored, and goes nowhere else. */
  async _voice(files, refused) {
    const said = [];
    for (const f of files.slice(0, 3)) {
      try {
        if (!this.transcribe.ready()) throw new Error(tr('pour écouter vos messages vocaux, installez la dictée sur l’ordinateur (Paramètres › Modèles locaux)', 'to listen to your voice messages, install dictation on the computer (Settings › Local models)'));
        if (f.size > MAX_FILE) throw new Error(tr('trop lourd (20 Mo au maximum)', 'too large (20 MB at most)'));
        const { wav } = await oggToWav(await f.read());
        const text = (await this.transcribe.run(wav)).trim();
        if (!text) throw new Error(tr('je n’ai rien entendu', 'I heard nothing'));
        said.push(text);
      } catch (err) {
        refused.push(`${tr('Message vocal', 'Voice message')} : ${err.message}`);
      }
    }
    return said.join('\n');
  }

  /** Files sent to an agent, in the form a conversation keeps. */
  async _files(files, refused) {
    const out = [];
    for (const f of files.slice(0, 10)) {
      const name = String(f.name || 'fichier').replace(/[\r\n/\\]+/g, ' ').slice(0, 120);
      try {
        if (f.size > MAX_FILE) throw new Error(tr('trop lourd (20 Mo au maximum)', 'too large (20 MB at most)'));
        if (/^(audio|video)\//.test(f.mime)) throw new Error(tr('le son et la vidéo se joignent depuis l’ordinateur', 'sound and video are joined from the computer'));
        const data = await f.read();
        const item = { id: crypto.randomUUID(), name, type: f.mime, size: data.length };
        if (/^image\/(png|jpeg|webp|gif)$/.test(f.mime)) item.dataUrl = `data:${f.mime};base64,${data.toString('base64')}`;
        else item.textContent = (await extractDocumentText({ filename: name, mimeType: f.mime, dataBase64: data.toString('base64') })).text;
        out.push(...cleanAttachments([item]));
      } catch (err) {
        refused.push(`${name} : ${err.message}`);
      }
    }
    return out;
  }

  /** A button pressed by the owner. @returns {Promise<string>} short answer */
  async press({ channel, chatId, data }) {
    const use = /^use:([a-z0-9-]{1,64})$/.exec(data || '');
    if (use) {
      const agent = this.agents.list().find((a) => a.id === use[1]);
      if (!agent) return tr('Cet agent n’existe plus.', 'This agent no longer exists.');
      this._setSession(this._open({ channel, chatId, kind: 'private' }, { allowed: true }).id, { agent_id: agent.id });
      return tr(`Vous parlez à ${agent.name}.`, `You are talking to ${agent.name}.`);
    }
    const said = /^fb:(useful|useless|less):([\w-]{36})$/.exec(data || '');
    if (said) return this.onFeedback(said[2], said[1]);
    const go = /^go:([0-2]):([\w-]{36})$/.exec(data || '');
    if (go) return this.onProposal(go[2], Number(go[1]));
    const answer = pressCard({ sql: this.sql, approvals: this.approvals, channel, chatId, data });
    this.log(channel, 'in', 'approval', answer);
    return answer;
  }
  /** Set by the assembly: the user judges a message. */
  onFeedback = () => '';
  /** Set by the assembly: the user starts what an agent proposed. */
  onProposal = () => '';
  /** Buttons under a message of an agent. */
  buttonsFor(n) {
    if (!n.agent_id || !['insight', 'result', 'reminder'].includes(n.kind)) return [];
    const todo = n.payload?.started ? [] : (n.payload?.actions || []).slice(0, 2);
    return [
      ...todo.map((a, i) => ({ text: a.title.slice(0, 60), data: `go:${i}:${n.id}` })),
      { text: tr('Utile', 'Useful'), data: `fb:useful:${n.id}` },
      { text: tr('Pas utile', 'Not useful'), data: `fb:useless:${n.id}` },
      { text: tr('Moins souvent', 'Less often'), data: `fb:less:${n.id}` },
    ];
  }

  // --- Commands, in private only -----------------------------------------------------------------

  async command(session, name, arg, adapter) {
    const p = adapter.prefix;
    const agent = this.agentOf(session);
    const none = { text: tr('Vous n’avez pas encore d’agent. Créez-en un sur l’ordinateur, dans Agents.', 'You have no agent yet. Create one on the computer, in Agents.') };
    const mine = (x) => (x.agent_id || '') === (agent?.id || '');
    const pick = (list, label) => {
      const n = Number(arg);
      if (Number.isInteger(n) && n > 0) return list[n - 1];
      const want = arg.toLowerCase();
      return want ? list.find((x) => label(x).toLowerCase() === want) || list.find((x) => label(x).toLowerCase().includes(want)) : null;
    };
    const state = { active: tr('actif', 'active'), paused: tr('en pause', 'paused') };

    switch (name) {
      case 'start':
      case 'help':
      case 'aide':
        return {
          text: [
            agent ? tr(`Vous parlez à ${agent.name}. Écrivez-lui directement.`, `You are talking to ${agent.name}. Just write.`) : none.text,
            '',
            `${p}agents : ${tr('voir vos agents et en changer', 'see your agents and change')}`,
            `${p}use ${tr('nom', 'name')} : ${tr('parler à un autre agent', 'talk to another agent')}`,
            `${p}status : ${tr('ce qui est en cours', 'what is going on')}`,
            `${p}pause, ${p}resume : ${tr('arrêter ou relancer cet agent', 'stop this agent or start it again')}`,
            `${p}pause ${tr('tout', 'all')} : ${tr('tout arrêter', 'stop everything')}`,
            `${p}goals, ${p}memory, ${p}tasks : ${tr('ses objectifs, sa mémoire, ses tâches', 'its goals, memory and tasks')}`,
            `${p}approvals : ${tr('les accords demandés', 'requests for consent')}`,
            `${p}model : ${tr('son modèle', 'its model')}`,
          ].join('\n'),
        };
      case 'agents':
      case 'use':
        if (adapter.agentId) return { text: tr(`Ce bot est celui de ${agent?.name || 'cet agent'}. Pour parler à un autre agent, écrivez à son propre bot, ou au bot principal.`, `This bot belongs to ${agent?.name || 'this agent'}. To talk to another agent, write to its own bot, or to the main bot.`) };
        return this.command(session, `${name}!`, arg, adapter);
      case 'agents!': {
        const list = this.agents.list();
        if (!list.length) return none;
        return {
          text: list.map((a, i) => `${i + 1}. ${a.name} (${state[a.status]})${a.id === agent.id ? ` · ${tr('vous lui parlez', 'current')}` : ''}${a.mission ? `\n   ${a.mission.split('\n')[0].slice(0, 100)}` : ''}`).join('\n'),
          buttons: list.slice(0, 8).map((a) => ({ text: a.name.slice(0, 40), data: `use:${a.id}` })),
        };
      }
      case 'use!': {
        const a = pick(this.agents.list(), (x) => x.name);
        if (!a) return { text: tr(`Agent introuvable. ${p}agents les montre.`, `Agent not found. ${p}agents shows them.`) };
        this._setSession(session.id, { agent_id: a.id });
        return { text: tr(`Vous parlez à ${a.name}.`, `You are talking to ${a.name}.`) };
      }
      case 'status': {
        const c = this.queue.counts();
        const all = proactivity(this.store).paused ? tr('En pause.', 'Paused.') : tr('Actif.', 'Running.');
        const lines = [`${all}\n${tr(`${c.running} en cours, ${c.queued} en attente, ${c.waiting_approval} demandent votre accord.`, `${c.running} running, ${c.queued} queued, ${c.waiting_approval} need your consent.`)}`];
        if (agent) {
          const last = this.queue.list({ agentId: agent.id, limit: 20 }).find((r) => r.finished_at && r.kind !== 'channel_message');
          lines.push(`${agent.name} : ${state[agent.status]}${last ? `\n${tr('Dernier travail', 'Last work')} : ${last.title}, ${when(last.finished_at)}${last.status === 'succeeded' ? '' : ` (${tr('en échec', 'failed')})`}` : ''}`);
        }
        return { text: lines.join('\n\n') };
      }
      case 'pause':
        if (!agent || /^(tout|all|openlab)$/i.test(arg)) {
          this.setPaused({ paused: true });
          return { text: tr('Agent en pause. Il se relance depuis l’ordinateur.', 'Agent paused. It is started again from the computer.') };
        }
        this.setAgentStatus(agent.id, 'paused');
        return { text: tr(`${agent.name} est en pause. ${p}resume le relance. Les autres agents continuent.`, `${agent.name} is paused. ${p}resume starts it again. The other agents go on.`) };
      case 'resume':
        if (proactivity(this.store).paused) return { text: tr('Tout OpenLab est en pause. Cela se relance depuis l’ordinateur.', 'All of OpenLab is paused. That is started again from the computer.') };
        if (!agent) return none;
        this.setAgentStatus(agent.id, 'active');
        return { text: tr(`${agent.name} est relancé.`, `${agent.name} is running again.`) };
      case 'goals': {
        const goals = this.memory.goals().filter((g) => mine(g) && ['active', 'paused'].includes(g.status));
        const items = this.memory.items({ open: true }).filter(mine);
        if (!goals.length && !items.length) return { text: tr('Aucun objectif.', 'No goals.') };
        return { text: [...goals.map((g) => `• ${g.title}${g.status === 'paused' ? ` (${state.paused})` : ''}`), ...(items.length ? ['', tr('À suivre :', 'To follow:'), ...items.slice(0, 20).map((i) => `• ${i.title}${i.due_at ? ` (${when(i.due_at)})` : ''}`)] : [])].join('\n') };
      }
      case 'memory': {
        const all = this.memory._current({ cloud: false, agentId: agent?.id || '', shared: agent?.shared_memory ?? true });
        const shown = (arg ? this.memory.search(arg, 20, { cloud: false, agentId: agent?.id || '', shared: agent?.shared_memory ?? true }) : all).filter((m) => !m.sensitive);
        const hidden = all.filter((m) => m.sensitive).length;
        return {
          text: [
            ...(shown.length ? shown.slice(0, 20).map((m) => `• ${m.content}`) : [tr('Rien à montrer.', 'Nothing to show.')]),
            ...(hidden ? ['', tr(`${hidden} souvenir(s) sensible(s) ne s’affichent que sur l’ordinateur.`, `${hidden} sensitive memory(ies) are only shown on the computer.`)] : []),
          ].join('\n'),
        };
      }
      case 'tasks': {
        const tasks = this.scheduler.listTasks().filter(mine);
        const run = /^(?:lancer|run)\s+(.+)$/i.exec(arg);
        if (run) {
          arg = run[1];
          const t = pick(tasks, (x) => x.name);
          if (!t) return { text: tr('Tâche introuvable.', 'Task not found.') };
          const out = this.scheduler.runTaskNow(t.id);
          return { text: out.ok ? tr(`« ${t.name} » est lancée.`, `“${t.name}” is started.`) : out.error };
        }
        if (!tasks.length) return { text: tr('Aucune tâche planifiée.', 'No scheduled task.') };
        return { text: `${tasks.map((t, i) => `${i + 1}. ${t.name}${t.enabled ? ` · ${when(previewSchedule(t.cron_expr, t.timezone, 1).nextRuns?.[0])}` : ` (${state.paused})`}`).join('\n')}\n\n${p}tasks ${tr('lancer', 'run')} 1` };
      }
      case 'approvals': {
        const rows = this.sql.prepare("SELECT * FROM approvals WHERE status = 'pending' AND run_id IS NOT NULL ORDER BY requested_at LIMIT 5").all();
        if (!rows.length) return { text: tr('Aucun accord demandé.', 'No request for consent.') };
        return rows.map((row) => approvalCard({ sql: this.sql, approvals: this.approvals, row, channel: adapter.id, chatId: session.chat_id, approve: adapter.config().approve }));
      }
      case 'model': {
        if (!agent) return none;
        const list = (await this.models()).filter((m) => agent.locality === 'any' || m.isLocal === (agent.locality === 'local')).slice(0, 20);
        if (arg) {
          const m = pick(list, (x) => x.name);
          if (!m) return { text: tr('Modèle introuvable.', 'Model not found.') };
          this.agents.save({ id: agent.id, model: m.fullId });
          return { text: tr(`${agent.name} utilise ${m.name}.`, `${agent.name} uses ${m.name}.`) };
        }
        const name = list.find((m) => m.fullId === agent.model)?.name || agent.model || tr('celui par défaut', 'the default one');
        return { text: [`${tr('Modèle actuel', 'Current model')} : ${name}`, '', ...list.map((m, i) => `${i + 1}. ${m.name} (${m.isLocal ? 'local' : tr('en ligne', 'online')})`), '', `${p}model 1`].join('\n') };
      }
      default:
        return { text: tr(`Commande inconnue. ${p}help montre les commandes.`, `Unknown command. ${p}help shows the commands.`) };
    }
  }

  // --- Answering ------------------------------------------------------------------------------

  /** A message of the owner or of a group was handled by the queue. */
  finished(run) {
    const target = run.input.reply;
    if (!target || !this.adapters.has(target.channel)) return;
    if (run.status !== 'succeeded') {
      if (run.status === 'cancelled') return;
      // The reason can hold a path or an address: it stays on the computer.
      return this.say(target, tr('Je n’ai pas pu répondre. Le détail est sur l’ordinateur, dans Activité.', 'I could not answer. The details are on the computer, in Activity.'));
    }
    const files = extractArtifactsFromMarkdown(run.output_text)
      .slice(0, 3)
      .map((a) => ({ name: `${a.title.replace(/[^\p{L}\p{N} _-]+/gu, '').trim().slice(0, 60) || 'artefact'}.${{ react: 'tsx', mermaid: 'mmd' }[a.type] || a.type}`, mime: { html: 'text/html', svg: 'image/svg+xml' }[a.type] || 'text/plain', data: Buffer.from(a.content) }));
    // A long block of code is unreadable in a message: it goes as a file.
    const text = run.output_text.replace(/^```[^\n]*\n([\s\S]*?)^```\s*$/gm, (block, code) => {
      if (code.length < 600) return block;
      if (!files.some((f) => f.data.toString().trim() === code.trim())) files.push({ name: `code-${files.length + 1}.txt`, mime: 'text/plain', data: Buffer.from(code) });
      return tr('(en pièce jointe)', '(attached)');
    });
    const r = run.search;
    // What OpenLab knows, whatever the model says.
    const nothing = { empty: tr('(Recherche web : aucun résultat.)', '(Web search: no result.)'), failed: tr('(La recherche web n’a pas marché.)', '(The web search did not work.)'), blocked: `(${r?.message})` }[r?.status];
    this.say(target, [phoneText(text), nothing].filter(Boolean).join('\n\n'), { files, sources: r?.sources || [] });
    this.log(target.channel, 'out', 'answer', run.title);
  }

  /** Written by an agent to a discussion the user allowed. */
  sendTo(sessionId, text, files = []) {
    const s = this.sql.prepare('SELECT * FROM channel_sessions WHERE id = ? AND allowed = 1').get(String(sessionId));
    if (!s || !this.adapters.has(s.channel)) throw httpError(404, tr('Discussion introuvable.', 'Discussion not found.'));
    this.log(s.channel, 'out', 'agent');
    return this.say({ channel: s.channel, chatId: s.chat_id, threadId: s.thread_id }, text, { files });
  }

  /** Puts a message in the outbox: sent now, or as soon as the channel is back. */
  say(target, text, { buttons = [], files = [], sources = [] } = {}) {
    const adapter = this.adapters.get(target.channel);
    const add = (payload) =>
      this.sql
        .prepare("INSERT INTO channel_outbox (id, channel, chat_id, thread_id, payload_json, status, next_at, created_at) VALUES (?, ?, ?, ?, ?, 'queued', ?, ?)")
        .run(crypto.randomUUID(), target.channel, target.chatId, target.threadId || '', JSON.stringify(payload), iso(), iso());
    const clean = redactText(String(text || ''), this.secrets());
    const parts = splitText(clean, adapter.maxText);
    if (parts.length > 3) {
      add({ text: `${parts[0].slice(0, adapter.maxText - 60)}\n\n${tr('La suite est dans le fichier joint.', 'The rest is in the attached file.')}` });
      files = [{ name: tr('reponse.md', 'answer.md'), mime: 'text/markdown', data: Buffer.from(clean) }, ...files];
      if (sources.length) add({ text: '', sources });
    } else {
      // Under the last part when there is room, else on their own.
      const apart = sources.length > 0 && (parts.at(-1) || '').length + adapter.sourcesLength(sources) > adapter.maxText;
      parts.forEach((t, i) => add({ text: t, ...(i === parts.length - 1 ? { buttons, ...(apart ? {} : { sources }) } : { buttons: [] }) }));
      if (apart) add({ text: '', sources });
    }
    for (const f of files.slice(0, 5)) if (f.data.length <= MAX_FILE) add({ file: { name: f.name, mime: f.mime, data: f.data.toString('base64') } });
    return this.flush();
  }

  flush() {
    this.flushing ||= this._flush()
      .catch((err) => console.error('[OpenLab] Messageries :', err.message))
      .finally(() => {
        this.flushing = null;
        if (this.stopped) return;
        const next = this.sql.prepare("SELECT MIN(next_at) AS at FROM channel_outbox WHERE status = 'queued'").get().at;
        clearTimeout(this.timer);
        if (next) {
          this.timer = setTimeout(() => this.flush(), Math.max(50, Math.min(60_000, Date.parse(next) - Date.now())));
          this.timer.unref?.();
        }
      });
    return this.flushing;
  }

  async _flush() {
    const stuck = new Set(); // channels where an earlier message must go first
    while (!this.stopped) {
      const row = this.sql
        .prepare(`SELECT * FROM channel_outbox WHERE status = 'queued' ${stuck.size ? `AND channel NOT IN (${[...stuck].map(() => '?').join(',')})` : ''} ORDER BY created_at, rowid LIMIT 1`)
        .get(...stuck);
      if (!row) return;
      const adapter = this.adapters.get(row.channel);
      if (row.next_at > iso() || !adapter?.config().enabled || !adapter.configured()) {
        stuck.add(row.channel);
        // Nobody will read it any more.
        if (Date.parse(row.created_at) < Date.now() - 3 * 24 * HOUR) this.sql.prepare('DELETE FROM channel_outbox WHERE id = ?').run(row.id);
        continue;
      }
      const { file, ...msg } = JSON.parse(row.payload_json);
      try {
        await adapter.deliver({ chatId: row.chat_id, threadId: row.thread_id }, file ? { file: { ...file, data: Buffer.from(file.data, 'base64') } } : msg);
        this.sql.prepare('DELETE FROM channel_outbox WHERE id = ?').run(row.id);
      } catch (err) {
        if (this.stopped) return; // it stays in the queue
        const wait = err.retryAfterMs || this.retryMs[row.attempt];
        if (err.permanent || !wait) {
          this.sql.prepare('DELETE FROM channel_outbox WHERE id = ?').run(row.id);
          this.log(row.channel, 'out', 'failed', err.message);
        } else {
          this.sql.prepare('UPDATE channel_outbox SET attempt = attempt + 1, next_at = ? WHERE id = ?').run(iso(Date.now() + wait), row.id);
          stuck.add(row.channel);
        }
      }
    }
  }

  // --- For the screens --------------------------------------------------------------------------

  status() {
    return {
      channels: [...this.adapters.values()].map((a) => ({ ...a.status(), ...(a.agentId ? { agentName: this.agents.raw(a.agentId)?.name || '' } : {}) })),
      sessions: this.sql
        .prepare("SELECT s.id, s.channel, s.kind, s.title, s.agent_id, s.allowed, s.members, s.updated_at, a.name AS agent_name FROM channel_sessions s LEFT JOIN agents a ON a.id = s.agent_id ORDER BY s.kind DESC, s.updated_at DESC")
        .all()
        .map((s) => ({ ...s, allowed: Boolean(s.allowed) })),
      log: this.sql.prepare('SELECT channel, at, direction, event, detail FROM channel_log ORDER BY id DESC LIMIT 100').all(),
      waiting: this.sql.prepare("SELECT COUNT(*) AS n FROM channel_outbox WHERE status = 'queued'").get().n,
    };
  }

  changeSession(id, { allowed, agent_id, members, remove }) {
    const s = this.sql.prepare('SELECT * FROM channel_sessions WHERE id = ?').get(String(id || ''));
    if (!s) throw httpError(404, tr('Discussion introuvable.', 'Discussion not found.'));
    if (remove) {
      this.sql.prepare('DELETE FROM channel_sessions WHERE channel = ? AND chat_id = ?').run(s.channel, s.chat_id);
      this.onChange();
      return;
    }
    const fields = {};
    if (typeof allowed === 'boolean' && s.kind === 'group') fields.allowed = allowed ? 1 : 0;
    if (typeof agent_id === 'string') fields.agent_id = agent_id ? this.agents.need(agent_id).id : '';
    if (['owner', 'all'].includes(members)) fields.members = members;
    // A permission is for the whole group, with all its threads.
    const same = s.kind === 'group' && 'allowed' in fields ? this.sql.prepare('SELECT id FROM channel_sessions WHERE channel = ? AND chat_id = ?').all(s.channel, s.chat_id) : [{ id: s.id }];
    for (const x of same) this._setSession(x.id, fields);
  }

  /** Where this agent can be reached. */
  channelsOf(agentId) {
    const { channels, sessions } = this.status();
    const label = (id) => channels.find((c) => c.id === id)?.label || id;
    const own = sessions.filter((s) => s.allowed && this.agentOf(s)?.id === agentId);
    return own.map((s) => ({ channel: s.channel, label: label(s.channel), kind: s.kind, title: s.title }));
  }
}

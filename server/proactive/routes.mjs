// HTTP routes of the proactive agent, under /api/proactive. The caller is already authenticated.
import { createAgentRoutes } from '../agents/routes.mjs';
import { proactivity } from './policy.mjs';
import { tr } from '../i18n.mjs';

const httpError = (status, message) => Object.assign(new Error(message), { status });

/**
 * @param {object} deps
 * @returns {(req:{method:string, path:string, caller:{kind:'app'|'device'}, body:()=>Promise<object>, query:URLSearchParams}) => Promise<object|null>}
 *   the JSON answer, or null when no route matches
 */
export function createProactiveRoutes({ builder = () => null, tracking = null, journal, onTakenBack, db, queue, approvals, memory, notifications, heartbeat, events, telegram, health, setPaused, workspace, agents, scheduler, setAgentStatus, gateway, searchLog = null, skillJournal = () => [] }) {
  const agentRoutes = createAgentRoutes({ builder, tracking, journal, onTakenBack, db, queue, approvals, memory, events, agents, scheduler, setAgentStatus, channelsOf: (id) => gateway.channelsOf(id), heartbeat });
  return async function handle({ method, path, caller, body, query }) {
    const [, section, id, action] = path.split('/');
    const desktopOnly = () => {
      if (caller.kind !== 'app') throw httpError(403, tr("Action réservée à l'application de bureau.", 'Only the desktop app can do this.'));
    };

    if (path === '/pause' && method === 'POST') {
      const next = await body();
      const now = proactivity(db);
      // Anyone connected can stop the agent; starting it again is for the computer.
      if ((now.paused && next.paused === false) || (now.tasksPaused && next.tasksPaused === false)) desktopOnly();
      return setPaused({ paused: next.paused ?? now.paused, tasksPaused: next.tasksPaused ?? now.tasksPaused });
    }

    if (path === '/health' && method === 'GET') return health();
    if (path === '/decisions' && method === 'GET') return { decisions: heartbeat.decisions({ agentId: query.get('agent') ?? null, limit: Math.min(200, Number(query.get('limit')) || 50) }) };
    // What was asked to the search engines. A paired device can read it; erasing is for the computer.
    if (section === 'searches' && searchLog) {
      if (method === 'POST' && id === 'purge') {
        desktopOnly();
        searchLog.purge();
      } else if (method !== 'GET' || id) return null;
      const quota = db.getSetting('searchQuota', null);
      return { searches: searchLog.list({ agentId: query.get('agent'), limit: Math.min(500, Number(query.get('limit')) || 200) }), today: searchLog.today(), stats: searchLog.stats(), quota };
    }
    if (path === '/skills' && method === 'GET') return { entries: skillJournal(Math.min(500, Number(query.get('limit')) || 200)) };
    if (section === 'agents') return agentRoutes({ method, id, action, body, desktopOnly });

    if (section === 'runs') {
      if (!id && method === 'GET') return { runs: queue.list({ limit: Math.min(200, Number(query.get('limit')) || 50) }), counts: queue.counts() };
      const run = queue.get(id);
      if (!run) throw httpError(404, tr('Exécution introuvable.', 'Run not found.'));
      if (!action && method === 'GET') return { run, steps: queue.steps(id) };
      if (action === 'cancel' && method === 'POST') return { ok: queue.cancel(id) };
    }

    if (section === 'inbox') {
      // The user starts something the agent proposed.
      if (id && action === 'run' && method === 'POST') {
        const n = notifications.get(id);
        const proposal = n?.payload?.actions?.[Number((await body()).index)];
        if (!proposal) throw httpError(404, tr('Proposition introuvable.', 'Proposal not found.'));
        if (proactivity(db).paused) throw httpError(409, tr('OpenLab est en pause.', 'OpenLab is paused.'));
        const run = heartbeat.startAction(proposal, null, n.agent_id);
        notifications.mark([id], 'read');
        return { run };
      }
      if (id && action === 'feedback' && method === 'POST') return { text: heartbeat.feedback(id, (await body()).kind), notifications: notifications.list(), unread: notifications.unreadCount() };
      if (method === 'POST') {
        const b = await body();
        const ids = b.ids === 'all' ? 'all' : Array.isArray(b.ids) ? b.ids.slice(0, 1000).map(String) : [];
        notifications.mark(ids, b.status === 'dismissed' ? 'dismissed' : 'read', b.useless === true);
      } else if (method !== 'GET') return null;
      return { notifications: notifications.list(), unread: notifications.unreadCount() };
    }

    // Goals, follow-ups and memories: read, correct, delete, export.
    if (section === 'memory') {
      if (path === '/memory/export' && method === 'GET') return memory.export();
      const [, , what, key, verb] = path.split('/');
      if (method === 'POST') {
        const b = await body();
        if (what === 'goals') memory.saveGoal(b);
        else if (what === 'items') memory.saveItem(b);
        else if (what === 'memories' && !key) memory.remember({ ...b, source_type: 'user', source_id: '' });
        else if (what === 'memories' && verb === 'accept') memory.accept(key);
        else if (what === 'memories' && verb === 'sensitive') memory.setSensitive(key, b.sensitive === true);
        else return null;
      } else if (method === 'DELETE' && key) {
        if (what === 'goals') memory.deleteGoal(key);
        else if (what === 'items') memory.deleteItem(key);
        else if (what === 'memories') memory.forget(key);
        else return null;
      } else if (method !== 'GET' || what) return null;
      return { goals: memory.goals(), items: memory.items(), memories: memory.memories(), proposed: memory.memories({ proposed: true }) };
    }

    // The Markdown files behind the memory. Only on the computer.
    if (section === 'workspace') {
      desktopOnly();
      if (!workspace) return null;
      if (method === 'GET' && !id) return workspace.status();
      if (method === 'GET' && id === 'file') return workspace.open(query.get('path'));
      if (method === 'GET' && id === 'history') return workspace.history(query.get('path'));
      if (method === 'GET' && id === 'version') return workspace.version(query.get('path'), query.get('n'));
      if (method === 'GET' && id === 'export') return { name: 'OpenLabWorkspace.zip', dataBase64: (await workspace.export()).toString('base64') };
      if (method !== 'POST') return null;
      const b = await body(40 * 1024 * 1024);
      if (id === 'file') return workspace.save(b.path, b.content, b.hash);
      if (id === 'move') return workspace.move(b.path);
      if (id === 'enable') return workspace.enable() || workspace.status();
      if (id === 'disable') return workspace.disable();
      if (id === 'rebuild') return workspace.rebuild();
      if (id === 'import') return { report: await workspace.import(Buffer.from(String(b.dataBase64 || ''), 'base64')), ...workspace.status() };
      if (id === 'open-folder') return { ok: workspace.ready() && Boolean(workspace.openFolder?.(workspace.folderOf(b.path))) };
      return null;
    }

    // What is watched outside OpenLab. Set up on the computer, visible from a paired device.
    if (section === 'sources') {
      if (method !== 'GET') desktopOnly();
      if (method === 'POST' && id === 'github-token') events.setGithubToken((await body()).token);
      else if (method === 'POST' && action === 'check') {
        const source = events.sources().find((s) => s.id === id);
        if (!source) throw httpError(404, tr('Source introuvable.', 'Source not found.'));
        await events.poll(source);
      } else if (method === 'POST' && !id) events.saveSource(await body());
      else if (method === 'DELETE' && id) events.deleteSource(id);
      else if (method !== 'GET' || id) return null;
      return { sources: events.sources(), events: events.events(), hasGithubToken: events.hasGithubToken() };
    }

    // Every messaging application, its groups and its journal.
    if (section === 'channels') {
      desktopOnly();
      if (method === 'POST' && id === 'session') {
        const b = await body();
        gateway.changeSession(b.id, b);
      }
      else if (method === 'POST' && id === 'bot') {
        const b = await body();
        gateway.addBot(String(b.kind || ''), String(b.agentId || ''));
      }
      else if (method === 'POST' && id) {
        const channel = gateway.adapters.get(id);
        if (!channel) throw httpError(404, tr('Canal inconnu.', 'Unknown channel.'));
        if (action === 'setup') await channel.setup(await body());
        else if (action === 'code') channel.newCode();
        else if (action === 'forget') channel.forget();
        else if (action === 'remove') gateway.removeBot(id);
        else if (!action) channel.update(await body());
        else return null;
      } else if (method !== 'GET') return null;
      return gateway.status();
    }

    if (section === 'telegram') {
      desktopOnly();
      if (method === 'POST' && id === 'token') await telegram.setToken((await body()).token);
      else if (method === 'POST' && id === 'link') telegram.newLink();
      else if (method === 'POST' && id === 'forget') telegram.forget();
      else if (method === 'POST' && !id) telegram.update(await body());
      else if (method !== 'GET') return null;
      return telegram.status();
    }

    // Lasting permissions, and what was accepted or refused before.
    if (section === 'grants') {
      desktopOnly();
      if (method === 'POST' && id === 'revoke-all') approvals.revokeAll();
      else if (method === 'POST' && id === 'convert') approvals.convertLegacy(String((await body()).id || ''));
      else if (method === 'POST' && id === 'revoke') approvals.revoke(String((await body()).id || ''));
      else if (method !== 'GET') return null;
      return { grants: approvals.grants(), history: approvals.history() };
    }
    return null;
  };
}

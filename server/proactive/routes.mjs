// HTTP routes of the proactive agent, under /api/proactive. The caller is already authenticated.
import { proactivity } from './policy.mjs';
import { tr } from '../i18n.mjs';

const httpError = (status, message) => Object.assign(new Error(message), { status });

/**
 * @param {object} deps
 * @returns {(req:{method:string, path:string, caller:{kind:'app'|'device'}, body:()=>Promise<object>, query:URLSearchParams}) => Promise<object|null>}
 *   the JSON answer, or null when no route matches
 */
export function createProactiveRoutes({ db, queue, approvals, notifications, telegram, setPaused }) {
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

    if (section === 'runs') {
      if (!id && method === 'GET') return { runs: queue.list({ limit: Math.min(200, Number(query.get('limit')) || 50) }), counts: queue.counts() };
      const run = queue.get(id);
      if (!run) throw httpError(404, tr('Exécution introuvable.', 'Run not found.'));
      if (!action && method === 'GET') return { run, steps: queue.steps(id) };
      if (action === 'cancel' && method === 'POST') return { ok: queue.cancel(id) };
    }

    if (section === 'inbox') {
      if (method === 'POST') {
        const b = await body();
        const ids = b.ids === 'all' ? 'all' : Array.isArray(b.ids) ? b.ids.slice(0, 1000).map(String) : [];
        notifications.mark(ids, b.status === 'dismissed' ? 'dismissed' : 'read', b.useless === true);
      } else if (method !== 'GET') return null;
      return { notifications: notifications.list(), unread: notifications.unreadCount() };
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

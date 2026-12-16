// HTTP routes of the proactive agent, under /api/proactive. The caller is already authenticated.
import { proactivity } from './policy.mjs';
import { tr } from '../i18n.mjs';

const httpError = (status, message) => Object.assign(new Error(message), { status });

/**
 * @param {object} deps
 * @returns {(req:{method:string, path:string, caller:{kind:'app'|'device'}, body:()=>Promise<object>, query:URLSearchParams}) => Promise<object|null>}
 *   the JSON answer, or null when no route matches
 */
export function createProactiveRoutes({ db, setPaused }) {
  return async function handle({ method, path, caller, body }) {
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
    return null;
  };
}

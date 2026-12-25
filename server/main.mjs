// Backend entry point.
//
// - Inside the desktop app it runs as an Electron utility process
//   (`utilityProcess.fork`), so no system Node.js is needed. Secrets (window
//   secret, data-encryption key) arrive through the parent port, never through
//   environment variables that MCP servers or shell commands would inherit.
// - `node server/main.mjs` starts it standalone for development; it then
//   prints a local URL carrying a one-time app secret in the URL fragment.

import os from 'node:os';
import path from 'node:path';
import { startServer } from './index.mjs';
import { APP, env } from './config.mjs';

const parentPort = process.parentPort;

/** In the tests of the packaged app only (electron/main.cjs): the public catalogues are asked of a server of this computer. */
function standIn(base) {
  if (!/^http:\/\/127\.0\.0\.1:\d+$/.test(base || '')) return;
  const real = globalThis.fetch;
  const hosts = ['clawhub.ai', 'registry.modelcontextprotocol.io', 'api.npmjs.org', 'api.github.com', 'raw.githubusercontent.com'];
  globalThis.fetch = async (url, o) => {
    const u = URL.parse(String(url?.url || url));
    if (!hosts.includes(u?.host)) return real(url, o);
    // Made again without its address: an answer that comes from another site is refused, and must stay so.
    const res = await real(`${base}/${u.host}${u.pathname}${u.search}`, o);
    return new Response(res.body, { status: res.status, headers: res.headers });
  };
}

if (parentPort) {
  let instance = null;
  // OpenLab's browser lives in the main process of the app: asked by message, answered by number.
  const waiting = new Map();
  let next = 0;
  const ask = (op, args, ms = 60_000) =>
    new Promise((resolve, reject) => {
      const id = ++next;
      const timer = setTimeout(() => {
        waiting.delete(id);
        reject(Object.assign(new Error('Le navigateur d’OpenLab n’a pas répondu à temps.'), { code: 'timeout' }));
      }, ms);
      waiting.set(id, (out) => {
        clearTimeout(timer);
        if (out.ok) resolve(out.value);
        else reject(Object.assign(new Error(out.error), { code: out.code }));
      });
      parentPort.postMessage({ type: 'browser', id, op, args });
    });
  const listeners = new Set();
  const browser = { ask, on: (fn) => (listeners.add(fn), () => listeners.delete(fn)) };
  parentPort.on('message', async (e) => {
    const msg = e.data || {};
    if (msg.type === 'browser-result') {
      waiting.get(msg.id)?.(msg);
      waiting.delete(msg.id);
    } else if (msg.type === 'browser-event') {
      for (const fn of listeners) fn(msg.event);
    } else if (msg.type === 'browser-need') {
      const value = await Promise.resolve(browser.serve?.(msg.op, msg.args)).catch(() => null);
      parentPort.postMessage({ type: 'browser-need-result', id: msg.id, value: value ?? null });
    } else if (msg.type === 'init') {
      try {
        const { catalogStandIn, ...options } = msg.options || {};
        standIn(catalogStandIn);
        instance = await startServer({
          ...options,
          onProactiveState: (state) => parentPort.postMessage({ type: 'proactive', state }),
          onNotification: (notification) => parentPort.postMessage({ type: 'notification', notification }),
          onOpenFolder: (folder) => parentPort.postMessage({ type: 'open-folder', folder }),
          browser,
          // Fingerprint, face or PIN: only the main process of the app can ask the system.
          verifyUser: (op, message) => ask('system-check', { op, message }, 120_000).catch(() => false),
        });
        parentPort.postMessage({ type: 'ready', port: instance.port });
      } catch (err) {
        parentPort.postMessage({ type: 'error', error: err?.message || String(err), code: err?.code });
      }
    } else if (msg.type === 'system-locked') {
      instance?.systemLocked();
    } else if (msg.type === 'resume') {
      instance?.proactive.resume();
    } else if (msg.type === 'set-paused') {
      instance?.proactive.setPaused({ paused: msg.paused });
    } else if (msg.type === 'shutdown') {
      try {
        await instance?.close();
      } finally {
        process.exit(0);
      }
    }
  });
} else {
  const dataDir = env('DATA_DIR') || path.join(os.homedir(), `.${APP.id}-dev`);
  const port = Number(env('PORT') || APP.defaultPort);
  const instance = await startServer({ port, dataDir, safeMode: process.argv.includes('--safe-mode') || env('SAFE_MODE') === '1' });
  console.log(`[OpenLab Backend] Données : ${dataDir}`);
  console.log(`[OpenLab Backend] Interface (dev, sans Electron) : http://127.0.0.1:${instance.port}/#app=${instance.appSecret}`);
  const stop = async () => {
    await instance.close();
    process.exit(0);
  };
  process.on('SIGINT', stop);
  process.on('SIGTERM', stop);
}

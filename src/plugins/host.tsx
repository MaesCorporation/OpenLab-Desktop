// Runs enabled plugins in sandboxed iframes and brokers everything they ask for.
// A plugin frame has an opaque origin and a CSP that only allows the hosts it
// declared: it cannot read this window, the API, other plugins or the disk. The
// only way in or out is postMessage, handled here with the checks below.
import React, { useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { Puzzle, X } from 'lucide-react';
import { api } from '../services/api';
import { registerContribution } from '../extensions/registry';

import { tx } from '../i18n';
export interface PluginManifest {
  id: string;
  name: string;
  version: string;
  description: string;
  author: string;
  homepage: string;
  permissions: { network: string[]; storage: boolean; ui: string[] };
  tools: { name: string; description: string; readOnly: boolean }[];
  commands: { id: string; title: string }[];
  panel: { title: string } | null;
}
export interface PluginInfo {
  id: string;
  manifest?: PluginManifest;
  permissions?: { kind: string; text: string }[];
  enabled: boolean;
  broken?: boolean;
  error?: string;
  source?: { type: string; repo?: string; path?: string; sha?: string; ref?: string };
  installedAt?: string;
}

// --- Store -------------------------------------------------------------------
let state: { plugins: PluginInfo[]; toasts: { id: number; plugin: string; text: string }[]; panel: string | null } = {
  plugins: [],
  toasts: [],
  panel: null,
};
const listeners = new Set<() => void>();
const set = (patch: Partial<typeof state>) => {
  state = { ...state, ...patch };
  listeners.forEach((l) => l());
};
export const usePlugins = () =>
  useSyncExternalStore(
    (l) => {
      listeners.add(l);
      return () => listeners.delete(l);
    },
    () => state
  );

export async function reloadPlugins() {
  try {
    set({ plugins: (await api.listPlugins()).plugins });
  } catch {
    set({ plugins: [] });
  }
}
export const openPluginPanel = (id: string | null) => set({ panel: id });

let toastSeq = 0;
const lastToast = new Map<string, number>();
function toast(plugin: string, text: string) {
  const now = Date.now();
  if (now - (lastToast.get(plugin) || 0) < 1500) return; // a plugin cannot flood the screen
  lastToast.set(plugin, now);
  const id = ++toastSeq;
  set({ toasts: [...state.toasts.slice(-2), { id, plugin, text: String(text).slice(0, 300) }] });
  setTimeout(() => set({ toasts: state.toasts.filter((t) => t.id !== id) }), 6000);
}

// --- Frames and messages --------------------------------------------------------
const frames = new Map<string, { win: Window | null; ready: boolean; queue: any[]; view: 'headless' | 'panel' }>();
const frameKey = (id: string, view: string) => `${id}:${view}`;
/** insertText is honoured only right after the user clicked one of the plugin's buttons. */
let commandGrant: { plugin: string; until: number; insert: (t: string) => void } | null = null;

function post(id: string, view: 'headless' | 'panel', msg: any) {
  const f = frames.get(frameKey(id, view));
  if (!f?.win) return false;
  if (!f.ready) f.queue.push(msg);
  else f.win.postMessage(msg, '*');
  return true;
}

/** WebSocket `plugin_call`: the model called one of a plugin's tools. */
export function handlePluginCall(msg: { callId: string; pluginId: string; tool: string; args: unknown }) {
  const ok = post(msg.pluginId, 'headless', { type: 'tool', callId: msg.callId, tool: msg.tool, args: msg.args });
  if (!ok)
    api.pluginCallResult(msg.callId, { ok: false, error: tx('Plugin non chargé dans cette fenêtre.', 'Plugin not loaded in this window.') }).catch(() => {});
}

function onMessage(e: MessageEvent) {
  let entry: [string, typeof frames extends Map<string, infer V> ? V : never] | undefined;
  for (const kv of frames) if (kv[1].win && e.source === kv[1].win) entry = kv;
  if (!entry) return;
  const d = e.data || {};
  if (d.source !== 'openlab-plugin' || typeof d.type !== 'string') return;
  const [key, f] = entry;
  const [pluginId, view] = key.split(':') as [string, 'headless' | 'panel'];
  const manifest = state.plugins.find((p) => p.id === pluginId)?.manifest;
  if (!manifest) return;
  const reply = (reqId: unknown, ok: boolean, data?: unknown, error?: string) => f.win?.postMessage({ type: 'reply', reqId, ok, data, error }, '*');

  switch (d.type) {
    case 'ready':
      f.ready = true;
      f.queue.splice(0).forEach((m) => f.win?.postMessage(m, '*'));
      break;
    case 'tool_result':
      if (view !== 'headless' || typeof d.callId !== 'string') return;
      api.pluginCallResult(d.callId, { ok: Boolean(d.ok), result: d.result, error: d.error }).catch(() => {});
      break;
    case 'insertText': {
      const text = String(d.data?.text || '');
      if (view === 'panel' && manifest.permissions.ui.includes('composer')) window.dispatchEvent(new CustomEvent('openlab:insert-text', { detail: text }));
      else if (commandGrant && commandGrant.plugin === pluginId && commandGrant.until > Date.now()) {
        commandGrant.insert(text);
        commandGrant = null;
      }
      break;
    }
    case 'notify':
      toast(manifest.name, String(d.data?.text || ''));
      break;
    case 'storage_get':
      if (!manifest.permissions.storage)
        return reply(d.reqId, false, undefined, tx('Permission « storage » non déclarée.', 'Permission “storage” not declared.'));
      api
        .pluginStorage(pluginId)
        .then((r) => reply(d.reqId, true, r.data))
        .catch((err) => reply(d.reqId, false, undefined, String(err?.message || err)));
      break;
    case 'storage_set':
      if (!manifest.permissions.storage)
        return reply(d.reqId, false, undefined, tx('Permission « storage » non déclarée.', 'Permission “storage” not declared.'));
      api
        .setPluginStorage(pluginId, d.data)
        .then(() => reply(d.reqId, true))
        .catch((err) => reply(d.reqId, false, undefined, String(err?.message || err)));
      break;
  }
}

const PluginFrame: React.FC<{ id: string; view: 'headless' | 'panel'; className?: string; title: string }> = ({ id, view, className, title }) => {
  const ref = useRef<HTMLIFrameElement>(null);
  useEffect(() => {
    const key = frameKey(id, view);
    frames.set(key, { win: ref.current?.contentWindow || null, ready: false, queue: [], view });
    return () => {
      frames.delete(key);
    };
  }, [id, view]);
  return (
    <iframe
      ref={ref}
      title={title}
      src={`./plugin-frame/${id}${view === 'panel' ? '?view=panel' : ''}`}
      sandbox="allow-scripts"
      referrerPolicy="no-referrer"
      className={className}
      data-plugin-frame={id}
      onLoad={() => {
        const f = frames.get(frameKey(id, view));
        if (f) f.win = ref.current?.contentWindow || null;
      }}
    />
  );
};

/** Composer buttons of the plugins that declared commands. */
const PluginCommands: React.FC<{ insertText?: (t: string) => void }> = ({ insertText }) => {
  const { plugins } = usePlugins();
  const items = plugins.filter((p) => p.enabled && p.manifest?.commands.length);
  if (!items.length) return null;
  return (
    <>
      {items.flatMap((p) =>
        p.manifest!.commands.map((c) => (
          <button
            key={`${p.id}:${c.id}`}
            type="button"
            title={`${c.title} — plugin ${p.manifest!.name}`}
            onClick={() => {
              commandGrant = { plugin: p.id, until: Date.now() + 10_000, insert: (t) => insertText?.(t) };
              post(p.id, 'headless', { type: 'command', id: c.id });
            }}
            className="inline-flex items-center gap-1 px-2 py-1 rounded-lg text-[11px] text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-surface-hover)]"
            data-testid="plugin-command"
          >
            <Puzzle className="w-3 h-3" aria-hidden="true" /> {c.title}
          </button>
        ))
      )}
    </>
  );
};

const PluginPanelsNav: React.FC = () => {
  const { plugins } = usePlugins();
  const items = plugins.filter((p) => p.enabled && p.manifest?.panel);
  if (!items.length) return null;
  return (
    <div className="space-y-0.5" aria-label={tx('Panneaux de plugins', 'Plugin panels')}>
      {items.map((p) => (
        <button
          key={p.id}
          onClick={() => openPluginPanel(p.id)}
          className="w-full flex items-center gap-2 px-2 py-1.5 rounded-lg text-[13px] text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-elevated)]"
          data-testid="plugin-panel-link"
        >
          <Puzzle className="w-4 h-4" aria-hidden="true" /> {p.manifest!.panel!.title}
        </button>
      ))}
    </div>
  );
};

/** Mounted once in the desktop window (never on paired devices). */
export const PluginHost: React.FC = () => {
  const { plugins, toasts, panel } = usePlugins();
  const [ready, setReady] = useState(false);
  useEffect(() => {
    reloadPlugins().then(() => setReady(true));
    window.addEventListener('message', onMessage);
    const offCmd = registerContribution('chat.composer.toolbar', {
      id: 'plugin-commands',
      order: 90,
      render: (ctx) => <PluginCommands insertText={ctx.insertText} />,
    });
    const offNav = registerContribution('sidebar.sections', { id: 'plugin-panels', order: 90, render: () => <PluginPanelsNav /> });
    return () => {
      window.removeEventListener('message', onMessage);
      offCmd();
      offNav();
    };
  }, []);
  const enabled = plugins.filter((p) => p.enabled && p.manifest);
  const panelPlugin = enabled.find((p) => p.id === panel && p.manifest?.panel);
  return (
    <>
      {ready && (
        <div aria-hidden="true" style={{ position: 'fixed', width: 0, height: 0, overflow: 'hidden', left: -10, top: -10 }}>
          {enabled.map((p) => (
            <PluginFrame key={p.id} id={p.id} view="headless" title={`Plugin ${p.manifest!.name}`} />
          ))}
        </div>
      )}
      {panelPlugin && (
        <div
          className="fixed inset-y-0 right-0 z-40 w-[min(440px,100vw)] bg-[var(--bg-elevated)] border-l border-[var(--border-subtle)] shadow-2xl flex flex-col"
          role="dialog"
          aria-label={`Plugin ${panelPlugin.manifest!.name}`}
          data-testid="plugin-panel"
        >
          <div className="flex items-center gap-2 px-3 py-2 border-b border-[var(--border-subtle)]">
            <Puzzle className="w-4 h-4 text-[var(--text-muted)]" aria-hidden="true" />
            <div className="min-w-0 flex-1">
              <div className="text-sm font-medium text-[var(--text-primary)] truncate">{panelPlugin.manifest!.panel!.title}</div>
              <div className="text-[11px] text-[var(--text-muted)] truncate">
                {tx(
                  `Plugin « ${panelPlugin.manifest!.name} » · isolé du reste d’OpenLab`,
                  `Plugin “${panelPlugin.manifest!.name}” · isolated from the rest of OpenLab`
                )}
              </div>
            </div>
            <button
              onClick={() => openPluginPanel(null)}
              aria-label={tx('Fermer le panneau', 'Close the panel')}
              className="p-1 rounded text-[var(--text-muted)] hover:text-[var(--text-primary)]"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
          <PluginFrame id={panelPlugin.id} view="panel" title={panelPlugin.manifest!.panel!.title} className="flex-1 w-full border-0 bg-white" />
        </div>
      )}
      {toasts.length > 0 && (
        <div className="fixed bottom-4 right-4 z-50 space-y-2" aria-live="polite">
          {toasts.map((t) => (
            <div
              key={t.id}
              className="max-w-sm rounded-xl bg-[var(--bg-elevated)] border border-[var(--border-subtle)] shadow-lg px-3 py-2 text-sm"
              data-testid="plugin-toast"
            >
              <div className="text-[11px] text-[var(--text-muted)]">Plugin {t.plugin}</div>
              <div className="text-[var(--text-primary)]">{t.text}</div>
            </div>
          ))}
        </div>
      )}
    </>
  );
};

// OpenLab extension API (v1) — renderer side.
//
// - Slots: named places of the UI (`sidebar.footer`, `chat.composer.toolbar`…)
//   rendered by <Slot id>. Each contribution runs inside its own ErrorBoundary:
//   a broken one shows a small notice instead of taking the app down.
// - Layers: tokens from theme.json and extensions, then extension CSS and user.css,
//   injected as <style> text (data only, no code is loaded from disk).
// - layout.json `hidden: ["slot:contribution-id"]` hides any contribution.
import React, { useEffect, useSyncExternalStore } from 'react';
import { AlertTriangle, Sparkles } from 'lucide-react';
import { api, type Customization, type CustomTheme, type TokenMap } from '../services/api';

import { tx } from '../i18n';
export const EXTENSION_API_VERSION = 1;

export type SlotId =
  | 'sidebar.header'
  | 'sidebar.nav'
  | 'sidebar.sections'
  | 'sidebar.footer'
  | 'chat.header'
  | 'chat.message.footer'
  | 'chat.composer.toolbar'
  | 'artifact.renderers'
  | 'settings.tabs'
  | 'views'
  | 'commands'
  | 'shortcuts';

export interface SlotContext {
  /** chat.composer.toolbar: inserts text in the message box. */
  insertText?: (text: string) => void;
  [key: string]: unknown;
}

export interface Contribution {
  id: string;
  /** 'core' for built-ins, else the extension id. */
  source: string;
  order?: number;
  render: (ctx: SlotContext) => React.ReactNode;
}

// --- Store ------------------------------------------------------------------

const EMPTY: Customization = {
  safeMode: false,
  apiVersion: EXTENSION_API_VERSION,
  slots: [],
  theme: { dark: {}, light: {}, all: {} },
  layout: { hidden: [], disabledExtensions: [] },
  userCss: '',
  extensions: [],
  errors: [],
};

let state = { customization: EMPTY, preview: null as CustomTheme | null, secure: 0, version: 0 };
const core = new Map<SlotId, Contribution[]>();
const listeners = new Set<() => void>();
const emit = () => {
  state = { ...state, version: state.version + 1 };
  listeners.forEach((l) => l());
};
const subscribe = (l: () => void) => {
  listeners.add(l);
  return () => listeners.delete(l);
};

export const useCustomization = () => useSyncExternalStore(subscribe, () => state);

export async function reloadCustomization() {
  try {
    state = { ...state, customization: await api.getCustomization() };
  } catch {
    state = { ...state, customization: EMPTY };
  }
  emit();
}

export function setCustomization(c: Customization) {
  state = { ...state, customization: c };
  emit();
}

/**
 * Security-critical UI (tool approvals, MCP import check, device pairing) calls this
 * while visible: every customization layer (themes, extensions, user.css) is
 * switched off so no CSS can hide, reorder or relabel what the user is approving.
 */
export function useSecureSurface(active = true) {
  useEffect(() => {
    if (!active) return;
    state = { ...state, secure: state.secure + 1 };
    emit();
    return () => {
      state = { ...state, secure: Math.max(0, state.secure - 1) };
      emit();
    };
  }, [active]);
}

/** Temporary tokens shown while previewing an AI proposal (null = stop previewing). */
export function setThemePreview(theme: CustomTheme | null) {
  state = { ...state, preview: theme };
  emit();
}

/** Built-in contributions (the app uses the same mechanism as extensions). */
export function registerContribution(slot: SlotId, c: Omit<Contribution, 'source'> & { source?: string }) {
  const list = (core.get(slot) || []).filter((x) => x.id !== c.id);
  list.push({ source: 'core', ...c });
  core.set(slot, list);
  emit();
  return () => {
    core.set(
      slot,
      (core.get(slot) || []).filter((x) => x.id !== c.id)
    );
    emit();
  };
}

function extensionContributions(slot: SlotId, c: Customization): Contribution[] {
  if (slot !== 'chat.composer.toolbar') return [];
  const prompts = c.extensions.filter((e) => e.enabled).flatMap((e) => e.prompts.map((p) => ({ ...p, ext: e.name })));
  if (!prompts.length) return [];
  return [
    {
      id: 'extension-prompts',
      source: 'extensions',
      order: 100,
      render: (ctx) => <PromptMenu prompts={prompts} onPick={(t) => ctx.insertText?.(t)} />,
    },
  ];
}

// --- Rendering --------------------------------------------------------------

class ContributionBoundary extends React.Component<{ label: string; children: React.ReactNode }, { error: string }> {
  state = { error: '' };
  static getDerivedStateFromError(e: unknown) {
    return { error: e instanceof Error ? e.message : String(e) };
  }
  componentDidCatch(e: unknown) {
    console.error(`[OpenLab] contribution « ${this.props.label} » en erreur`, e);
  }
  render() {
    if (!this.state.error) return this.props.children;
    return (
      <span
        role="status"
        title={this.state.error}
        className="inline-flex items-center gap-1 px-2 py-1 rounded-lg text-[11px] text-[var(--warning)] bg-[var(--bg-surface)]"
      >
        <AlertTriangle className="w-3 h-3" aria-hidden="true" /> {this.props.label} indisponible
      </span>
    );
  }
}

export const Slot: React.FC<{ id: SlotId; ctx?: SlotContext; className?: string; as?: 'div' | 'span' }> = ({ id, ctx = {}, className = '', as = 'div' }) => {
  const { customization } = useCustomization();
  const hidden = new Set(customization.layout.hidden);
  const items = [...(core.get(id) || []), ...(customization.safeMode ? [] : extensionContributions(id, customization))]
    .filter((c) => !hidden.has(`${id}:${c.id}`))
    .sort((a, b) => (a.order ?? 50) - (b.order ?? 50));
  if (!items.length) return null;
  const Tag = as;
  return (
    <Tag data-ol-slot={id} className={className}>
      {items.map((c) => (
        <ContributionBoundary key={`${c.source}:${c.id}`} label={c.id}>
          {c.render(ctx)}
        </ContributionBoundary>
      ))}
    </Tag>
  );
};

const PromptMenu: React.FC<{ prompts: { id: string; title: string; text: string; ext: string }[]; onPick: (text: string) => void }> = ({ prompts, onPick }) => {
  const [open, setOpen] = React.useState(false);
  return (
    <span className="relative inline-flex">
      <button
        onClick={() => setOpen(!open)}
        aria-expanded={open}
        title={tx('Modèles de messages (extensions)', 'Message templates (extensions)')}
        className="p-2 rounded-lg text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-surface-hover)]"
      >
        <Sparkles className="w-4 h-4" aria-hidden="true" />
        <span className="sr-only">{tx('Modèles de messages', 'Message templates')}</span>
      </button>
      {open && (
        <div
          role="menu"
          className="absolute bottom-full left-0 mb-2 w-64 max-h-72 overflow-y-auto rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-elevated)] p-1 shadow-xl z-30"
        >
          {prompts.map((p) => (
            <button
              key={p.id}
              role="menuitem"
              onClick={() => {
                onPick(p.text);
                setOpen(false);
              }}
              className="w-full text-left px-2.5 py-2 rounded-lg hover:bg-[var(--bg-surface-hover)]"
            >
              <div className="text-xs text-[var(--text-primary)]">{p.title}</div>
              <div className="text-[10px] text-[var(--text-muted)]">{p.ext}</div>
            </button>
          ))}
        </div>
      )}
    </span>
  );
};

// --- Style layers -------------------------------------------------------------

const block = (sel: string, tokens: TokenMap) => {
  const body = Object.entries(tokens)
    .map(([k, v]) => `${k}:${v};`)
    .join('');
  return body ? `${sel}{${body}}` : '';
};

/** Same specificity as the accent presets of index.css, injected later → wins. */
export function themeCss(theme: CustomTheme) {
  return [
    block(':root[data-theme][data-accent]', theme.all || {}),
    block(":root[data-theme='dark'][data-accent]", theme.dark || {}),
    block(":root[data-theme='light'][data-accent]", theme.light || {}),
  ].join('\n');
}

/** Mounted once at the root: injects the layers and reloads them on change. */
export const CustomizationStyles: React.FC = () => {
  const { customization: c, preview, secure } = useCustomization();
  useEffect(() => {
    reloadCustomization();
  }, []);
  if (c.safeMode || secure > 0) return null;
  const ext = c.extensions.filter((e) => e.enabled);
  return (
    <>
      <style data-ol-layer="theme">{themeCss(c.theme)}</style>
      {ext.map((e) => (
        <style key={e.id} data-ol-layer={`extension:${e.id}`}>
          {themeCss(e.tokens) + '\n' + e.css}
        </style>
      ))}
      <style data-ol-layer="user.css">{c.userCss}</style>
      {preview && <style data-ol-layer="preview">{themeCss(preview)}</style>}
    </>
  );
};

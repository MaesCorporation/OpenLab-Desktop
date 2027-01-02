// Minimal shared store (no dependency): models, provider status, usage and
// display preferences. Components subscribe with useAppStore(selector).
// First step of moving state out of App.tsx.
import { useSyncExternalStore } from 'react';
import type { AIModel, Connector, ConversationLimits, FolderAccess, WorkRegime, ProviderStatus, Subscription, Skill, UsageDisplay, UsageStats, TraceLevel } from '../types';

export interface AppStoreState {
  models: AIModel[];
  providerStatus: ProviderStatus[];
  /** Claude, ChatGPT, Gemini: for the conversations of the user only. */
  subscriptions: Subscription[];
  /** What "the default model" is, by place of work. '' when there is none. */
  modelDefaults: { any: string; local: string; cloud: string };
  modelsLoading: boolean;
  usage: UsageStats | null;
  usageDisplay: UsageDisplay;
  /** How much of the thinking and of the actions is shown. */
  traces: TraceLevel;
  connectors: Connector[];
  skills: Skill[];
  /** Limits of the conversation on the screen, sent with its next message. */
  limits: ConversationLimits;
  /** How its model works: what the user chose here ('' for what suits the model), and what was used last. */
  regime: '' | 'strict' | 'libre';
  regimeUsed: WorkRegime | null;
  /** The conversation works in a folder of this computer. */
  inFolder: boolean;
  folder: FolderAccess | null;
  /** A folder to open: chosen by the user, or asked for by a conversation (`id`). */
  folderAsk: { path: string; id?: string } | null;
  /** « Réponse vérifiée », for this conversation. */
  verify: boolean;
  /** Written here while the model works, and not read by it yet. `held`: the answer ended badly, the user decides. */
  waiting: { id: string; text: string; held: boolean }[];
  /** Tools that have been working for minutes in this conversation. */
  longWork: LongWork[];
  /** The tile chosen on the home of Code: '' | app | site | design | slides | report */
  kind: string;
  /** Set by the app: the list that the server answered after a change. */
  setConnectors: (c: Connector[]) => void;
  /** Set by the app: opens Plug-ins on one of its tabs. */
  openPlugins: (tab: 'connectors' | 'skills') => void;
}

export const NO_LIMITS: ConversationLimits = { modelUsd: 0, perPayment: 0, payments: 0 };
export const DEFAULT_USAGE_DISPLAY: UsageDisplay = { currency: 'USD', eurPerUsd: 0.92, showWidget: true, widgetCollapsed: false };

/** The costs are shown in the currency the user picked, else in the one of the language. Same rule as server/ai/money.mjs. */
export function usageDisplayOf(stored: Partial<UsageDisplay> | null | undefined, lang: string): UsageDisplay {
  const d = { ...DEFAULT_USAGE_DISPLAY, ...stored };
  return { ...d, currency: d.currencyChosen || stored?.currency === 'EUR' ? d.currency : lang === 'en' ? 'USD' : 'EUR' };
}

/** `answers`: whether its server still does; null when it cannot be asked. */
export type LongWork = { id: string; conversationId: string; name: string; lasted: number; answers: boolean | null };
export const NO_LONG_WORK: LongWork[] = [];

let state: AppStoreState = { models: [], providerStatus: [], subscriptions: [], modelDefaults: { any: '', local: '', cloud: '' }, modelsLoading: false, usage: null, usageDisplay: DEFAULT_USAGE_DISPLAY, traces: 'summary', limits: NO_LIMITS, regime: '', regimeUsed: null, inFolder: false, folder: null, folderAsk: null, verify: false, waiting: [], longWork: NO_LONG_WORK, kind: '', connectors: [], skills: [], setConnectors: () => {}, openPlugins: () => {} };
const listeners = new Set<() => void>();

export const appStore = {
  get: () => state,
  set(patch: Partial<AppStoreState>) {
    state = { ...state, ...patch };
    listeners.forEach((l) => l());
  },
  subscribe(l: () => void) {
    listeners.add(l);
    return () => listeners.delete(l);
  },
};

export function useAppStore<T>(selector: (s: AppStoreState) => T): T {
  return useSyncExternalStore(appStore.subscribe, () => selector(state));
}

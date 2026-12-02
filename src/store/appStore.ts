// Minimal shared store (no dependency): models, provider status, usage and
// display preferences. Components subscribe with useAppStore(selector).
// First step of moving state out of App.tsx.
import { useSyncExternalStore } from 'react';
import type { AIModel, ProviderStatus, UsageDisplay, UsageStats } from '../types';

export interface AppStoreState {
  models: AIModel[];
  providerStatus: ProviderStatus[];
  usage: UsageStats | null;
  usageDisplay: UsageDisplay;
}

export const DEFAULT_USAGE_DISPLAY: UsageDisplay = { currency: 'USD', eurPerUsd: 0.92, showWidget: true, widgetCollapsed: false };

let state: AppStoreState = { models: [], providerStatus: [], usage: null, usageDisplay: DEFAULT_USAGE_DISPLAY };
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

import { useT, tx } from '../i18n';
import { Slot } from '../extensions/registry';
import React from 'react';
import {
  PanelLeft,
  ChevronLeft,
  ChevronRight,
  MessageSquare,
  Code2,
  Minus,
  Square,
  X,
  Wifi,
} from 'lucide-react';
import type { AppMode } from '../types';

interface TopBarProps {
  sidebarOpen: boolean;
  onToggleSidebar: () => void;
  canGoBack: boolean;
  canGoForward: boolean;
  onBack: () => void;
  onForward: () => void;
  mode: AppMode;
  onChangeMode: (m: AppMode) => void;
  activeTitle?: string;
  isConnected?: boolean;
  remoteActive?: boolean;
  onOpenSettings: (tab?: string) => void;
}

export const TopBar: React.FC<TopBarProps> = ({
  sidebarOpen,
  onToggleSidebar,
  canGoBack,
  canGoForward,
  onBack,
  onForward,
  mode,
  onChangeMode,
  activeTitle,
  isConnected = true,
  remoteActive = false,
  onOpenSettings,
}) => {
  const bridge = typeof window !== 'undefined' ? (window as any).electronAPI : null;
  // macOS uses the native traffic lights (titleBarStyle: hiddenInset).
  const isElectron = Boolean(bridge) && bridge.platform !== 'darwin';

  const t = useT();
  return (
    <header data-ol-slot="chat.header" className="h-11 shrink-0 flex items-center justify-between px-3 border-b border-[var(--bg-surface)] bg-[var(--bg-main)] select-none drag-region">
      {/* Left navigation */}
      <div className="flex items-center gap-1 no-drag">
        <Slot id="chat.header" as="span" className="flex items-center gap-1" />
        <button
          onClick={onToggleSidebar}
          title={sidebarOpen ? t('top.hideSidebar') : t('top.showSidebar')}
          className="p-1.5 rounded-lg text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-surface)] transition-colors"
        >
          <PanelLeft className="w-4 h-4" />
        </button>
        <button
          onClick={onBack}
          disabled={!canGoBack}
          title={t('top.back')}
          className="p-1.5 rounded-lg text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-surface)] disabled:opacity-30 disabled:pointer-events-none transition-colors"
        >
          <ChevronLeft className="w-4 h-4" />
        </button>
        <button
          onClick={onForward}
          disabled={!canGoForward}
          title={t('top.forward')}
          className="p-1.5 rounded-lg text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-surface)] disabled:opacity-30 disabled:pointer-events-none transition-colors"
        >
          <ChevronRight className="w-4 h-4" />
        </button>

        {/* Chat / Code lives in the sidebar; shown here only while the sidebar is hidden. */}
        {!sidebarOpen && (
        <div role="group" aria-label={t('top.mode')} className="flex items-center gap-0.5 ml-2" data-testid="mode-switcher-top">
          {(
            [
              ['chat', <MessageSquare key="i" className="w-4 h-4" aria-hidden="true" />, t('top.modeChat')],
              ['code', <Code2 key="i" className="w-4 h-4" aria-hidden="true" />, t('top.modeCode')],
            ] as const
          ).map(([m, icon, label]) => (
            <button
              key={m}
              onClick={() => onChangeMode(m)}
              title={label}
              aria-label={label}
              aria-pressed={mode === m}
              data-testid={`mode-top-${m}`}
              className={`p-1.5 rounded-lg transition-colors ${
                mode === m
                  ? 'bg-[var(--bg-surface)] text-[var(--text-primary)]'
                  : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-surface)]'
              }`}
            >
              {icon}
            </button>
          ))}
        </div>
        )}

        {activeTitle && (
          <span className="ml-2 text-xs font-medium text-[var(--text-secondary)] truncate max-w-[260px]">
            {activeTitle}
          </span>
        )}
      </div>

      {/* Right: status + window controls */}
      <div className="flex items-center gap-2 no-drag">
        {remoteActive && (
          <button
            onClick={() => onOpenSettings('remote')}
            className="flex items-center gap-1 px-2 py-0.5 rounded-md text-[11px] font-medium text-[var(--warning)] border border-amber-500/40 bg-amber-500/10"
            title={tx('Le contrôle à distance est actif : des appareils appairés peuvent accéder à OpenLab', 'Remote control is on: paired devices can reach OpenLab')}
          >
            {tx('Accès distant actif', 'Remote access on')}
          </button>
        )}
        <div
          className="flex items-center gap-1 text-[11px] text-[var(--text-muted)] mr-1"
          title={isConnected ? t('top.online') : t('top.offline')}
        >
          <Wifi className={`w-3.5 h-3.5 ${isConnected ? 'text-[var(--success)]' : 'text-[var(--danger)]'}`} />
        </div>

        {isElectron && (
          <div className="flex items-center ml-2 border-l border-[var(--bg-surface-hover)] pl-2 gap-0.5">
            <button
              onClick={() => (window as any).electronAPI.minimize()}
              className="p-1.5 rounded hover:bg-[var(--bg-surface)] text-[var(--text-secondary)]"
              title={t('top.minimize')}
            >
              <Minus className="w-3.5 h-3.5" />
            </button>
            <button
              onClick={() => (window as any).electronAPI.maximize()}
              className="p-1.5 rounded hover:bg-[var(--bg-surface)] text-[var(--text-secondary)]"
              title={t('top.maximize')}
            >
              <Square className="w-3 h-3" />
            </button>
            <button
              onClick={() => (window as any).electronAPI.close()}
              className="p-1.5 rounded hover:bg-red-500/20 hover:text-[var(--danger)] text-[var(--text-secondary)]"
              title={t('top.close')}
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        )}
      </div>
    </header>
  );
};

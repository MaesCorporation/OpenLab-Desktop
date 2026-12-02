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

  return (
    <header className="h-11 shrink-0 flex items-center justify-between px-3 border-b border-[#252525] bg-[#191919] select-none drag-region">
      {/* Left navigation */}
      <div className="flex items-center gap-1 no-drag">
        <button
          onClick={onToggleSidebar}
          title={sidebarOpen ? 'Masquer la barre latérale' : 'Afficher la barre latérale'}
          className="p-1.5 rounded-lg text-[#a1a1aa] hover:text-[#ececec] hover:bg-[#262626] transition-colors"
        >
          <PanelLeft className="w-4 h-4" />
        </button>
        <button
          onClick={onBack}
          disabled={!canGoBack}
          title="Précédent"
          className="p-1.5 rounded-lg text-[#a1a1aa] hover:text-[#ececec] hover:bg-[#262626] disabled:opacity-30 disabled:pointer-events-none transition-colors"
        >
          <ChevronLeft className="w-4 h-4" />
        </button>
        <button
          onClick={onForward}
          disabled={!canGoForward}
          title="Suivant"
          className="p-1.5 rounded-lg text-[#a1a1aa] hover:text-[#ececec] hover:bg-[#262626] disabled:opacity-30 disabled:pointer-events-none transition-colors"
        >
          <ChevronRight className="w-4 h-4" />
        </button>

        {activeTitle && (
          <span className="ml-2 text-xs font-medium text-[#a1a1aa] truncate max-w-[260px]">
            {activeTitle}
          </span>
        )}
      </div>

      {/* Right Mode Switcher + Window Controls */}
      <div className="flex items-center gap-2 no-drag">
        {remoteActive && (
          <button
            onClick={() => onOpenSettings('remote')}
            className="flex items-center gap-1 px-2 py-0.5 rounded-md text-[11px] font-medium text-amber-300 border border-amber-500/40 bg-amber-500/10"
            title="Le contrôle à distance est actif : des appareils appairés peuvent accéder à OpenLab"
          >
            Accès distant actif
          </button>
        )}
        <div
          className="flex items-center gap-1 text-[11px] text-[#71717a] mr-1"
          title={isConnected ? 'Serveur local & WebSocket synchronisés' : 'Hors ligne'}
        >
          <Wifi className={`w-3.5 h-3.5 ${isConnected ? 'text-emerald-400' : 'text-red-400'}`} />
        </div>

        {/* Chat / Code Mode Switcher */}
        <div className="flex items-center bg-[#141414] border border-[#2d2d2d] rounded-lg p-0.5">
          <button
            onClick={() => onChangeMode('chat')}
            className={`flex items-center gap-1.5 px-2.5 py-1 rounded-md text-xs font-medium transition-all ${
              mode === 'chat'
                ? 'bg-[#262626] text-[#ececec] shadow-sm'
                : 'text-[#888888] hover:text-[#cccccc]'
            }`}
          >
            <MessageSquare className="w-3.5 h-3.5" />
            <span>Chat</span>
          </button>
          <button
            onClick={() => onChangeMode('code')}
            className={`flex items-center gap-1.5 px-2.5 py-1 rounded-md text-xs font-medium transition-all ${
              mode === 'code'
                ? 'bg-[#262626] text-[#D97757] shadow-sm'
                : 'text-[#888888] hover:text-[#cccccc]'
            }`}
          >
            <Code2 className="w-3.5 h-3.5" />
            <span>Code</span>
          </button>
        </div>

        {isElectron && (
          <div className="flex items-center ml-2 border-l border-[#2a2a2a] pl-2 gap-0.5">
            <button
              onClick={() => (window as any).electronAPI.minimize()}
              className="p-1.5 rounded hover:bg-[#262626] text-[#a1a1aa]"
              title="Réduire"
            >
              <Minus className="w-3.5 h-3.5" />
            </button>
            <button
              onClick={() => (window as any).electronAPI.maximize()}
              className="p-1.5 rounded hover:bg-[#262626] text-[#a1a1aa]"
              title="Agrandir"
            >
              <Square className="w-3 h-3" />
            </button>
            <button
              onClick={() => (window as any).electronAPI.close()}
              className="p-1.5 rounded hover:bg-red-500/20 hover:text-red-400 text-[#a1a1aa]"
              title="Fermer"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        )}
      </div>
    </header>
  );
};

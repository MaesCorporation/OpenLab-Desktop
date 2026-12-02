import React, { useState } from 'react';
import {
  Plus,
  Search,
  FolderKanban,
  Layers,
  Clock,
  Palette,
  Plug,
  MessageSquare,
  FileText,
  Code2,
  Settings,
  Trash2,
  ChevronDown,
} from 'lucide-react';
import type { Conversation, NavView, AppSettings } from '../types';
import { OpenLabLogo } from './OpenLabLogo';

interface SidebarProps {
  open: boolean;
  activeView: NavView;
  onSelectView: (view: NavView) => void;
  conversations: Conversation[];
  activeConversationId: string | null;
  onSelectConversation: (id: string) => void;
  onNewChat: () => void;
  onDeleteConversation: (id: string) => void;
  onOpenSearch: () => void;
  onOpenSettings: (tab?: string) => void;
  profile: AppSettings['profile'];
  /** Slot `sidebar.footer`: rendered just above the profile block (usage widget). */
  footerSlot?: React.ReactNode;
}

/** Up to two initials from a display name ("Ada Lovelace" → "AL"); empty → "?". */
function initialsOf(name: string): string {
  const parts = name.trim().split(/s+/).filter(Boolean);
  if (parts.length === 0) return '?';
  return parts
    .slice(0, 2)
    .map((p) => p[0]!.toUpperCase())
    .join('');
}

export const Sidebar: React.FC<SidebarProps> = ({
  open,
  activeView,
  onSelectView,
  conversations,
  activeConversationId,
  onSelectConversation,
  onNewChat,
  onDeleteConversation,
  onOpenSearch,
  onOpenSettings,
  profile,
  footerSlot,
}) => {
  const [showAll, setShowAll] = useState(false);

  if (!open) return null;

  const navItems: Array<{ id: NavView; label: string; icon: React.ReactNode }> = [
    { id: 'projects', label: 'Projets', icon: <FolderKanban className="w-4 h-4" /> },
    { id: 'artifacts', label: 'Artéfacts', icon: <Layers className="w-4 h-4" /> },
    { id: 'tasks', label: 'Tâches planifiées', icon: <Clock className="w-4 h-4" /> },
    { id: 'design', label: 'Design', icon: <Palette className="w-4 h-4" /> },
    { id: 'plugins', label: 'Plug-ins', icon: <Plug className="w-4 h-4" /> },
  ];

  const displayedConvs = showAll ? conversations : conversations.slice(0, 14);

  const getConvIcon = (c: Conversation) => {
    if (c.icon_type === 'task') return <Clock className="w-3.5 h-3.5 text-[#a1a1aa] shrink-0" />;
    if (c.icon_type === 'project' || c.project_id) return <FileText className="w-3.5 h-3.5 text-[#a1a1aa] shrink-0" />;
    if (c.mode === 'code') return <Code2 className="w-3.5 h-3.5 text-[#D97757] shrink-0" />;
    return <MessageSquare className="w-3.5 h-3.5 text-[#a1a1aa] shrink-0" />;
  };

  return (
    <aside className="w-[260px] shrink-0 h-full bg-[#141414] border-r border-[#242424] flex flex-col select-none">
      {/* Brand header */}
      <div className="h-11 px-3.5 flex items-center gap-2.5">
        <OpenLabLogo size={22} />
        <span className="font-editorial text-[17px] font-medium tracking-tight text-[#ececec]">
          OpenLab
        </span>
        <span className="ml-auto text-[10px] px-1.5 py-0.5 rounded bg-[#222222] text-[#a1a1aa] border border-[#303030]">
          Local
        </span>
      </div>

      {/* Quick Actions */}
      <div className="px-2.5 space-y-0.5 mt-1">
        <button
          onClick={onNewChat}
          className="w-full flex items-center gap-2.5 px-2.5 py-2 rounded-lg text-[13px] font-medium text-[#ececec] bg-[#222222] hover:bg-[#2a2a2a] border border-[#303030] transition-colors"
        >
          <span className="w-5 h-5 rounded-md bg-[#D97757]/15 text-[#D97757] flex items-center justify-center">
            <Plus className="w-3.5 h-3.5" />
          </span>
          <span>Créer</span>
        </button>

        <button
          onClick={onOpenSearch}
          className="w-full flex items-center justify-between px-2.5 py-1.5 rounded-lg text-[13px] text-[#a1a1aa] hover:text-[#ececec] hover:bg-[#1e1e1e] transition-colors"
        >
          <span className="flex items-center gap-2.5">
            <Search className="w-4 h-4" />
            <span>Rechercher</span>
          </span>
          <kbd className="text-[10px] px-1.5 py-0.5 rounded bg-[#1f1f1f] border border-[#2d2d2d] text-[#71717a]">
            Ctrl+K
          </kbd>
        </button>
      </div>

      {/* Navigation Sections */}
      <nav className="px-2.5 mt-2 space-y-0.5">
        {navItems.map((item) => {
          const isActive = activeView === item.id;
          return (
            <button
              key={item.id}
              onClick={() => onSelectView(item.id)}
              className={`w-full flex items-center gap-2.5 px-2.5 py-1.5 rounded-lg text-[13px] transition-colors ${
                isActive
                  ? 'bg-[#262626] text-[#ececec] font-medium'
                  : 'text-[#a1a1aa] hover:text-[#ececec] hover:bg-[#1e1e1e]'
              }`}
            >
              <span className={isActive ? 'text-[#D97757]' : ''}>{item.icon}</span>
              <span>{item.label}</span>
            </button>
          );
        })}
      </nav>

      {/* Recents */}
      <div className="mt-4 px-3.5 flex items-center justify-between">
        <span className="text-[11px] font-medium uppercase tracking-wider text-[#71717a]">
          Récents
        </span>
        <span className="text-[11px] text-[#52525b]">{conversations.length}</span>
      </div>

      <div className="flex-1 overflow-y-auto px-2.5 mt-1.5 space-y-0.5">
        {displayedConvs.length === 0 ? (
          <div className="px-2.5 py-4 text-xs text-[#52525b] italic">
            Aucune discussion récente
          </div>
        ) : (
          displayedConvs.map((c) => {
            const isSelected = activeView === 'chat' && activeConversationId === c.id;
            return (
              <div
                key={c.id}
                onClick={() => onSelectConversation(c.id)}
                className={`group flex items-center gap-2 px-2.5 py-1.5 rounded-lg text-[13px] cursor-pointer transition-colors ${
                  isSelected
                    ? 'bg-[#262626] text-[#ececec]'
                    : 'text-[#a1a1aa] hover:text-[#ececec] hover:bg-[#1e1e1e]'
                }`}
              >
                {getConvIcon(c)}
                <span className="truncate flex-1">{c.title || 'Discussion'}</span>
                <button
                  onClick={(e) => {
                    e.stopPropagation();
                    onDeleteConversation(c.id);
                  }}
                  title="Supprimer"
                  className="opacity-0 group-hover:opacity-100 p-1 rounded hover:bg-[#333333] text-[#71717a] hover:text-red-400 transition-opacity"
                >
                  <Trash2 className="w-3 h-3" />
                </button>
              </div>
            );
          })
        )}

        {conversations.length > 14 && (
          <button
            onClick={() => setShowAll(!showAll)}
            className="w-full flex items-center gap-1.5 px-2.5 py-1.5 text-xs text-[#71717a] hover:text-[#ececec] transition-colors"
          >
            <ChevronDown className={`w-3.5 h-3.5 transition-transform ${showAll ? 'rotate-180' : ''}`} />
            <span>{showAll ? 'Réduire' : 'Tout afficher'}</span>
          </button>
        )}
      </div>

      {footerSlot}

      {/* User Profile & Settings Footer */}
      <div className="p-2.5 border-t border-[#242424] flex items-center gap-2">
        <button
          onClick={() => onOpenSettings('account')}
          className="flex-1 flex items-center gap-2.5 px-2 py-1.5 rounded-lg hover:bg-[#1e1e1e] transition-colors text-left min-w-0"
        >
          <div
            className="w-7 h-7 rounded-full flex items-center justify-center text-xs font-semibold text-white shrink-0"
            style={{ backgroundColor: profile?.avatarColor || '#D97757' }}
          >
            {profile?.avatarInitials || initialsOf(profile?.fullName || profile?.nickname || '')}
          </div>
          <div className="min-w-0 flex-1">
            <div className="text-[13px] font-medium text-[#ececec] truncate">
              {profile?.fullName || profile?.nickname || 'Vous'}
            </div>
            <div className="text-[11px] text-[#71717a] truncate">Local & Multi-IA</div>
          </div>
        </button>

        <button
          onClick={() => onOpenSettings('account')}
          title="Paramètres"
          className="p-2 rounded-lg text-[#a1a1aa] hover:text-[#ececec] hover:bg-[#1e1e1e] transition-colors"
        >
          <Settings className="w-4 h-4" />
        </button>
      </div>
    </aside>
  );
};

import { Slot } from '../extensions/registry';
import React, { useState } from 'react';
import {
  Plus,
  Search,
  FolderKanban,
  Layers,
  Clock,
  Inbox,
  Target,
  Palette,
  Plug,
  MessageSquare,
  FileText,
  Code2,
  Trash2,
  ChevronDown,
  PanelLeftClose,
} from 'lucide-react';
import { useT } from '../i18n';
import { ProfileMenu } from './ProfileMenu';
import type { Conversation, NavView, AppSettings, AppMode } from '../types';
import { OpenLabLogo } from './OpenLabLogo';

interface SidebarProps {
  open: boolean;
  activeView: NavView;
  onSelectView: (view: NavView) => void;
  conversations: Conversation[];
  /** Requests and messages waiting for the user. */
  activityCount?: number;
  activeConversationId: string | null;
  onSelectConversation: (id: string) => void;
  onNewChat: () => void;
  onDeleteConversation: (id: string) => void;
  onOpenSearch: () => void;
  onOpenSettings: (tab?: string) => void;
  profile: AppSettings['profile'];
  /** Slot `sidebar.footer`: rendered just above the profile block (usage widget). */
  footerSlot?: React.ReactNode;
  onToggleSidebar?: () => void;
  onChangeLanguage?: (lang: 'fr' | 'en') => void;
  onLock?: () => void;
  mode: AppMode;
  onChangeMode: (m: AppMode) => void;
}

/** Up to two initials from a display name ("Ada Lovelace" → "AL"); empty → "?". */
function initialsOf(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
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
  activityCount = 0,
  activeConversationId,
  onSelectConversation,
  onNewChat,
  onDeleteConversation,
  onOpenSearch,
  onOpenSettings,
  profile,
  footerSlot,
  onToggleSidebar,
  onChangeLanguage,
  onLock,
  mode,
  onChangeMode,
}) => {
  const [showAll, setShowAll] = useState(false);
  const t = useT();

  if (!open) return null;

  const navItems: Array<{ id: NavView; label: string; icon: React.ReactNode }> = [
    { id: 'projects', label: t('sidebar.projects'), icon: <FolderKanban className="w-4 h-4" /> },
    { id: 'artifacts', label: t('sidebar.artifacts'), icon: <Layers className="w-4 h-4" /> },
    { id: 'activity', label: t('sidebar.activity'), icon: <Inbox className="w-4 h-4" /> },
    { id: 'goals', label: t('sidebar.goals'), icon: <Target className="w-4 h-4" /> },
    { id: 'tasks', label: t('sidebar.tasks'), icon: <Clock className="w-4 h-4" /> },
    { id: 'design', label: t('sidebar.design'), icon: <Palette className="w-4 h-4" /> },
    { id: 'plugins', label: t('sidebar.plugins'), icon: <Plug className="w-4 h-4" /> },
  ];

  const displayedConvs = showAll ? conversations : conversations.slice(0, 14);

  const getConvIcon = (c: Conversation) => {
    if (c.icon_type === 'task') return <Clock className="w-3.5 h-3.5 text-[var(--text-secondary)] shrink-0" />;
    if (c.icon_type === 'project' || c.project_id) return <FileText className="w-3.5 h-3.5 text-[var(--text-secondary)] shrink-0" />;
    if (c.mode === 'code') return <Code2 className="w-3.5 h-3.5 text-[var(--accent)] shrink-0" />;
    return <MessageSquare className="w-3.5 h-3.5 text-[var(--text-secondary)] shrink-0" />;
  };

  return (
    <aside data-ol-slot="sidebar" className="w-[260px] shrink-0 h-full bg-[var(--bg-sidebar)] border-r border-[var(--bg-surface)] flex flex-col select-none">
      {/* Brand header */}
      <div data-ol-slot="sidebar.header" className="h-11 px-3.5 flex items-center gap-2.5">
        <OpenLabLogo size={22} />
        <span className="font-editorial text-[17px] font-medium tracking-tight text-[var(--text-primary)]">
          OpenLab
        </span>
        <span className="ml-auto text-[10px] px-1.5 py-0.5 rounded-md bg-[var(--bg-elevated)] text-[var(--text-secondary)] border border-[var(--border-subtle)]">
          {t('sidebar.local')}
        </span>
        {onToggleSidebar && (
          <button
            onClick={onToggleSidebar}
            title={t('sidebar.collapse')}
            aria-label={t('sidebar.collapse')}
            className="p-1.5 rounded-lg text-[var(--text-muted)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-elevated)]"
          >
            <PanelLeftClose className="w-4 h-4" aria-hidden="true" />
          </button>
        )}
      </div>

      {/* Chat / Code, at the top of the sidebar */}
      <div className="px-2.5 mt-1">
        <div role="group" aria-label={t('top.mode')} className="flex p-0.5 rounded-lg bg-[var(--bg-main)] border border-[var(--border-subtle)]" data-testid="mode-switcher">
          {(
            [
              ['chat', <MessageSquare key="i" className="w-3.5 h-3.5" aria-hidden="true" />, t('top.modeChat'), 'Chat'],
              ['code', <Code2 key="i" className="w-3.5 h-3.5" aria-hidden="true" />, t('top.modeCode'), 'Code'],
            ] as const
          ).map(([m, icon, label, short]) => (
            <button
              key={m}
              onClick={() => onChangeMode(m)}
              title={label}
              aria-pressed={mode === m}
              data-testid={`mode-${m}`}
              className={`flex-1 flex items-center justify-center gap-1.5 py-1.5 rounded-md text-[13px] font-medium transition-colors ${
                mode === m
                  ? 'bg-[var(--bg-elevated)] text-[var(--text-primary)] shadow-sm'
                  : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
              }`}
            >
              {icon}
              <span>{short}</span>
            </button>
          ))}
        </div>
      </div>

      {/* Quick Actions */}
      <div className="px-2.5 space-y-0.5 mt-2">
        <button
          onClick={onNewChat}
          className="w-full flex items-center gap-2.5 px-2.5 py-2 rounded-lg text-[13px] font-medium text-[var(--text-primary)] bg-[var(--bg-elevated)] hover:bg-[var(--bg-surface-hover)] border border-[var(--bg-surface-hover)] transition-colors"
        >
          <span className="w-5 h-5 rounded-md bg-[var(--accent)]/15 text-[var(--accent)] flex items-center justify-center">
            <Plus className="w-3.5 h-3.5" />
          </span>
          <span>{t('sidebar.new')}</span>
        </button>

        <button
          onClick={onOpenSearch}
          className="w-full flex items-center justify-between px-2.5 py-1.5 rounded-lg text-[13px] text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-elevated)] transition-colors"
        >
          <span className="flex items-center gap-2.5">
            <Search className="w-4 h-4" />
            <span>{t('sidebar.search')}</span>
          </span>
          <kbd className="text-[10px] px-1.5 py-0.5 rounded bg-[var(--bg-elevated)] border border-[var(--bg-surface-hover)] text-[var(--text-muted)]">
            Ctrl+K
          </kbd>
        </button>
      </div>

      {/* Navigation Sections */}
      <nav data-ol-slot="sidebar.nav" className="px-2.5 mt-2 space-y-0.5">
        {navItems.map((item) => {
          const isActive = activeView === item.id;
          return (
            <button
              key={item.id}
              onClick={() => onSelectView(item.id)}
              className={`w-full flex items-center gap-2.5 px-2.5 py-1.5 rounded-lg text-[13px] transition-colors ${
                isActive
                  ? 'bg-[var(--bg-surface)] text-[var(--text-primary)] font-medium'
                  : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-elevated)]'
              }`}
            >
              <span className={isActive ? 'text-[var(--accent)]' : ''}>{item.icon}</span>
              <span>{item.label}</span>
              {item.id === 'activity' && activityCount > 0 && (
                <span data-testid="activity-count" className="ml-auto min-w-5 px-1.5 rounded-full bg-[var(--accent)] text-[var(--accent-fg)] text-[11px] text-center font-medium">
                  {activityCount > 99 ? '99+' : activityCount}
                </span>
              )}
            </button>
          );
        })}
      </nav>

      {/* Recents */}
      <Slot id="sidebar.sections" className="mt-3 px-2.5" />
      <div data-ol-slot="sidebar.recents" className="mt-4 px-3.5 flex items-center justify-between">
        <span className="text-[11px] font-medium uppercase tracking-wider text-[var(--text-muted)]">
          {t('sidebar.recents')}
        </span>
        <span className="text-[11px] text-[var(--text-muted)]">{conversations.length}</span>
      </div>

      <div className="flex-1 overflow-y-auto px-2.5 mt-1.5 space-y-0.5">
        {displayedConvs.length === 0 ? (
          <div className="px-2.5 py-4 text-xs text-[var(--text-muted)] italic">
            {t('sidebar.noRecents')}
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
                    ? 'bg-[var(--bg-surface)] text-[var(--text-primary)]'
                    : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-elevated)]'
                }`}
              >
                {getConvIcon(c)}
                <span className="truncate flex-1">{c.title || 'Discussion'}</span>
                <button
                  onClick={(e) => {
                    e.stopPropagation();
                    onDeleteConversation(c.id);
                  }}
                  title={t('sidebar.delete')}
                  aria-label={t('sidebar.delete')}
                  className="opacity-0 group-hover:opacity-100 p-1 rounded hover:bg-[var(--border-subtle)] text-[var(--text-muted)] hover:text-[var(--danger)] transition-opacity"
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
            className="w-full flex items-center gap-1.5 px-2.5 py-1.5 text-xs text-[var(--text-muted)] hover:text-[var(--text-primary)] transition-colors"
          >
            <ChevronDown className={`w-3.5 h-3.5 transition-transform ${showAll ? 'rotate-180' : ''}`} />
            <span>{showAll ? t('sidebar.showLess') : t('sidebar.showAll')}</span>
          </button>
        )}
      </div>

      {footerSlot}
      <Slot id="sidebar.footer" />

      {/* Profile: opens the menu (settings, usage, shortcuts, language, help, about) */}
      <div className="p-2.5 border-t border-[var(--border-subtle)]">
        <ProfileMenu
          name={profile?.fullName || profile?.nickname || t('sidebar.you')}
          initials={profile?.avatarInitials || initialsOf(profile?.fullName || profile?.nickname || '')}
          avatarColor={profile?.avatarColor || ''}
          onOpenSettings={onOpenSettings}
          onChangeLanguage={onChangeLanguage}
          onLock={onLock}
        />
      </div>
    </aside>
  );
};

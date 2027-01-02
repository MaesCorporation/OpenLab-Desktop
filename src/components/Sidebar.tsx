import { Slot } from '../extensions/registry';
import React, { useEffect, useRef, useState } from 'react';
import {
  ChartNoAxesColumn,
  Bot,
  Brain,
  ChevronDown,
  Clock,
  Code2,
  FileText,
  Folder,
  FolderKanban,
  Inbox,
  Layers,
  MessageSquare,
  PanelLeftClose,
  PanelLeftOpen,
  Pause,
  Pin,
  PinOff,
  Play,
  Plug,
  Plus,
  Search,
  Trash2,
} from 'lucide-react';
import { tx, useT } from '../i18n';
import { formatCombo, resolveShortcuts, useShortcutOverrides } from '../shortcuts';
import { ProfileMenu } from './ProfileMenu';
import type { Conversation, NavView, AppSettings, AppMode, Project } from '../types';
import { OpenLabLogo } from './OpenLabLogo';
import { AgentAvatar } from './agents/shared';
import { baseName } from './FolderAccess';
import { ProjectIcon } from './projects/shared';
import { btn, CountBadge } from './ui';

const MIN = 220;
const MAX = 400;
const SIZE_KEY = 'openlab_sidebar_width';
const RECENT = 14;
const PROJECTS = 5;
const PROJECTS_KEY = 'openlab_sidebar_projects';

interface SidebarProps {
  /** false: only the icons (nothing at all on a narrow screen). */
  open: boolean;
  activeView: NavView;
  onSelectView: (view: NavView) => void;
  onNewAgent: () => void;
  projects: Project[];
  openProjectId: string | null;
  onOpenProject: (id: string | null) => void;
  onNewProject: () => void;
  conversations: Conversation[];
  /** Conversations that wait for an answer of the user, and those being answered. */
  busy?: { asks: string[]; running: string[] };
  /** Requests and messages waiting for the user. */
  activityCount?: number;
  activeConversationId: string | null;
  onSelectConversation: (id: string) => void;
  /** In Code, a session can start in a folder already used: it is asked for again. */
  onNewChat: (folder?: string) => void;
  onDeleteConversation: (id: string) => void;
  onPinConversation: (id: string, pinned: boolean) => void;
  onOpenSearch: () => void;
  onOpenSettings: (tab?: string) => void;
  profile: AppSettings['profile'];
  onToggleSidebar: () => void;
  onChangeLanguage?: (lang: 'fr' | 'en') => void;
  onLock?: () => void;
  mode: AppMode;
  onChangeMode: (m: AppMode) => void;
  /** State of the local engine, said in one line at the bottom. */
  engine: { connected: boolean; paused: boolean; running: number; model: string; isLocal: boolean; localOnly: boolean };
  onTogglePause?: () => void;
}

/** Up to two initials from a display name ("Ada Lovelace" → "AL"); empty → "?". */
export function initialsOf(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return '?';
  return parts
    .slice(0, 2)
    .map((p) => p[0]!.toUpperCase())
    .join('');
}

const clampWidth = (n: number) => Math.min(MAX, Math.max(MIN, Math.round(n) || 260));

const row = 'rounded-[var(--radius-control)] text-[13px] transition-colors';
const idle = 'text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-elevated)]';
const selected = 'bg-[var(--bg-surface)] text-[var(--text-primary)] font-medium';

export const Sidebar: React.FC<SidebarProps> = ({
  open,
  activeView,
  onSelectView,
  onNewAgent,
  projects,
  openProjectId,
  onOpenProject,
  onNewProject,
  conversations,
  busy,
  activityCount = 0,
  activeConversationId,
  onSelectConversation,
  onNewChat,
  onDeleteConversation,
  onPinConversation,
  onOpenSearch,
  onOpenSettings,
  profile,
  onToggleSidebar,
  onChangeLanguage,
  onLock,
  mode,
  onChangeMode,
  engine,
  onTogglePause,
}) => {
  const [showAll, setShowAll] = useState(false);
  const [showProjects, setShowProjects] = useState(() => localStorage.getItem(PROJECTS_KEY) !== 'closed');
  const [width, setWidth] = useState(() => clampWidth(Number(localStorage.getItem(SIZE_KEY)) || 260));
  const widthRef = useRef(width);
  widthRef.current = width;
  const t = useT();
  const keys = resolveShortcuts(useShortcutOverrides());

  useEffect(() => {
    const id = setTimeout(() => localStorage.setItem(SIZE_KEY, String(width)), 200);
    return () => clearTimeout(id);
  }, [width]);

  const drag = (e: React.PointerEvent) => {
    e.preventDefault();
    const from = e.clientX;
    const start = widthRef.current;
    const move = (ev: PointerEvent) => setWidth(clampWidth(start + ev.clientX - from));
    const up = () => {
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', up);
      document.body.style.cursor = '';
    };
    document.body.style.cursor = 'col-resize';
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
  };

  const code = mode === 'code';
  const newLabel = code ? tx('Nouvelle session', 'New session') : t('sidebar.new');
  const allItems: Array<{ id: NavView; label: string; icon: React.ReactNode; hint?: string }> = [
    { id: 'agents', label: t('sidebar.agents'), icon: <Bot className="w-4 h-4" />, hint: keys.agents },
    { id: 'activity', label: t('sidebar.activity'), icon: <Inbox className="w-4 h-4" />, hint: keys.activity },
    { id: 'projects', label: t('sidebar.projects'), icon: <FolderKanban className="w-4 h-4" /> },
    { id: 'tasks', label: t('sidebar.tasks'), icon: <Clock className="w-4 h-4" /> },
    { id: 'artifacts', label: t('sidebar.artifacts'), icon: <Layers className="w-4 h-4" /> },
    { id: 'goals', label: t('sidebar.goals'), icon: <Brain className="w-4 h-4" />, hint: keys.memory },
    { id: 'plugins', label: t('sidebar.plugins'), icon: <Plug className="w-4 h-4" /> },
  ];
  // Code holds what serves a session, and the projects and the Library as in Chat. What waits for the user is never hidden.
  const navItems = code ? allItems.filter((i) => i.id === 'projects' || i.id === 'tasks' || i.id === 'artifacts' || i.id === 'plugins' || (i.id === 'activity' && activityCount > 0)) : allItems;
  const tip = (label: string, combo?: string) => (combo ? `${label} (${formatCombo(combo)})` : label);

  const profileMenu = (
    <ProfileMenu
      compact={!open}
      name={profile?.fullName || profile?.nickname || t('sidebar.you')}
      initials={profile?.avatarInitials || initialsOf(profile?.fullName || profile?.nickname || '')}
      avatarColor={profile?.avatarColor || ''}
      onOpenSettings={onOpenSettings}
      onChangeLanguage={onChangeLanguage}
      onLock={onLock}
    />
  );
  const state = !engine.connected
    ? { text: tx('Moteur injoignable', 'Engine unreachable'), dot: 'bg-[var(--danger)]' }
    : engine.paused
      ? { text: tx('Agents en pause', 'Agents paused'), dot: 'bg-[var(--warning)]' }
      : engine.running > 0
        ? { text: tx(`${engine.running} en cours`, `${engine.running} running`), dot: 'bg-[var(--success)]' }
        : { text: engine.localOnly ? tx('Local uniquement', 'Local only') : engine.isLocal ? 'Local' : tx('En ligne', 'Online'), dot: 'bg-[var(--success)]' };
  const pauseLabel = engine.paused ? tx('Relancer les agents', 'Start the agents again') : tx('Mettre tous les agents en pause', 'Pause all agents');

  // --- Icons only ---
  if (!open)
    return (
      <aside
        data-ol-slot="sidebar"
        data-testid="sidebar-rail"
        className="hidden sm:flex w-14 shrink-0 h-full bg-[var(--bg-sidebar)] border-r border-[var(--border-subtle)] flex-col items-center gap-0.5 py-2 select-none"
      >
        <button onClick={onToggleSidebar} title={tip(t('sidebar.expand'), keys.sidebar)} aria-label={t('sidebar.expand')} className={`${btn.icon} !w-9 !h-9`}>
          <PanelLeftOpen className="w-4 h-4" aria-hidden="true" />
        </button>
        <button onClick={() => onNewChat()} title={tip(newLabel, keys.newChat)} aria-label={newLabel} className={`${btn.icon} !w-9 !h-9`}>
          <Plus className="w-4 h-4" aria-hidden="true" />
        </button>
        <button onClick={onOpenSearch} title={tip(t('sidebar.search'), keys.search)} aria-label={t('sidebar.search')} className={`${btn.icon} !w-9 !h-9 mb-1.5`}>
          <Search className="w-4 h-4" aria-hidden="true" />
        </button>
        <nav data-ol-slot="sidebar.nav" aria-label={tx('Navigation principale', 'Main navigation')} className="flex flex-col gap-0.5">
          {navItems.map((item) => (
            <button
              key={item.id}
              onClick={() => onSelectView(item.id)}
              title={tip(item.label, item.hint)}
              aria-label={item.id === 'activity' && activityCount > 0 ? `${item.label} (${activityCount})` : item.label}
              aria-current={activeView === item.id ? 'page' : undefined}
              className={`relative w-9 h-9 flex items-center justify-center ${row} ${activeView === item.id ? selected : idle}`}
            >
              {item.icon}
              {item.id === 'activity' && activityCount > 0 && <span className="absolute top-1.5 right-1.5 w-2 h-2 rounded-full bg-[var(--accent)]" aria-hidden="true" />}
            </button>
          ))}
        </nav>
        <div className="mt-auto flex flex-col items-center gap-1">
          {onTogglePause && (
            <button onClick={onTogglePause} title={`${state.text} · ${tip(pauseLabel, keys.pause)}`} aria-label={pauseLabel} className={`${btn.icon} !w-9 !h-9 relative`}>
              {engine.paused ? <Play className="w-4 h-4" aria-hidden="true" /> : <Pause className="w-4 h-4" aria-hidden="true" />}
              <span className={`absolute bottom-1.5 right-1.5 w-1.5 h-1.5 rounded-full ${state.dot}`} aria-hidden="true" />
            </button>
          )}
          {profileMenu}
        </div>
      </aside>
    );

  const mine = conversations.filter((c) => (c.mode === 'code') === code);
  const displayed = showAll ? mine : mine.filter((c, i) => c.pinned || i < RECENT);
  // Code: one heading for each folder, the last one used first.
  const byFolder = new Map<string, Conversation[]>();
  if (code) for (const c of displayed) byFolder.set(c.folder || '', [...(byFolder.get(c.folder || '') || []), c]);

  const convIcon = (c: Conversation) => {
    if (c.agent_id && c.agent_name) return <AgentAvatar agent={{ name: c.agent_name, avatar: c.agent_avatar, status: c.agent_status }} size={20} />;
    const cls = 'w-3.5 h-3.5 mx-[3px] shrink-0';
    if (c.icon_type === 'task') return <Clock className={cls} aria-hidden="true" />;
    if (c.icon_type === 'project' || c.project_id) return <FileText className={cls} aria-hidden="true" />;
    if (c.mode === 'code') return <Code2 className={cls} aria-hidden="true" />;
    return <MessageSquare className={cls} aria-hidden="true" />;
  };

  const item = (c: Conversation) => {
              const isSelected = activeView === 'chat' && activeConversationId === c.id;
              const title = c.title || 'Discussion';
              const pin = t(c.pinned ? 'sidebar.unpin' : 'sidebar.pin');
              return (
                <li key={c.id} className={`group relative flex items-center ${row} ${isSelected ? selected : idle}`}>
                  <button
                    onClick={() => onSelectConversation(c.id)}
                    aria-current={isSelected ? 'page' : undefined}
                    title={title}
                    className="flex-1 min-w-0 flex items-center gap-2 px-2.5 py-1.5 rounded-[var(--radius-control)] text-left"
                  >
                    {convIcon(c)}
                    <span className={`truncate ${c.unread ? 'text-[var(--text-primary)] font-medium' : ''}`}>{title}</span>
                    {!isSelected && busy?.asks.includes(c.id) ? (
                      <span className="ml-auto w-2 h-2 shrink-0 rounded-full bg-[var(--warning)] group-hover:invisible" data-testid="conversation-asks" role="img" aria-label={tx('Attend votre réponse', 'Waits for your answer')} title={tx('Attend votre réponse', 'Waits for your answer')} />
                    ) : !isSelected && busy?.running.includes(c.id) ? (
                      <span className="ml-auto w-2 h-2 shrink-0 rounded-full bg-[var(--success)] animate-pulse group-hover:invisible" data-testid="conversation-running" role="img" aria-label={tx('En cours', 'Running')} title={tx('En cours', 'Running')} />
                    ) : null}
                    {Boolean(c.unread) && (
                      <span className="ml-auto group-hover:invisible">
                        <CountBadge n={c.unread!} label={tx(`${c.unread} message(s) non lu(s)`, `${c.unread} unread message(s)`)} testId="conversation-unread" />
                      </span>
                    )}
                    {!c.unread && c.pinned && <Pin className="w-3 h-3 ml-auto shrink-0 text-[var(--text-muted)] group-hover:invisible" aria-label={tx('Épinglée', 'Pinned')} />}
                  </button>
                  <span className="absolute right-0.5 flex rounded-[var(--radius-control)] bg-[var(--bg-surface)] opacity-0 group-hover:opacity-100 focus-within:opacity-100">
                    <button onClick={() => onPinConversation(c.id, !c.pinned)} title={pin} aria-label={`${pin} : ${title}`} className={btn.icon}>
                      {c.pinned ? <PinOff className="w-3.5 h-3.5" aria-hidden="true" /> : <Pin className="w-3.5 h-3.5" aria-hidden="true" />}
                    </button>
                    <button
                      onClick={() => onDeleteConversation(c.id)}
                      title={t('sidebar.delete')}
                      aria-label={`${t('sidebar.delete')} : ${title}`}
                      className={`${btn.icon} hover:!text-[var(--danger)]`}
                    >
                      <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                    </button>
                  </span>
                </li>
              );
  };

  return (
    <aside data-ol-slot="sidebar" style={{ width }} className="relative shrink-0 max-w-[85vw] h-full bg-[var(--bg-sidebar)] border-r border-[var(--border-subtle)] flex flex-col select-none">
      <div data-ol-slot="sidebar.header" className="h-11 shrink-0 px-3.5 flex items-center gap-2.5">
        <OpenLabLogo size={20} />
        <span className="font-editorial text-[17px] font-medium tracking-tight text-[var(--text-primary)]">OpenLab</span>
        <button onClick={onToggleSidebar} title={tip(t('sidebar.collapse'), keys.sidebar)} aria-label={t('sidebar.collapse')} className={`${btn.icon} ml-auto`}>
          <PanelLeftClose className="w-4 h-4" aria-hidden="true" />
        </button>
      </div>

      <div className="shrink-0 px-2.5">
        <div role="group" aria-label={t('top.mode')} className="flex p-0.5 rounded-[var(--radius-control)] bg-[var(--bg-elevated)]" data-testid="mode-switcher">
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
              className={`flex-1 flex items-center justify-center gap-1.5 py-1 rounded-md text-xs transition-colors ${
                mode === m ? 'bg-[var(--bg-surface-hover)] text-[var(--text-primary)] font-medium' : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
              }`}
            >
              {icon}
              <span>{short}</span>
            </button>
          ))}
        </div>
        <button
          onClick={() => onNewChat()}
          title={tip(newLabel, keys.newChat)}
          className={`mt-2 w-full flex items-center gap-2.5 px-2.5 py-1.5 ${row} text-[var(--text-primary)] font-medium hover:bg-[var(--bg-elevated)]`}
        >
          <Plus className="w-4 h-4" aria-hidden="true" />
          <span>{newLabel}</span>
        </button>
        <button onClick={onOpenSearch} className={`w-full flex items-center gap-2.5 px-2.5 py-1.5 ${row} ${idle}`}>
          <Search className="w-4 h-4" aria-hidden="true" />
          <span>{t('sidebar.search')}</span>
          <kbd className="ml-auto text-[11px] text-[var(--text-muted)]">{formatCombo(keys.search)}</kbd>
        </button>
      </div>

      <nav data-ol-slot="sidebar.nav" aria-label={tx('Navigation principale', 'Main navigation')} className="shrink-0 px-2.5 mt-3 space-y-px">
        {navItems.filter((item) => item.id !== 'projects').map((item) => {
          const isActive = activeView === item.id;
          return (
            <div key={item.id} className={`flex items-center ${row} ${isActive ? selected : idle}`}>
              <button
                onClick={() => onSelectView(item.id)}
                aria-current={isActive ? 'page' : undefined}
                title={item.hint ? tip(item.label, item.hint) : undefined}
                className="flex-1 min-w-0 flex items-center gap-2.5 px-2.5 py-1.5 rounded-[var(--radius-control)] text-left"
              >
                <span aria-hidden="true">{item.icon}</span>
                <span className="truncate">{item.label}</span>
                {item.id === 'activity' && activityCount > 0 && (
                  <span className="ml-auto">
                    <CountBadge n={activityCount} testId="activity-count" label={tx(`${activityCount} à traiter`, `${activityCount} to do`)} />
                  </span>
                )}
              </button>
              {item.id === 'agents' && (
                <button onClick={onNewAgent} title={t('sidebar.newAgent')} aria-label={t('sidebar.newAgent')} data-testid="new-agent" className={`${btn.icon} mr-0.5`}>
                  <Plus className="w-3.5 h-3.5" aria-hidden="true" />
                </button>
              )}
            </div>
          );
        })}
        <section data-testid="sidebar-projects" data-ol-slot="sidebar.projects" className="pt-3">
          <div className={`flex items-center ${row} ${activeView === 'projects' && !openProjectId ? selected : idle}`}>
            <button onClick={() => onSelectView('projects')} aria-current={activeView === 'projects' && !openProjectId ? 'page' : undefined} className="flex-1 min-w-0 px-2.5 py-1 rounded-[var(--radius-control)] text-left text-[11px] font-medium">
              {t('sidebar.projects')}
            </button>
            {projects.length > 0 && (
              <button
                onClick={() => {
                  localStorage.setItem(PROJECTS_KEY, showProjects ? 'closed' : 'open');
                  setShowProjects(!showProjects);
                }}
                aria-expanded={showProjects}
                aria-label={showProjects ? tx('Replier les projets', 'Collapse the projects') : tx('Déplier les projets', 'Expand the projects')}
                title={showProjects ? tx('Replier', 'Collapse') : tx('Déplier', 'Expand')}
                className={btn.icon}
              >
                <ChevronDown className={`w-3.5 h-3.5 transition-transform ${showProjects ? '' : '-rotate-90'}`} aria-hidden="true" />
              </button>
            )}
            <button onClick={onNewProject} title={tx('Nouveau projet', 'New project')} aria-label={tx('Nouveau projet', 'New project')} data-testid="sidebar-new-project" className={`${btn.icon} mr-0.5`}>
              <Plus className="w-3.5 h-3.5" aria-hidden="true" />
            </button>
          </div>
          {showProjects && projects.length > 0 && (
            <ul className="space-y-px">
              {projects
                .filter((p, i) => p.id === openProjectId || (p.status !== 'done' && i < PROJECTS))
                .map((p) => (
                  <li key={p.id}>
                    <button onClick={() => onOpenProject(p.id)} aria-current={openProjectId === p.id ? 'page' : undefined} title={p.goal || p.name} data-testid="sidebar-project" className={`w-full flex items-center gap-2.5 px-2.5 py-1.5 text-left ${row} ${openProjectId === p.id ? selected : idle}`}>
                      <ProjectIcon color={p.color} />
                      <span className="truncate">{p.name}</span>
                    </button>
                  </li>
                ))}
            </ul>
          )}
        </section>
      </nav>

      <Slot id="sidebar.sections" className="mt-3 px-2.5" />
      <h2 data-ol-slot="sidebar.recents" className="shrink-0 mt-4 px-5 text-[11px] font-medium text-[var(--text-muted)]">
        {code ? 'Sessions' : t('sidebar.recents')}
      </h2>

      <div className="flex-1 min-h-0 overflow-y-auto px-2.5 mt-1 pb-2" data-testid="recents">
        {displayed.length === 0 ? (
          <p className="px-2.5 py-2 text-xs text-[var(--text-muted)]">{code ? tx('Aucune session pour l’instant', 'No session yet') : t('sidebar.noRecents')}</p>
        ) : (
          [...(code ? byFolder : new Map([['', displayed]]))].map(([folder, list]) => (
            <section key={folder} data-testid={code ? 'folder-group' : undefined} className={code ? 'mb-2' : undefined}>
              {code && (
                <div className="group/folder flex items-center gap-2 pl-2.5 h-7 text-[11px] font-medium text-[var(--text-secondary)]" title={folder || undefined}>
                  <Folder className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                  <h3 className="min-w-0 flex-1 truncate">{folder ? baseName(folder) : tx('Sans dossier', 'No folder')}</h3>
                  {folder && (
                    <button onClick={() => onNewChat(folder)} title={tx('Nouvelle session dans ce dossier', 'New session in this folder')} aria-label={tx(`Nouvelle session dans ${baseName(folder)}`, `New session in ${baseName(folder)}`)} className={`${btn.icon} mr-0.5`}>
                      <Plus className="w-3.5 h-3.5" aria-hidden="true" />
                    </button>
                  )}
                </div>
              )}
              <ul className="space-y-px">{list.map(item)}</ul>
            </section>
          ))
        )}
        {mine.length > RECENT && (
          <button onClick={() => setShowAll(!showAll)} aria-expanded={showAll} className={`w-full flex items-center gap-1.5 px-2.5 py-1.5 ${row} !text-xs ${idle}`}>
            <ChevronDown className={`w-3.5 h-3.5 transition-transform ${showAll ? 'rotate-180' : ''}`} aria-hidden="true" />
            <span>{showAll ? t('sidebar.showLess') : `${t('sidebar.showAll')} (${mine.length})`}</span>
          </button>
        )}
      </div>

      <div className="shrink-0 border-t border-[var(--border-subtle)] pt-1.5">
        <Slot id="sidebar.footer" />
        <div className="flex items-center gap-2 pl-5 pr-3 text-[11px] text-[var(--text-secondary)]" data-testid="engine-state">
          <span className={`w-1.5 h-1.5 rounded-full shrink-0 ${state.dot}`} aria-hidden="true" />
          <span className="truncate" title={engine.model}>
            {state.text}
            {engine.model && <span className="text-[var(--text-muted)]"> · {engine.model}</span>}
          </span>
          {onTogglePause && (
            <button onClick={onTogglePause} title={tip(pauseLabel, keys.pause)} aria-label={pauseLabel} data-testid="pause-all" className={`${btn.icon} ml-auto`}>
              {engine.paused ? <Play className="w-3.5 h-3.5" aria-hidden="true" /> : <Pause className="w-3.5 h-3.5" aria-hidden="true" />}
            </button>
          )}
        </div>
        <div className="px-2.5 pb-2 pt-0.5">{profileMenu}</div>
      </div>

      <div
        role="separator"
        aria-orientation="vertical"
        aria-label={t('sidebar.resize')}
        aria-valuemin={MIN}
        aria-valuemax={MAX}
        aria-valuenow={width}
        tabIndex={0}
        data-testid="sidebar-resize"
        onPointerDown={drag}
        onDoubleClick={() => setWidth(260)}
        onKeyDown={(e) => {
          const step = { ArrowLeft: -16, ArrowRight: 16 }[e.key];
          if (!step) return;
          e.preventDefault();
          setWidth((w) => clampWidth(w + step));
        }}
        className="absolute inset-y-0 -right-1 w-2 cursor-col-resize hover:bg-[var(--border-strong)]/40 focus-visible:bg-[var(--focus)]"
      />
    </aside>
  );
};

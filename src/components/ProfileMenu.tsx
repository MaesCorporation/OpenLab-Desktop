import React, { useEffect, useRef, useState } from 'react';
import { Settings, BarChart3, Keyboard, Languages, HelpCircle, Info, Palette, Wand2, Lock, ChevronRight, Check, X } from 'lucide-react';
import { LANGS, getLang, useT } from '../i18n';
import { OpenLabLogo } from './OpenLabLogo';

const HELP_URL = 'https://github.com/MaesCorporation/OpenLab-Desktop#readme';

interface Props {
  name: string;
  initials: string;
  avatarColor: string;
  onOpenSettings: (tab?: string) => void;
  onChangeLanguage?: (lang: 'fr' | 'en') => void;
  onLock?: () => void;
}

const item =
  'w-full flex items-center gap-2.5 px-2.5 py-1.5 rounded-lg text-[13px] text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-surface-hover)] focus-visible:outline-2 focus-visible:outline-[var(--accent)]';

const Dialog: React.FC<{ title: string; onClose: () => void; children: React.ReactNode }> = ({ title, onClose, children }) => {
  const t = useT();
  useEffect(() => {
    const k = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', k);
    return () => window.removeEventListener('keydown', k);
  }, [onClose]);
  return (
    <div className="fixed inset-0 z-50 bg-black/60 flex items-center justify-center p-4" onClick={onClose}>
      <div
        role="dialog"
        aria-modal="true"
        aria-label={title}
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-md rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-elevated)] p-5 shadow-2xl"
      >
        <div className="flex items-center justify-between mb-3">
          <h2 className="text-sm font-semibold text-[var(--text-primary)]">{title}</h2>
          <button
            onClick={onClose}
            aria-label={t('common.close')}
            className="p-1 rounded-lg text-[var(--text-muted)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-surface-hover)]"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
        {children}
      </div>
    </div>
  );
};

export const ProfileMenu: React.FC<Props> = ({ name, initials, avatarColor, onOpenSettings, onChangeLanguage, onLock }) => {
  const t = useT();
  const [open, setOpen] = useState(false);
  const [langOpen, setLangOpen] = useState(false);
  const [dialog, setDialog] = useState<'shortcuts' | 'about' | null>(null);
  const [version, setVersion] = useState('');
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const close = (e: MouseEvent) => !ref.current?.contains(e.target as Node) && setOpen(false);
    const esc = (e: KeyboardEvent) => e.key === 'Escape' && setOpen(false);
    document.addEventListener('mousedown', close);
    window.addEventListener('keydown', esc);
    return () => {
      document.removeEventListener('mousedown', close);
      window.removeEventListener('keydown', esc);
    };
  }, [open]);

  useEffect(() => {
    const bridge = (window as any).electronAPI;
    if (dialog === 'about' && bridge?.getAppVersion) Promise.resolve(bridge.getAppVersion()).then((v: string) => setVersion(String(v || '')));
  }, [dialog]);

  const go = (fn: () => void) => () => {
    setOpen(false);
    setLangOpen(false);
    fn();
  };
  const isMac = typeof navigator !== 'undefined' && /Mac/.test(navigator.platform);
  const mod = isMac ? '⌘' : 'Ctrl';
  const shortcuts: [string, string][] = [
    [`${mod}+K`, t('shortcuts.search')],
    [`${mod}+N`, t('shortcuts.new')],
    [`${mod}+B`, t('shortcuts.sidebar')],
    [`${mod}+,`, t('shortcuts.settings')],
    [`${mod}+L`, t('shortcuts.lock')],
    ['Entrée / Enter', t('shortcuts.send')],
    ['Maj+Entrée / Shift+Enter', t('shortcuts.newline')],
    ['Échap / Esc', t('shortcuts.close')],
  ];

  return (
    <div ref={ref} className="relative">
      {open && (
        <div
          role="menu"
          aria-label={t('menu.open')}
          className="absolute bottom-full left-0 right-0 mb-2 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-elevated)] p-1 shadow-2xl z-40"
        >
          <button role="menuitem" className={item} onClick={go(() => onOpenSettings('account'))}>
            <Settings className="w-4 h-4" aria-hidden="true" /> {t('menu.settings')}
          </button>
          <button role="menuitem" className={item} onClick={go(() => onOpenSettings('appearance'))}>
            <Palette className="w-4 h-4" aria-hidden="true" /> {t('menu.appearance')}
          </button>
          <button role="menuitem" className={item} onClick={go(() => onOpenSettings('customize'))}>
            <Wand2 className="w-4 h-4" aria-hidden="true" /> {t('menu.customize')}
          </button>
          <button role="menuitem" className={item} onClick={go(() => onOpenSettings('usage'))}>
            <BarChart3 className="w-4 h-4" aria-hidden="true" /> {t('menu.usage')}
          </button>
          <button role="menuitem" className={item} onClick={go(() => setDialog('shortcuts'))}>
            <Keyboard className="w-4 h-4" aria-hidden="true" /> {t('menu.shortcuts')}
          </button>
          <div className="relative">
            <button role="menuitem" aria-haspopup="menu" aria-expanded={langOpen} className={item} onClick={() => setLangOpen(!langOpen)}>
              <Languages className="w-4 h-4" aria-hidden="true" /> {t('menu.language')}
              <ChevronRight className="w-3.5 h-3.5 ml-auto" aria-hidden="true" />
            </button>
            {langOpen && (
              <div
                role="menu"
                className="absolute left-full bottom-0 ml-1 w-40 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-elevated)] p-1 shadow-2xl"
              >
                {LANGS.map((l) => (
                  <button key={l.id} role="menuitemradio" aria-checked={getLang() === l.id} className={item} onClick={go(() => onChangeLanguage?.(l.id))}>
                    {l.label}
                    {getLang() === l.id && <Check className="w-3.5 h-3.5 ml-auto" aria-hidden="true" />}
                  </button>
                ))}
              </div>
            )}
          </div>
          <button role="menuitem" className={item} onClick={go(() => window.open(HELP_URL, '_blank', 'noopener'))}>
            <HelpCircle className="w-4 h-4" aria-hidden="true" /> {t('menu.help')}
          </button>
          <button role="menuitem" className={item} onClick={go(() => setDialog('about'))}>
            <Info className="w-4 h-4" aria-hidden="true" /> {t('menu.about')}
          </button>
          {onLock && (
            <>
              <div className="my-1 border-t border-[var(--border-subtle)]" />
              <button role="menuitem" className={item} onClick={go(onLock)}>
                <Lock className="w-4 h-4" aria-hidden="true" /> {t('menu.lock')}
              </button>
            </>
          )}
        </div>
      )}

      <button
        onClick={() => setOpen(!open)}
        aria-haspopup="menu"
        aria-expanded={open}
        aria-label={t('menu.open')}
        data-testid="profile-menu"
        className="w-full flex items-center gap-2.5 px-2 py-1.5 rounded-lg hover:bg-[var(--bg-elevated)] transition-colors text-left min-w-0"
      >
        <div
          className="w-7 h-7 rounded-full flex items-center justify-center text-xs font-semibold text-white shrink-0"
          style={{ backgroundColor: avatarColor || 'oklch(0.45 0 0)' }}
          aria-hidden="true"
        >
          {initials}
        </div>
        <div className="min-w-0 flex-1">
          <div className="text-[13px] font-medium text-[var(--text-primary)] truncate">{name}</div>
          <div className="text-[11px] text-[var(--text-muted)] truncate">{t('sidebar.subtitle')}</div>
        </div>
        <Settings className="w-4 h-4 text-[var(--text-muted)]" aria-hidden="true" />
      </button>

      {dialog === 'shortcuts' && (
        <Dialog title={t('shortcuts.title')} onClose={() => setDialog(null)}>
          <table className="w-full text-sm">
            <tbody>
              {shortcuts.map(([k, label]) => (
                <tr key={k} className="border-t border-[var(--border-subtle)] first:border-0">
                  <td className="py-1.5 text-[var(--text-secondary)]">{label}</td>
                  <td className="py-1.5 text-right">
                    <kbd className="text-[11px] px-1.5 py-0.5 rounded-md bg-[var(--bg-surface)] border border-[var(--border-subtle)] text-[var(--text-primary)] font-mono-code">
                      {k}
                    </kbd>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </Dialog>
      )}
      {dialog === 'about' && (
        <Dialog title={t('menu.about')} onClose={() => setDialog(null)}>
          <div className="flex items-center gap-3 mb-3">
            <OpenLabLogo size={36} />
            <div>
              <div className="text-base font-semibold text-[var(--text-primary)]">OpenLab</div>
              {version && <div className="text-xs text-[var(--text-muted)]">{t('about.version', { v: version })}</div>}
            </div>
          </div>
          <p className="text-sm text-[var(--text-secondary)]">{t('about.text')}</p>
        </Dialog>
      )}
    </div>
  );
};

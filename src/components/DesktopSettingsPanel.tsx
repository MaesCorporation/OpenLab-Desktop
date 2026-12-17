import React, { useEffect, useState } from 'react';
import { Download, RefreshCw } from 'lucide-react';

import { tx, txMap } from '../i18n';
interface DesktopSettings {
  minimizeToTray: boolean;
  launchAtLogin: boolean;
  startHidden: boolean;
  autoUpdate: boolean;
  talkShortcut: boolean;
}
interface UpdateState {
  status: 'idle' | 'disabled' | 'unavailable' | 'checking' | 'downloading' | 'up-to-date' | 'ready' | 'error';
  version: string;
  error: string;
  /** Known, app-written reasons are shown in the app language; other errors come from the updater as-is. */
  reason?: 'dev' | 'no-feed';
}

const STATUS = txMap({
  idle: ['En attente', 'Waiting'],
  disabled: ['Désactivées', 'Turned off'],
  unavailable: ['Indisponibles', 'Unavailable'],
  checking: ['Recherche en cours…', 'Checking…'],
  downloading: ['Téléchargement de la mise à jour…', 'Downloading the update…'],
  'up-to-date': ['OpenLab est à jour', 'OpenLab is up to date'],
  ready: ['Mise à jour prête', 'Update ready'],
  error: ['Erreur', 'Error'],
});
const REASON = txMap({
  dev: ['Mises à jour indisponibles en développement.', 'Updates are unavailable in development.'],
  'no-feed': ['Cette version n’a pas de source de mises à jour configurée.', 'This build has no update source configured.'],
});

/** Settings › Application de bureau (desktop app only). */
export const DesktopSettingsPanel: React.FC = () => {
  const bridge = (window as any).electronAPI;
  const [s, setS] = useState<DesktopSettings | null>(null);
  const [update, setUpdate] = useState<UpdateState | null>(null);
  const [version, setVersion] = useState('');
  const [talkTaken, setTalkTaken] = useState(false);

  useEffect(() => {
    if (!bridge?.getDesktopSettings) return;
    bridge.getDesktopSettings().then(setS);
    bridge.getUpdateStatus().then(setUpdate);
    bridge.getAppVersion().then(setVersion);
    return bridge.onUpdateStatus(setUpdate);
  }, [bridge]);

  if (!bridge?.getDesktopSettings) {
    return (
      <p className="text-xs text-[var(--text-muted)]">
        {tx('Ces réglages ne sont disponibles que dans l’application de bureau.', 'These settings are only available in the desktop app.')}
      </p>
    );
  }
  if (!s) return null;

  const set = async (patch: Partial<DesktopSettings>) => {
    const next = await bridge.setDesktopSettings(patch);
    if (patch.talkShortcut !== undefined) setTalkTaken(patch.talkShortcut && !next.talkShortcut);
    setS(next);
  };
  const row = (key: keyof DesktopSettings, label: string, help: string, disabled = false) => (
    <label className={`flex items-start gap-3 ${disabled ? 'opacity-50' : 'cursor-pointer'}`}>
      <input type="checkbox" checked={s[key]} disabled={disabled} onChange={(e) => set({ [key]: e.target.checked })} className="mt-0.5 accent-[var(--accent)]" />
      <span>
        <span className="text-[var(--text-primary)]">{label}</span>
        <span className="block text-[11px] text-[var(--text-muted)]">{help}</span>
      </span>
    </label>
  );

  return (
    <div className="p-4 rounded-[var(--radius-panel)] border border-[var(--border-subtle)] space-y-4 text-xs">
      <div className="text-sm font-medium text-[var(--text-primary)]">OpenLab {version && `v${version}`}</div>
      {row(
        'minimizeToTray',
        tx('Garder OpenLab dans la zone de notification à la fermeture', 'Keep OpenLab in the notification area when closed'),
        tx(
          'Fermer la fenêtre ne quitte pas l’application : les tâches planifiées continuent. Quitter depuis l’icône.',
          'Closing the window does not quit the app: scheduled tasks keep running. Quit from the icon.'
        )
      )}
      {row(
        'launchAtLogin',
        tx('Lancer OpenLab au démarrage de l’ordinateur', 'Start OpenLab when the computer starts'),
        tx(
          'Windows et macOS : élément de connexion du système. Linux : fichier ~/.config/autostart.',
          'Windows and macOS: system login item. Linux: ~/.config/autostart file.'
        )
      )}
      {row(
        'talkShortcut',
        tx(`Parler de n’importe où avec ${bridge.platform === 'darwin' ? 'Cmd' : 'Ctrl'} + Alt + Espace`, `Speak from anywhere with ${bridge.platform === 'darwin' ? 'Cmd' : 'Ctrl'} + Alt + Space`),
        talkTaken
          ? tx('Ce raccourci est déjà pris par un autre programme.', 'Another program already uses this shortcut.')
          : tx('Ouvre OpenLab et lance la dictée, ou la question suivante d’une conversation vocale. Désactivé au départ.', 'Opens OpenLab and starts dictation, or the next question of a voice conversation. Off at first.')
      )}
      {row(
        'startHidden',
        tx('Démarrer réduit dans la zone de notification', 'Start minimized to the notification area'),
        tx('Utile avec le lancement au démarrage.', 'Useful with start at login.'),
        !s.launchAtLogin
      )}
      <div className="pt-3 border-t border-[var(--border-subtle)] space-y-2">
        {row(
          'autoUpdate',
          tx('Mises à jour automatiques', 'Automatic updates'),
          tx(
            'Depuis les versions publiées sur GitHub (Releases). Désactivez-les pour ne jamais rien télécharger.',
            'From the versions published on GitHub (Releases). Turn them off to never download anything.'
          )
        )}
        {update && (
          <div className="flex flex-wrap items-center gap-2 text-[var(--text-secondary)]" aria-live="polite">
            <RefreshCw className={`w-3.5 h-3.5 ${update.status === 'checking' || update.status === 'downloading' ? 'animate-spin' : ''}`} aria-hidden="true" />
            <span>
              {STATUS[update.status] || update.status}
              {update.version ? ` (v${update.version})` : ''}
            </span>
            {update.error && <span className="text-[var(--text-muted)]">— {(update.reason && REASON[update.reason]) || update.error}</span>}
            {update.status === 'ready' && (
              <button
                onClick={() => bridge.installUpdate()}
                className="flex items-center gap-1 px-2.5 py-1 rounded-lg bg-[var(--accent)] text-[var(--accent-fg)]"
              >
                <Download className="w-3.5 h-3.5" aria-hidden="true" /> {tx('Redémarrer et installer', 'Restart and install')}
              </button>
            )}
          </div>
        )}
      </div>
    </div>
  );
};

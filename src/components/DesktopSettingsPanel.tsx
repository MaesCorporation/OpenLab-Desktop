import React, { useEffect, useState } from 'react';
import { Download, RefreshCw } from 'lucide-react';

interface DesktopSettings {
  minimizeToTray: boolean;
  launchAtLogin: boolean;
  startHidden: boolean;
  autoUpdate: boolean;
}
interface UpdateState {
  status: 'idle' | 'disabled' | 'unavailable' | 'checking' | 'downloading' | 'up-to-date' | 'ready' | 'error';
  version: string;
  error: string;
}

const STATUS: Record<string, string> = {
  idle: 'En attente',
  disabled: 'Désactivées',
  unavailable: 'Indisponibles',
  checking: 'Recherche en cours…',
  downloading: 'Téléchargement de la mise à jour…',
  'up-to-date': 'OpenLab est à jour',
  ready: 'Mise à jour prête',
  error: 'Erreur',
};

/** Settings › Application de bureau (desktop app only). */
export const DesktopSettingsPanel: React.FC = () => {
  const bridge = (window as any).electronAPI;
  const [s, setS] = useState<DesktopSettings | null>(null);
  const [update, setUpdate] = useState<UpdateState | null>(null);
  const [version, setVersion] = useState('');

  useEffect(() => {
    if (!bridge?.getDesktopSettings) return;
    bridge.getDesktopSettings().then(setS);
    bridge.getUpdateStatus().then(setUpdate);
    bridge.getAppVersion().then(setVersion);
    return bridge.onUpdateStatus(setUpdate);
  }, [bridge]);

  if (!bridge?.getDesktopSettings) {
    return <p className="text-xs text-[var(--text-muted)]">Ces réglages ne sont disponibles que dans l’application de bureau.</p>;
  }
  if (!s) return null;

  const set = async (patch: Partial<DesktopSettings>) => setS(await bridge.setDesktopSettings(patch));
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
    <div className="p-4 rounded-2xl bg-[var(--bg-surface)] border border-[var(--border-subtle)] space-y-4 text-xs">
      <div className="text-sm font-medium text-[var(--text-primary)]">OpenLab {version && `v${version}`}</div>
      {row('minimizeToTray', 'Garder OpenLab dans la zone de notification à la fermeture', 'Fermer la fenêtre ne quitte pas l’application : les tâches planifiées continuent. Quitter depuis l’icône.')}
      {row('launchAtLogin', 'Lancer OpenLab au démarrage de l’ordinateur', 'Windows et macOS : élément de connexion du système. Linux : fichier ~/.config/autostart.')}
      {row('startHidden', 'Démarrer réduit dans la zone de notification', 'Utile avec le lancement au démarrage.', !s.launchAtLogin)}
      <div className="pt-3 border-t border-[var(--border-subtle)] space-y-2">
        {row('autoUpdate', 'Mises à jour automatiques', 'Depuis les versions publiées sur GitHub (Releases). Désactivez-les pour ne jamais rien télécharger.')}
        {update && (
          <div className="flex flex-wrap items-center gap-2 text-[var(--text-secondary)]" aria-live="polite">
            <RefreshCw className={`w-3.5 h-3.5 ${update.status === 'checking' || update.status === 'downloading' ? 'animate-spin' : ''}`} aria-hidden="true" />
            <span>
              {STATUS[update.status] || update.status}
              {update.version ? ` (v${update.version})` : ''}
            </span>
            {update.error && <span className="text-[var(--text-muted)]">— {update.error}</span>}
            {update.status === 'ready' && (
              <button onClick={() => bridge.installUpdate()} className="flex items-center gap-1 px-2.5 py-1 rounded-lg bg-[var(--accent)] text-[var(--accent-fg)]">
                <Download className="w-3.5 h-3.5" aria-hidden="true" /> Redémarrer et installer
              </button>
            )}
          </div>
        )}
      </div>
    </div>
  );
};

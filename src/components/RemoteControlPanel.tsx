import React, { useEffect, useState } from 'react';
import { useSecureSurface } from '../extensions/registry';
import QRCode from 'qrcode';
import { AlertTriangle, Globe, Smartphone, Trash2, QrCode, Loader2, LogOut } from 'lucide-react';
import type { DeviceInfo, RemoteInfo } from '../types';
import { api } from '../services/api';

interface RemoteControlPanelProps {
  remoteInfo: RemoteInfo;
  onRemoteInfo: (info: RemoteInfo) => void;
  devices: DeviceInfo[];
  onDevices: (d: DeviceInfo[]) => void;
}

function formatDate(iso: string) {
  try {
    return new Date(iso).toLocaleString();
  } catch {
    return iso;
  }
}

export const RemoteControlPanel: React.FC<RemoteControlPanelProps> = ({ remoteInfo, onRemoteInfo, devices, onDevices }) => {
  const [pairing, setPairing] = useState<{ code: string; expiresAt: string; urls: string[] } | null>(null);
  const [qr, setQr] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [tunnelNote, setTunnelNote] = useState('');
  useSecureSurface(pairing !== null);

  useEffect(() => {
    if (!pairing?.urls[0]) {
      setQr('');
      return;
    }
    QRCode.toDataURL(pairing.urls[0], { margin: 1, width: 220 })
      .then(setQr)
      .catch(() => setQr(''));
  }, [pairing]);

  useEffect(() => {
    if (!pairing) return;
    const ms = new Date(pairing.expiresAt).getTime() - Date.now();
    const t = setTimeout(() => setPairing(null), Math.max(0, ms));
    return () => clearTimeout(t);
  }, [pairing]);

  const run = async (fn: () => Promise<void>) => {
    setBusy(true);
    setError('');
    try {
      await fn();
    } catch (e: any) {
      setError(e.message || String(e));
    } finally {
      setBusy(false);
    }
  };

  const setEnabled = (enabled: boolean) =>
    run(async () => {
      const res = await api.saveSetting('remote', { enabled, tunnelProvider: 'none' });
      if (res.remoteInfo) onRemoteInfo(res.remoteInfo);
      if (!enabled) setPairing(null);
    });

  return (
    <div className="space-y-4">
      {remoteInfo.keyStorage !== 'os' && (
        <div role="note" className="flex gap-2 p-3 rounded-xl border border-amber-500/40 bg-amber-500/10 text-xs text-[var(--warning)]">
          <AlertTriangle className="w-4 h-4 shrink-0" aria-hidden="true" />
          <span>
            {remoteInfo.keyStorage === 'weak'
              ? 'Aucun trousseau système disponible : vos clés API sont chiffrées, mais la clé de chiffrement est stockée sans protection du système (fréquent sous Linux sans gnome-keyring/kwallet).'
              : 'Mode développement : la clé de chiffrement des clés API est un fichier local.'}
          </span>
        </div>
      )}

      <div className="p-4 rounded-2xl bg-[var(--bg-surface)] border border-[var(--border-subtle)] space-y-3">
        <div className="flex items-start justify-between gap-4">
          <div>
            <h3 className="text-sm font-medium text-[var(--text-primary)]">Contrôle à distance</h3>
            <p className="text-xs text-[var(--text-secondary)] mt-1">
              Utiliser OpenLab depuis un téléphone ou un autre navigateur du réseau local. Désactivé, OpenLab n’écoute que
              sur cet ordinateur (127.0.0.1).
            </p>
          </div>
          <label className="flex items-center gap-2 text-xs text-[var(--text-secondary)] cursor-pointer shrink-0">
            <input
              type="checkbox"
              checked={remoteInfo.enabled}
              disabled={busy}
              onChange={(e) => setEnabled(e.target.checked)}
              className="accent-[var(--accent)] w-4 h-4"
            />
            {remoteInfo.enabled ? 'Activé' : 'Désactivé'}
          </label>
        </div>

        {remoteInfo.enabled && (
          <>
            <div role="status" className="flex gap-2 p-3 rounded-xl border border-amber-500/40 bg-amber-500/10 text-xs text-[var(--warning)]">
              <AlertTriangle className="w-4 h-4 shrink-0" aria-hidden="true" />
              <span>
                Accès distant actif. Seuls les appareils appairés peuvent se connecter, et chacun peut lire vos conversations
                et envoyer des messages. Écoute : {remoteInfo.listening.join(', ') || 'aucune adresse réseau détectée'}.
              </span>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <button
                onClick={() => run(async () => setPairing(await api.createPairingCode()))}
                disabled={busy}
                className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[var(--accent)] hover:bg-[var(--accent-hover)] text-xs text-[var(--accent-fg)] font-medium"
              >
                <QrCode className="w-3.5 h-3.5" aria-hidden="true" /> Appairer un appareil
              </button>
              <button
                onClick={() =>
                  run(async () => {
                    const res = await api.toggleTunnel(remoteInfo.tunnelUrl ? 'stop' : 'start', 'cloudflare');
                    setTunnelNote(res.note || '');
                    onRemoteInfo({ ...remoteInfo, tunnelUrl: res.tunnelUrl || '' });
                  })
                }
                disabled={busy}
                className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-[var(--border-subtle)] text-xs text-[var(--text-primary)] hover:bg-[var(--bg-surface-hover)]"
              >
                {busy ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Globe className="w-3.5 h-3.5" aria-hidden="true" />}
                {remoteInfo.tunnelUrl ? 'Arrêter le tunnel Internet' : 'Tunnel Internet (cloudflared)'}
              </button>
            </div>
            {remoteInfo.tunnelUrl && (
              <p className="text-xs text-[var(--text-secondary)]">
                Tunnel actif : <span className="font-mono-code">{remoteInfo.tunnelUrl}</span>
              </p>
            )}
            {tunnelNote && <p className="text-xs text-[var(--text-muted)]">{tunnelNote}</p>}

            {pairing && (
              <div className="flex flex-col sm:flex-row gap-4 p-3 rounded-xl bg-[var(--bg-main)] border border-[var(--border-subtle)]">
                {qr ? (
                  <img src={qr} alt="QR code d’appairage" className="w-40 h-40 rounded-lg bg-white p-1" />
                ) : (
                  <div className="w-40 h-40 flex items-center justify-center text-xs text-[var(--text-muted)]">
                    Aucune adresse réseau
                  </div>
                )}
                <div className="space-y-2 min-w-0">
                  <div className="text-xs text-[var(--text-secondary)]">Code (usage unique, expire à {formatDate(pairing.expiresAt)}) :</div>
                  <div className="text-3xl font-mono-code tracking-[0.3em] text-[var(--text-primary)]">{pairing.code}</div>
                  <div className="text-xs text-[var(--text-secondary)]">Ou ouvrez sur l’appareil :</div>
                  {pairing.urls.map((u) => (
                    <div key={u} className="text-[11px] font-mono-code text-[var(--text-muted)] break-all">
                      {u}
                    </div>
                  ))}
                </div>
              </div>
            )}
          </>
        )}
        {error && (
          <p role="alert" className="text-xs text-[var(--danger)]">
            {error}
          </p>
        )}
      </div>

      <div className="p-4 rounded-2xl bg-[var(--bg-surface)] border border-[var(--border-subtle)] space-y-3">
        <div className="flex items-center justify-between">
          <h3 className="text-sm font-medium text-[var(--text-primary)]">Connexions actives ({devices.length})</h3>
          {devices.length > 0 && (
            <button
              onClick={() => run(async () => onDevices((await api.revokeAllDevices()).devices))}
              className="flex items-center gap-1 text-xs text-[var(--danger)] hover:text-[var(--danger)]"
            >
              <LogOut className="w-3.5 h-3.5" aria-hidden="true" /> Se déconnecter de tous les appareils
            </button>
          )}
        </div>
        {devices.length === 0 ? (
          <p className="text-xs text-[var(--text-muted)]">Aucun appareil appairé.</p>
        ) : (
          <ul className="space-y-2">
            {devices.map((d) => (
              <li
                key={d.id}
                className="flex items-center justify-between gap-3 px-3 py-2 rounded-xl bg-[var(--bg-main)] border border-[var(--border-subtle)]"
              >
                <div className="flex items-center gap-2.5 min-w-0">
                  {d.device_type === 'mobile' ? (
                    <Smartphone className="w-4 h-4 text-[var(--accent)] shrink-0" aria-hidden="true" />
                  ) : (
                    <Globe className="w-4 h-4 text-[var(--info)] shrink-0" aria-hidden="true" />
                  )}
                  <div className="min-w-0">
                    <div className="text-xs font-medium text-[var(--text-primary)] truncate">{d.name}</div>
                    <div className="text-[10px] text-[var(--text-muted)]">
                      {d.ip_address || 'IP inconnue'} · appairé le {formatDate(d.created_at)} · vu le {formatDate(d.last_seen_at)}
                    </div>
                  </div>
                </div>
                <button
                  onClick={() => run(async () => onDevices((await api.revokeDevice(d.id)).devices))}
                  className="flex items-center gap-1 text-xs text-[var(--danger)] hover:text-[var(--danger)] shrink-0"
                  aria-label={`Révoquer ${d.name}`}
                >
                  <Trash2 className="w-3.5 h-3.5" aria-hidden="true" /> Révoquer
                </button>
              </li>
            ))}
          </ul>
        )}
      </div>
    </div>
  );
};

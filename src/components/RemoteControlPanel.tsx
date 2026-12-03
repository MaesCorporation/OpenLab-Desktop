import React, { useEffect, useState } from 'react';
import { useSecureSurface } from '../extensions/registry';
import QRCode from 'qrcode';
import { AlertTriangle, Globe, Smartphone, Trash2, QrCode, Loader2, LogOut, ShieldCheck, Lock, Unlock, ExternalLink } from 'lucide-react';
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
  const [ts, setTs] = useState<{ installed: boolean; running: boolean; host: string; error: string } | null>(null);
  const [confirmLan, setConfirmLan] = useState(false);
  useSecureSurface(pairing !== null || confirmLan);

  const refreshTailscale = () =>
    api
      .tailscaleStatus()
      .then(setTs)
      .catch(() => setTs(null));
  useEffect(() => {
    if (remoteInfo.enabled) refreshTailscale();
  }, [remoteInfo.enabled]);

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

  const tsOn = Boolean(remoteInfo.tailscale?.wanted);
  const lanOn = Boolean(remoteInfo.lan);
  const save = (patch: { enabled?: boolean; lan?: boolean; tailscale?: boolean }) =>
    run(async () => {
      const value = { enabled: remoteInfo.enabled, lan: lanOn, tailscale: tsOn, ...patch };
      const res = await api.saveSetting('remote', value);
      if (res.remoteInfo) onRemoteInfo(res.remoteInfo);
      if (!value.enabled) setPairing(null);
      setConfirmLan(false);
      refreshTailscale();
    });
  // Turning remote control on never opens the unencrypted local network by itself.
  const setEnabled = (enabled: boolean) => save(enabled ? { enabled, lan: false, tailscale: true } : { enabled });
  const reachable = Boolean(remoteInfo.tailscale?.url || lanOn || remoteInfo.tunnelUrl);
  const encrypted = (u: string) => u.startsWith('https://');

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
              Utiliser OpenLab depuis votre téléphone ou un autre ordinateur. Désactivé (par défaut), OpenLab n’est joignable que depuis cet ordinateur.
            </p>
            <p className="text-xs text-[var(--text-secondary)] mt-1" data-testid="remote-tailscale-intro">
              <ShieldCheck className="inline w-3.5 h-3.5 mr-1 text-[var(--success)]" aria-hidden="true" />
              Le contrôle à distance s’appuie sur <strong>Tailscale</strong> pour sécuriser la connexion : il chiffre tout ce qui passe entre vos appareils.
              Tailscale n’est pas obligatoire, mais <strong>sans Tailscale la connexion n’est pas chiffrée</strong>.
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
            <div className="p-3 rounded-xl bg-[var(--bg-main)] border border-[var(--border-subtle)] space-y-2" data-testid="remote-tailscale">
              <div className="flex items-start justify-between gap-3">
                <div>
                  <div className="text-xs font-medium text-[var(--text-primary)] flex items-center gap-1.5">
                    <Lock className="w-3.5 h-3.5 text-[var(--success)]" aria-hidden="true" /> Connexion chiffrée avec Tailscale (recommandé)
                  </div>
                  <p className="text-[11px] text-[var(--text-secondary)] mt-1">
                    Tailscale relie vos appareils par un réseau privé chiffré, à la maison comme ailleurs, sans ouvrir de port. Installez-le sur cet ordinateur
                    et sur votre téléphone, connectés au même compte. Gratuit pour un usage personnel.
                  </p>
                </div>
                <label className="flex items-center gap-2 text-xs text-[var(--text-secondary)] cursor-pointer shrink-0">
                  <input
                    type="checkbox"
                    checked={tsOn}
                    disabled={busy}
                    onChange={(e) => save({ tailscale: e.target.checked })}
                    className="accent-[var(--accent)] w-4 h-4"
                    data-testid="remote-tailscale-toggle"
                  />
                  Utiliser
                </label>
              </div>
              <p className="text-[11px]" data-testid="remote-tailscale-status">
                {remoteInfo.tailscale?.url ? (
                  <span className="text-[var(--success)]">
                    Actif : <span className="font-mono-code">{remoteInfo.tailscale.url}</span> (chiffré, visible seulement par vos appareils Tailscale)
                  </span>
                ) : ts === null ? (
                  <span className="text-[var(--text-muted)]">Recherche de Tailscale…</span>
                ) : !ts.installed ? (
                  <span className="text-[var(--text-secondary)]">
                    Tailscale n’est pas installé sur cet ordinateur.{' '}
                    <a href="https://tailscale.com/download" target="_blank" rel="noreferrer" className="underline text-[var(--accent)]">
                      Télécharger Tailscale <ExternalLink className="inline w-3 h-3" aria-hidden="true" />
                    </a>
                  </span>
                ) : !ts.running ? (
                  <span className="text-[var(--warning)]">Tailscale est installé mais pas connecté : ouvrez-le et connectez-vous.</span>
                ) : (
                  <span className="text-[var(--text-secondary)]">Tailscale prêt sur cet ordinateur ({ts.host}).</span>
                )}
              </p>
              {tsOn && remoteInfo.tailscale?.error && (
                <p role="alert" className="text-[11px] text-[var(--danger)]">
                  {remoteInfo.tailscale.error}{' '}
                  {remoteInfo.tailscale.enableUrl && (
                    <a href={remoteInfo.tailscale.enableUrl} target="_blank" rel="noreferrer" className="underline">
                      Ouvrir la console Tailscale
                    </a>
                  )}
                </p>
              )}
            </div>

            <div className="p-3 rounded-xl bg-[var(--bg-main)] border border-[var(--border-subtle)] space-y-2" data-testid="remote-lan">
              <div className="flex items-start justify-between gap-3">
                <div>
                  <div className="text-xs font-medium text-[var(--text-primary)] flex items-center gap-1.5">
                    <Unlock className="w-3.5 h-3.5 text-[var(--warning)]" aria-hidden="true" /> Réseau local sans Tailscale (non chiffré)
                  </div>
                  <p className="text-[11px] text-[var(--text-secondary)] mt-1">Le téléphone se connecte directement à cet ordinateur par le Wi-Fi, en HTTP.</p>
                </div>
                <label className="flex items-center gap-2 text-xs text-[var(--text-secondary)] cursor-pointer shrink-0">
                  <input
                    type="checkbox"
                    checked={lanOn}
                    disabled={busy}
                    onChange={(e) => (e.target.checked ? setConfirmLan(true) : save({ lan: false }))}
                    className="accent-[var(--accent)] w-4 h-4"
                    data-testid="remote-lan-toggle"
                  />
                  Autoriser
                </label>
              </div>
              {(confirmLan || lanOn) && (
                <div role="alert" className="flex gap-2 p-2.5 rounded-lg border border-amber-500/40 bg-amber-500/10 text-[11px] text-[var(--warning)]">
                  <AlertTriangle className="w-4 h-4 shrink-0" aria-hidden="true" />
                  <div className="space-y-2">
                    <p>
                      <strong>Sans Tailscale, la connexion n’est pas chiffrée.</strong> Toute personne connectée au même réseau Wi-Fi peut lire vos
                      conversations et intercepter l’accès de votre téléphone. À utiliser uniquement sur votre réseau personnel, jamais sur un Wi-Fi public ou
                      partagé.
                    </p>
                    {confirmLan && !lanOn && (
                      <div className="flex gap-2">
                        <button
                          onClick={() => save({ lan: true })}
                          className="px-2.5 py-1 rounded-md bg-[var(--warning)] text-[var(--bg-main)] font-medium"
                          data-testid="remote-lan-confirm"
                        >
                          J’ai compris, autoriser
                        </button>
                        <button onClick={() => setConfirmLan(false)} className="px-2.5 py-1 rounded-md text-[var(--text-primary)]">
                          Annuler
                        </button>
                      </div>
                    )}
                  </div>
                </div>
              )}
            </div>

            <div role="status" className="flex gap-2 p-3 rounded-xl border border-amber-500/40 bg-amber-500/10 text-xs text-[var(--warning)]">
              <AlertTriangle className="w-4 h-4 shrink-0" aria-hidden="true" />
              <span>
                Accès distant actif. Seuls les appareils appairés peuvent se connecter, et chacun peut lire vos conversations et envoyer des messages.{' '}
                {reachable
                  ? `Accessible par : ${[remoteInfo.tailscale?.url && 'Tailscale (chiffré)', lanOn && `réseau local ${remoteInfo.listening.join(', ')} (non chiffré)`, remoteInfo.tunnelUrl && 'tunnel Internet'].filter(Boolean).join(' · ')}.`
                  : 'Aucun accès possible pour l’instant : activez Tailscale ou le réseau local ci-dessus.'}
              </span>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <button
                onClick={() => run(async () => setPairing(await api.createPairingCode()))}
                disabled={busy || !reachable}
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
                  <div className="w-40 h-40 flex items-center justify-center text-xs text-[var(--text-muted)]">Aucune adresse réseau</div>
                )}
                <div className="space-y-2 min-w-0">
                  <div className="text-xs text-[var(--text-secondary)]">Code (usage unique, expire à {formatDate(pairing.expiresAt)}) :</div>
                  <div className="text-3xl font-mono-code tracking-[0.3em] text-[var(--text-primary)]">{pairing.code}</div>
                  <div className="text-xs text-[var(--text-secondary)]">Ou ouvrez sur l’appareil :</div>
                  {pairing.urls.map((u) => (
                    <div key={u} className="text-[11px] text-[var(--text-muted)] break-all">
                      <span className={encrypted(u) ? 'text-[var(--success)]' : 'text-[var(--warning)]'}>{encrypted(u) ? 'Chiffré' : 'Non chiffré'}</span>{' '}
                      <span className="font-mono-code">{u}</span>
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
              <li key={d.id} className="flex items-center justify-between gap-3 px-3 py-2 rounded-xl bg-[var(--bg-main)] border border-[var(--border-subtle)]">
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

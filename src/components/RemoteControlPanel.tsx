import React, { useEffect, useState } from 'react';
import { useSecureSurface } from '../extensions/registry';
import QRCode from 'qrcode';
import { AlertTriangle, Globe, Smartphone, Trash2, QrCode, Loader2, LogOut, ShieldCheck, Lock, Unlock, ExternalLink } from 'lucide-react';
import type { DeviceInfo, RemoteInfo } from '../types';
import { api } from '../services/api';

import { tx } from '../i18n';
import { Sure } from './dialog';
import { field } from './ui';
interface RemoteControlPanelProps {
  remoteInfo: RemoteInfo;
  onRemoteInfo: (info: RemoteInfo) => void;
  devices: DeviceInfo[];
  onDevices: (d: DeviceInfo[]) => void;
  /** What a linked device may allow in the place of the user. */
  role?: 'all' | 'read' | 'none';
  onRole: (role: 'all' | 'read' | 'none') => void;
}

function formatDate(iso: string) {
  try {
    return new Date(iso).toLocaleString(tx('fr-FR', 'en-US'));
  } catch {
    return iso;
  }
}

export const RemoteControlPanel: React.FC<RemoteControlPanelProps> = ({ remoteInfo, onRemoteInfo, devices, onDevices, role = 'all', onRole }) => {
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
        <div role="note" className="flex gap-2 p-3 rounded-[var(--radius-control)] border border-[var(--warning)] text-xs text-[var(--warning)]">
          <AlertTriangle className="w-4 h-4 shrink-0" aria-hidden="true" />
          <span>
            {remoteInfo.keyStorage === 'weak'
              ? tx(
                  'Aucun trousseau système disponible : vos clés API sont chiffrées, mais la clé de chiffrement est stockée sans protection du système (fréquent sous Linux sans gnome-keyring/kwallet).',
                  'No system keychain available: your API keys are encrypted, but the encryption key is stored without system protection (common on Linux without gnome-keyring/kwallet).'
                )
              : tx(
                  'Mode développement : la clé de chiffrement des clés API est un fichier local.',
                  'Development mode: the API key encryption key is a local file.'
                )}
          </span>
        </div>
      )}

      <div className="p-4 rounded-[var(--radius-panel)] border border-[var(--border-subtle)] space-y-3">
        <div className="flex items-start justify-between gap-4">
          <div>
            <h3 className="text-sm font-medium text-[var(--text-primary)]">{tx('Contrôle à distance', 'Remote control')}</h3>
            <p className="text-xs text-[var(--text-secondary)] mt-1">
              {tx(
                'Utiliser OpenLab depuis votre téléphone ou un autre ordinateur. Désactivé (par défaut), OpenLab n’est joignable que depuis cet ordinateur.',
                'Use OpenLab from your phone or another computer. When off (the default), OpenLab can only be reached from this computer.'
              )}
            </p>
            <p className="text-xs text-[var(--text-secondary)] mt-1" data-testid="remote-tailscale-intro">
              <ShieldCheck className="inline w-3.5 h-3.5 mr-1 text-[var(--success)]" aria-hidden="true" />
              {tx('Le contrôle à distance s’appuie sur ', 'Remote control relies on ')}
              <strong>Tailscale</strong>
              {tx(
                ' pour sécuriser la connexion : il chiffre tout ce qui passe entre vos appareils. Tailscale n’est pas obligatoire, mais ',
                ' to secure the connection: it encrypts everything between your devices. Tailscale is not required, but '
              )}
              <strong>{tx('sans Tailscale la connexion n’est pas chiffrée', 'without Tailscale the connection is not encrypted')}</strong>.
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
            {remoteInfo.enabled ? tx('Activé', 'On') : tx('Désactivé', 'Off')}
          </label>
        </div>

        {remoteInfo.enabled && (
          <>
            <div className="p-3 rounded-[var(--radius-control)] bg-[var(--bg-main)] border border-[var(--border-subtle)] space-y-2" data-testid="remote-tailscale">
              <div className="flex items-start justify-between gap-3">
                <div>
                  <div className="text-xs font-medium text-[var(--text-primary)] flex items-center gap-1.5">
                    <Lock className="w-3.5 h-3.5 text-[var(--success)]" aria-hidden="true" />{' '}
                    {tx('Connexion chiffrée avec Tailscale (recommandé)', 'Encrypted connection with Tailscale (recommended)')}
                  </div>
                  <p className="text-[11px] text-[var(--text-secondary)] mt-1">
                    {tx(
                      'Tailscale relie vos appareils par un réseau privé chiffré, à la maison comme ailleurs, sans ouvrir de port. Installez-le sur cet ordinateur et sur votre téléphone, connectés au même compte. Gratuit pour un usage personnel.',
                      'Tailscale links your devices through an encrypted private network, at home or away, without opening a port. Install it on this computer and on your phone, signed in to the same account. Free for personal use.'
                    )}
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
                  {tx('Utiliser', 'Use')}
                </label>
              </div>
              <p className="text-[11px]" data-testid="remote-tailscale-status">
                {remoteInfo.tailscale?.url ? (
                  <span className="text-[var(--success)]">
                    {tx('Actif :', 'On:')} <span className="font-mono-code">{remoteInfo.tailscale.url}</span>{' '}
                    {tx('(chiffré, visible seulement par vos appareils Tailscale)', '(encrypted, visible only to your Tailscale devices)')}
                  </span>
                ) : ts === null ? (
                  <span className="text-[var(--text-muted)]">{tx('Recherche de Tailscale…', 'Looking for Tailscale…')}</span>
                ) : !ts.installed ? (
                  <span className="text-[var(--text-secondary)]">
                    {tx('Tailscale n’est pas installé sur cet ordinateur.', 'Tailscale is not installed on this computer.')}{' '}
                    <a href="https://tailscale.com/download" target="_blank" rel="noreferrer" className="underline text-[var(--accent)]">
                      {tx('Télécharger Tailscale', 'Download Tailscale')} <ExternalLink className="inline w-3 h-3" aria-hidden="true" />
                    </a>
                  </span>
                ) : !ts.running ? (
                  <span className="text-[var(--warning)]">
                    {tx(
                      'Tailscale est installé mais pas connecté : ouvrez-le et connectez-vous.',
                      'Tailscale is installed but not connected: open it and sign in.'
                    )}
                  </span>
                ) : (
                  <span className="text-[var(--text-secondary)]">
                    {tx(`Tailscale prêt sur cet ordinateur (${ts.host}).`, `Tailscale ready on this computer (${ts.host}).`)}
                  </span>
                )}
              </p>
              {tsOn && remoteInfo.tailscale?.error && (
                <p role="alert" className="text-[11px] text-[var(--danger)]">
                  {remoteInfo.tailscale.error}{' '}
                  {remoteInfo.tailscale.enableUrl && (
                    <a href={remoteInfo.tailscale.enableUrl} target="_blank" rel="noreferrer" className="underline">
                      {tx('Ouvrir la console Tailscale', 'Open the Tailscale console')}
                    </a>
                  )}
                </p>
              )}
            </div>

            <div className="p-3 rounded-[var(--radius-control)] bg-[var(--bg-main)] border border-[var(--border-subtle)] space-y-2" data-testid="remote-lan">
              <div className="flex items-start justify-between gap-3">
                <div>
                  <div className="text-xs font-medium text-[var(--text-primary)] flex items-center gap-1.5">
                    <Unlock className="w-3.5 h-3.5 text-[var(--warning)]" aria-hidden="true" />{' '}
                    {tx('Réseau local sans Tailscale (non chiffré)', 'Local network without Tailscale (not encrypted)')}
                  </div>
                  <p className="text-[11px] text-[var(--text-secondary)] mt-1">
                    {tx(
                      'Le téléphone se connecte directement à cet ordinateur par le Wi-Fi, en HTTP.',
                      'The phone connects straight to this computer over Wi-Fi, using HTTP.'
                    )}
                  </p>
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
                  {tx('Autoriser', 'Allow')}
                </label>
              </div>
              {(confirmLan || lanOn) && (
                <div role="alert" className="flex gap-2 p-2.5 rounded-lg border border-[var(--warning)] text-[11px] text-[var(--warning)]">
                  <AlertTriangle className="w-4 h-4 shrink-0" aria-hidden="true" />
                  <div className="space-y-2">
                    <p>
                      <strong>{tx('Sans Tailscale, la connexion n’est pas chiffrée.', 'Without Tailscale, the connection is not encrypted.')}</strong>{' '}
                      {tx(
                        'Toute personne connectée au même réseau Wi-Fi peut lire vos conversations et intercepter l’accès de votre téléphone. À utiliser uniquement sur votre réseau personnel, jamais sur un Wi-Fi public ou partagé.',
                        'Anyone on the same Wi-Fi network can read your conversations and intercept your phone’s access. Use it only on your personal network, never on public or shared Wi-Fi.'
                      )}
                    </p>
                    {confirmLan && !lanOn && (
                      <div className="flex gap-2">
                        <button
                          onClick={() => save({ lan: true })}
                          className="px-2.5 py-1 rounded-md bg-[var(--warning)] text-[var(--bg-main)] font-medium"
                          data-testid="remote-lan-confirm"
                        >
                          {tx('J’ai compris, autoriser', 'I understand, allow')}
                        </button>
                        <button onClick={() => setConfirmLan(false)} className="px-2.5 py-1 rounded-md text-[var(--text-primary)]">
                          {tx('Annuler', 'Cancel')}
                        </button>
                      </div>
                    )}
                  </div>
                </div>
              )}
            </div>

            <div role="status" className="flex gap-2 p-3 rounded-[var(--radius-control)] border border-[var(--warning)] text-xs text-[var(--warning)]">
              <AlertTriangle className="w-4 h-4 shrink-0" aria-hidden="true" />
              <span>
                {tx(
                  'Accès distant actif. Seuls les appareils appairés peuvent se connecter, et chacun peut lire vos conversations et envoyer des messages.',
                  'Remote access on. Only paired devices can connect, and each one can read your conversations and send messages.'
                )}{' '}
                {reachable
                  ? `${tx('Accessible par :', 'Reachable through:')} ${[
                      remoteInfo.tailscale?.url && tx('Tailscale (chiffré)', 'Tailscale (encrypted)'),
                      lanOn &&
                        tx(`réseau local ${remoteInfo.listening.join(', ')} (non chiffré)`, `local network ${remoteInfo.listening.join(', ')} (not encrypted)`),
                      remoteInfo.tunnelUrl && tx('tunnel Internet', 'Internet tunnel'),
                    ]
                      .filter(Boolean)
                      .join(' · ')}.`
                  : tx(
                      'Aucun accès possible pour l’instant : activez Tailscale ou le réseau local ci-dessus.',
                      'No access possible yet: turn on Tailscale or the local network above.'
                    )}
              </span>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <button
                onClick={() => run(async () => setPairing(await api.createPairingCode()))}
                disabled={busy || !reachable}
                className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[var(--accent)] hover:bg-[var(--accent-hover)] text-xs text-[var(--accent-fg)] font-medium"
              >
                <QrCode className="w-3.5 h-3.5" aria-hidden="true" /> {tx('Appairer un appareil', 'Pair a device')}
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
                {remoteInfo.tunnelUrl
                  ? tx('Arrêter le tunnel Internet', 'Stop the Internet tunnel')
                  : tx('Tunnel Internet (cloudflared)', 'Internet tunnel (cloudflared)')}
              </button>
            </div>
            {remoteInfo.tunnelUrl && (
              <p className="text-xs text-[var(--text-secondary)]">
                {tx('Tunnel actif :', 'Tunnel on:')} <span className="font-mono-code">{remoteInfo.tunnelUrl}</span>
              </p>
            )}
            {tunnelNote && <p className="text-xs text-[var(--text-muted)]">{tunnelNote}</p>}

            {pairing && (
              <div className="flex flex-col sm:flex-row gap-4 p-3 rounded-[var(--radius-control)] bg-[var(--bg-main)] border border-[var(--border-subtle)]">
                {qr ? (
                  <img src={qr} alt={tx('QR code d’appairage', 'Pairing QR code')} className="w-40 h-40 rounded-lg bg-white p-1" />
                ) : (
                  <div className="w-40 h-40 flex items-center justify-center text-xs text-[var(--text-muted)]">
                    {tx('Aucune adresse réseau', 'No network address')}
                  </div>
                )}
                <div className="space-y-2 min-w-0">
                  <div className="text-xs text-[var(--text-secondary)]">
                    {tx(`Code (usage unique, expire à ${formatDate(pairing.expiresAt)}) :`, `Code (single use, expires at ${formatDate(pairing.expiresAt)}):`)}
                  </div>
                  <div className="text-3xl font-mono-code tracking-[0.3em] text-[var(--text-primary)]">{pairing.code}</div>
                  <div className="text-xs text-[var(--text-secondary)]">{tx('Ou ouvrez sur l’appareil :', 'Or open on the device:')}</div>
                  {pairing.urls.map((u) => (
                    <div key={u} className="text-[11px] text-[var(--text-muted)] break-all">
                      <span className={encrypted(u) ? 'text-[var(--success)]' : 'text-[var(--warning)]'}>
                        {encrypted(u) ? tx('Chiffré', 'Encrypted') : tx('Non chiffré', 'Not encrypted')}
                      </span>{' '}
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

      <div className="p-4 rounded-[var(--radius-panel)] border border-[var(--border-subtle)] space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h3 className="text-sm font-medium text-[var(--text-primary)]">
            {tx('Connexions actives', 'Active connections')} ({devices.length})
          </h3>
          {devices.length > 0 && (
            <Sure
              label={tx('Tout déconnecter', 'Sign out all')}
              icon={<LogOut className="w-3.5 h-3.5" aria-hidden="true" />}
              consequence={tx('Tous les appareils perdent l’accès tout de suite. Il faudra les appairer à nouveau.', 'All devices lose access right away. They will have to be paired again.')}
              onConfirm={() => run(async () => onDevices((await api.revokeAllDevices()).devices))}
            />
          )}
        </div>
        <label className="flex flex-wrap items-center justify-between gap-2 text-[13px] text-[var(--text-primary)]">
          <span>
            {tx('Ce qu’un appareil relié peut autoriser', 'What a linked device may allow')}
            <span className="block text-xs text-[var(--text-secondary)]">{tx('Toujours une seule fois : une autorisation durable se donne ici, sur l’ordinateur.', 'Always once: a lasting permission is given here, on the computer.')}</span>
          </span>
          <select value={role} onChange={(e) => onRole(e.target.value as 'all' | 'read' | 'none')} className={`${field} !w-auto`} data-testid="device-role">
            <option value="all">{tx('Toutes les actions', 'Any action')}</option>
            <option value="read">{tx('Les lectures seulement', 'Reading only')}</option>
            <option value="none">{tx('Rien', 'Nothing')}</option>
          </select>
        </label>
        {devices.length === 0 ? (
          <p className="text-xs text-[var(--text-muted)]">{tx('Aucun appareil appairé.', 'No paired devices.')}</p>
        ) : (
          <ul className="space-y-2">
            {devices.map((d) => (
              <li key={d.id} className="flex flex-wrap items-center justify-between gap-3 px-3 py-2 rounded-[var(--radius-control)] bg-[var(--bg-main)] border border-[var(--border-subtle)]">
                <div className="flex items-center gap-2.5 min-w-0">
                  {d.device_type === 'mobile' ? (
                    <Smartphone className="w-4 h-4 text-[var(--accent)] shrink-0" aria-hidden="true" />
                  ) : (
                    <Globe className="w-4 h-4 text-[var(--info)] shrink-0" aria-hidden="true" />
                  )}
                  <div className="min-w-0">
                    <div className="text-xs font-medium text-[var(--text-primary)] truncate">{d.name}</div>
                    <div className="text-[11px] text-[var(--text-muted)]">
                      {d.ip_address || tx('IP inconnue', 'Unknown IP')} · {tx('appairé le', 'paired')} {formatDate(d.created_at)} · {tx('vu le', 'last seen')}{' '}
                      {formatDate(d.last_seen_at)}
                    </div>
                  </div>
                </div>
                <Sure
                  label={tx('Révoquer', 'Revoke')}
                  ariaLabel={`${tx('Révoquer', 'Revoke')} ${d.name}`}
                  icon={<Trash2 className="w-3.5 h-3.5" aria-hidden="true" />}
                  consequence={tx(`« ${d.name} » perd l’accès tout de suite. Pour revenir, il faudra l’appairer à nouveau.`, `“${d.name}” loses access right away. To come back, it will have to be paired again.`)}
                  onConfirm={() => run(async () => onDevices((await api.revokeDevice(d.id)).devices))}
                />
              </li>
            ))}
          </ul>
        )}
      </div>
    </div>
  );
};

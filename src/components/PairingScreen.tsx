import React, { useEffect, useState } from 'react';
import { Smartphone, Loader2 } from 'lucide-react';
import { api } from '../services/api';
import { OpenLabLogo } from './OpenLabLogo';

import { tx } from '../i18n';
interface PairingScreenProps {
  onPaired: () => void;
  /** Shown when a previously paired device was revoked or remote control was turned off. */
  notice?: string;
}

/** Shown on a browser/phone that has no device token yet. */
export const PairingScreen: React.FC<PairingScreenProps> = ({ onPaired, notice }) => {
  const [code, setCode] = useState('');
  const [deviceName, setDeviceName] = useState(() =>
    /android|iphone|ipad|mobile/i.test(navigator.userAgent) ? tx('Mon téléphone', 'My phone') : tx('Mon navigateur', 'My browser')
  );
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  const submit = async (value = code) => {
    if (!/^\d{6}$/.test(value)) {
      setError(tx('Le code contient 6 chiffres.', 'The code has 6 digits.'));
      return;
    }
    setBusy(true);
    setError('');
    try {
      await api.pair(value, deviceName);
      const url = new URL(window.location.href);
      url.searchParams.delete('pair');
      history.replaceState(null, '', url.pathname + url.search);
      onPaired();
    } catch (e: any) {
      setError(e.message || tx('Échec de l’appairage.', 'Pairing failed.'));
    } finally {
      setBusy(false);
    }
  };

  // QR codes open `/?pair=123456`: pair automatically.
  useEffect(() => {
    const fromUrl = new URLSearchParams(window.location.search).get('pair');
    if (fromUrl && /^\d{6}$/.test(fromUrl)) {
      setCode(fromUrl);
      submit(fromUrl);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  return (
    <div className="min-h-screen w-full flex items-center justify-center p-4 bg-[var(--bg-main)] text-[var(--text-primary)]">
      <form
        onSubmit={(e) => {
          e.preventDefault();
          submit();
        }}
        className="w-full max-w-sm p-6 rounded-[var(--radius-panel)] bg-[var(--bg-sidebar)] border border-[var(--border-subtle)] space-y-4"
      >
        <div className="flex items-center gap-2.5">
          <OpenLabLogo size={26} />
          <h1 className="text-lg font-semibold">{tx('Appairer cet appareil', 'Pair this device')}</h1>
        </div>
        {notice && <p className="text-xs text-[var(--warning)]">{notice}</p>}
        <p className="text-sm text-[var(--text-secondary)]">
          {tx(
            'Sur l’ordinateur, ouvrez OpenLab › Paramètres › Contrôle à distance › « Appairer un appareil », puis scannez le QR code ou saisissez le code à 6 chiffres.',
            'On the computer, open OpenLab › Settings › Remote control › “Pair a device”, then scan the QR code or type the 6-digit code.'
          )}
        </p>
        <label className="block text-xs text-[var(--text-muted)]" htmlFor="pair-code">
          {tx('Code d’appairage', 'Pairing code')}
        </label>
        <input
          id="pair-code"
          inputMode="numeric"
          autoComplete="one-time-code"
          maxLength={6}
          value={code}
          onChange={(e) => setCode(e.target.value.replace(/\D/g, ''))}
          className="w-full px-3 py-2.5 rounded-[var(--radius-control)] bg-[var(--bg-main)] border border-[var(--border-subtle)] text-2xl tracking-[0.5em] text-center font-mono-code focus:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)]"
          aria-describedby={error ? 'pair-error' : undefined}
        />
        <label className="block text-xs text-[var(--text-muted)]" htmlFor="pair-name">
          {tx('Nom de l’appareil', 'Device name')}
        </label>
        <input
          id="pair-name"
          value={deviceName}
          maxLength={60}
          onChange={(e) => setDeviceName(e.target.value)}
          className="w-full px-3 py-2 rounded-[var(--radius-control)] bg-[var(--bg-main)] border border-[var(--border-subtle)] text-sm focus:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)]"
        />
        {error && (
          <p id="pair-error" role="alert" className="text-xs text-[var(--danger)]">
            {error}
          </p>
        )}
        <button
          type="submit"
          disabled={busy}
          className="w-full flex items-center justify-center gap-2 px-4 py-2.5 rounded-[var(--radius-control)] bg-[var(--accent)] hover:bg-[var(--accent-hover)] text-[var(--accent-fg)] text-sm font-medium disabled:opacity-60"
        >
          {busy ? <Loader2 className="w-4 h-4 animate-spin" /> : <Smartphone className="w-4 h-4" />}
          {tx('Appairer', 'Pair')}
        </button>
      </form>
    </div>
  );
};

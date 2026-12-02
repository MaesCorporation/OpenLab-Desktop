// Authentication for the local backend.
//
// Two kinds of callers are accepted:
//   1. The OpenLab desktop window. Electron's main process generates a random
//      secret at every launch, hands it to the backend through the utility
//      process message port (never through env vars, which child processes
//      inherit) and to the renderer through the preload script. The renderer
//      sends it in the `X-OpenLab-App` header (or `?auth=` for WebSockets).
//   2. Paired devices (remote control). Each device receives its own random
//      token during pairing; only its SHA-256 hash is stored, so it can be
//      revoked individually. Device tokens are only honoured while remote
//      control is enabled.
//
// Nothing is exempted because of its source IP: a tunnel (cloudflared) or any
// web page open in the user's browser also reaches us from 127.0.0.1.

import crypto from 'node:crypto';

export const APP_HEADER = 'x-openlab-app';

export function sha256(value) {
  return crypto.createHash('sha256').update(String(value)).digest('hex');
}

export function safeEqual(a, b) {
  if (typeof a !== 'string' || typeof b !== 'string') return false;
  const ba = Buffer.from(a);
  const bb = Buffer.from(b);
  if (ba.length !== bb.length) return false;
  return crypto.timingSafeEqual(ba, bb);
}

export function randomToken(bytes = 32) {
  return crypto.randomBytes(bytes).toString('base64url');
}

function readBearer(req) {
  const h = req.headers.authorization || '';
  const m = /^Bearer\s+(.+)$/i.exec(h);
  return m ? m[1].trim() : '';
}

/**
 * Resolves who is calling.
 * @returns {{kind:'app'} | {kind:'device', device:object} | null}
 */
export function authenticate(req, urlObj, { appSecret, db, remoteEnabled }) {
  const appHeader = req.headers[APP_HEADER];
  const queryAuth = urlObj?.searchParams.get('auth') || '';
  const candidateApp = typeof appHeader === 'string' ? appHeader : '';

  if (appSecret && (safeEqual(candidateApp, appSecret) || safeEqual(queryAuth, appSecret))) {
    return { kind: 'app' };
  }

  if (!remoteEnabled) return null;
  const token = readBearer(req) || queryAuth;
  if (!token) return null;
  const device = db.findDeviceByTokenHash(sha256(token));
  if (!device || device.revoked) return null;
  return { kind: 'device', device };
}

/** Pairing codes: 6 digits, single use, short-lived, limited attempts. */
export class PairingCodes {
  constructor({ ttlMs = 5 * 60_000, maxFailures = 5 } = {}) {
    this.ttlMs = ttlMs;
    this.maxFailures = maxFailures;
    this.current = null; // { code, expiresAt, failures }
    this.ipAttempts = new Map(); // ip -> { count, resetAt }
  }

  create() {
    const code = String(crypto.randomInt(0, 1_000_000)).padStart(6, '0');
    this.current = { code, expiresAt: Date.now() + this.ttlMs, failures: 0 };
    return { code, expiresAt: new Date(this.current.expiresAt).toISOString() };
  }

  cancel() {
    this.current = null;
  }

  /** @returns {'ok'|'invalid'|'expired'|'rate_limited'} */
  consume(code, ip = '') {
    const now = Date.now();
    const slot = this.ipAttempts.get(ip);
    if (slot && slot.resetAt > now && slot.count >= 10) return 'rate_limited';
    if (!slot || slot.resetAt <= now) this.ipAttempts.set(ip, { count: 0, resetAt: now + 10 * 60_000 });
    this.ipAttempts.get(ip).count++;

    const cur = this.current;
    if (!cur) return 'invalid';
    if (cur.expiresAt < now) {
      this.current = null;
      return 'expired';
    }
    if (!safeEqual(String(code || ''), cur.code)) {
      cur.failures++;
      if (cur.failures >= this.maxFailures) this.current = null;
      return 'invalid';
    }
    this.current = null;
    return 'ok';
  }
}

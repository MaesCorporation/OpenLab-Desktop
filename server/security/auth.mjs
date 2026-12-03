// Authentication for the local backend.
//
// Two kinds of callers are accepted:
//   1. The OpenLab desktop window. Electron's main process generates a random
//      secret at every launch, hands it to the backend through the utility
//      process message port (never through env vars, which child processes
//      inherit) and to the renderer through the preload script. The renderer
//      sends it in the `X-OpenLab-App` header (WebSockets: `openlab.auth.<secret>`
//      subprotocol). Credentials are never accepted from the URL.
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
  // No regex on the raw header (CodeQL js/polynomial-redos): fixed prefix, then trim.
  return h.slice(0, 7).toLowerCase() === 'bearer ' ? h.slice(7).trim() : '';
}

/** WebSocket subprotocols. Browsers cannot set headers on a WebSocket, and
 * credentials must never travel in URLs (logs, history), so the credential is
 * carried as a second subprotocol `openlab.auth.<credential>`. The server only
 * ever answers with `openlab.v1`, so the credential is never echoed. */
export const WS_PROTOCOL = 'openlab.v1';
export const WS_AUTH_PREFIX = 'openlab.auth.';

function readWsCredential(req) {
  const raw = String(req.headers['sec-websocket-protocol'] || '');
  const entry = raw
    .split(',')
    .map((s) => s.trim())
    .find((s) => s.startsWith(WS_AUTH_PREFIX));
  return entry ? entry.slice(WS_AUTH_PREFIX.length) : '';
}

export const SESSION_HEADER = 'x-openlab-session';
export const WS_SESSION_PREFIX = 'openlab.session.';

/** Local-account session token (header, or `openlab.session.<token>` WS subprotocol). */
export function readSessionToken(req) {
  const h = req.headers[SESSION_HEADER];
  if (typeof h === 'string' && h) return h;
  const raw = String(req.headers['sec-websocket-protocol'] || '');
  const entry = raw
    .split(',')
    .map((x) => x.trim())
    .find((x) => x.startsWith(WS_SESSION_PREFIX));
  return entry ? entry.slice(WS_SESSION_PREFIX.length) : '';
}

/** A paired device that has not been seen for this long must pair again. */
export const DEVICE_IDLE_TTL_MS = 30 * 24 * 60 * 60 * 1000;

/**
 * Resolves who is calling. Credentials are read from headers only (never the URL).
 * @returns {{kind:'app'} | {kind:'device', device:object} | null}
 */
export function authenticate(req, _urlObj, { appSecret, db, remoteEnabled, now = Date.now() }) {
  const appHeader = req.headers[APP_HEADER];
  const candidate = (typeof appHeader === 'string' ? appHeader : '') || readWsCredential(req);

  if (appSecret && safeEqual(candidate, appSecret)) {
    return { kind: 'app' };
  }

  if (!remoteEnabled) return null;
  const token = readBearer(req) || readWsCredential(req);
  if (!token) return null;
  const device = db.findDeviceByTokenHash(sha256(token));
  if (!device || device.revoked) return null;
  if (now - Date.parse(device.last_seen_at) > DEVICE_IDLE_TTL_MS) {
    db.revokeDevice(device.id);
    return null;
  }
  return { kind: 'device', device };
}

/**
 * Throttles failed authentications per IP. Valid credentials are always
 * accepted (checked before this limiter), so a hostile web page hammering the
 * API from the user's own browser cannot lock the desktop app out.
 */
export class AuthFailureLimiter {
  constructor({ windowMs = 5 * 60_000, maxFailures = 50 } = {}) {
    this.windowMs = windowMs;
    this.maxFailures = maxFailures;
    this.failures = new Map(); // ip -> { count, resetAt }
  }

  /** Records a failure; returns true when the IP is over the limit. */
  fail(ip) {
    const now = Date.now();
    let slot = this.failures.get(ip);
    if (!slot || slot.resetAt <= now) {
      slot = { count: 0, resetAt: now + this.windowMs };
      this.failures.set(ip, slot);
    }
    slot.count++;
    if (this.failures.size > 10_000) {
      for (const [k, v] of this.failures) if (v.resetAt <= now) this.failures.delete(k);
    }
    return slot.count > this.maxFailures;
  }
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

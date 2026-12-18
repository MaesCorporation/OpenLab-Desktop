// Signed tokens (JWT, RS256): checking those that Microsoft and Google put on each message they send us,
// and signing the one a Google service account gives to get its access token. Nothing here trusts a token
// whose signature, issuer, audience or dates are wrong.
import crypto from 'node:crypto';

const b64 = (s) => Buffer.from(String(s).replace(/-/g, '+').replace(/_/g, '/'), 'base64');
const b64url = (buf) => Buffer.from(buf).toString('base64url');

/** Public keys published as a JWK set, kept for a day. */
export class KeySet {
  constructor(load, { ttlMs = 24 * 3600_000 } = {}) {
    Object.assign(this, { load, ttlMs, keys: new Map(), at: 0 });
  }
  async get(kid) {
    if (!this.keys.has(kid) || Date.now() - this.at > this.ttlMs) {
      const jwks = await this.load();
      this.keys = new Map(
        (jwks.keys || [])
          .filter((k) => k.kid && k.kty === 'RSA')
          .map((k) => [k.kid, crypto.createPublicKey({ key: { kty: k.kty, n: k.n, e: k.e }, format: 'jwk' })])
      );
      this.at = Date.now();
    }
    return this.keys.get(kid) || null;
  }
}

/**
 * @param {string} token
 * @param {{keys: KeySet, issuer: string|string[], audience: string, now?: number}} rules
 * @returns {Promise<object>} the claims, or throws
 */
export async function verifyJwt(token, { keys, issuer, audience, now = Date.now() }) {
  const parts = String(token || '').split('.');
  if (parts.length !== 3) throw new Error('jeton illisible');
  let head;
  let claims;
  try {
    head = JSON.parse(b64(parts[0]).toString('utf-8'));
    claims = JSON.parse(b64(parts[1]).toString('utf-8'));
  } catch {
    throw new Error('jeton illisible');
  }
  if (head.alg !== 'RS256') throw new Error('algorithme refusé');
  const key = await keys.get(head.kid);
  if (!key) throw new Error('clé inconnue');
  if (!crypto.verify('RSA-SHA256', Buffer.from(`${parts[0]}.${parts[1]}`), key, b64(parts[2]))) throw new Error('signature fausse');
  const issuers = [issuer].flat();
  if (!issuers.includes(claims.iss)) throw new Error('émetteur refusé');
  if (![claims.aud].flat().includes(audience)) throw new Error('destinataire refusé');
  const s = Math.floor(now / 1000);
  if (typeof claims.exp !== 'number' || claims.exp + 300 < s) throw new Error('jeton expiré');
  if (typeof claims.nbf === 'number' && claims.nbf - 300 > s) throw new Error('jeton pas encore valable');
  return claims;
}

/** A token signed with a private key (PEM), as a Google service account makes to ask for its access token. */
export function signJwt(claims, privateKeyPem, { kid } = {}) {
  const head = b64url(JSON.stringify({ alg: 'RS256', typ: 'JWT', ...(kid ? { kid } : {}) }));
  const body = b64url(JSON.stringify(claims));
  const sig = crypto.sign('RSA-SHA256', Buffer.from(`${head}.${body}`), privateKeyPem);
  return `${head}.${body}.${b64url(sig)}`;
}

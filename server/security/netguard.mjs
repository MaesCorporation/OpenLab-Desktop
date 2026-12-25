// Prevents tools (HTTP connector, web fetch) from reaching the local machine or
// the private network unless the user explicitly allows it. Without this, a
// prompt-injected model could call OpenLab's own API on 127.0.0.1 or a router
// admin page on the LAN.

import dns from 'node:dns/promises';
import net from 'node:net';
import { tr } from '../i18n.mjs';

function ipv4ToInt(ip) {
  return ip.split('.').reduce((acc, o) => (acc << 8) + Number(o), 0) >>> 0;
}

const V4_BLOCKS = [
  ['0.0.0.0', 8],
  ['10.0.0.0', 8],
  ['100.64.0.0', 10],
  ['127.0.0.0', 8],
  ['169.254.0.0', 16],
  ['172.16.0.0', 12],
  ['192.0.0.0', 24],
  ['192.168.0.0', 16],
  ['198.18.0.0', 15],
  ['224.0.0.0', 4],
  ['240.0.0.0', 4],
].map(([base, bits]) => ({ base: ipv4ToInt(base), mask: bits === 0 ? 0 : (~0 << (32 - bits)) >>> 0 }));

export function isPrivateAddress(ip) {
  if (net.isIPv4(ip)) {
    const n = ipv4ToInt(ip);
    return V4_BLOCKS.some((b) => ((n & b.mask) >>> 0) === b.base);
  }
  if (net.isIPv6(ip)) {
    const lower = ip.toLowerCase();
    if (lower === '::' || lower === '::1') return true;
    // IPv4 inside IPv6, in both spellings (URL turns ::ffff:127.0.0.1 into ::ffff:7f00:1), and NAT64.
    const mapped = lower.match(/^(?:::ffff:|::|64:ff9b::)(\d+\.\d+\.\d+\.\d+)$/);
    if (mapped) return isPrivateAddress(mapped[1]);
    const hex = lower.match(/^(?:::ffff:|::|64:ff9b::)([0-9a-f]{1,4}):([0-9a-f]{1,4})$/);
    if (hex) {
      const [hi, lo] = [parseInt(hex[1], 16), parseInt(hex[2], 16)];
      return isPrivateAddress([hi >> 8, hi & 255, lo >> 8, lo & 255].join('.'));
    }
    return /^(fc|fd|fe8|fe9|fea|feb|ff)/.test(lower);
  }
  return true;
}

/** The address names this machine or the local network, without asking DNS (local-only mode). */
export function isPrivateHostUrl(rawUrl) {
  try {
    const host = new URL(rawUrl).hostname.replace(/^\[|\]$/g, '').toLowerCase();
    if (net.isIP(host)) return isPrivateAddress(host);
    return !host.includes('.') || /\.(localhost|local|lan|home\.arpa|internal)$/.test(host);
  } catch {
    return false;
  }
}

/** Throws if the URL is not http(s) or resolves to a loopback / private / link-local address. */
export async function assertPublicUrl(rawUrl, { allowPrivate = false } = {}) {
  let u;
  try {
    u = new URL(rawUrl);
  } catch {
    throw new Error(tr('URL invalide.', 'Invalid URL.'));
  }
  if (u.protocol !== 'http:' && u.protocol !== 'https:') throw new Error(tr('Seuls les schémas http et https sont autorisés.', 'Only the http and https schemes are allowed.'));
  if (allowPrivate) return u;
  const host = u.hostname.replace(/^\[|\]$/g, '');
  const addrs = net.isIP(host) ? [{ address: host }] : await dns.lookup(host, { all: true });
  if (addrs.length === 0 || addrs.some((a) => isPrivateAddress(a.address))) {
    throw new Error(
      `Accès refusé : ${u.hostname} pointe vers la machine locale ou le réseau privé. Autorisez le réseau local dans la configuration du connecteur si c'est voulu.`
    );
  }
  return u;
}

/** The other way round: only addresses of this computer or its network. Used for a server the user said is theirs. */
export function privateLookup(hostname, options, callback) {
  const cb = typeof options === 'function' ? options : callback;
  const opts = typeof options === 'object' && options ? options : {};
  dns
    .lookup(hostname, { all: true, family: opts.family || 0 })
    .then((addrs) => {
      if (addrs.length === 0 || addrs.some((a) => !isPrivateAddress(a.address)))
        return cb(Object.assign(new Error(tr(`Accès refusé : ${hostname} n’est ni sur cet ordinateur ni sur votre réseau.`, `Access denied: ${hostname} is neither on this computer nor on your network.`)), { code: 'EPRIVATE' }));
      if (opts.all) return cb(null, addrs);
      cb(null, addrs[0].address, addrs[0].family);
    })
    .catch((err) => cb(err));
}

/**
 * DNS lookup used for the actual connection: every resolved address is checked
 * at connect time, so a host cannot answer "public" to the check and "private"
 * to the connection (DNS rebinding, risk C9).
 */
export function guardedLookup(hostname, options, callback) {
  const cb = typeof options === 'function' ? options : callback;
  const opts = typeof options === 'object' && options ? options : {};
  dns
    .lookup(hostname, { all: true, family: opts.family || 0 })
    .then((addrs) => {
      if (addrs.length === 0 || addrs.some((a) => isPrivateAddress(a.address))) {
        const err = new Error(tr(`Accès refusé : ${hostname} pointe vers la machine locale ou le réseau privé.`, `Access denied: ${hostname} points to this machine or the private network.`));
        err.code = 'EPRIVATE';
        return cb(err);
      }
      if (opts.all) return cb(null, addrs);
      cb(null, addrs[0].address, addrs[0].family);
    })
    .catch((err) => cb(err));
}

/**
 * fetch-like request for tool calls (HTTP connector). The URL is checked first,
 * then the connection itself goes through guardedLookup. Redirects are never
 * followed. Resolves with { status, headers: Map-like get(), text(), bytes(), cut }.
 * `onlyPrivate`: the address must be on this computer or its network (with `allowPrivate`).
 * `cut`: the answer was longer than maxBytes, and only its beginning is there.
 * `signal`: the whole time allowed, when `timeoutMs` only counts the silences. `until`: true once enough was read.
 */
export async function guardedRequest(rawUrl, { method = 'GET', headers = {}, body, timeoutMs = 15000, allowPrivate = false, onlyPrivate = false, maxBytes = 2_000_000, signal, until } = {}) {
  const u = await assertPublicUrl(rawUrl, { allowPrivate });
  const ip = u.hostname.replace(/^\[|\]$/g, '');
  if (onlyPrivate && net.isIP(ip) && !isPrivateAddress(ip)) throw Object.assign(new Error(tr(`Accès refusé : ${ip} n’est pas sur votre réseau.`, `Access denied: ${ip} is not on your network.`)), { code: 'EPRIVATE' });
  const mod = u.protocol === 'https:' ? await import('node:https') : await import('node:http');
  return new Promise((resolve, reject) => {
    const req = mod.request(
      u,
      { method, headers, timeout: timeoutMs, signal, ...(onlyPrivate ? { lookup: privateLookup } : allowPrivate ? {} : { lookup: guardedLookup }) },
      (res) => {
        const chunks = [];
        let size = 0;
        res.on('data', (c) => {
          size += c.length;
          if (size <= maxBytes) chunks.push(c);
          if (size <= maxBytes && until?.(c)) {
            done();
            req.destroy();
          }
        });
        const done = () => {
          const data = Buffer.concat(chunks);
          resolve({
            status: res.statusCode,
            headers: { get: (k) => res.headers[String(k).toLowerCase()] ?? null },
            text: async () => data.toString('utf-8'),
            bytes: async () => data,
            cut: size > maxBytes,
          });
        };
        res.on('end', done);
        res.on('error', reject);
      }
    );
    req.on('timeout', () => req.destroy(Object.assign(new Error(tr('Délai dépassé.', 'Timed out.')), { code: 'ETIMEDOUT' })));
    req.on('error', reject);
    if (body) req.write(body);
    req.end();
  });
}

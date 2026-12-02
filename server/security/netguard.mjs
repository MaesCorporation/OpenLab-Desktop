// Prevents tools (HTTP connector, web fetch) from reaching the local machine or
// the private network unless the user explicitly allows it. Without this, a
// prompt-injected model could call OpenLab's own API on 127.0.0.1 or a router
// admin page on the LAN.

import dns from 'node:dns/promises';
import net from 'node:net';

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
    const mapped = lower.match(/^::ffff:(\d+\.\d+\.\d+\.\d+)$/);
    if (mapped) return isPrivateAddress(mapped[1]);
    return /^(fc|fd|fe8|fe9|fea|feb|ff)/.test(lower);
  }
  return true;
}

/** Throws if the URL is not http(s) or resolves to a loopback / private / link-local address. */
export async function assertPublicUrl(rawUrl, { allowPrivate = false } = {}) {
  let u;
  try {
    u = new URL(rawUrl);
  } catch {
    throw new Error('URL invalide.');
  }
  if (u.protocol !== 'http:' && u.protocol !== 'https:') throw new Error('Seuls les schémas http et https sont autorisés.');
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

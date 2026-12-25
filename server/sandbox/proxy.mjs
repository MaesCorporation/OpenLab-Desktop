// The only way out of a box. Nothing passes unless its host was allowed, and every request is written down.
import crypto from 'node:crypto';
import dns from 'node:dns/promises';
import http from 'node:http';
import net from 'node:net';
import { isPrivateAddress } from '../security/netguard.mjs';

/** "example.org", "*.example.org", "192.168.1.20:8080". */
export function hostMatches(rule, host, port) {
  const [, name, only] = /^(.*?)(?::(\d+))?$/.exec(rule) || [];
  if (!name) return false;
  if (only ? Number(only) !== port : ![80, 443].includes(port)) return false;
  return name.startsWith('*.') ? host === name.slice(2) || host.endsWith(name.slice(1)) : host === name;
}

const clean = (h) =>
  String(h || '')
    .toLowerCase()
    .replace(/^\[|\]$/g, '')
    .replace(/\.$/, '');

/** A rule the user can agree to, or '' when it is not one: never "everything". */
export function cleanHost(value) {
  let v = String(value || '')
    .trim()
    .toLowerCase();
  if (/^https?:\/\//.test(v))
    try {
      const u = new URL(v);
      v = u.host;
    } catch {
      return '';
    }
  v = v.replace(/\/.*$/, '').replace(/\.$/, '');
  return /^(\*\.)?[a-z0-9][a-z0-9-]*(\.[a-z0-9-]+)+(:\d{1,5})?$/.test(v) || /^localhost:\d{1,5}$/.test(v) ? v : '';
}

const LOCAL_NAMES = /(^|\.)(localhost|local|lan|home|internal|intranet|corp)$/;
/** On the private network, as far as its name says. */
export const looksPrivate = (rule) => {
  const name = clean(rule.replace(/:\d+$/, ''));
  return (net.isIP(name) ? isPrivateAddress(name) : LOCAL_NAMES.test(name)) || !name.includes('.');
};

/**
 * @param {object} p
 * @param {() => string[]} p.allowed      hosts agreed to, read at each request
 * @param {(e:{host:string, port:number, ok:boolean, why?:string}) => void} p.onRequest
 * @param {(host:string) => Promise<string[]>} [p.lookup]
 */
export async function openProxy({ allowed, onRequest, lookup = async (h) => (await dns.lookup(h, { all: true })).map((a) => a.address), socketPath = '' }) {
  const token = crypto.randomBytes(18).toString('hex');
  const expected = `Basic ${Buffer.from(`box:${token}`).toString('base64')}`;
  const sockets = new Set();

  /** The addresses to connect to, in the order they were given; null when it is refused. The name is looked up here, once: it cannot change in between. */
  const pass = async (rawHost, port) => {
    const host = clean(rawHost);
    const refuse = (why) => {
      onRequest({ host, port, ok: false, why });
      return null;
    };
    if (!host || !port) return refuse('address');
    const rule = allowed().find((r) => hostMatches(r, host, port));
    if (!rule) return refuse('host');
    let addresses;
    try {
      addresses = net.isIP(host) ? [host] : await lookup(host);
    } catch {
      return refuse('unknown');
    }
    // A public name that leads to the private network: agreed to as something else.
    if (!addresses.length || (addresses.some((a) => isPrivateAddress(a)) && !looksPrivate(rule))) return refuse('private');
    onRequest({ host, port, ok: true });
    return addresses;
  };
  const known = (req) => {
    const given = Buffer.from(String(req.headers['proxy-authorization'] || ''));
    const want = Buffer.from(expected);
    return given.length === want.length && crypto.timingSafeEqual(given, want);
  };
  const DENIED = 'OpenLab: this host was not allowed for this box.\n';

  const server = http.createServer(async (req, res) => {
    if (!known(req)) return res.writeHead(407, { 'Proxy-Authenticate': 'Basic realm="OpenLab"' }).end();
    let u;
    try {
      u = new URL(req.url);
    } catch {
      return res.writeHead(400).end();
    }
    const port = Number(u.port) || 80;
    const [address] = (u.protocol === 'http:' && (await pass(u.hostname, port))) || [];
    if (!address) return res.writeHead(403, { 'Content-Type': 'text/plain' }).end(DENIED);
    const headers = { ...req.headers };
    for (const h of Object.keys(headers)) if (/^proxy-|^connection$/i.test(h)) delete headers[h];
    const out = http.request(
      { host: address, port, method: req.method, path: u.pathname + u.search, headers: { ...headers, host: u.host }, timeout: 30_000 },
      (r) => {
        res.writeHead(r.statusCode || 502, r.headers);
        r.pipe(res);
      }
    );
    out.on('timeout', () => out.destroy());
    out.on('error', () => (res.headersSent ? res.destroy() : res.writeHead(502).end()));
    req.pipe(out);
  });
  server.on('connect', async (req, client, head) => {
    client.on('error', () => client.destroy());
    if (!known(req)) return client.end('HTTP/1.1 407 Proxy Authentication Required\r\nProxy-Authenticate: Basic realm="OpenLab"\r\n\r\n');
    const m = /^(.*):(\d+)$/.exec(req.url || '');
    const addresses = m ? await pass(m[1], Number(m[2])) : null;
    if (!addresses) return client.end(`HTTP/1.1 403 Forbidden\r\nContent-Type: text/plain\r\nContent-Length: ${DENIED.length}\r\n\r\n${DENIED}`);
    // A site has several addresses, and one of them may not answer: the next one is tried, a few times.
    const reach = ([address, ...others]) => {
      let open = false;
      const out = net.connect(Number(m[2]), address, () => {
        open = true;
        client.write('HTTP/1.1 200 Connection Established\r\n\r\n');
        if (head.length) out.write(head);
        out.pipe(client).pipe(out);
      });
      sockets.add(out);
      out.on('error', () => {});
      out.on('close', () => {
        sockets.delete(out);
        if (!open && others.length && !client.destroyed) reach(others);
        else client.destroy();
      });
      client.on('close', () => out.destroy());
    };
    reach(addresses.slice(0, 4));
  });
  server.on('connection', (s) => {
    sockets.add(s);
    s.on('close', () => sockets.delete(s));
  });
  await new Promise((resolve, reject) => {
    server.once('error', reject);
    if (socketPath) server.listen(socketPath, resolve);
    else server.listen(0, '127.0.0.1', resolve);
  });
  return {
    token,
    port: socketPath ? 0 : server.address().port,
    close: () => {
      for (const s of sockets) s.destroy();
      return new Promise((r) => server.close(r));
    },
  };
}

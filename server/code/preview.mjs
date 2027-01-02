// The pages of a folder, seen in the panel: a small server for each folder, on this computer only, that gives files and
// nothing else. Another port is another origin: the page cannot read OpenLab, whose API refuses it anyway.
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { isSecretFile } from '../security/auto.mjs';
import { resolveInside } from '../security/paths.mjs';

const TYPES = { html: 'text/html; charset=utf-8', htm: 'text/html; charset=utf-8', css: 'text/css; charset=utf-8', js: 'text/javascript; charset=utf-8', mjs: 'text/javascript; charset=utf-8', json: 'application/json; charset=utf-8', svg: 'image/svg+xml', png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', gif: 'image/gif', webp: 'image/webp', avif: 'image/avif', ico: 'image/x-icon', woff: 'font/woff', woff2: 'font/woff2', ttf: 'font/ttf', txt: 'text/plain; charset=utf-8', md: 'text/plain; charset=utf-8', csv: 'text/csv; charset=utf-8', pdf: 'application/pdf', mp4: 'video/mp4', webm: 'video/webm', mp3: 'audio/mpeg', wasm: 'application/wasm', map: 'application/json' };
/** Where the page to show usually is. */
const PLACES = ['index.html', 'public/index.html', 'dist/index.html', 'build/index.html', 'out/index.html', 'site/index.html', 'src/index.html', 'www/index.html'];

/** The page of a folder that can be shown as it is, or ''. One that needs to be built (Vite, Next…) is not. */
export function pageOf(root) {
  const ready = (p) => !/<script[^>]+src=["'][^"']+\.(?:tsx?|jsx|vue|svelte)["']/i.test(fs.readFileSync(path.join(root, p), 'utf-8').slice(0, 200_000));
  const place = PLACES.find((p) => fs.existsSync(path.join(root, p)) && ready(p));
  if (place) return place;
  const alone = fs.existsSync(root) ? fs.readdirSync(root).filter((f) => /\.html?$/i.test(f)) : [];
  return alone.length === 1 && ready(alone[0]) ? alone[0] : '';
}

/** The name that the page of a folder gives itself, or ''. */
export function titleOf(root) {
  try {
    const page = pageOf(root);
    const text = page && /<title[^>]*>([^<]+)</i.exec(fs.readFileSync(path.join(root, page), 'utf-8').slice(0, 200_000))?.[1];
    const signs = { amp: '&', lt: '<', gt: '>', quot: '"', nbsp: ' ', '#39': "'" };
    return String(text || '').replace(/&(amp|lt|gt|quot|nbsp|#39);/g, (_, n) => signs[n]).replace(/\s+/g, ' ').trim().slice(0, 100);
  } catch {
    return '';
  }
}

export class Previews {
  /**
   * @param {{get:()=>Record<string, number>, set:(v:Record<string, number>)=>void}} [ports] the port each folder had: an
   *   application keeps what its user wrote in it by its address, which must be the same after OpenLab was closed
   */
  constructor(ports = { get: () => ({}), set: () => {} }) {
    this.ports = ports;
    this.servers = new Map();
  }

  /** @returns {Promise<string>} the address of the page, '' when there is none */
  async open(root) {
    const page = pageOf(root);
    if (!page) return '';
    const base = page.includes('/') && !page.startsWith('src/') ? path.join(root, path.dirname(page)) : root;
    let s = this.servers.get(base);
    if (!s) {
      s = http.createServer((req, res) => this._serve(base, req, res));
      const listen = (port) => new Promise((ok, no) => s.once('error', no).listen(port, '127.0.0.1', () => (s.off('error', no), ok())));
      const had = this.ports.get()[base];
      // Taken by another program this time: any other one, and the old one is tried again next time.
      await (had ? listen(had).catch(() => listen(0)) : listen(0));
      if (!had) this.ports.set({ ...this.ports.get(), [base]: s.address().port });
      s.unref();
      this.servers.set(base, s);
    }
    return `http://127.0.0.1:${s.address().port}/${path.relative(base, path.join(root, page)).split(path.sep).map(encodeURIComponent).join('/')}`;
  }

  _serve(base, req, res) {
    const no = (code) => res.writeHead(code, { 'Content-Type': 'text/plain' }).end();
    // Only by its own address: a site of the internet that points its name here is refused.
    if (!/^127\.0\.0\.1:\d+$/.test(req.headers.host || '') || !['GET', 'HEAD'].includes(req.method)) return no(403);
    let file;
    try {
      file = resolveInside(base, `.${decodeURIComponent(new URL(req.url, 'http://x').pathname)}`);
      if (isSecretFile(file) || /[\\/]\.git([\\/]|$)/.test(file)) return no(404);
      if (fs.statSync(file).isDirectory()) file = path.join(file, 'index.html');
      if (!fs.statSync(file).isFile()) return no(404);
    } catch {
      return no(404);
    }
    res.writeHead(200, { 'Content-Type': TYPES[path.extname(file).slice(1).toLowerCase()] || 'application/octet-stream', 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' });
    if (req.method === 'HEAD') return res.end();
    fs.createReadStream(file).on('error', () => res.destroy()).pipe(res);
  }

  close() {
    for (const s of this.servers.values()) {
      s.closeAllConnections?.();
      s.close();
    }
    this.servers.clear();
  }
}

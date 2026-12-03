// Tailscale integration for remote control.
//
// Tailscale (https://tailscale.com) puts the user's own devices on a private,
// end-to-end encrypted network (WireGuard). With `tailscale serve`, this computer
// gets an HTTPS address (https://<machine>.<tailnet>.ts.net) with a valid
// certificate, reachable only from the user's own devices. Serve proxies to
// http://127.0.0.1:<port>, so requests still need a paired device token: Tailscale
// adds encryption, it does not replace OpenLab's authentication.
//
// Commands used (Tailscale docs, kb/1242/tailscale-serve):
//   tailscale status --json
//   tailscale serve status --json
//   tailscale serve --bg --https=443 http://127.0.0.1:<port>
//   tailscale serve --https=443 off
// The CLI is run with execFile (no shell) and fixed arguments only.
import { execFile } from 'node:child_process';
import fs from 'node:fs';

import { tr } from '../i18n.mjs';
const CANDIDATES = [
  'tailscale',
  'C:\\Program Files\\Tailscale\\tailscale.exe',
  '/usr/local/bin/tailscale',
  '/usr/bin/tailscale',
  '/opt/homebrew/bin/tailscale',
  '/Applications/Tailscale.app/Contents/MacOS/Tailscale',
];

/** Runs a command without a shell. Resolves { code, stdout, stderr }; code -1 if it cannot start. */
export function defaultRunner(file, args, { timeoutMs = 15000 } = {}) {
  return new Promise((resolve) => {
    execFile(
      file,
      args,
      // TAILSCALE_BE_CLI: on macOS the app binary acts as the CLI only with this set.
      { timeout: timeoutMs, windowsHide: true, env: { ...process.env, TAILSCALE_BE_CLI: '1' }, maxBuffer: 2_000_000 },
      (err, stdout, stderr) => {
        if (err && (err.code === 'ENOENT' || err.code === 'EACCES')) return resolve({ code: -1, stdout: '', stderr: String(err.message) });
        resolve({ code: err ? (typeof err.code === 'number' ? err.code : 1) : 0, stdout: String(stdout || ''), stderr: String(stderr || '') });
      }
    );
  });
}

const HOST = /^[a-z0-9-]+(\.[a-z0-9-]+)*\.ts\.net$/;

export class Tailscale {
  /** @param {{ run?: typeof defaultRunner, exists?: (p: string) => boolean }} [opts] */
  constructor({ run = defaultRunner, exists = (p) => fs.existsSync(p) } = {}) {
    this.run = run;
    this.exists = exists;
    this.cli = null;
  }

  async _cli() {
    if (this.cli) return this.cli;
    for (const c of CANDIDATES) {
      if (c !== 'tailscale' && !this.exists(c)) continue;
      const r = await this.run(c, ['version'], { timeoutMs: 5000 });
      if (r.code === 0) return (this.cli = c);
    }
    return null;
  }

  /** { installed, running, host, error } — host is the machine's MagicDNS name without the final dot. */
  async status() {
    const cli = await this._cli();
    if (!cli) return { installed: false, running: false, host: '', error: '' };
    const r = await this.run(cli, ['status', '--json']);
    let json = null;
    try {
      json = JSON.parse(r.stdout);
    } catch {
      // not running, or logged out: the CLI prints text
    }
    const running = json?.BackendState === 'Running';
    const host = String(json?.Self?.DNSName || '')
      .replace(/\.$/, '')
      .toLowerCase();
    return {
      installed: true,
      running,
      host: running && HOST.test(host) ? host : '',
      error: running ? '' : 'Tailscale est installé mais pas connecté sur cet ordinateur.',
    };
  }

  /** Proxy targets currently served on HTTPS 443 (to avoid replacing someone else's setup). */
  async served443() {
    const cli = await this._cli();
    if (!cli) return [];
    const r = await this.run(cli, ['serve', 'status', '--json']);
    try {
      const cfg = JSON.parse(r.stdout || '{}') || {};
      return Object.entries(cfg.Web || {})
        .filter(([hostPort]) => hostPort.endsWith(':443'))
        .flatMap(([, web]) => Object.values(web?.Handlers || {}).map((h) => String(h?.Proxy || '')))
        .filter(Boolean);
    } catch {
      return [];
    }
  }

  /**
   * Serves http://127.0.0.1:<port> at https://<host>/ on the user's tailnet.
   * `ownTargets`: targets OpenLab itself set up before (a previous port), safe to replace.
   * Returns { ok, url, target, error, enableUrl }.
   */
  async serve(port, ownTargets = []) {
    if (!Number.isInteger(port) || port <= 0 || port > 65535) return { ok: false, error: tr('Port invalide.', 'Invalid port.') };
    const st = await this.status();
    if (!st.installed) return { ok: false, error: tr('Tailscale n’est pas installé sur cet ordinateur.', 'Tailscale is not installed on this computer.') };
    if (!st.host)
      return { ok: false, error: st.error || tr('Nom Tailscale introuvable (MagicDNS désactivé ?).', 'Tailscale name not found (MagicDNS turned off?).') };
    const target = `http://127.0.0.1:${port}`;
    const other = (await this.served443()).filter((t) => t !== target && !ownTargets.includes(t));
    if (other.length) {
      return {
        ok: false,
        error: tr(
          `Le port HTTPS 443 de Tailscale est déjà utilisé sur cet ordinateur (${other[0]}). OpenLab ne le remplace pas : libérez-le avec « tailscale serve --https=443 off ».`,
          `Tailscale HTTPS port 443 is already used on this computer (${other[0]}). OpenLab does not replace it: free it with “tailscale serve --https=443 off”.`
        ),
      };
    }
    const r = await this.run(await this._cli(), ['serve', '--bg', '--https=443', target], { timeoutMs: 30000 });
    if (r.code !== 0) {
      const out = `${r.stdout}\n${r.stderr}`;
      // When HTTPS/Serve is not enabled on the tailnet, the CLI may print a link to enable it.
      const link = out.match(/https:\/\/login\.tailscale\.com\/[^\s"'<>]+/);
      return {
        ok: false,
        enableUrl: link ? link[0] : '',
        error: link
          ? 'Activez HTTPS pour votre réseau Tailscale (lien ci-dessous), puis réessayez.'
          : `Tailscale a refusé de créer l’adresse HTTPS : ${out.trim().slice(0, 300) || 'erreur inconnue'}. Vérifiez que MagicDNS et HTTPS sont activés dans la console Tailscale (DNS).`,
      };
    }
    return { ok: true, url: `https://${st.host}`, host: st.host, target };
  }

  /** Stops what OpenLab served on 443 (only if it is still OpenLab's target). */
  async stop(target) {
    const cli = await this._cli();
    if (!cli || !target) return;
    const current = await this.served443();
    if (current.length && !current.includes(target)) return; // replaced by the user since: leave it
    await this.run(cli, ['serve', '--https=443', 'off']);
  }
}

// OpenLab on a server (a VPS, or a virtual machine): no window, and no key written in clear.
//
//   node server/host.mjs             starts, then waits for the passphrase (a file given by Docker, or the page)
//   node server/host.mjs pair        prints a pairing code, from inside the server
//   node server/host.mjs backup      makes a backup now
//   node server/host.mjs restore <name>   puts a backup back at the next start
//   node server/host.mjs import <folder>  takes the data of a computer, before the first start
//
// The key that encrypts the secrets is itself encrypted with the passphrase (scrypt, AES-256-GCM). Until the
// passphrase is given, nothing starts: no agent, no channel, no task. Then everything starts, and the key stays
// in memory only. See docs/hosting.md.
import crypto from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { env } from './config.mjs';
import { checkPasswordStrength } from './security/account.mjs';

const DATA = path.resolve(env('DATA_DIR') || '/data');
const PORT = Number(env('PORT') || 3847);
const HOST = String(env('PUBLIC_HOST') || '').toLowerCase();
// In Docker, /run/openlab is a folder in memory that only the server's user can open.
const RUN = env('RUN_DIR') || (fs.existsSync('/run/openlab') ? '/run/openlab' : path.join(os.tmpdir(), 'openlab-run'));

/**
 * Where the commands run inside the server (pair, backup) reach it: a local socket, in a folder only the server's
 * user can open (a named pipe on Windows). No secret is written anywhere: what comes through it acts as the server.
 */
export const controlPath = (data = DATA, run = RUN) =>
  process.platform === 'win32'
    ? `\\\\.\\pipe\\openlab-${crypto.createHash('sha256').update(path.resolve(data)).digest('hex').slice(0, 16)}`
    : path.join(run, 'ctl');
const KDF = { N: 2 ** 17, r: 8, p: 1, maxmem: 512 * 1024 * 1024 };
const log = (...a) => console.log(`[OpenLab serveur] ${a.join(' ')}`);

const vaultFile = () => path.join(DATA, 'openlab', 'host-vault.json');
const derive = (pass, salt) => crypto.scryptSync(pass.normalize('NFKC'), Buffer.from(salt, 'base64'), 32, KDF);

/** @returns {string} the data key in hex, or throws when the passphrase is wrong */
export function openVault(file, pass) {
  const v = JSON.parse(fs.readFileSync(file, 'utf-8'));
  const d = crypto.createDecipheriv('aes-256-gcm', derive(pass, v.salt), Buffer.from(v.iv, 'base64'));
  d.setAuthTag(Buffer.from(v.tag, 'base64'));
  try {
    return Buffer.concat([d.update(Buffer.from(v.data, 'base64')), d.final()]).toString('hex');
  } catch {
    throw Object.assign(new Error('Phrase secrète incorrecte.'), { wrong: true });
  }
}

export function createVault(file, pass) {
  const salt = crypto.randomBytes(16).toString('base64');
  const iv = crypto.randomBytes(12);
  const key = crypto.randomBytes(32);
  const c = crypto.createCipheriv('aes-256-gcm', derive(pass, salt), iv);
  const data = Buffer.concat([c.update(key), c.final()]);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(
    file,
    JSON.stringify({
      v: 1,
      kdf: 'scrypt',
      N: KDF.N,
      r: KDF.r,
      p: KDF.p,
      salt,
      iv: iv.toString('base64'),
      tag: c.getAuthTag().toString('base64'),
      data: data.toString('base64'),
    }),
    { mode: 0o600, flag: 'wx' }
  );
  return key.toString('hex');
}

/** Long enough to resist a copy of the disk: the server is reachable by anyone. */
export const weakPassphrase = (p) =>
  String(p || '').length < 16 ? 'La phrase secrète doit faire au moins 16 caractères. Une phrase de cinq mots convient.' : '';

const page = (body, status = 200) => [
  status,
  `<!doctype html><html lang="fr"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>OpenLab · déverrouillage</title>
<style>body{font:16px system-ui,sans-serif;background:#fff;color:#1a1a1a;max-width:32rem;margin:10vh auto;padding:0 1.25rem}h1{font-size:1.35rem}label{display:block;margin:1rem 0 .3rem}input{width:100%;padding:.6rem;font:inherit;border:1px solid #767676;border-radius:.5rem;box-sizing:border-box}button{margin-top:1.25rem;padding:.6rem 1rem;font:inherit;background:#1a1a1a;color:#fff;border:0;border-radius:.5rem}p{line-height:1.5}.e{color:#b3261e}@media(prefers-color-scheme:dark){body{background:#1a1a1a;color:#eee}input{background:#262626;color:#eee;border-color:#8a8a8a}button{background:#eee;color:#1a1a1a}.e{color:#ff8a80}}</style></head><body>${body}</body></html>`,
];

/** Before the passphrase: one page, one form, nothing else. Wrong tries make the next one wait longer. */
function waitForPassphrase(first) {
  return new Promise((resolve) => {
    const fails = new Map(); // ip -> { n, until }
    const form = (error = '') =>
      page(`<h1>OpenLab est verrouillé</h1>
<p>${first ? 'Premier démarrage. Choisissez la phrase secrète qui protège les clés de ce serveur, puis le compte qui servira à vous connecter.' : 'Ce serveur a redémarré. Donnez la phrase secrète pour qu’il reprenne : rien ne tourne avant.'}</p>
${error ? `<p class="e" role="alert">${error}</p>` : ''}
<form method="post" action="/unlock"><label for="p">Phrase secrète</label><input id="p" name="passphrase" type="password" autocomplete="${first ? 'new-password' : 'current-password'}" required minlength="16">
${first ? '<label for="c">La même, encore</label><input id="c" name="confirm" type="password" autocomplete="new-password" required><label for="u">Identifiant du compte</label><input id="u" name="username" autocomplete="username" required><label for="w">Mot de passe du compte</label><input id="w" name="password" type="password" autocomplete="new-password" required>' : ''}
<button type="submit">${first ? 'Créer et démarrer' : 'Déverrouiller'}</button></form>
<p>Elle n’est écrite nulle part : si vous la perdez, les clés enregistrées sur ce serveur sont perdues.</p>`);
    const server = http.createServer((req, res) => {
      const send = ([status, html]) =>
        res
          .writeHead(status, {
            'Content-Type': 'text/html; charset=utf-8',
            'Cache-Control': 'no-store',
            'X-Frame-Options': 'DENY',
            'Content-Security-Policy': "default-src 'none'; style-src 'unsafe-inline'; form-action 'self'",
          })
          .end(html);
      if (req.url === '/api/health') return res.writeHead(503, { 'Content-Type': 'application/json' }).end('{"locked":true}');
      if (req.method !== 'POST' || req.url !== '/unlock') return send(form());
      const ip = req.socket.remoteAddress || '';
      const f = fails.get(ip) || { n: 0, until: 0 };
      if (f.until > Date.now())
        return send(page(`<h1>Patientez</h1><p>Trop d’essais. Réessayez dans ${Math.ceil((f.until - Date.now()) / 1000)} secondes.</p>`, 429));
      let raw = '';
      req.on('data', (d) => (raw = (raw + d).slice(0, 4096)));
      req.on('end', () => {
        const q = new URLSearchParams(raw);
        const pass = q.get('passphrase') || '';
        try {
          if (first) {
            const weak = weakPassphrase(pass);
            if (weak) return send(form(weak));
            if (pass !== q.get('confirm')) return send(form('Les deux phrases ne sont pas les mêmes.'));
            // The account is checked here, before the vault exists: refused later, the server would have no account.
            const user = String(q.get('username') || '').trim();
            const password = String(q.get('password') || '');
            const weakAccount =
              !user || user.length > 80
                ? 'Identifiant du compte requis (80 caractères au plus).'
                : password.length < 12
                  ? 'Le mot de passe du compte doit faire au moins 12 caractères : ce serveur sera joignable depuis Internet.'
                  : checkPasswordStrength(password, user);
            if (weakAccount) return send(form(weakAccount));
            const key = createVault(vaultFile(), pass);
            send(page('<h1>C’est parti</h1><p>OpenLab démarre. Rechargez cette page dans quelques secondes.</p>'));
            server.close();
            resolve({ key, account: { username: user, password } });
          } else {
            const key = openVault(vaultFile(), pass);
            send(page('<h1>Déverrouillé</h1><p>OpenLab démarre. Rechargez cette page dans quelques secondes.</p>'));
            server.close();
            resolve({ key });
          }
        } catch (err) {
          if (!err.wrong) return send(form('Erreur inattendue. Regardez les journaux du serveur.'));
          f.n++;
          f.until = Date.now() + Math.min(15 * 60_000, 2 ** f.n * 1000);
          fails.set(ip, f);
          log(`phrase secrète refusée (${ip})`);
          send(form('Phrase secrète incorrecte.'));
        }
      });
    });
    server.listen(PORT, '0.0.0.0', () => log(`verrouillé : en attente de la phrase secrète sur le port ${PORT}`));
  });
}

async function start() {
  fs.mkdirSync(DATA, { recursive: true });
  const first = !fs.existsSync(vaultFile());
  let unlocked;
  const given = env('PASSPHRASE_FILE');
  if (given && fs.existsSync(given)) {
    // Given by Docker at the start (a secret): read, used, and never copied.
    const pass = fs.readFileSync(given, 'utf-8').trim();
    if (first) {
      const weak = weakPassphrase(pass);
      if (weak) throw new Error(weak);
      unlocked = { key: createVault(vaultFile(), pass) };
    } else unlocked = { key: openVault(vaultFile(), pass) };
  } else unlocked = await waitForPassphrase(first);

  const { startServer } = await import('./index.mjs');
  const appSecret = crypto.randomBytes(32).toString('base64url');
  const instance = await startServer({
    port: PORT,
    dataDir: DATA,
    appSecret,
    dataKeyHex: unlocked.key,
    keyProtection: 'passphrase',
    hosted: { publicHost: HOST, listenHost: '0.0.0.0' },
  });
  // For the commands run inside the server (pair, backup): they come through the local socket, as the server itself.
  fs.mkdirSync(RUN, { recursive: true, mode: 0o700 });
  const ctl = controlPath();
  if (process.platform !== 'win32') fs.rmSync(ctl, { force: true }); // left by a server that was killed
  const control = http.createServer((req, res) => {
    req.headers['x-openlab-app'] = appSecret;
    req.headers.host = `127.0.0.1:${instance.port}`;
    delete req.headers.origin;
    instance.server.emit('request', req, res);
  });
  await new Promise((resolve, reject) => control.once('error', reject).listen(ctl, resolve));
  if (process.platform !== 'win32') fs.chmodSync(ctl, 0o600);
  if (unlocked.account && instance.account.isEnabled()) log('les données importées ont déjà un compte : c’est lui qui sert, pas celui du formulaire');
  else if (unlocked.account) {
    await instance.account.setup(unlocked.account);
    log('compte créé');
  }
  log(`démarré${HOST ? ` pour https://${HOST}` : ''}. Pour relier un navigateur ou un téléphone : node server/host.mjs pair`);
  const stop = async () => {
    control.close();
    await instance.close();
    process.exit(0);
  };
  process.on('SIGINT', stop);
  process.on('SIGTERM', stop);
}

/** A command run inside the server: through its local socket, which only the server's user can open. */
function ask(method, p, body) {
  const data = body === undefined ? null : JSON.stringify(body);
  return new Promise((resolve, reject) => {
    const req = http.request(
      {
        socketPath: controlPath(),
        path: p,
        method,
        headers: { 'Content-Type': 'application/json', ...(data ? { 'Content-Length': Buffer.byteLength(data) } : {}) },
      },
      (res) => {
        let raw = '';
        res.setEncoding('utf-8');
        res.on('data', (d) => (raw += d));
        res.on('end', () => {
          let out = {};
          try {
            out = JSON.parse(raw);
          } catch {
            // not JSON
          }
          if (res.statusCode >= 400) reject(new Error(out.error || `HTTP ${res.statusCode}`));
          else resolve(out);
        });
      }
    );
    // Our own words, not the raw error of the socket.
    req.on('error', (err) =>
      reject(new Error(['ENOENT', 'ECONNREFUSED'].includes(err.code) ? 'OpenLab ne tourne pas, ou attend sa phrase secrète.' : 'Le serveur ne répond pas.'))
    );
    req.end(data);
  });
}

const [command, arg] = process.argv.slice(2);
// Read by the tests too: it only acts when it is the program that was started.
/** What a system error means, in fixed words. */
const SYSTEM = {
  ENOENT: 'Fichier ou dossier introuvable.',
  EACCES: 'Accès refusé à ce fichier ou ce dossier.',
  EPERM: 'Opération refusée par le système.',
  ENOSPC: 'Plus de place sur le disque.',
  EEXIST: 'Ce fichier existe déjà.',
};
const main = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (main)
  try {
    if (!command) await start();
    else if (command === 'pair') {
      const { code, urls } = await ask('POST', '/api/remote/pairing');
      console.log(`Code d’appairage, valable 10 minutes : ${code}\n${urls.join('\n')}`);
    } else if (command === 'backup') {
      const made = (await ask('POST', '/api/backups', {})).backups?.[0];
      console.log(`Sauvegarde faite : ${made?.name}\nPour la remettre : node server/host.mjs restore ${made?.name}`);
    } else if (command === 'restore') {
      if (!arg) throw new Error('Quelle sauvegarde ? node server/host.mjs backup la crée, et son nom est dans le dossier backups.');
      const { scheduleRestore } = await import('./storage/backups.mjs');
      scheduleRestore(DATA, arg);
      console.log('Elle sera remise au prochain démarrage. Redémarrez le conteneur.');
    } else if (command === 'import') {
      const from = path.resolve(String(arg || ''));
      const to = DATA;
      if (!fs.existsSync(path.join(from, 'openlab.sqlite'))) throw new Error('Ce dossier ne contient pas de données OpenLab (openlab.sqlite).');
      if (fs.existsSync(path.join(to, 'openlab.sqlite'))) throw new Error('Ce serveur a déjà des données : rien n’est remplacé.');
      fs.mkdirSync(to, { recursive: true });
      for (const name of ['openlab.sqlite', 'openlab.sqlite-wal', 'OpenLabWorkspace', 'skills', 'attachments'])
        if (fs.existsSync(path.join(from, name))) fs.cpSync(path.join(from, name), path.join(to, name), { recursive: true });
      console.log('Données copiées. Les clés de l’ordinateur ne passent pas : elles étaient protégées par son système, ressaisissez-les ici.');
    } else throw new Error('Commande inconnue. Les commandes : pair, backup, restore <sauvegarde>, import <dossier>.');
  } catch (err) {
    // A system error names the path that was typed: it is said in fixed words only.
    console.error(`[OpenLab serveur] ${err.code ? SYSTEM[err.code] || 'Erreur du système.' : String(err.message).replace(/\n|\r/g, '')}`);
    process.exit(1);
  }

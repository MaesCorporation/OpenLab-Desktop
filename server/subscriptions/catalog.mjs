// The subscriptions a user may already pay for, each through the official program of its maker, not modified.
// Conditions read on 30 December 2026 (docs/ABONNEMENTS.md): Google allows a third-party window over `agy acp` when a person
// drives it; OpenAI allows the sign-in of Codex in a local, open-source application; Anthropic lets a user
// sign in to the unmodified Claude Code, and does not let another application offer that sign-in: it stays in Claude Code.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { tr } from '../i18n.mjs';

const WIN = process.platform === 'win32';
const NPM = 'https://registry.npmjs.org';
const ADAPTER = { name: 'codex-acp 2.18.0', url: `${NPM}/@agentclientprotocol/codex-acp/-/codex-acp-2.18.0.tgz`, size: 483396, sha512: 'OXeyd7mG8ZOIGGiW+ZwoW6G6Exm1VC/+UH9gVGKa/PwH50fY4e3zTCccPgpFhYVDs1CbfC7cJIQTdE+M0FyPNg==', to: 'adapter' };
const CODEX = '0.180.0';
/** Published by OpenAI on npm: size and SHA-512, from the registry. */
const CODEX_BUILDS = {
  'linux-x64': [163489578, 'J4NDVus5omTCK+onN+a8KFUcXmP2ddc3FB/FPikrGQfIU5eJyMZ/5gu5bvp49+9pbbvx2YwO6VDMqmT+arcyQg=='],
  'linux-arm64': [165824016, '8biBqj5XLrjfB1PKB5/WlZjKUGhQ8koRBVi5CIRwg97ZXlcd039vizJ3gOfr/3z/0sUaI+9Rx8GVEtS+fsQ5sA=='],
  'win32-x64': [173135347, 'd2lvL89PG2IqUOoF66EeGOUP9swhXcXDrjcEUqf0oEwa6jUWbGGpi6pnZWugr4UsqsHNcPgMlA5JnHINRH6g0Q=='],
  'win32-arm64': [160998024, 'Xgm/yL/aXoyP3AGMPKCGf7n0MK6svAjEr9KZCjodbGnhESTLEpxgw13Qotc4swycbqmRVLOTMvArq/jrVOFbcw=='],
  'darwin-x64': [159255419, 'ActayWiZ1sOVQCZkZEMFzRB5eEYi8Baiesav+QLZSkwjH8ZTPMRVVM/9mRkHRXv0LYdsjYrEr8okKSPNiqmHCA=='],
  'darwin-arm64': [147801584, '19IG8fNGmwNPqdkP9EusfDJKCP1iexr+WqpgUMSBD5fSstK25p4G+g4w43G1Mlu286PI+nFEDWyA1bjVSTxAJA=='],
};
/** The adapter of the ACP project, and what it needs. The program of Anthropic is the one of the user. */
const CLAUDE_ACP = '0.120.1';
const pack = (name, version, size, sha512) => ({ name: `${name} ${version}`, url: `${NPM}/${name}/-/${name.split('/').at(-1)}-${version}.tgz`, size, sha512, to: `node_modules/${name}`, strip: true });
const CLAUDE_FILES = [
  pack('@agentclientprotocol/claude-agent-acp', CLAUDE_ACP, 1027691, 'nGiRJyubVQaToGCUtegc8QZHwOr/Nobkkq1VEa9PqYwYQehn9IyrxY5VWtyIBOrXTjvDl2mwFoNlAW27Lf9ALA=='),
  pack('@agentclientprotocol/sdk', '2.16.0', 794694, '5OZ8Q5YBQDMjaPyn1K6L1VjnJpPMG8x3szl1a66mKMY3a70mKdyOGoyrwZO3pguxkuM6rvIhRuX+Qr91/lF+gA=='),
  pack('@anthropic-ai/claude-agent-sdk', '0.3.355', 1716941, '17eq37sz6AMnrKjmIcFA840LZX6lUFTYk2NGNtoKPH9zwTeKXs7GkROWNV7lpC8ipIfGERQ/ZhNA8YwKsyfyxQ=='),
  pack('zod', '4.6.7', 1141941, 'g8W2D2kU6a8untc053fX1uVBKzM7yqAxW/3zwk83+6RyF2+SKOuV+c0wBDhUwzV1PaGapmZH+rmcUzPf+3CGwg=='),
  pack('diff', '9.0.0', 152500, 'svtcdpS8CgJyqAjEQIXdb3OjhFVVYjzGAPO8WGCmRbrml64SPw/jJD4GoE98aR7r25A0XcgrK3F02yw9R/vhQw=='),
];

/** Asked by the official installer of Antigravity itself (antigravity.google/cli/install.sh). */
const AGY = 'https://antigravity-cli-auto-updater-974169037036.us-central1.run.app/manifests';

const isFile = (f) => {
  try {
    return fs.statSync(f).isFile();
  } catch {
    return false; // not there, or a shortcut of the Windows store, which cannot be read
  }
};
/** npm, pnpm and yarn leave a small `name.cmd` on Windows, which calls the real program: the file it names. */
function behindCmd(dir, name) {
  try {
    const called = /%(?:~dp0|dp0%)[\\/]?([^"%\r\n]+\.exe)"/i.exec(fs.readFileSync(path.join(dir, `${name}.cmd`), 'utf-8'))?.[1];
    return called ? path.join(dir, ...called.split(/[\\/]/)) : '';
  } catch {
    return '';
  }
}
/**
 * A program the user has already, by its full path. The usual places are looked at too: the PATH of an application already
 * open does not know what was installed since. https://code.claude.com/docs/en/troubleshoot-install
 */
export function onComputer(name, { win = WIN, env = process.env, home = os.homedir() } = {}) {
  const local = env.LOCALAPPDATA || path.join(home, 'AppData', 'Local');
  const winget = path.join(local, 'Microsoft', 'WinGet');
  let packages = [];
  if (win)
    try {
      packages = fs.readdirSync(path.join(winget, 'Packages')).filter((n) => /^Anthropic\.ClaudeCode_/i.test(n)).map((n) => path.join(winget, 'Packages', n));
    } catch {
      // no WinGet
    }
  const usual = win
    ? [path.join(local, 'agy', 'bin'), path.join(env.APPDATA || path.join(home, 'AppData', 'Roaming'), 'npm'), path.join(winget, 'Links'), ...packages]
    : ['/opt/homebrew/bin', '/usr/local/bin'];
  const places = [...(env.PATH || '').split(path.delimiter), path.join(home, '.local', 'bin'), ...usual]
    .map((d) => d.replace(/^"|"$/g, ''))
    // An old Claude for the desktop puts its own `Claude.exe` there: it would open instead of Claude Code.
    .filter((d) => path.isAbsolute(d) && !(win && /[\\/]WindowsApps[\\/]?$/i.test(d)));
  return places.flatMap((d) => (win ? [path.join(d, `${name}.exe`), behindCmd(d, name)] : [path.join(d, name)])).find((f) => f && isFile(f)) || '';
}
/** Where the archive of Codex keeps its program. */
function codexIn(dir) {
  const vendor = path.join(dir, 'codex', 'package', 'vendor');
  const [triple] = fs.existsSync(vendor) ? fs.readdirSync(vendor) : [];
  const file = triple ? path.join(vendor, triple, 'bin', WIN ? 'codex.exe' : 'codex') : '';
  return file && fs.existsSync(file) ? file : '';
}

/**
 * Claude Code gives up on a command after 10 minutes, and on a plug-in that says nothing after 1 to 5. The user has Stop:
 * a long work is waited for. Its own settings (code.claude.com/docs/en/env-vars), 23 days for those that want a number.
 */
export const UNHURRIED = {
  BASH_MAX_TIMEOUT_MS: '2000000000',
  MCP_TOOL_TIMEOUT: '2000000000',
  CLAUDE_CODE_MCP_TOOL_IDLE_TIMEOUT: '0',
  CLAUDE_CODE_MCP_AUTO_BACKGROUND_MS: '0',
  CLAUDE_CODE_MAX_WEB_SEARCHES_PER_SESSION: '1000000',
};

/**
 * `files`: what is downloaded, with its print; `run`: how it is started, once there; `signed`: is a subscription signed in
 * (the exit code, and the word that tells it from a key; `mute`: it said nothing that can be read); `auth`: its sign-in in the browser, by its name in the protocol;
 * `theirs`: the program must be the one of the user, already signed in by them; `missing` and `signIn` say what to do, with
 * the command to type.
 */
export const SUBSCRIPTIONS = [
  {
    id: 'sub-claude',
    name: 'Claude Pro / Max',
    by: 'Claude Code (Anthropic)',
    source: 'registry.npmjs.org : @agentclientprotocol/claude-agent-acp',
    version: CLAUDE_ACP,
    more: 'https://code.claude.com/docs/en/setup',
    // Signed in by the user inside Claude Code itself: OpenLab neither installs it nor offers its sign-in.
    theirs: () => onComputer('claude'),
    missing: () => ({
      why: tr(
        `Claude Code est introuvable sur cet ordinateur. L’application Claude, celle pour discuter, ne suffit pas. Ouvrez ${WIN ? 'PowerShell' : 'un terminal'}, collez cette commande d’Anthropic, puis revenez cliquer ici.`,
        `Claude Code was not found on this computer. The Claude application, the one to chat, is not enough. Open ${WIN ? 'PowerShell' : 'a terminal'}, paste this command from Anthropic, then come back and click here.`
      ),
      command: WIN ? 'irm https://claude.ai/install.ps1 | iex' : 'curl -fsSL https://claude.ai/install.sh | bash',
    }),
    signIn: (claude) => ({
      why: tr(
        `Claude Code est bien installé, mais pas connecté à votre abonnement. Ouvrez ${WIN ? 'PowerShell' : 'un terminal'}, collez cette commande et connectez-vous dedans (si rien n’est demandé, tapez /login). Puis revenez cliquer ici. OpenLab ne touche jamais à votre connexion.`,
        `Claude Code is installed, but not signed in to your subscription. Open ${WIN ? 'PowerShell' : 'a terminal'}, paste this command and sign in there (if nothing is asked, type /login). Then come back and click here. OpenLab never touches your sign-in.`
      ),
      command: `${WIN ? '& ' : ''}"${claude}"`,
    }),
    status: (claude) => [claude, 'auth', 'status'],
    least: [2, 1, 327],
    files: async () => CLAUDE_FILES,
    run: (dir, node) => {
      const adapter = path.join(dir, 'node_modules', '@agentclientprotocol', 'claude-agent-acp', 'dist', 'index.js');
      const claude = onComputer('claude');
      return claude && CLAUDE_FILES.every((f) => fs.existsSync(path.join(dir, f.to))) ? { command: [node, adapter], env: { CLAUDE_CODE_EXECUTABLE: claude, ...UNHURRIED }, status: [claude, 'auth', 'status'] } : null;
    },
    signed: ({ output }) => {
      let a;
      try {
        a = JSON.parse(output.slice(output.indexOf('{'), output.lastIndexOf('}') + 1));
      } catch {
        return 'mute';
      }
      if (a.loggedIn !== true) return 'no';
      return !a.apiKeySource && /^(?:claude\.ai|oauth_token)$/.test(a.authMethod || '') ? 'yes' : 'key';
    },
    // « Manual »: it asks before each change, and the rules of the conversation answer.
    modes: { read: 'default', write: 'default' },
  },
  {
    id: 'sub-chatgpt',
    name: 'ChatGPT',
    by: 'Codex (OpenAI)',
    source: 'registry.npmjs.org : @openai/codex',
    version: CODEX,
    more: 'https://developers.openai.com/codex/auth',
    files: async ({ platform, arch }) => {
      const [size, sha512] = CODEX_BUILDS[`${platform}-${arch}`] || [];
      return size ? [ADAPTER, { name: `Codex ${CODEX}`, url: `${NPM}/@openai/codex/-/codex-${CODEX}-${platform}-${arch}.tgz`, size, sha512, to: 'codex' }] : null;
    },
    run: (dir, node) => {
      const adapter = path.join(dir, 'adapter', 'package', 'dist', 'index.js');
      const codex = codexIn(dir);
      return codex && fs.existsSync(adapter) ? { command: [node, adapter], env: { CODEX_PATH: codex }, status: [codex, 'login', 'status'] } : null;
    },
    signed: ({ code, output }) => (code !== 0 ? 'no' : /api key/i.test(output) ? 'key' : 'yes'),
    auth: 'chat-gpt',
    modes: { read: 'read-only', write: 'workspace-write' },
  },
  {
    id: 'sub-gemini',
    name: 'Gemini',
    by: 'Antigravity (Google)',
    source: 'antigravity.google',
    more: 'https://antigravity.google/docs/cli/acp',
    /** Its last version, with the print its own installer checks. */
    files: async ({ platform, arch, fetchImpl }) => {
      const os_ = { linux: 'linux', darwin: 'darwin', win32: 'windows' }[platform];
      const cpu = { x64: 'amd64', arm64: 'arm64' }[arch];
      if (!os_ || !cpu) return null;
      const res = await fetchImpl(`${AGY}/${os_}_${cpu}.json`, { signal: AbortSignal.timeout(20_000) });
      const m = res.ok ? await res.json() : {};
      if (!/^https:\/\/(?:[\w-]+\.)*(?:googleapis\.com|google\.com|antigravity\.google|gvt1\.com)\//.test(m.url || '') || !/^[0-9a-f]{128}$/i.test(m.sha512 || '')) throw new Error(tr('Google n’a pas donné de version vérifiable.', 'Google gave no version that can be checked.'));
      const head = await fetchImpl(m.url, { method: 'HEAD', signal: AbortSignal.timeout(20_000) });
      const size = Number(head.headers.get('content-length'));
      if (!(size > 0) || size > 2e9) throw new Error(tr('Taille du téléchargement inconnue.', 'Unknown size of the download.'));
      const archive = /\.(?:tar\.gz|tgz|zip)(?:$|\?)/.test(m.url);
      return [{ name: `Antigravity CLI ${String(m.version || '').slice(0, 30)}`, url: m.url, size, sha512: Buffer.from(m.sha512, 'hex').toString('base64'), to: 'agy', ...(archive ? {} : { as: WIN ? 'agy.exe' : 'agy' }) }];
    },
    run: (dir) => {
      const own = ['agy', 'antigravity'].flatMap((n) => [path.join(dir, 'agy', n), path.join(dir, 'agy', `${n}.exe`)]).find((f) => fs.existsSync(f)) || onComputer('agy');
      return own ? { command: [own, 'acp'], env: {}, status: [own, 'login', '--status'] } : null;
    },
    signed: ({ code }) => (code === 0 ? 'yes' : 'no'),
    auth: 'oauth-personal',
  },
];

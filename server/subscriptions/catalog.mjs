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

/** A program the user has already, by its full path. */
function onComputer(name) {
  const file = WIN ? `${name}.exe` : name;
  const places = [...(process.env.PATH || '').split(path.delimiter), path.join(os.homedir(), '.local', 'bin'), ...(WIN ? [path.join(process.env.LOCALAPPDATA || '', 'agy', 'bin')] : ['/opt/homebrew/bin', '/usr/local/bin'])];
  return places.filter((d) => path.isAbsolute(d)).map((d) => path.join(d, file)).find((f) => fs.statSync(f, { throwIfNoEntry: false })?.isFile()) || '';
}
/** Where the archive of Codex keeps its program. */
function codexIn(dir) {
  const vendor = path.join(dir, 'codex', 'package', 'vendor');
  const [triple] = fs.existsSync(vendor) ? fs.readdirSync(vendor) : [];
  const file = triple ? path.join(vendor, triple, 'bin', WIN ? 'codex.exe' : 'codex') : '';
  return file && fs.existsSync(file) ? file : '';
}

/**
 * `files`: what is downloaded, with its print; `run`: how it is started, once there; `signed`: is a subscription signed in
 * (the exit code, and the word that tells it from a key); `auth`: its sign-in in the browser, by its name in the protocol;
 * `theirs`: the program must be the one of the user, already signed in by them, as `how` says.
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
    how: () =>
      tr(
        'Installez Claude Code depuis le site d’Anthropic, ouvrez-le une fois et connectez-vous dedans avec votre abonnement. Puis revenez ici. OpenLab utilise votre Claude Code tel quel et ne touche jamais à votre connexion.',
        'Install Claude Code from the Anthropic site, open it once and sign in there with your subscription. Then come back here. OpenLab uses your Claude Code as it is and never touches your sign-in.'
      ),
    least: [2, 1, 327],
    files: async () => CLAUDE_FILES,
    run: (dir, node) => {
      const adapter = path.join(dir, 'node_modules', '@agentclientprotocol', 'claude-agent-acp', 'dist', 'index.js');
      const claude = onComputer('claude');
      return claude && CLAUDE_FILES.every((f) => fs.existsSync(path.join(dir, f.to))) ? { command: [node, adapter], env: { CLAUDE_CODE_EXECUTABLE: claude }, status: [claude, 'auth', 'status'] } : null;
    },
    signed: ({ output }) => {
      let a;
      try {
        a = JSON.parse(output.slice(output.indexOf('{'), output.lastIndexOf('}') + 1));
      } catch {
        return 'no';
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

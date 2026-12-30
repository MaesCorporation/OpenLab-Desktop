// The subscriptions a user may already pay for, each through the official program of its maker, not modified.
// Conditions read on 30 December 2026 (docs/ABONNEMENTS.md): Google allows a third-party window over `agy acp` when a person
// drives it; OpenAI allows the sign-in of Codex in a local, open-source application; Anthropic does not allow another
// application to offer the sign-in of Claude without its agreement.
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
 * (the exit code, and the word that tells it from a key); `auth`: its sign-in in the browser, by its name in the protocol.
 */
export const SUBSCRIPTIONS = [
  {
    id: 'sub-claude',
    name: 'Claude Pro / Max',
    by: 'Claude Code (Anthropic)',
    blocked: () =>
      tr(
        'Anthropic n’autorise pas une autre application à proposer la connexion Claude Pro ou Max sans son accord. OpenLab ne contourne pas cette règle. Vous pouvez utiliser Claude ici avec une clé API.',
        'Anthropic does not allow another application to offer the Claude Pro or Max sign-in without its agreement. OpenLab does not go around this rule. You can use Claude here with an API key.'
      ),
    more: 'https://code.claude.com/docs/en/legal-and-compliance',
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

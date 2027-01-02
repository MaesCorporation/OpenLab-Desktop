// On a real Windows, with the real Claude Code and no account: each way of installing it is found, the program answers, and
// a click says « not signed in » with the command to type. Then the adapter itself is downloaded, checked and started.
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { Subscriptions } from '../server/subscriptions/service.mjs';
import { Acp } from '../server/subscriptions/acp.mjs';
import { onComputer, SUBSCRIPTIONS } from '../server/subscriptions/catalog.mjs';

const [way] = process.argv.slice(2);
const claude = onComputer('claude');
console.log(`${way} : ${claude || 'introuvable'}`);
if (!claude) process.exit(1);
console.log(execFileSync(claude, ['--version'], { encoding: 'utf-8' }).trim());

const kept = {};
const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'openlab-claude-'));
const [spec] = SUBSCRIPTIONS;
const subs = new Subscriptions({ db: { getSetting: (k, d) => kept[k] ?? d, setSetting: (k, v) => (kept[k] = v) }, dataDir, node: process.execPath, authorize: async () => ({ allowed: false }), list: [spec] });
const click = async () => {
  const from = Date.now();
  subs.start(spec.id);
  await subs.jobs.get(spec.id)?.done;
  const [now] = await subs.all();
  console.log(`${Date.now() - from} ms`, JSON.stringify({ state: now.state, why: now.why, command: now.command }));
  return now;
};
const now = await click();
if (!/pas connecté|not signed in/.test(now.why) || !now.command.includes(claude)) process.exit(1);

// Past the sign-in, as far as one can go without an account: the adapter speaks the protocol with this program.
spec.signed = () => 'yes';
console.log('après connexion :');
await click();
const run = spec.run(path.join(dataDir, 'subscriptions', spec.id), process.execPath);
if (!run) process.exit(1);
const acp = new Acp({ command: run.command, cwd: dataDir, env: run.env });
await acp.start();
console.log('adaptateur :', JSON.stringify(acp.can).slice(0, 300));
acp.close();
process.exit(0);

// What each step gives and how long it takes, on Windows: to see where the accents test stops (.github/workflows/windows.yml).
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { TerminalSessions } from '../server/code/terminal.mjs';
import { consoleText } from '../server/harness/console.mjs';
import { shellArgs, spawnShell } from '../server/harness/shell.mjs';

const root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'accents-')));
fs.writeFileSync(path.join(root, 'a.txt'), 'été à Nantes\n');
const shell = { kind: 'powershell', name: 'Windows PowerShell 5.1', file: path.join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe') };
const step = async (name, run) => {
  const from = Date.now();
  let timer;
  const late = new Promise((r) => (timer = setTimeout(() => r('STOPPED after 40 s'), 40_000)));
  const said = await Promise.race([run().catch((e) => `error ${e.message}`), late]);
  clearTimeout(timer);
  console.log(`${name}: ${Date.now() - from} ms ${JSON.stringify(said)}`);
};
const typed = async (command) => {
  const said = [];
  await new TerminalSessions().run(root, command, (e) => said.push(e.type === 'exit' ? `[${e.code}]` : e.data || '')).done;
  return said.join('');
};
const old = (command) =>
  new Promise((done) => {
    const p = spawnShell(command, { cwd: root, shell });
    const out = { out: '', err: '' };
    for (const k of ['out', 'err']) {
      const read = consoleText();
      p[`std${k}`].on('data', (c) => (out[k] += read.write(c)));
    }
    p.on('exit', (code) => (out.exit = code));
    p.on('close', () => done(out));
  });
await step('mkdir', () => typed('mkdir "dossier à moi"'));
await step('echo', () => typed('echo été à Noël'));
await step('dir', () => typed('dir /b'));
console.log(Buffer.from(shellArgs(shell, 'X').at(-1), 'base64').toString('utf16le'));
await step('5.1 alone', () => old("'bonjour'"));
await step('5.1 reads', () => old('Get-Content a.txt'));
await step('5.1 writes', () => old("(Get-Content -Raw a.txt).Replace('Nantes', 'Évry') | Set-Content -NoNewline b.txt"));
console.log(JSON.stringify(fs.existsSync(path.join(root, 'b.txt')) && fs.readFileSync(path.join(root, 'b.txt')).toString('latin1')));
process.exit(0);

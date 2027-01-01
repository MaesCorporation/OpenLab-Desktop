// Accents through programs: cut between two pieces, and the old letters of Windows.
import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { CodeTools } from '../../server/code/tools.mjs';
import { TerminalSessions } from '../../server/code/terminal.mjs';
import { runCommand, spawnShell, userShell } from '../../server/harness/shell.mjs';
import { Outputs } from '../../server/harness/output.mjs';
import { tempDir } from '../security/helpers.mjs';

/** Writes "été" with its first letter cut in two, as a busy program does. */
const cut = (root) => {
  fs.writeFileSync(path.join(root, 'cut.cjs'), "const b = Buffer.from('été\\n'); process.stdout.write(b.subarray(0, 1)); setTimeout(() => process.stdout.write(b.subarray(1)), 200);");
  return 'node cut.cjs';
};

describe('accents', () => {
  it('a letter that comes in two pieces is whole: command, program left running, terminal of the user', async () => {
    const root = fs.realpathSync(tempDir());
    const command = cut(root);
    const code = new CodeTools({ outputs: new Outputs(tempDir()) });
    for (const background of [false, true]) expect((await code.execute('code_shell', { command, background }, { root, access: 'write', owner: 'a' })).output, String(background)).toBe('été');
    const said = [];
    await new TerminalSessions().run(root, command, (e) => said.push(e.data || '')).done;
    expect(said.join('').trim()).toBe('été');
  });
  it('the names that git gives are readable', async () => {
    const root = fs.realpathSync(tempDir());
    fs.writeFileSync(path.join(root, 'été.txt'), '');
    expect((await runCommand({ command: 'git init -q && git status --short', cwd: root, timeoutMs: 20_000 })).output).toContain('été.txt');
  });
  it.skipIf(process.platform !== 'win32')('Windows: its own terminal, and files read by the old PowerShell', async () => {
    const root = fs.realpathSync(tempDir());
    fs.writeFileSync(path.join(root, 'a.txt'), 'été à Nantes\n');
    const say = (command, shell) =>
      new Promise((done) => {
        const p = spawnShell(command, { cwd: root, shell });
        let out = '';
        p.stdout.setEncoding('utf-8').on('data', (t) => (out += t));
        p.on('close', () => done(out.trim()));
      });
    const old = { kind: 'powershell', name: 'Windows PowerShell 5.1', file: path.join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe') };
    expect(await say('echo été', userShell())).toBe('été');
    expect(await say('Get-Content a.txt', old)).toBe('été à Nantes');
    await say("(Get-Content -Raw a.txt).Replace('Nantes', 'Évry') | Set-Content -NoNewline b.txt", old);
    expect(fs.readFileSync(path.join(root, 'b.txt'), 'utf-8').replace('\ufeff', '').trim()).toBe('été à Évry');
  }, 60_000);
});

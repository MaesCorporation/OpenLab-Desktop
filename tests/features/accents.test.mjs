// Accents through programs: cut between two pieces, and the old letters of Windows.
import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { CodeTools } from '../../server/code/tools.mjs';
import { TerminalSessions } from '../../server/code/terminal.mjs';
import { runCommand, spawnShell } from '../../server/harness/shell.mjs';
import { consoleText } from '../../server/harness/console.mjs';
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
  it('the letters of DOS are read when a line is not UTF-8; UTF-8 in any number of pieces stays as it is', () => {
    const dos = consoleText(true);
    expect(dos.write(Buffer.from([0x52, 0x82, 0x70, 0x0a, ...Buffer.from('été ✓\n'), 0x85, 0x20, 0x90]))).toBe('Rép\nété ✓\nà É');
    for (const size of [1, 2, 3, 5]) {
      const text = 'été 😀 où ✓ fin';
      const all = Buffer.from(text);
      const read = consoleText(true);
      let out = '';
      for (let i = 0; i < all.length; i += size) out += read.write(all.subarray(i, i + size));
      expect(out + read.end(), String(size)).toBe(text);
    }
    expect(consoleText(false).write(Buffer.from([0x82]))).toBe('\ufffd');
  });
  it('the names that git gives are readable', async () => {
    const root = fs.realpathSync(tempDir());
    fs.writeFileSync(path.join(root, 'été.txt'), '');
    expect((await runCommand({ command: 'git init -q && git status --short', cwd: root, timeoutMs: 20_000 })).output).toContain('été.txt');
  });
  it.skipIf(process.platform !== 'win32')('Windows: its own terminal, and files read by the old PowerShell', async () => {
    const root = fs.realpathSync(tempDir());
    fs.writeFileSync(path.join(root, 'a.txt'), 'été à Nantes\n');
    const typed = async (command) => {
      const said = [];
      await new TerminalSessions().run(root, command, (e) => said.push(e.data || '')).done;
      return said.join('').trim();
    };
    const old = (command) =>
      new Promise((done) => {
        const p = spawnShell(command, { cwd: root, shell: { kind: 'powershell', name: 'Windows PowerShell 5.1', file: path.join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe') } });
        const read = consoleText();
        let out = '';
        p.stdout.on('data', (c) => (out += read.write(c)));
        p.on('close', () => done(out.trim()));
      });
    await typed('mkdir "dossier à moi"');
    const seen = { echo: await typed('echo été à Noël'), dir: (await typed('dir /b')).includes('dossier à moi'), folder: fs.existsSync(path.join(root, 'dossier à moi')), read: await old('Get-Content a.txt') };
    await old("(Get-Content -Raw a.txt).Replace('Nantes', 'Évry') | Set-Content -NoNewline b.txt");
    seen.written = fs.readFileSync(path.join(root, 'b.txt'), 'utf-8').replace('\ufeff', '').trim();
    expect(seen).toEqual({ echo: 'été à Noël', dir: true, folder: true, read: 'été à Nantes', written: 'été à Évry' });
  }, 120_000);
});

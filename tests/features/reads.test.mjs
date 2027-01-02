// A file that its language can no longer read is seen, and nothing of it is run.
import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { brokenFiles, brokenText } from '../../server/code/reads.mjs';
import { changesFiles, justAsks } from '../../server/harness/strict.mjs';
import { which } from '../../server/skills/packages.mjs';
import { tempDir } from '../security/helpers.mjs';

describe('files that no longer read', () => {
  it('each in its language, only those just changed, and none is run', async () => {
    const root = tempDir();
    const write = (f, t) => fs.writeFileSync(path.join(root, f), t);
    const mark = path.join(root, 'ran');
    write('old.js', 'let = ;');
    fs.utimesSync(path.join(root, 'old.js'), 1, 1);
    write('good.py', `open(${JSON.stringify(mark)}, 'w')\n`);
    write('ast.py', 'raise SystemExit(3)\n');
    write('bad.py', 'def prix(total)\ndef double(x): return 2 * x\n');
    write('good.js', `import fs from 'node:fs';\nfs.writeFileSync(${JSON.stringify(mark)}, '');\n`);
    write('page.js', 'export const A = () => <p>Bonjour</p>;\n');
    write('bad.js', 'const a = 1;\nfunction (\n');
    write('data.json', '{"a": 1,}');
    write('tsconfig.json', '{ // a comment\n}');
    const broken = await brokenFiles(root, Date.now() - 60_000);
    expect(broken.map((b) => b.file)).toEqual([...(which('python3') || which('python') ? ['bad.py'] : []), 'bad.js', 'data.json']);
    expect(broken.find((b) => b.file === 'bad.js').line).toBe(2);
    expect(brokenText(broken)).toContain('`bad.js` cannot be read, line 2');
    expect(fs.existsSync(mark)).toBe(false);
    expect(brokenText([])).toBe('');
  });

  it('a question is known from a work, and a look from a change', () => {
    for (const t of ['C’est quoi une variable en Python ?', 'Que fait app.py ?', 'Pourquoi le test échoue ?', 'Quel est le prix ?', 'Explique ce code', 'Lance app.py et dis-moi ce qu’il affiche.', 'Run ./src/main.py']) expect(justAsks(t), t).toBe(true);
    for (const t of ['Pourquoi ça plante ? Corrige', 'Comment ajouter un bouton ?', 'Le titre est trop petit, non ?', 'ok', 'Merci, mais le bouton est trop bas', 'Lance app.py et corrige ce qui ne va pas', 'Lance le plan que tu as proposé', 'Lance app.py. Mets 3 au lieu de 2', '']) expect(justAsks(t), t).toBe(false);
    for (const c of ['cat a > b', 'sed -i s/a/b/ f', 'rm a']) expect(changesFiles(c), c).toBe(true);
    for (const c of ['cat install.sh', 'sed -n 1,3p f', 'ls 2>/dev/null', 'ls > /dev/null 2>&1', 'python3 -c "print(3 > 2)"', 'python3 app.py']) expect(changesFiles(c), c).toBe(false);
  });
});

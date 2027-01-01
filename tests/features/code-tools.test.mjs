// The tools of a folder: exact, inside the folder, short for the model, whole for the person.
import fs from 'node:fs';
import path from 'node:path';
import { afterAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { briefOf, namedFiles, namedIn, testCommandOf } from '../../server/code/brief.mjs';
import { nowReads, shortDiff } from '../../server/code/diff.mjs';
import { CodeTools, codeTools, globToRegExp, nearest, replaceExact } from '../../server/code/tools.mjs';
import { Outputs } from '../../server/harness/output.mjs';
import { tempDir } from '../security/helpers.mjs';

let root;
let code;
const run = (name, args, more = {}) => code.execute(name, args, { root, owner: 'c', ...more });
const put = (f, t) => (fs.mkdirSync(path.dirname(path.join(root, f)), { recursive: true }), fs.writeFileSync(path.join(root, f), t));
const get = (f) => fs.readFileSync(path.join(root, f), 'utf-8');
beforeEach(() => {
  root = fs.realpathSync(tempDir());
  code = new CodeTools({ outputs: new Outputs(tempDir()) });
  put('src/app.js', 'const a = 1;\nconst b = 2;\nexport { a, b };\n');
  put('node_modules/x/index.js', 'const a = 1;\n');
  put('package.json', '{"scripts":{"test":"node --test"}}');
});
afterAll(() => code.stop());

describe('find and read', () => {
  it('searches without what is not the project, by file type', async () => {
    expect(await run('code_search', { pattern: 'const a' })).toBe('src/app.js:1:const a = 1;');
    expect(await run('code_search', { pattern: 'const', glob: '*.ts' })).toMatch(/Rien trouvé/);
    expect(await run('code_list_files', {})).toBe('package.json\nsrc/app.js');
    expect(await run('code_list_files', { glob: 'src/**/*.js' })).toBe('src/app.js');
  });
  it.each([
    ['*.ts', 'a/b.ts', true],
    ['src/**/*.tsx', 'src/x.tsx', true],
    ['src/**/*.tsx', 'src/a/b/x.tsx', true],
    ['src/*.tsx', 'src/a/x.tsx', false],
    ['*.{js,ts}', 'x.ts', true],
    ['a+b.js', 'aab.js', false],
  ])('%s and %s: %s', (g, f, ok) => expect(globToRegExp(g).test(f)).toBe(ok));
  it('reads by lines, and hides what a file of secrets holds', async () => {
    put('long.txt', Array.from({ length: 1000 }, (_, i) => `l${i + 1}`).join('\n'));
    expect(await run('code_read_file', { path: 'long.txt', offset: 500, limit: 2 })).toMatch(/500 à 501 sur 1000\]\nl500\nl501$/);
    expect(await run('code_read_file', { path: 'long.txt' })).toMatch(/lignes 1 à 400 sur 1000/);
    put('.env', 'API_KEY=tres-secret\nPORT=3000\n');
    const env = await run('code_read_file', { path: '.env' });
    expect(env).toContain('API_KEY=••••');
    expect(env).not.toContain('tres-secret');
    expect(await run('code_search', { pattern: 'tres-secret' })).not.toContain('API_KEY');
  });
  it('never leaves the folder, even through a link', async () => {
    for (const p of ['../x', '/etc/passwd', 'src/../../x']) await expect(run('code_read_file', { path: p })).rejects.toThrow(/dossier autorisé/);
    if (process.platform !== 'win32') {
      fs.symlinkSync('/etc', path.join(root, 'lien'));
      await expect(run('code_read_file', { path: 'lien/hostname' })).rejects.toThrow(/dossier autorisé/);
    }
    await expect(run('code_shell', { command: 'ls', cwd: '..' })).rejects.toThrow(/dossier autorisé/);
    await expect(run('code_write_file', { path: '.git/hooks/pre-commit', content: 'x' })).rejects.toThrow(/\.git/);
  });
});

describe('the files a request names', () => {
  it('by their path, or by their name when only one has it; never secrets, never what is not the project', () => {
    put('lib/a.py', 'a\n');
    put('lib/deux/b.js', 'b\n');
    put('autre/b.js', 'b\n');
    put('.env', 'CLE=1\n');
    expect(namedIn(root, 'Corrige `src/app.js`, puis a.py.')).toEqual(['src/app.js', 'lib/a.py']);
    expect(namedIn(root, 'Regarde .\\src\\app.js et ./lib/a.py')).toEqual(['lib/a.py', 'src/app.js']);
    // Two have this name: nobody guesses which. No file is named: nothing.
    expect(namedIn(root, 'b.js et .env et ../dehors.js et node_modules/x/index.js')).toEqual([]);
    expect(namedIn(root, 'Bonjour. Fais mieux, v1.2 !')).toEqual([]);
  });
  it('gives them whole when they are short, and only says that they are there when they are long', async () => {
    put('long.js', 'let a = 1;\n'.repeat(1000));
    put('c.toml', 'a = 1\n\n[b]\nc = 2\n');
    const said = await namedFiles({ root, text: 'src/app.js, long.js, c.toml', read: (f) => run('code_read_file', { path: f }) });
    expect(said).toMatch(/^\[Fichiers nommés[\s\S]*--- src\/app\.js\nconst a = 1;/);
    expect(said).toMatch(/--- long\.js : trop long/);
    expect(said).not.toContain('let a');
    expect(said).not.toMatch(/\n\n\[/);
    expect(await namedFiles({ root, text: 'rien', read: () => '' })).toBe('');
  });
});

describe('change', () => {
  it('replaces an exact passage, once; the model is told in short, the person sees the lines', async () => {
    const r = await run('code_edit_file', { path: 'src/app.js', old: 'const b = 2;', new: 'const b = 3;\nconst c = 4;' });
    const { __view, ...told } = r;
    expect(told).toEqual({ status: 'changed', file: 'src/app.js', added: 2, removed: 1 });
    expect(__view.hunks[0].lines.filter((l) => l.type !== 'context').map((l) => l.text)).toEqual(['const b = 2;', 'const b = 3;', 'const c = 4;']);
    expect(get('src/app.js')).toBe('const a = 1;\nconst b = 3;\nconst c = 4;\nexport { a, b };\n');
  });
  it('the lines around a change, for the model: what is left next to it, not the long text it has just written', () => {
    expect(nowReads(shortDiff('import a\nuse a\nx\ny\nz\n', 'import b\nuse a\nx\ny\nz\n'))).toBe('import b\nuse a\nx');
    const long = Array.from({ length: 30 }, (_, i) => `n${i}`).join('\n');
    expect(nowReads(shortDiff('haut\nbas\n', `haut\n${long}\nbas\n`))).toBe('haut\n[…]\nbas');
  });
  it('nothing to replace creates the file, and never empties one that holds something', async () => {
    expect(await run('code_edit_file', { path: 'src/neuf.js', old: '', new: 'export {};\n' })).toMatchObject({ status: 'created', added: 1 });
    expect(get('src/neuf.js')).toBe('export {};\n');
    await expect(run('code_edit_file', { path: 'src/app.js', old: '', new: 'x' })).rejects.toThrow(/`old` est vide/);
    await expect(run('code_edit_file', { path: '../dehors.js', old: '', new: 'x' })).rejects.toThrow();
    expect(get('src/app.js')).toContain('const b = 2;');
  });
  it('nothing to replace in a file that has text: added at its end, never a line that is there already, never in a JSON', async () => {
    put('src/ajout.py', 'def a():\r\n    return 10\r\nprint(a())');
    const added = 'def double(x):\n    return x * 2';
    expect(await run('code_edit_file', { path: 'src/ajout.py', old: '', new: added })).toMatchObject({ status: 'changed', removed: 0, note: expect.stringContaining('à la fin') });
    expect(get('src/ajout.py')).toBe('def a():\r\n    return 10\r\nprint(a())\r\n\r\ndef double(x):\r\n    return x * 2\r\n');
    await expect(run('code_edit_file', { path: 'src/ajout.py', old: '', new: added })).rejects.toThrow(/déjà faite/);
    for (const next of ['reserve.txt', 'def a():\n    return 11\nprint(a())', '']) await expect(run('code_edit_file', { path: 'src/ajout.py', old: '', new: next }), next).rejects.toThrow(/`old` est vide, et/);
    put('src/c.json', '{"nom":"Léa"}');
    await expect(run('code_edit_file', { path: 'src/c.json', old: '', new: '{"age": 30}' })).rejects.toThrow(/`old` est vide/);
  });
  it('a passage that is not there: a short file is shown at once, a long one is not, and no key is', async () => {
    put('.env', 'API_KEY=valeur-tres-secrete-123\n');
    put('src/cle.js', "const k = 'valeur-tres-secrete-123';\n");
    await expect(run('code_edit_file', { path: 'src/app.js', old: 'const z = 9;', new: '' })).rejects.toThrow(/introuvable[\s\S]*Le fichier :\nconst a = 1;/);
    put('long.js', 'let a = 1;\n'.repeat(1000));
    await expect(run('code_edit_file', { path: 'long.js', old: 'zzz', new: '' })).rejects.toThrow(expect.objectContaining({ message: expect.not.stringContaining('let a') }));
    for (const f of ['.env', 'src/cle.js']) await expect(run('code_edit_file', { path: f, old: 'zzz', new: '' })).rejects.toThrow(expect.objectContaining({ message: expect.not.stringContaining('valeur-tres-secrete') }));
  });
  it('a search that would never end is stopped; a name with accents is found as a Mac writes it', async () => {
    const kept = process.env.PATH;
    fs.writeFileSync(path.join(root, 'long.txt'), `x\n${'a'.repeat(60)}!\n`);
    fs.writeFileSync(path.join(root, 'é à.txt'.normalize('NFD')), 'un\n');
    process.env.PATH = path.join(root, 'nowhere');
    vi.resetModules();
    const { CodeTools: Alone } = await import('../../server/code/tools.mjs');
    try {
      const alone = new Alone({ outputs: new Outputs(tempDir()) });
      const search = (pattern) => alone.execute('code_search', { pattern, path: 'long.txt' }, { root, access: 'write', owner: 's' });
      await expect(search('(a+)+$')).rejects.toThrow(/trop longue/);
      expect(await search('^x')).toContain('long.txt:1:x');
      // As ripgrep reads them: letters with accents, capitals left aside, and what is no expression.
      put('mots.txt', 'fonction été()\nautre\n');
      const words = (pattern) => alone.execute('code_search', { pattern, path: 'mots.txt' }, { root, access: 'write', owner: 's' });
      for (const p of ['\\bfonction\\s+\\w+\\(', '(?i)ÉTÉ', '[[:alpha:]]+\\(', 'été(']) expect(await words(p), p).toContain('mots.txt:1:fonction été()');
      await expect(alone.execute('code_search', { pattern: 'x', path: 'absent' }, { root, access: 'write', owner: 's' })).rejects.toThrow(/Introuvable/);
    } finally {
      process.env.PATH = kept;
    }
    expect((await run('code_edit_file', { path: 'é à.txt'.normalize('NFC'), old: 'un', new: 'deux' })).status).toBe('changed');
  }, 30_000);

  it('a second change that names the text from before the first one replaces the first', async () => {
    const f = path.join(root, 'src/redo.py');
    const start = 'import a\r\n\r\ndef f():\r\n    x = 1\r\n    return x\r\n\r\nf()\r\n';
    const old = 'def f():\n    x = 1\n    return x';
    const change = (next, more = {}) => run('code_edit_file', { path: 'src/redo.py', old, new: next }, more);
    fs.writeFileSync(f, start);
    await change('def f():\n    if a: x = 1\n    return x');
    expect((await run('code_edit_file', { path: 'src/redo.py', old: '    return x', new: '    return x + 1' })).note).toBeUndefined();
    const r = await change('def f():\n    return 2');
    expect(r).toMatchObject({ status: 'changed', note: expect.stringContaining('elle est remplacée') });
    expect(fs.readFileSync(f, 'utf-8')).toBe('import a\r\n\r\ndef f():\r\n    return 2\r\n\r\nf()\r\n');
    // What it changed elsewhere stays. Not when a change crosses the edge of the passage, nor when another hand changed the file.
    fs.writeFileSync(f, start);
    await change('def f():\n    return 2');
    await run('code_edit_file', { path: 'src/redo.py', old: 'import a', new: 'import b\nimport c' });
    await run('code_edit_file', { path: 'src/redo.py', old: '\nf()', new: '\nf()\nf()' });
    expect((await change('def f():\n    return 3')).note).toBeTruthy();
    expect(fs.readFileSync(f, 'utf-8')).toBe('import b\r\nimport c\r\n\r\ndef f():\r\n    return 3\r\n\r\nf()\r\nf()\r\n');
    fs.writeFileSync(f, start);
    await run('code_edit_file', { path: 'src/redo.py', old: '    return x\n\nf()', new: '    f()' });
    await expect(change('def f():\n    return 3')).rejects.toThrow(/introuvable/);
    fs.writeFileSync(f, start);
    await change('def f():\n    return 2');
    await expect(change('def f():\n    return 3', { owner: 'autre' })).rejects.toThrow(/introuvable/);
    fs.appendFileSync(f, '# à la main\r\n');
    await expect(change('def f():\n    return 3')).rejects.toThrow(/introuvable/);
    expect(fs.readFileSync(f, 'utf-8')).toContain('return 2');
  });

  it('a passage copied without some of its lines: only what changes is done, once, and nothing is lost', async () => {
    const f = path.join(root, 'src/gaps.py');
    const start = 'def f():\n    a = 1\n    # one\n    # two\n    b = 2\n    c = 3\n    return a\n';
    const old = 'def f():\n    a = 1\n    b = 2\n    c = 3\n    return a';
    const change = (o, n) => run('code_edit_file', { path: 'src/gaps.py', old: o, new: n });
    fs.writeFileSync(f, start);
    expect((await change(old, old.replace('c = 3', 'c = 4\n    d = 5'))).note).toContain('seul ce qui change');
    expect(fs.readFileSync(f, 'utf-8')).toBe(start.replace('c = 3', 'c = 4\n    d = 5'));
    // Said again, it is not added twice; corrected, it takes the place of the first one.
    await expect(change(old, old.replace('c = 3', 'c = 4\n    d = 5'))).rejects.toThrow(/déjà faite/);
    await change(old, old.replace('c = 3', 'c = 6'));
    expect(fs.readFileSync(f, 'utf-8')).toBe(start.replace('c = 3', 'c = 6'));
    // In doubt, refused: too short, two places, a line that is not there to remove, a forgotten one in what is removed.
    fs.writeFileSync(f, start + start);
    await expect(change(old, 'x')).rejects.toThrow(/introuvable/);
    fs.writeFileSync(f, start);
    await expect(change('def f():\n    b = 2', 'x')).rejects.toThrow(/introuvable/);
    await expect(change(old.replace('b = 2', 'b = 9'), old.replace('b = 2', 'b = 7'))).rejects.toThrow(/introuvable/);
    await expect(change(old, 'def f():\n    return a')).rejects.toThrow(/introuvable/);
    expect(fs.readFileSync(f, 'utf-8')).toBe(start);
  });

  it('shows the closest lines of a long file when a passage is not found', async () => {
    const body = Array.from({ length: 400 }, (_, i) => `line${i} = compute(${i})`);
    body.splice(200, 0, 'if ready:', '    total = 0', '    for item in items:', '        total += item');
    fs.writeFileSync(path.join(root, 'src/long.py'), body.join('\n'));
    const old = 'if ready:\n  if form:\n    total = 0\n    for item in items:\n        total -= item';
    const said = await run('code_edit_file', { path: 'src/long.py', old, new: 'x' }).catch((e) => e.message);
    expect(said).toMatch(/introuvable[\s\S]*Les lignes 198 à 208[\s\S]*line199 = compute\(199\)\nif ready:\n {4}total = 0/);
    expect(said.length).toBeLessThan(600);
    // One line, almost right; then nothing like it; then a change already made.
    expect(nearest(body.join('\n'), "line37 = compute('37')")).toMatchObject({ from: 35 });
    expect(nearest(body.join('\n'), 'nothing of the kind')).toBeNull();
    expect(await run('code_edit_file', { path: 'src/long.py', old: 'nothing of the kind', new: 'x' }).catch((e) => e.message)).toMatch(
      /introuvable dans src\/long\.py\.\nRelis le fichier\.$/
    );
    expect(await run('code_edit_file', { path: 'src/long.py', old: 'line7 = 0', new: 'line7 = compute(7)' }).catch((e) => e.message)).toMatch(/y est déjà/);
  });

  it('says why it cannot: absent, several times, spaces lost', () => {
    const t = 'a  \n  b\nc\na\n';
    expect(() => replaceExact(t, 'zzz', 'x')).toThrow(/introuvable/);
    expect(() => replaceExact('x\nx\n', 'x', 'y')).toThrow(/2 fois/);
    expect(replaceExact('x\nx\n', 'x', 'y', { all: true })).toBe('y\ny\n');
    expect(replaceExact(t, 'a\n  b', 'A')).toBe('A\nc\na\n');
    expect(replaceExact('a\r\nb\r\n', 'a\nb', 'c\nd')).toBe('c\r\nd\r\n');
    expect(replaceExact('x = 1', 'x = 1', "x = '$&'")).toBe("x = '$&'");
    // The same text twice is not a change: told « changed », a small model believes it and asks for it again.
    expect(() => replaceExact('a\r\nb\r\n', 'a\nb', 'a\r\nb')).toThrow(/Rien n’a changé/);
  });
  it('creates, deletes, and only reads in a folder open for reading', async () => {
    expect(await run('code_write_file', { path: 'neuf/a.md', content: 'x\n' })).toMatchObject({ status: 'created', added: 1 });
    expect(await run('code_delete_file', { path: 'neuf/a.md' })).toMatchObject({ status: 'deleted', removed: 1 });
    await expect(run('code_write_file', { path: 'a', content: 'x' }, { access: 'read' })).rejects.toThrow(/lecture seule/);
    expect(codeTools({ access: 'read' }).map((t) => t.name)).toEqual(['code_search', 'code_list_files', 'code_read_file', 'code_output_read']);
  });
});

describe('run', () => {
  it('gives the exit code and the output; a server is left running, then stopped', async () => {
    expect(await run('code_shell', { command: 'echo ok && exit 2' })).toMatchObject({ exitCode: 2, output: 'ok' });
    put('serveur.mjs', "import http from 'node:http';\nconst s = http.createServer((q, r) => r.end('salut')).listen(0, '127.0.0.1', () => console.log('http://localhost:' + s.address().port + '/'));\n");
    const r = await run('code_shell', { command: 'node serveur.mjs', background: true });
    expect(r).toMatchObject({ status: 'running', url: expect.stringMatching(/^http:\/\/localhost:\d+/) });
    expect(await (await fetch(r.url)).text()).toBe('salut');
    expect(code.stop('c')).toBe(1);
    // On Windows another program does it, and takes its time when the computer is busy. It must be gone all the same.
    const gone = () => fetch(r.url, { headers: { connection: 'close' } }).then(() => false, () => true);
    const end = Date.now() + 5000;
    while (!(await gone()) && Date.now() < end) await new Promise((x) => setTimeout(x, 100));
    expect(await gone()).toBe(true);
  });
  it('what is said of the folder: its content, its tests, the instructions of its authors, and no date', () => {
    put('AGENTS.md', 'Écris en français.');
    const b = briefOf({ root, access: 'write' });
    expect(b).toContain('npm test');
    expect(b).toContain('src/ (1)');
    expect(b).toContain('Écris en français.');
    expect(b).toBe(briefOf({ root, access: 'write' }));
    expect(testCommandOf(tempDir())).toBe('');
  });
  it('the hidden folders are not in what is said of the folder, but can still be found', async () => {
    put('.idea/deep/settings.xml', '<a>secretword</a>');
    put('.github/workflows/ci.yml', 'on: push');
    const b = briefOf({ root, access: 'write' });
    expect(b).not.toContain('.idea');
    expect(b).toContain('.github/workflows/ (1)');
    expect(JSON.stringify(await run('code_search', { pattern: 'secretword' }))).toContain('.idea/deep/settings.xml');
  });
});

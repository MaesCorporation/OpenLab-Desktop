// The files of the user come back as they were, but for what was asked: accents of an old format, line endings, keys the
// model never sees. Then many edits thrown at random, always the same ones.
import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { stillHidden } from '../../server/code/secrets.mjs';
import { decodeText, encodeLike, sameEndings } from '../../server/code/textfile.mjs';
import { CodeTools } from '../../server/code/tools.mjs';
import { Outputs } from '../../server/harness/output.mjs';
import { dice } from '../providers/chaos.mjs';
import { tempDir } from '../security/helpers.mjs';

const open = () => {
  const root = fs.realpathSync(tempDir());
  const code = new CodeTools({ outputs: new Outputs(tempDir()) });
  const ctx = { root, access: 'write', owner: 'c' };
  return {
    root,
    put: (name, data) => fs.writeFileSync(path.join(root, name), data),
    bytes: (name) => fs.readFileSync(path.join(root, name)),
    text: (name) => fs.readFileSync(path.join(root, name), 'utf-8'),
    edit: (name, old, next) => code.execute('code_edit_file', { path: name, old, new: next }, ctx),
    write: (name, content) => code.execute('code_write_file', { path: name, content }, ctx),
    shell: (command) => code.execute('code_shell', { command }, ctx),
  };
};

describe('only what changes is written', () => {
  it('an old French file keeps its accents; a character it cannot hold is refused, and nothing is lost', async () => {
    const f = open();
    const old = (t) => Buffer.from(t, 'latin1');
    f.put('vieux.txt', old('Été à Nantes\r\nprix = 10\r\ncafé\r\n'));
    await f.edit('vieux.txt', 'prix = 10', 'prix = 12 à côté');
    expect(f.bytes('vieux.txt')).toEqual(old('Été à Nantes\r\nprix = 12 à côté\r\ncafé\r\n'));
    await expect(f.edit('vieux.txt', 'café', 'café ✓')).rejects.toThrow(/Windows-1252/);
    expect(f.bytes('vieux.txt')).toEqual(old('Été à Nantes\r\nprix = 12 à côté\r\ncafé\r\n'));
    // Replaced whole: its text is complete, nothing of the old one is needed.
    await f.write('vieux.txt', 'café ✓');
    expect(f.text('vieux.txt')).toBe('café ✓');
  });
  it('any bytes make the trip and come back', () => {
    const all = Buffer.from(Array.from({ length: 256 }, (_, i) => i));
    expect(encodeLike(all, decodeText(all))).toEqual(all);
    const now = Buffer.from('é€✓');
    expect(encodeLike(now, decodeText(now))).toEqual(now);
  });
  it('two kinds of line endings: the other lines keep theirs', async () => {
    expect(sameEndings('a\r\nb\nc\r\nd\n', 'a\nB\nB2\nc\nd\n')).toBe('a\r\nB\nB2\nc\r\nd\n');
    const f = open();
    f.put('m.txt', 'a\r\nb\nprix = 10\nc\r\nd\n');
    await f.edit('m.txt', 'prix = 10', 'prix = 12');
    expect(f.text('m.txt')).toBe('a\r\nb\nprix = 12\nc\r\nd\n');
  });
  it('a key the model sees as dots is never replaced by them', async () => {
    const f = open();
    const env = 'PORT=3000\nAPI_KEY=abcd1234efgh5678ijkl\n';
    f.put('.env', env);
    f.put('app.py', 'KEY = "abcd1234efgh5678ijkl"\nport = 1\n');
    await f.write('.env', 'PORT=4000\nAPI_KEY=••••\n');
    expect(f.text('.env')).toBe(env.replace('3000', '4000'));
    await f.edit('app.py', 'KEY = "••••"\nport = 1', 'KEY = "••••"\nport = 2');
    expect(f.text('app.py')).toBe('KEY = "abcd1234efgh5678ijkl"\nport = 2\n');
    await expect(f.edit('app.py', 'port = 2', 'port = 2\nOTHER = "••••"')).rejects.toThrow(/••••/);
    await expect(f.write('new.py', 'KEY = "••••"\n')).rejects.toThrow(/••••/);
    await expect(f.shell("cat <<'EOF' > .env\nAPI_KEY=••••\nEOF")).rejects.toThrow(/••••/);
    expect(f.text('.env')).toBe(env.replace('3000', '4000'));
    // The dots of a page are not a key.
    await f.write('login.html', '<input type="password" placeholder="••••">\n<input placeholder="••••••••">\n');
    expect(f.text('login.html')).toContain('••••••••');
    expect(stillHidden('password: "••••••••"')).toBe('');
  });
});

describe('keys never come out', () => {
  it('at any depth, by their name or by their look, in all that a tool gives back; ordinary words stay', async () => {
    const f = open();
    const put = (name, text) => (fs.mkdirSync(path.dirname(path.join(f.root, name)), { recursive: true }), f.put(name, text));
    put('apps/web/config/dev/.env', 'API_KEY=sk-deep-1234567890abcd\n');
    put('.env', 'DB_PASSWORD=motdepasse\nREGION=Bretagne-Sud\nADDRESS=https://exemple.fr/une/adresse\nX=a1b2c3d4e5f6g7h8i9j0k1\n');
    put('.env.local', 'export STRIPE_SECRET="sk_live_abcdef"\nDB=postgres://u:insideurl@h/x\n');
    const said = JSON.stringify(await f.shell('cat .env .env.local apps/web/config/dev/.env; grep -rn sk- .'));
    for (const key of ['sk-deep-1234567890abcd', 'motdepasse', 'a1b2c3d4e5f6g7h8i9j0k1', 'sk_live_abcdef', 'insideurl']) expect(said, key).not.toContain(key);
    for (const word of ['Bretagne-Sud', 'https://exemple.fr/une/adresse', 'postgres://u:']) expect(said, word).toContain(word);
  });
  it('two hidden lines that look the same find each their own value again', async () => {
    const f = open();
    f.put('.env', 'API_KEY=first-key-123456\nAPI_KEY=second-key-654321\nPORT=1\n');
    await f.write('.env', 'API_KEY=••••\nAPI_KEY=••••\nPORT=2\n');
    expect(f.text('.env')).toBe('API_KEY=first-key-123456\nAPI_KEY=second-key-654321\nPORT=2\n');
  });
});

describe('edits at random', () => {
  it('the empty line above a last line that is taken away, in a file that ends without one, stays (seed 304, game 4178)', async () => {
    const f = open();
    const text = 'ligne 0\r\nété = 1\nligne 2\nligne 3\nligne 4\nb()\r\nb()\r\n\nsans fin';
    f.put('a.txt', Buffer.from(text));
    await f.edit('a.txt', 'ligne 2\nligne 3\nligne 4\nb()\nb()\nsans fin', 'ligne 2\nligne 3\nà\nb()\nb()');
    expect(f.bytes('a.txt').toString()).toBe('ligne 0\r\nété = 1\nligne 2\nligne 3\nà\nb()\r\nb()\r\n\n');
  });
  it('refused, the file is untouched; done, no other line moves', async () => {
    const f = open();
    const r = dice(Number(process.env.SEED || 7));
    const pick = (l) => l[Math.floor(r() * l.length)];
    const LINES = ['', '}', '  return x;', 'if (a) {', 'été = 1', 'x = 2 ', '\tvoilà', 'fin', 'b()', '# note'];
    const wrong = [];
    for (let game = 0; game < Number(process.env.GAMES || 400); game++) {
      const name = `f${game}.txt`;
      const old = r() < 0.3;
      const ends = r() < 0.3 ? ['\n', '\r\n'] : [pick(['\n', '\r\n'])];
      let lines = Array.from({ length: 1 + Math.floor(r() * 25) }, (_, i) => (r() < 0.5 ? pick(LINES) : `ligne ${i}`));
      const whole = lines.map((l) => l + pick(ends)).join('') + (r() < 0.3 ? 'sans fin' : '');
      f.put(name, Buffer.from(whole, old ? 'latin1' : 'utf-8'));
      for (let step = 0; step < 4; step++) {
        const before = f.bytes(name);
        const text = decodeText(before);
        lines = text.split(/\r?\n/);
        const from = Math.floor(r() * lines.length);
        const part = lines.slice(from, from + 1 + Math.floor(r() * 7));
        const given = part.map((l) => (r() < 0.1 ? `${l} ` : l)).filter(() => r() > 0.05);
        if (!given.join('').trim() || [given[0], given.at(-1)].some((l) => /^ +$/.test(l))) continue;
        const next = given.map((l) => (r() < 0.3 ? pick(['neuf', `${l}!`, 'à']) : l)).filter(() => r() > 0.1);
        const ok = await f.edit(name, given.join('\n'), next.join(pick(['\n', '\r\n']))).then((x) => x, () => null);
        const after = f.bytes(name);
        if (!ok) {
          if (!after.equals(before)) wrong.push([game, 'refused, and changed']);
          continue;
        }
        const now = decodeText(after);
        if (now.includes('\ufffd')) wrong.push([game, 'an accent lost']);
        // Asked for a piece in the middle of a line, it did just that: no line to compare.
        const exact = given.join('\n');
        const at0 = text.replace(/\r\n/g, '\n').indexOf(exact);
        const flat = `\n${text.replace(/\r\n/g, '\n')}\n`;
        if (at0 >= 0 && (flat[at0] !== '\n' || flat[at0 + exact.length + 1] !== '\n')) continue;
        // Said to take the place of its last change: what that one added goes with it.
        if (/remplacée/.test(ok.note || '')) continue;
        // Lines, with their endings, that were not in the passage: all still there, in their order.
        const keep = text.match(/[^\n]*\n|[^\n]+$/g) || [];
        const passage = new Set(given.map((l) => l.trimEnd()));
        const others = keep.filter((l) => !passage.has(l.trimEnd()));
        let at = 0;
        for (const l of now.match(/[^\n]*\n|[^\n]+$/g) || []) if (l === others[at] || (at === others.length - 1 && l.trimEnd() === others[at]?.trimEnd())) at++;
        if (at < others.length) wrong.push([game, JSON.stringify({ text, given, next, now })]);
      }
    }
    expect(wrong.slice(0, 2)).toEqual([]);
  });
});

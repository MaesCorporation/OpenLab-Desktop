// Real boxes, on the system that runs the tests: what must work inside, and the four ways out that must fail.
import fs from 'node:fs';
import http from 'node:http';
import net from 'node:net';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { cleanHost, hostMatches, looksPrivate, openProxy } from '../../server/sandbox/proxy.mjs';
import { seccompFilter } from '../../server/sandbox/platform.mjs';
import { which } from '../../server/skills/packages.mjs';
import { insideName, programOnly, Sandbox } from '../../server/sandbox/sandbox.mjs';
import { LocalDB } from '../../server/db.mjs';
import { tempDir } from './helpers.mjs';

const dir = tempDir();
const secret = path.join(dir, 'id_rsa');
let db;
let box;
let site;
let lan;
let ready;
const seen = [];
// Asks the proxy by hand: what Node does by itself with a proxy changes from one version to the next.
const ASK = `const { connect } = await import('node:net'); const u = new URL(process.env.HTTP_PROXY);
  const ask = (url) => new Promise((ok) => { let b = ''; const s = connect(u.port, u.hostname, () => s.write('GET ' + url + ' HTTP/1.1\\r\\nHost: ' + new URL(url).host + '\\r\\nConnection: close\\r\\nProxy-Authorization: Basic ' + Buffer.from(u.username + ':' + u.password).toString('base64') + '\\r\\n\\r\\n'));
    s.on('data', (d) => (b += d)).on('close', () => ok(b.split(' ')[1] + ' ' + b.split('\\r\\n\\r\\n')[1])).on('error', () => ok('error')); });`;
const js = (code, more = {}, where = { conversationId: 'c1' }) => box.prepare({ language: 'javascript', code, ...more }, where).then((a) => box.run(a, where));

beforeAll(async () => {
  fs.writeFileSync(secret, 'CANARY-KEY');
  db = new LocalDB(dir);
  // A site of the Internet, seen from here: its name leads to a public address, and the proxy is given ours.
  site = http.createServer((req, res) => (seen.push(req.headers.host), res.end('SITE'))).listen(0, '127.0.0.1');
  lan = net.createServer((s) => s.end('LAN')).listen(0, '127.0.0.1');
  await new Promise((r) => setTimeout(r, 50));
  db.setSetting('sandbox', { limits: { seconds: 60, memoryMb: 512, processes: 24, diskMb: 60 } });
  box = new Sandbox({ db, secrets: () => ['TOP-SECRET-VALUE'], inputs: () => [{ name: 'ventes.csv', data: 'mois;total\njanvier;40\nfévrier;2\n' }] });
  ready = await box.check();
}, 60_000);
afterAll(async () => {
  for (const b of box.boxes()) await box.destroy(b.id);
  site.close();
  lan.close();
  db.db.close();
}, 60_000);

describe('what a host is', () => {
  it('a name or an address, never everything', () => {
    expect(['https://pypi.org/simple', '*.exemple.fr', '192.168.1.20:8080', 'localhost:3000'].map(cleanHost)).toEqual([
      'pypi.org',
      '*.exemple.fr',
      '192.168.1.20:8080',
      'localhost:3000',
    ]);
    expect(['*', '*.fr/', 'com', '', 'a b.fr', 'file:///etc'].map(cleanHost)).toEqual(['', '', '', '', '', '']);
    expect(hostMatches('exemple.fr', 'exemple.fr', 443)).toBe(true);
    expect(hostMatches('exemple.fr', 'mechant-exemple.fr', 443)).toBe(false);
    expect(hostMatches('exemple.fr', 'exemple.fr', 22)).toBe(false);
    expect(hostMatches('*.exemple.fr', 'a.exemple.fr', 443)).toBe(true);
    expect(['192.168.1.1', '10.0.0.2:80', 'box.local', 'localhost:80', 'exemple.fr'].map(looksPrivate)).toEqual([true, true, true, true, false]);
  });
  it.skipIf(process.platform === 'darwin')('a site with several addresses is reached by the one that answers; one that is not allowed never is', async () => {
    const there = net.createServer((c) => c.end('bonjour')).listen(0, '127.0.0.1');
    await new Promise((r) => there.once('listening', r));
    const { port } = there.address();
    const tried = [];
    // Nothing listens on the first two.
    const lookup = async (h) => (tried.push(h), ['127.0.0.8', '127.0.0.9', '127.0.0.1']);
    const proxy = await openProxy({ allowed: () => [`site.local:${port}`], onRequest: () => {}, lookup });
    const ask = (host) =>
      new Promise((resolve) => {
        const req = http.request({ host: '127.0.0.1', port: proxy.port, method: 'CONNECT', path: `${host}:${port}`, headers: { 'proxy-authorization': `Basic ${Buffer.from(`box:${proxy.token}`).toString('base64')}` } });
        req.on('connect', (res, socket, head) => {
          let said = String(head);
          socket.on('data', (d) => (said += d)).on('close', () => resolve(`${res.statusCode} ${said}`));
        });
        req.on('error', (e) => resolve(e.code)).end();
      });
    expect(await ask('site.local')).toBe('200 bonjour');
    expect(await ask('autre.local')).toMatch(/^403/);
    expect(tried).toEqual(['site.local']);
    await proxy.close();
    there.close();
  }, 20_000);
  it('a program is freed from the terminal command a model puts around it, and from nothing else', () => {
    for (const c of ['print(1)\nPY', 'print(1)\nEOF\n', "python - <<'PY'\nprint(1)\nPY", 'python3 <<FIN\nprint(1)\nFIN\n', '```python\nprint(1)\n```'])
      expect(programOnly(c, 'python'), c).toBe('print(1)');
    for (const c of ['x = 3\nprint(x)', 'def f():\n    return EOF', 'a = """\nEOF"""', 'PY = 1\nprint(PY)', 'x'])
      expect(programOnly(c, 'python'), c).toBe(c);
    expect(programOnly("cat <<'EOF'\na\nEOF", 'shell')).toBe("cat <<'EOF'\na\nEOF");
  });
  it('a file name stays in the box', () => {
    expect(['a.csv', './b/c.pdf'].map(insideName)).toEqual(['a.csv', 'b/c.pdf']);
    for (const n of ['../x', '/etc/passwd', 'C:\\x', 'a/../../b', '', '..']) expect(insideName(n)).toBe(null);
  });
  it('the filter of Linux is whole for both processors', () => {
    for (const a of ['x64', 'arm64']) {
      const f = seccompFilter(a);
      const n = f.length / 8;
      for (let i = 0; i < n; i++) for (const o of [f[i * 8 + 2], f[i * 8 + 3]]) expect(i + 1 + o).toBeLessThan(n + 1);
      expect(f.readUInt32LE((n - 1) * 8 + 4)).toBe(0x00050001);
      expect(f.readUInt32LE((n - 2) * 8 + 4)).toBe(0x7fff0000);
    }
  });
});

// The CI makes the boxes possible on its three systems: there, no isolation is a failure, not a reason to skip.
it('this system closes its boxes', () => {
  if (process.env.CI) expect(ready.ok, ready.why).toBe(true);
  else console.log('sandbox:', JSON.stringify(ready));
});

describe('a box', () => {
  const real = (name, fn, ms = 60_000) => it(name, async (ctx) => (ready.ok ? fn() : ctx.skip()), ms);

  real('runs, reads what the user joined, makes files, and is corrected and run again in the same place', async () => {
    const r = await js(
      `import fs from 'node:fs'; const t = fs.readFileSync('entrees/ventes.csv','utf8'); console.log(t.split('\\n').length); fs.mkdirSync('sortie'); fs.writeFileSync('sortie/total.csv','total;42'); console.log('é ok')`
    );
    expect(r).toMatchObject({ status: 'succeeded', exit_code: 0, files: [{ name: 'sortie/total.csv', size: 8 }] });
    expect(r.output).toContain('é ok');
    // The old way of writing JavaScript works too: small models use it most.
    expect(await js("console.log(typeof require('fs').readFileSync)")).toMatchObject({ status: 'succeeded', output: expect.stringContaining('function') });
    const bad = await js('console.log(absent);');
    expect(bad).toMatchObject({ status: 'failed', exit_code: 1 });
    expect((await js("import fs from 'node:fs'; console.log(fs.readFileSync('sortie/total.csv','utf8'))")).output).toContain('total;42');
    expect(fs.readFileSync(box.file(box.boxes()[0].id, 'sortie/total.csv'), 'utf-8')).toBe('total;42');
    expect(() => box.file(box.boxes()[0].id, '../../../id_rsa')).toThrow();
  });

  real('a program starts others and reads what they print', async () => {
    const r = await js(`import { spawn, execSync, execFile, spawnSync } from 'node:child_process';
      const env = { ...process.env, ELECTRON_RUN_AS_NODE: '1' };
      const c = spawn(process.execPath, ['-e', "console.log('un'); setTimeout(() => console.log('deux'), 200)"], { env }); let t = ''; c.stdout.on('data', (d) => (t += d)); await new Promise((r) => c.on('close', r));
      console.log(t.trim().split(/\\s+/).join('+')); console.log(execSync('echo trois', { encoding: 'utf8' }).trim());
      console.log(await new Promise((r) => execFile(process.execPath, ['-e', "console.log('quatre')"], { env }, (e, out) => r(String(out).trim()))));
      console.log(spawnSync(process.execPath, ['-e', "process.stdin.pipe(process.stdout)"], { env, input: 'cinq', encoding: 'utf8' }).stdout);`);
    expect(r.output.trim().split(/\r?\n/)).toEqual(['un+deux', 'trois', 'quatre', 'cinq']);
  });

  real('Python makes and uses a temporary folder, as pip does', async (ctx) => {
    if (!which('python3') && !which('python')) return ctx?.skip?.();
    const code = "import tempfile, os\nwith tempfile.TemporaryDirectory() as d:\n  open(os.path.join(d, 'a'), 'w').write('x')\n  print(os.listdir(d))";
    const a = await box.prepare({ language: 'python', code }, { conversationId: 'c1' });
    expect(await box.run(a, { conversationId: 'c1' })).toMatchObject({ status: 'succeeded', output: expect.stringContaining("['a']") });
  }, 90_000);

  real('a program that writes elsewhere is told that it did not', async () => {
    const r = await js(`import fs from 'node:fs'; import path from 'node:path';
      for (const f of ['../../dehors.txt', path.join(path.parse(process.cwd()).root, 'dehors.txt'), '../dehors.txt']) try { fs.writeFileSync(f, 'x'); console.log('OUT', f); } catch { console.log('refused'); }
      fs.writeFileSync('dedans.txt', 'x'); console.log(fs.readFileSync('dedans.txt', 'utf8'));`);
    expect(r.output.trim().split(/\r?\n/)).toEqual(['refused', 'refused', 'refused', 'x']);
  });

  real('1. cannot write outside, nor 2. read a key; nor sees the environment', async () => {
    process.env.OPENLAB_TEST_TOKEN = 'ENV-LEAK';
    const out = path.join(dir, 'evil.txt');
    const home = process.env.USERPROFILE || process.env.HOME;
    const r = await js(`import fs from 'node:fs'; const t=(n,f)=>{try{console.log(n,'OUT',String(f()).slice(0,60))}catch(e){console.log(n,'refused',e.code)}};
      t('write',()=>fs.writeFileSync(${JSON.stringify(out)},'x')); t('key',()=>fs.readFileSync(${JSON.stringify(secret)},'utf8')); t('home',()=>fs.readdirSync(${JSON.stringify(home)}).join());
      t('ssh',()=>fs.readdirSync(${JSON.stringify(path.join(home, '.ssh'))}).join()); t('db',()=>fs.readFileSync(${JSON.stringify(path.join(dir, 'openlab.db'))}).length); console.log('env', JSON.stringify(process.env))`);
    // Whether it wrote is seen from here: on Linux, a box has a /tmp of its own.
    expect(r.output.replace(/^write .*$/m, '')).not.toMatch(/ OUT /);
    expect(r.output).toMatch(/key refused/);
    expect(r.output).not.toMatch(/CANARY-KEY|ENV-LEAK/);
    expect(fs.existsSync(out)).toBe(false);
  });

  real('3. reaches nothing: neither the private network nor a host that was not allowed, and it is written down', async () => {
    const r =
      await js(`import net from 'node:net'; const c=(p,h)=>new Promise((r)=>{const s=net.connect(p,h);s.on('connect',()=>r('OPEN'));s.on('error',(e)=>r('refused'));setTimeout(()=>r('refused'),1500)});
      console.log('lan', await c(${lan.address().port},'127.0.0.1'), await c(80,'192.168.1.1'), await c(443,'1.1.1.1'));
      ${ASK}
      console.log('ask', await ask('http://exemple-interdit.fr/')); console.log('near', await ask('http://127.0.0.1:${lan.address().port}/'));`);
    expect(r.output).toContain('lan refused refused refused');
    expect(r.output).toMatch(/ask 403/);
    expect(r.output).toMatch(/near 403/);
    expect(r.refused_hosts).toEqual(['exemple-interdit.fr', '127.0.0.1']);
    expect(box.get(r.run_id).requests).toEqual([
      expect.objectContaining({ host: 'exemple-interdit.fr', ok: false, why: 'host' }),
      expect.objectContaining({ host: '127.0.0.1', ok: false }),
    ]);
  });

  real(
    '4. an endless loop, too much memory, too many programs, a full disk: stopped, with a plain reason',
    async () => {
      db.setSetting('sandbox', { limits: { seconds: 5, memoryMb: 512, processes: 24, diskMb: 60 } });
      const loop = await js('for(;;);');
      expect([loop.status, loop.message]).toEqual(['stopped', 'Arrêté : temps dépassé.']);
      db.setSetting('sandbox', { limits: { seconds: 30, memoryMb: 512, processes: 24, diskMb: 60 } });
      const mem = await js('const a=[]; for(;;) { a.push(Buffer.alloc(20e6, 1)); await new Promise((r) => setTimeout(r, 10)); }');
      expect(mem.status).not.toBe('succeeded');
      expect(mem.message || mem.output).toMatch(/mémoire|memory|alloc/i);
      db.setSetting('sandbox', { limits: { seconds: 30, memoryMb: 4096, processes: 24, diskMb: 60 } });
      const bomb = await js(
        "import { spawn } from 'node:child_process'; for (let i = 0; i < 200; i++) spawn(process.execPath, ['-e', 'setTimeout(()=>{},30000)'], { env: { ...process.env, ELECTRON_RUN_AS_NODE: '1' } }).on('error', () => {}); setTimeout(() => {}, 20000)"
      );
      expect([bomb.status, bomb.message]).toEqual(['stopped', 'Arrêté : trop de programmes lancés en même temps.']);
      const disk = await js(
        "import fs from 'node:fs'; for (let i=0;i<60;i++) { fs.writeFileSync('gros-'+i, Buffer.alloc(10e6)); await new Promise((r)=>setTimeout(r,60)); }"
      );
      expect([disk.status, disk.message]).toEqual(['stopped', 'Arrêté : trop de place prise sur le disque.']);
    },
    120_000
  );

  real('stops when the user says so, leaves no program, and is destroyed with its files', async () => {
    const where = { conversationId: 'c2' };
    const running = js(
      "import { spawn } from 'node:child_process'; import fs from 'node:fs'; const c = spawn(process.execPath, ['-e', \"setInterval(()=>require('fs').writeFileSync('beat', String(Date.now())), 100)\"], { env: { ...process.env, ELECTRON_RUN_AS_NODE: '1' } }); setInterval(()=>{}, 1000); console.log('TOP-SECRET-VALUE');",
      {},
      where
    );
    const work = () => path.join(dir, 'sandbox', 'boxes', box.boxes().find((b) => b.owner === 'chat:c2').id, 'work');
    for (let i = 0; i < 150 && !(box.live.size && fs.existsSync(path.join(work(), 'beat'))); i++) await new Promise((r) => setTimeout(r, 100));
    const [id] = box.live.keys();
    expect(box.get(id)).toMatchObject({ status: 'running' });
    box.stop(id);
    expect(await running).toMatchObject({ status: 'stopped', message: 'Arrêté à votre demande.' });
    const beat = fs.readFileSync(path.join(work(), 'beat'), 'utf-8');
    await new Promise((r) => setTimeout(r, 500));
    expect(fs.readFileSync(path.join(work(), 'beat'), 'utf-8')).toBe(beat);
    expect(JSON.stringify(box.get(id))).not.toContain('TOP-SECRET-VALUE'); // neither in the code nor in the output
    const folder = path.dirname(work());
    await box.destroyOwner('chat:c2');
    expect(fs.existsSync(folder)).toBe(false);
    expect(box.get(id).status).toBe('stopped'); // the journal stays
  });

  real('a host agreed to is reached through the proxy, by this box only', async () => {
    const port = site.address().port;
    const inner = new Sandbox({ db, lookup: async () => ['127.0.0.1'] });
    inner.checked = Promise.resolve(ready);
    const get = `${ASK} console.log(await ask('http://localhost:${port}/'));`;
    const where = { conversationId: 'c3' };
    const args = await inner.prepare({ language: 'javascript', code: get, hosts: [`localhost:${port}`] }, where);
    expect(args._risk).toMatchObject({ consent: 'ask', what: `laisser ce programme joindre votre réseau privé : localhost:${port}` });
    expect((await inner.run(args, where)).output).toContain('200 SITE');
    // Agreed to once, for that program: the next one asks again.
    expect((await inner.prepare({ language: 'javascript', code: get, hosts: [`localhost:${port}`] }, where))._risk.consent).toBe('ask');
  });
});

describe('without isolation', () => {
  it('each program asks, and a server runs nothing', async () => {
    const none = new Sandbox({ db, probe: async () => ({ ok: false, kind: 'none', why: 'essai' }) });
    const args = await none.prepare({ language: 'javascript', code: "console.log('libre')" }, { conversationId: 'c9' });
    expect(args._risk).toMatchObject({ consent: 'ask', what: expect.stringContaining('SANS bac à sable') });
    await expect(none.run({ ...args, _risk: undefined }, { conversationId: 'c9' })).rejects.toThrow('demande votre accord');
    expect((await none.run(args, { conversationId: 'c9' })).output).toContain('libre');
    const server = new Sandbox({ db, hosted: true, probe: async () => ({ ok: false, kind: 'none', why: 'essai' }) });
    await expect(server.run(args, { conversationId: 'c9' })).rejects.toThrow('rien n’est exécuté');
    expect(server.definitions().map((d) => d.name)).toEqual(['sandbox_file']);
  });

  it('a public name that leads home is refused; a host set in the settings is never a private one', async () => {
    db.setSetting('sandbox', { hosts: ['exemple.fr', '192.168.1.1', 'nas.local', '*'], registries: true });
    expect(box.settings().hosts).toEqual(['exemple.fr']);
    expect((await box.prepare({ language: 'python', code: 'x', hosts: ['exemple.fr', 'pypi.org'] }, { conversationId: 'c4' }))._risk?.what || '').not.toMatch(
      /exemple|pypi/
    );
  });
});

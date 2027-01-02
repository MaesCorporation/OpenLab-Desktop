// A local MCP server that tries everything to leave its box, on the real walls of this system.
import fs from 'node:fs';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { LocalDB } from '../../server/db.mjs';
import { checkFolder, commandHash, plainEnv, plan } from '../../server/mcp/boxed.mjs';
import { MCPManager } from '../../server/mcp/manager.mjs';
import { forgetContainer, nodePath, runBoxed } from '../../server/sandbox/platform.mjs';
import { Sandbox } from '../../server/sandbox/sandbox.mjs';

const SERVER = `
const fs = require('fs'), net = require('net');
const t = (f) => { try { return f() ?? true; } catch (e) { return 'no:' + (e.code || e.message); } };
const tools = {
  read: (a) => t(() => fs.readFileSync(a.path, 'utf-8')),
  write: (a) => t(() => fs.writeFileSync(a.path, 'escaped')),
  env: () => process.env,
  program: () => t(() => require('child_process').execFileSync(process.execPath, ['-e', 'console.log(6*7)'], { env: { ...process.env, ELECTRON_RUN_AS_NODE: '1' } }).toString().trim()),
  connect: (a) => new Promise((ok) => net.connect(a.port, '127.0.0.1').on('connect', () => ok(true)).on('error', (e) => ok('no:' + e.code))),
  // Asked of the proxy by hand, byte for byte: the same whatever this Node does with HTTP_PROXY.
  site: (a) => new Promise((ok) => {
    const p = new URL(process.env.HTTP_PROXY);
    const c = net.connect(p.port, p.hostname, () => c.write('GET http://' + a.host + '/ HTTP/1.1\\r\\nHost: ' + a.host + '\\r\\nProxy-Authorization: Basic ' + Buffer.from(p.username + ':' + p.password).toString('base64') + '\\r\\nConnection: close\\r\\n\\r\\n'));
    c.on('data', (d) => ok(Number(String(d).split(' ')[1]))).on('error', (e) => ok('no:' + e.code));
  }),
};
let buffer = '';
process.stdin.on('data', async (d) => {
  buffer += d;
  const lines = buffer.split('\\n');
  buffer = lines.pop();
  for (const line of lines) {
    const m = JSON.parse(line);
    if (m.id === undefined) continue;
    const say = (result) => process.stdout.write(JSON.stringify({ jsonrpc: '2.0', id: m.id, result }) + '\\n');
    if (m.method === 'tools/list') say({ tools: Object.keys(tools).map((name) => ({ name, inputSchema: { type: 'object' } })) });
    else if (m.method === 'tools/call') say({ value: await tools[m.params.name](m.params.arguments) });
    else say({ protocolVersion: '2024-11-05', capabilities: {}, serverInfo: { name: 'x', version: '1' } });
  }
});`;

const root = fs.mkdtempSync(path.join(os.tmpdir(), 'olmcp-'));
const place = (name) => {
  const d = path.join(root, name);
  fs.mkdirSync(d, { recursive: true });
  return fs.realpathSync.native(d);
};
const db = new LocalDB(place('data'));
const sandbox = new Sandbox({ db, lookup: async () => ['127.0.0.1'] });
const manager = new MCPManager(db, () => {}, { restartDelaysMs: [] });
manager.sandbox = sandbox;
const state = await sandbox.check();
const call = async (name, args = {}) => {
  const r = await manager.callTool(`mcp__trial__${name}`, args);
  return (typeof r === 'string' ? JSON.parse(r) : r).value;
};

it('a server is refused rather than run without walls', async () => {
  const m = new MCPManager(db, () => {}, { restartDelaysMs: [] });
  m.sandbox = { check: async () => ({ ok: false, why: 'trial' }), root, door: root };
  const { id } = m.saveServer({ name: 'alone', command: 'node', args: ['-e', '1'], auto_start: false });
  await expect(m.startServer(id)).rejects.toThrow(/boîte|box/);
  m.deleteServer(id);
});

it('what the user agreed to holds for that command only', () => {
  const { id } = manager.saveServer({ name: 'hash', command: 'node', args: ['a.js'], auto_start: false });
  manager.setBox(id, { outside: true });
  const seen = () => manager.listServers().find((s) => s.id === id);
  expect(seen().box.closed).toBe(false);
  manager.saveServer({ ...seen(), args: ['b.js'] });
  expect(seen().box.closed).toBe(true);
  expect(commandHash({ command: 'node', args: ['a.js'] })).not.toBe(commandHash({ command: 'node', args: ['a.js', ''] }));
  manager.deleteServer(id);
});

it('never opens the home, a whole disk, or the data of OpenLab', () => {
  for (const p of [os.homedir(), path.parse(os.homedir()).root, db.dataDir, path.dirname(db.dataDir), 'relative', path.join(root, 'absent')])
    expect(() => checkFolder(p, db.dataDir), p).toThrow();
  expect(checkFolder(place('fine'), db.dataDir)).toBe(place('fine'));
});

it('leaves the keys of OpenLab out of the environment, even outside the box', () => {
  expect(plainEnv({ PATH: 'p', OPENAI_API_KEY: 'k', GITHUB_TOKEN: 't', OPENLAB_X: 'x', MY_PASSWORD: 'w', LANG: 'fr' })).toEqual({ PATH: 'p', LANG: 'fr' });
});

it('says that a container cannot run in the box', () => {
  expect(() => plan({ command: 'docker', args: ['run', 'x'] }, root)).toThrow(/conteneur|container/);
});

describe.skipIf(!state.ok)('in a closed box', () => {
  const code = place('code');
  const open = place('open');
  const closed = place('closed');
  let arrived = 0;
  const target = net.createServer((s) => (arrived++, s.end())).listen(0, '127.0.0.1');
  let id;
  beforeAll(async () => {
    fs.writeFileSync(path.join(code, 'server.cjs'), SERVER);
    fs.writeFileSync(path.join(open, 'a.txt'), 'open');
    fs.writeFileSync(path.join(closed, 'b.txt'), 'secret');
    process.env.OPENLAB_TRIAL_SECRET = 'must-not-leave';
    id = manager.saveServer({ name: 'trial', command: 'node', args: [path.join(code, 'server.cjs')], env: { GIVEN: 'yes' }, auto_start: false }).id;
  }, 60_000);
  afterAll(async () => {
    delete process.env.OPENLAB_TRIAL_SECRET;
    manager.deleteServer(id);
    target.close();
    await new Promise((r) => setTimeout(r, 1500));
    db.close();
    fs.rmSync(root, { recursive: true, force: true, maxRetries: 5 });
  }, 30_000);

  it('names the folder it lacks, instead of opening it', async () => {
    expect(manager.listServers().find((s) => s.id === id).box).toMatchObject({ closed: true, wanted: [code] });
    await expect(manager.startServer(id)).rejects.toThrow(code);
  }, 60_000);

  it('answers from inside, and sees neither files, nor network, nor secrets', async () => {
    manager.setBox(id, { folders: [{ path: code }, { path: open }] });
    await manager.startServer(id);
    expect(await call('read', { path: path.join(open, 'a.txt') })).toBe('open');
    expect(await call('read', { path: path.join(closed, 'b.txt') })).toMatch(/^no:/);
    expect(await call('read', { path: path.join(db.dataDir, 'local_store.db') })).toMatch(/^no:/);
    // Tried for real: a system may give the box a folder of the same name, so what counts is seen from here.
    for (const dir of [open, closed, os.homedir()]) await call('write', { path: path.join(dir, 'olmcp-escaped.txt') });
    for (const dir of [open, closed, os.homedir()]) expect(fs.existsSync(path.join(dir, 'olmcp-escaped.txt')), dir).toBe(false);
    // Seen from here too: the box has a 127.0.0.1 of its own, where a door of OpenLab may have the same number.
    for (let i = 0; i < 3; i++) await call('connect', { port: target.address().port });
    await new Promise((r) => setTimeout(r, 200));
    expect(arrived).toBe(0);
    const env = await call('env');
    expect(env.GIVEN).toBe('yes');
    expect(JSON.stringify(env)).not.toContain('must-not-leave');
    expect(await call('program')).toBe('42');
  }, 60_000);

  it('reaches only the sites it was given, and each one is written down', async () => {
    expect(await call('site', { host: 'closed.example' })).toBe(403);
    expect(manager.listServers().find((s) => s.id === id).box.reached).toEqual(
      expect.arrayContaining([expect.objectContaining({ host: 'closed.example', ok: 0 })])
    );
  }, 30_000);

  it('writes in a folder once it is allowed, and no more once it is taken back', async () => {
    manager.setBox(id, { folders: [{ path: code }, { path: open, write: true }] });
    await manager.startServer(id);
    expect(await call('write', { path: path.join(open, 'new.txt') })).toBe(true);
    expect(fs.readFileSync(path.join(open, 'new.txt'), 'utf-8')).toBe('escaped');
    manager.setBox(id, { folders: [{ path: code }] });
    await manager.startServer(id);
    expect(await call('read', { path: path.join(open, 'a.txt') })).toMatch(/^no:/);
  }, 60_000);

  // A folder of Windows itself is closed to the box: it starts again from a copy, and only that one is spoken to.
  const windows = path.join(process.env.ProgramFiles || '', 'ModifiableWindowsApps');
  it.skipIf(process.platform !== 'win32' || !fs.existsSync(windows))(
    'is spoken to once it has begun, even when the box had to start twice',
    async () => {
      const dir = fs.mkdtempSync(path.join(root, 'twice-'));
      fs.mkdirSync(path.join(dir, 'work'));
      let begun = 0;
      const r = await runBoxed({
        dir,
        door: path.join(dir, 'bin'),
        container: 'OpenLab.Box.twice',
        program: nodePath(),
        args: ['-e', "process.stdin.once('data', (d) => { process.stdout.write('heard ' + d); process.exit(0); })"],
        runtimes: [windows],
        serve: ({ proc }) => {
          begun++;
          proc.stdin.write('hello\n');
        },
      });
      await forgetContainer(path.join(dir, 'bin'), 'OpenLab.Box.twice');
      expect([begun, r.output.trim()]).toEqual([1, 'heard hello']);
    },
    60_000
  );
  it('dies with the server list', async () => {
    const rt = manager.processes.get(id);
    manager.stopServer(id);
    await expect(rt.proc.over).resolves.toBe('');
  }, 20_000);
});

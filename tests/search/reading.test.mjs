// What the web gives is read as text, and whole: a long page goes on where it stopped.
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { afterAll, beforeAll, expect, it } from 'vitest';
import { ConnectorRegistry } from '../../server/connectors/registry.mjs';
import { startTestServer, tempDir } from '../security/helpers.mjs';

let srv;
let site;
let tools;
let base;
beforeAll(async () => {
  srv = await startTestServer();
  site = http.createServer((req, res) => {
    const html = req.url !== '/json';
    res.writeHead(200, { 'Content-Type': html ? 'text/html; charset=utf-8' : 'application/json' });
    res.end(html ? `<html><head><title>Long</title><style>${'a{b:c}'.repeat(9000)}</style></head><body><h1>Début</h1><p>${'mot '.repeat(10_000)}</p><p>La fin.</p></body></html>` : '{"a":"<b>"}');
  });
  await new Promise((r) => site.listen(0, '127.0.0.1', r));
  base = `http://127.0.0.1:${site.address().port}`;
  tools = new ConnectorRegistry(srv.db, { browser: null });
  tools._getConfig = () => ({ enabled: true, config: { allowPrivateNetwork: true } });
  tools._assertFsAllowed = () => {};
});
afterAll(async () => {
  site.close();
  await srv.stop();
});
const read = (args) => tools.executeTool('connector_http_fetch', args);

it('a page comes as its words, then the rest of it; its source when it is asked for', async () => {
  const one = await read({ url: base });
  expect(one).toMatchObject({ status: 200, title: 'Long' });
  expect(one.body).toMatch(/^Début\nmot mot/);
  expect(one.body).toMatch(/from: 30000\]$/);
  const two = await read({ url: base, from: 30_000 });
  expect(two.body).toMatch(/La fin\.$/);
  expect((await read({ url: base, html: true })).body).toMatch(/^<html>/);
  expect((await read({ url: `${base}/json` })).body).toBe('{"a":"<b>"}');
});

it('a long file of the computer, too', async () => {
  const filePath = path.join(tempDir(), 'long.txt');
  fs.writeFileSync(filePath, `${'x'.repeat(30_000)}fin`);
  expect(await tools.executeTool('connector_fs_read', { filePath })).toMatch(/3 [^\n]*from: 30000\]$/);
  expect(await tools.executeTool('connector_fs_read', { filePath, from: 30_000 })).toBe('fin');
});

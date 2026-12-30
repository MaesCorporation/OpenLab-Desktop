import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import http from 'node:http';
import { startServer } from '../../server/index.mjs';

export function tempDir(prefix = 'openlab-test-') {
  return fs.mkdtempSync(path.join(os.tmpdir(), prefix));
}

export const APP_SECRET = 'test-app-secret-0123456789abcdefghijklmnop';

/** Start a backend on a random port with a throw-away data directory. */
export async function startTestServer(extra = {}) {
  const dataDir = tempDir();
  const inst = await startServer({ port: 0, dataDir, appSecret: APP_SECRET, ...extra });
  const base = `http://127.0.0.1:${inst.port}`;
  return {
    ...inst,
    dataDir,
    base,
    async stop() {
      await inst.close();
      try {
        inst.db.db.close();
      } catch {
        // ignore
      }
      fs.rmSync(dataDir, { recursive: true, force: true });
    },
  };
}

/**
 * Raw HTTP request (fetch() forbids setting Host/Origin freely).
 * @returns {Promise<{status:number, headers:object, body:string, json:any}>}
 */
export function rawRequest(base, { method = 'GET', path: p = '/', headers = {}, body } = {}) {
  const u = new URL(base);
  return new Promise((resolve, reject) => {
    const req = http.request(
      // agent:false → one fresh connection per request (no keep-alive reuse across tests).
      { host: u.hostname, port: u.port, method, path: p, headers: { host: u.host, ...headers }, agent: false },
      (res) => {
        let data = '';
        res.setEncoding('utf-8');
        res.on('data', (c) => (data += c));
        res.on('end', () => {
          let json = null;
          try {
            json = JSON.parse(data);
          } catch {
            // not JSON
          }
          resolve({ status: res.statusCode, headers: res.headers, body: data, json });
        });
      }
    );
    req.on('error', reject);
    if (body !== undefined) req.write(typeof body === 'string' ? body : JSON.stringify(body));
    req.end();
  });
}

export const appHeaders = { 'x-openlab-app': APP_SECRET, 'content-type': 'application/json' };

/** What the user wrote, without what OpenLab gave with it (harness/prefix.mjs). */
export const written = (m) => String(m.content).replace(/^<contexte>[\s\S]*?<\/contexte>\n\n/, '');

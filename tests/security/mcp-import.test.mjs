// X1 — importing an mcp_config.json never starts anything by itself.
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { startTestServer, rawRequest, appHeaders } from './helpers.mjs';
import { commandExists } from '../../server/mcp/manager.mjs';

describe('X1 — MCP import', () => {
  let srv;
  beforeAll(async () => {
    srv = await startTestServer();
  });
  afterAll(async () => {
    await srv.stop();
  });

  it('saves imported servers with auto-start off and skips malformed entries', async () => {
    const r = await rawRequest(srv.base, {
      method: 'POST',
      path: '/api/mcp/import',
      headers: appHeaders,
      body: {
        mcpServers: {
          files: { command: 'npx', args: ['-y', '@modelcontextprotocol/server-filesystem', '.'] },
          weird: { command: ['rm', '-rf'], args: 'x' },
          remote: { url: 'https://mcp.openlab-test.invalid/sse' },
        },
      },
    });
    expect(r.status).toBe(200);
    const names = r.json.servers.map((s) => s.name).sort();
    expect(names).toEqual(['files', 'remote']);
    expect(r.json.servers.every((s) => s.auto_start === false)).toBe(true);
    // Nothing is running after an import.
    expect(srv.mcpManager.processes.size).toBe(0);
  });

  it('refuses a non-object config', async () => {
    const r = await rawRequest(srv.base, { method: 'POST', path: '/api/mcp/import', headers: appHeaders, body: { mcpServers: [1, 2] } });
    expect(r.status).toBe(400);
  });

  it('explains a missing command instead of failing obscurely', async () => {
    expect(commandExists(process.execPath)).toBe(true);
    expect(commandExists('openlab-definitely-missing-cmd')).toBe(false);
    const add = await rawRequest(srv.base, { method: 'POST', path: '/api/mcp', headers: appHeaders, body: { name: 'missing', command: 'openlab-definitely-missing-cmd' } });
    const id = add.json.server.id;
    const start = await rawRequest(srv.base, { method: 'POST', path: `/api/mcp/${id}/start`, headers: appHeaders });
    expect(start.status).toBeGreaterThanOrEqual(400);
    expect(JSON.stringify(start.json)).toMatch(/introuvable/);
  });
});

describe('X1 — imported env cannot change which program runs', () => {
  it('drops PATH, NODE_OPTIONS, LD_* and non-string values, keeps ordinary variables', async () => {
    const { sanitizeImportedEnv } = await import('../../server/mcp/manager.mjs');
    const { env, dropped } = sanitizeImportedEnv({
      API_BASE: 'https://example.test',
      NODE_OPTIONS: '--require //host/share/x.js',
      Path: 'C:/evil',
      PATHEXT: '.JS',
      ComSpec: 'evil.exe',
      LD_PRELOAD: '/tmp/x.so',
      DYLD_INSERT_LIBRARIES: '/tmp/x.dylib',
      PYTHONPATH: '/tmp',
      NUM: 3,
    });
    expect(env).toEqual({ API_BASE: 'https://example.test' });
    expect(dropped.sort()).toEqual(['ComSpec', 'DYLD_INSERT_LIBRARIES', 'LD_PRELOAD', 'NODE_OPTIONS', 'NUM', 'PATHEXT', 'PYTHONPATH', 'Path'].sort());
  });
});

// The Node shipped for the closed boxes: what was downloaded is written only when it is the pinned archive.
import fs from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';

const require = createRequire(import.meta.url);
const { fetchNode } = require('../../scripts/node-runtime.cjs');
const { node } = require('../../vendor.lock.json');
const to = path.resolve('runtime', 'mac-x64');

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('the Node of the boxes', () => {
  it('is pinned: one exact version, one SHA-256 for each system', () => {
    expect(node.version).toMatch(/^v?\d+\.\d+\.\d+$/);
    expect(node.from).toMatch(/^https:\/\/nodejs\.org\//);
    for (const a of Object.values(node.archives)) expect(a.sha256).toMatch(/^[0-9a-f]{64}$/);
  });

  it.skipIf(fs.existsSync(to))('an archive with another hash is refused, and nothing is written', async () => {
    const asked = vi.fn(async () => new Response('not the official archive'));
    vi.stubGlobal('fetch', asked);
    const write = vi.spyOn(fs, 'writeFileSync');
    await expect(fetchNode('darwin', 'x64')).rejects.toThrow(/unexpected hash/);
    expect(asked).toHaveBeenCalledWith(node.from + node.archives['darwin-x64'].file);
    expect(write).not.toHaveBeenCalled();
    expect(fs.existsSync(to)).toBe(false);
  });
});

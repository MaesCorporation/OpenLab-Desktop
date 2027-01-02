// Code: the command that runs the tests of a folder, read from its own files.
import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { testCommandOf } from '../../server/code/brief.mjs';
import { tempDir } from '../security/helpers.mjs';

describe('test command of a folder', () => {
  it.each([
    [{ 'package.json': '{"scripts":{"test":"vitest run"}}' }, 'npm test'],
    [{ 'package.json': '{"scripts":{"test":"vitest run"}}', 'pnpm-lock.yaml': '' }, 'pnpm test'],
    [{ 'package.json': '{"scripts":{"test":"echo \\"Error: no test specified\\" && exit 1"}}' }, ''],
    [{ 'pytest.ini': '' }, 'python -m pytest'],
    [{ 'Cargo.toml': '' }, 'cargo test'],
    [{ 'go.mod': '' }, 'go test ./...'],
    [{ 'package.json': 'pas du json' }, ''],
    [{}, ''],
  ])('%j → %s', (files, command) => {
    const dir = tempDir();
    for (const [f, t] of Object.entries(files)) fs.writeFileSync(path.join(dir, f), t);
    expect(testCommandOf(dir)).toBe(command);
  });
});

// Code mode: the branch of the open folder, and the command that runs its tests, read from its own files.
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { describe, expect, it } from 'vitest';
import { codeFolderInfo } from '../../server/index.mjs';
import { tempDir } from '../security/helpers.mjs';

describe('code folder', () => {
  it('finds the test command of a project, and its Git branch', async () => {
    const dir = tempDir();
    fs.writeFileSync(path.join(dir, 'package.json'), JSON.stringify({ scripts: { test: 'vitest run' } }));
    execFileSync('git', ['init', '-q', '-b', 'essai'], { cwd: dir });
    expect(await codeFolderInfo(dir)).toEqual({ branch: 'essai', testCommand: 'npm test' });
    const py = tempDir();
    fs.writeFileSync(path.join(py, 'pyproject.toml'), '[project]\nname = "x"\n');
    expect(await codeFolderInfo(py)).toEqual({ branch: '', testCommand: 'python -m pytest' });
    expect(await codeFolderInfo(tempDir())).toEqual({ branch: '', testCommand: '' });
  });
});

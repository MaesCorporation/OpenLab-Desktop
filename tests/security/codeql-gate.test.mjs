// The exceptions of the code scan are narrow: one finding, on one line. Anything else still fails.
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { tempDir } from './helpers.mjs';

const root = fileURLToPath(new URL('../..', import.meta.url));
const { accepted } = JSON.parse(fs.readFileSync(path.join(root, '.github/codeql/accepted.json'), 'utf-8'));
const lineOf = (file, words) => {
  const lines = fs.readFileSync(path.join(root, file), 'utf-8').split(/\r?\n/);
  return lines.findIndex((l) => l.includes(words)) + 1;
};
/** @param {[rule:string, file:string, line:number][]} findings */
const gate = (findings) => {
  const dir = tempDir();
  const results = findings.map(([ruleId, uri, startLine]) => ({
    ruleId,
    message: { text: 'found' },
    locations: [{ physicalLocation: { artifactLocation: { uri }, region: { startLine } } }],
  }));
  fs.writeFileSync(path.join(dir, 'x.sarif'), JSON.stringify({ runs: [{ results }] }));
  const out = spawnSync(process.execPath, ['scripts/codeql-gate.mjs', dir], { cwd: root, encoding: 'utf-8' });
  return { status: out.status, text: out.stdout };
};

describe('the gate of the code scan', () => {
  const file = 'scripts/python-runtime.cjs';
  const request = lineOf(file, 'const res = await fetch(url);');
  const written = lineOf(file, 'fs.writeFileSync(LOCK,');

  it('accepts the two lines reviewed by the owner', () => {
    expect(request * written).toBeGreaterThan(0);
    const out = gate([
      ['js/file-access-to-http', file, request],
      ['js/http-to-file-access', file, written],
    ]);
    expect(out).toMatchObject({ status: 0 });
    expect(out.text).toContain('2 accepted, 0 open');
  });

  it('refuses the same rule on another line, twice on the same one, in another file, or another rule there', () => {
    expect(gate([['js/http-to-file-access', file, request]]).status).toBe(1);
    expect(gate(Array(2).fill(['js/file-access-to-http', file, request])).text).toContain('1 accepted, 1 open');
    expect(gate([['js/file-access-to-http', 'scripts/node-runtime.cjs', 1]]).status).toBe(1);
    expect(gate([['js/command-line-injection', file, request]]).status).toBe(1);
  });

  it('every exception says why, and its line still exists', () => {
    for (const a of accepted) {
      expect(a.reason.length, a.file).toBeGreaterThan(60);
      if (a.at) expect(lineOf(a.file, a.at), `${a.file}: ${a.at}`).toBeGreaterThan(0);
    }
    expect(accepted.filter((a) => a.file.startsWith('scripts/')).every((a) => a.at)).toBe(true);
  });
});

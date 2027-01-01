// A file of code that no longer reads: a small model put a function in the middle of a line, and said that it was checked.
// SWE-agent refuses an edit that breaks the syntax, and OpenCode shows the model what its language servers say. Here, when it
// says that it has finished: the files it changed are read by their own language, and none of them is run.
import { execFile } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { nodePath } from '../sandbox/platform.mjs';
import { which } from '../skills/packages.mjs';
import { walk } from './tools.mjs';

const MAX_FILES = 12;
const MAX_LOOKED = 10_000;
const MAX_SIZE = 500_000;
const PYTHON = `import ast,json,sys
out=[]
for p in sys.argv[1:]:
    try: ast.parse(open(p,'rb').read())
    except SyntaxError as e: out.append([p,e.lineno or 0,e.msg or ''])
    except Exception: pass
print(json.dumps(out))`;

/** From nowhere near the folder: nothing of it can be taken for a module of the language. */
const run = (program, args) =>
  new Promise((done) => {
    execFile(program, args, { cwd: os.tmpdir(), timeout: 8000, windowsHide: true, maxBuffer: 1_000_000 }, (err, stdout, stderr) => done({ failed: Boolean(err), stdout: String(stdout), stderr: String(stderr) }));
  });

function changedSince(root, since) {
  const found = [];
  let looked = 0;
  for (const f of walk(root)) {
    if (found.length >= MAX_FILES || ++looked > MAX_LOOKED) break;
    if (!/\.(?:py|json|[cm]?js)$/i.test(f)) continue;
    const s = fs.statSync(path.join(root, f), { throwIfNoEntry: false });
    if (s && s.mtimeMs >= since && s.size < MAX_SIZE) found.push(f);
  }
  return found;
}

/**
 * The files changed since `since` that their language cannot read.
 * @returns {Promise<{file:string, line:number, why:string}[]>}
 */
export async function brokenFiles(root, since) {
  const broken = [];
  try {
    const files = changedSince(root, since);
    const py = files.filter((f) => /\.py$/i.test(f));
    const python = py.length && (which('python3') || which('python'));
    if (python) {
      const full = new Map(py.map((f) => [path.join(root, f), f]));
      const { stdout } = await run(python, ['-I', '-c', PYTHON, ...full.keys()]);
      for (const [p, line, why] of JSON.parse(stdout || '[]')) broken.push({ file: full.get(p), line, why });
    }
    for (const f of files.filter((x) => /\.[cm]?js$/i.test(x))) {
      const { failed, stderr } = await run(nodePath(), ['--check', path.join(root, f)]);
      const why = /^SyntaxError: (.+)$/m.exec(stderr)?.[1];
      // A page of React in a .js, which its own tools understand.
      if (failed && why && !/token '<'/.test(why)) broken.push({ file: f, line: Number(/:(\d+)\r?\n/.exec(stderr)?.[1]) || 0, why });
    }
    // The settings of an editor or of TypeScript have comments, and are right.
    for (const f of files.filter((x) => /\.json$/i.test(x) && !/(?:^|\/)(?:[tj]sconfig[^/]*|\.[^/]*)(?:$|\/)/i.test(x))) {
      try {
        JSON.parse(fs.readFileSync(path.join(root, f), 'utf-8').replace(/^\uFEFF/, ''));
      } catch (e) {
        broken.push({ file: f, line: 0, why: e.message.split('\n')[0].slice(0, 120) });
      }
    }
  } catch {
    // not known: nothing is said
  }
  return broken;
}

export const brokenText = (list) =>
  list.length ? `Not finished: ${list.map((b) => `\`${b.file}\` cannot be read${b.line ? `, line ${b.line}` : ''} (${b.why})`).join('; ')}. Read the file around there and correct it.` : '';

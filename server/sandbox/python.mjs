// The Python that comes with OpenLab, with the libraries people ask for (Word, Excel, PowerPoint, PDF, tables, charts):
// prepared by scripts/python-runtime.cjs, pinned in python.lock.json. The one of the user is still used when a program
// needs something that only they installed.
import { execFile } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const FOLDER = { win32: 'win', darwin: 'mac', linux: 'linux' };
let own; // { program, modules } or null
const look = () => {
  if (own !== undefined) return own;
  const packaged = process.versions.electron && process.resourcesPath ? path.join(process.resourcesPath, 'python') : '';
  const prepared = fileURLToPath(new URL(`../../runtime-python/${FOLDER[process.platform]}-${process.arch}`, import.meta.url));
  own = null;
  for (const dir of [packaged, prepared].filter(Boolean)) {
    const program = path.join(dir, ...(process.platform === 'win32' ? ['python.exe'] : ['bin', 'python3']));
    try {
      own = { program: fs.realpathSync.native(program), modules: new Set(fs.readFileSync(path.join(dir, 'MODULES.txt'), 'utf-8').split(/\s+/)) };
      break;
    } catch {
      // not there: the Python of the user, if any
    }
  }
  return own;
};
export const ownPython = () => look()?.program || '';
/** The libraries worth naming to a model, by the word it imports. */
export const LIBRARIES =
  'docx, openpyxl, xlsxwriter, xlrd, pptx, pypdf, fpdf, reportlab, pandas, numpy, scipy, sklearn, sympy, matplotlib, seaborn, PIL, qrcode, lxml, bs4, requests, yaml, markdown, jinja2, tabulate';

/** What a program imports at its first level: an import inside a “try” or a function has its own way out. */
export function importsOf(code) {
  const out = new Set();
  for (const [, from, list] of String(code || '').matchAll(/^(?:from[ \t]+([A-Za-z_]\w*)[\w.]*[ \t]+import\b|import[ \t]+([^\n#;]+))/gm))
    for (const name of from ? [from] : list.split(',').map((n) => /^\s*([A-Za-z_]\w*)/.exec(n)?.[1])) if (name) out.add(name);
  return [...out];
}

/** Everything it imports is shipped, and it installs nothing: it has no need of the site of the libraries. */
export function selfSufficient(code) {
  const ours = look();
  const names = importsOf(code);
  return Boolean(ours && names.length) && names.every((n) => ours.modules.has(n)) && !/\bpip\b|\bensurepip\b/.test(String(code));
}

const has = new Map(); // program and names -> yes or no
const holds = (program, names) => {
  const key = `${program}\0${names.join()}`;
  if (!has.has(key))
    has.set(
      key,
      new Promise((resolve) => {
        const code = 'import importlib.util as u, sys; sys.exit(any(u.find_spec(n) is None for n in sys.argv[1:]))';
        execFile(program, ['-I', '-c', code, ...names], { timeout: 10_000, windowsHide: true }, (err) => resolve(!err));
      })
    );
  return has.get(key);
};

/**
 * The Python for this program: ours, unless it imports something that only the one of the user has.
 * @param {string} code
 * @param {string} theirs  path of the user's Python, or ''
 * @param {string} folder  where the program finds modules of its own
 */
export async function pythonFor(code, theirs, folder) {
  const ours = look();
  if (!ours) return theirs;
  if (!theirs || theirs === ours.program) return ours.program;
  const missing = importsOf(code).filter((n) => !ours.modules.has(n) && !fs.existsSync(path.join(folder, `${n}.py`)) && !fs.existsSync(path.join(folder, n)));
  return missing.length && (await holds(theirs, missing)) ? theirs : ours.program;
}

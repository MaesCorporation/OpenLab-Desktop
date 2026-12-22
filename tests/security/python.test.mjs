// The Python that comes with OpenLab: every file is pinned, the libraries open in a closed box without any network, and
// they really make a Word, an Excel, a PowerPoint, a PDF and a chart.
import crypto from 'node:crypto';
import fs from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { LocalDB } from '../../server/db.mjs';
import { importsOf, LIBRARIES, ownPython, pythonFor } from '../../server/sandbox/python.mjs';
import { Sandbox } from '../../server/sandbox/sandbox.mjs';
import { convertMedia, framesOf } from '../../server/media/convert.mjs';
import { Originals } from '../../server/storage/originals.mjs';
import { tempDir } from './helpers.mjs';

const require = createRequire(import.meta.url);
const lock = require('../../python.lock.json');
const { checked, download, unpackWheel } = require('../../scripts/python-runtime.cjs');
const own = ownPython();

describe('the Python of the boxes', () => {
  it('is pinned: exact versions, official addresses, one SHA-256 for each file', () => {
    expect(lock.python.from).toMatch(/^https:\/\/github\.com\/astral-sh\/python-build-standalone\/releases\/download\/\d+\/$/);
    expect(Object.keys(lock.python.archives).sort()).toEqual(['darwin-arm64', 'darwin-x64', 'linux-x64', 'win32-arm64', 'win32-x64']);
    for (const f of [...Object.values(lock.python.archives), ...lock.wheels]) expect(f.sha256).toMatch(/^[0-9a-f]{64}$/);
    for (const w of lock.wheels) expect(w.url).toMatch(/^https:\/\/files\.pythonhosted\.org\/.+\.whl$/);
    // The same libraries for everybody.
    const names = (key) =>
      [...new Set(lock.wheels.filter((w) => !w.on || w.on.includes(key)).map((w) => w.name.toLowerCase()))].sort().filter((n) => n !== 'colorama');
    for (const key of Object.keys(lock.python.archives)) expect(names(key), key).toEqual(names('win32-x64'));
    expect(names('linux-x64')).toEqual(
      expect.arrayContaining(['python-docx', 'python-pptx', 'openpyxl', 'fpdf2', 'reportlab', 'pypdf', 'pandas', 'matplotlib'])
    );
  });

  it('a file with another hash is refused; a file that wants out of its folder too', async () => {
    vi.stubGlobal('fetch', async () => new Response('something else'));
    await expect(download('https://files.pythonhosted.org/x.whl', 'a'.repeat(64))).rejects.toThrow(/unexpected hash/);
    await expect(download('https://files.pythonhosted.org.example.com/x.whl', 'a'.repeat(64))).rejects.toThrow(/not an official address, refused/);
    vi.unstubAllGlobals();
    const JSZip = require('jszip');
    const site = path.join(tempDir(), 'site-packages');
    const zip = new JSZip();
    zip.file('good/__init__.py', 'x = 1');
    await unpackWheel(await zip.generateAsync({ type: 'nodebuffer' }), site);
    expect(fs.readFileSync(path.join(site, 'good', '__init__.py'), 'utf-8')).toBe('x = 1');
    const bad = { files: { x: { name: '../../out.py', dir: false, async: async () => Buffer.from('x') } } };
    vi.spyOn(JSZip, 'loadAsync').mockResolvedValueOnce(bad);
    await expect(unpackWheel(Buffer.from(''), site)).rejects.toThrow(/outside, refused/);
  });

  it('its list of files is refused as a whole when one is not official or has no hash', () => {
    const python = { ...lock.python };
    expect(() => checked(python, lock.wheels)).not.toThrow();
    const [w] = lock.wheels;
    expect(() => checked(python, [{ ...w, url: 'https://files.pythonhosted.org.example.com/x.whl' }])).toThrow(/not an official address/);
    expect(() => checked(python, [{ ...w, url: w.url.replace('https:', 'http:') }])).toThrow(/not an official address/);
    expect(() => checked(python, [{ ...w, sha256: '' }])).toThrow(/no SHA-256/);
    expect(() => checked({ ...python, from: 'https://github.com/someone/else/' }, [])).toThrow(/not an official address/);
  });

  it('the script is only for the build: not shipped, and no secret in it', () => {
    const { files } = require('../../electron-builder.config.cjs');
    expect(files.filter((f) => !f.startsWith('!')).some((f) => /^(scripts|\*\*)/.test(f))).toBe(false);
    const code = fs.readFileSync(new URL('../../scripts/python-runtime.cjs', import.meta.url), 'utf-8');
    expect([...code.matchAll(/process\.env\.(\w+)/g)].map((m) => m[1])).toEqual(['SystemRoot']);
    expect(code).not.toMatch(/authorization|token|api[_-]?key|headers:/i);
  });

  it('knows what a program imports at its first level', () => {
    const code =
      'import os, numpy as np\nfrom docx.shared import Pt\nimport matplotlib.pyplot as plt; plt.x\ntry:\n    import orjson\nexcept ImportError:\n    pass\nimportant = 1\n';
    expect(importsOf(code)).toEqual(['os', 'numpy', 'docx', 'matplotlib']);
  });

  it('is preferred to the one of the user, except for what only the user has', async () => {
    expect(await pythonFor('import docx', own, '.')).toBe(own);
    if (!own) return expect(await pythonFor('import docx', '/usr/bin/python3', '.')).toBe('/usr/bin/python3');
    expect(await pythonFor('import docx, json', '/not/there', '.')).toBe(own);
    expect(await pythonFor('import a_library_of_nobody', '/not/there', '.')).toBe(own);
    // Another Python that has everything it is asked for: here, a program that always says yes.
    if (process.platform !== 'win32') expect(await pythonFor('import a_library_of_theirs', '/usr/bin/true', '.')).toBe('/usr/bin/true');
  });
});

// The CI prepares it on its three systems: there, no Python of ours is a failure.
it('it was prepared', () => {
  if (process.env.CI) expect(own).not.toBe('');
});

describe('its libraries, in a closed box and without any network', () => {
  let db;
  let box;
  let ready = { ok: false };
  const where = { conversationId: 'py' };
  const py = async (code) => box.run(await box.prepare({ language: 'python', code }, where), where);
  beforeAll(async () => {
    db = new LocalDB(tempDir());
    box = new Sandbox({ db });
    ready = await box.check();
  }, 60_000);
  afterAll(async () => {
    for (const b of box.boxes()) await box.destroy(b.id);
    db.db.close();
  }, 60_000);
  const real = (name, fn) => it(name, async (ctx) => (own && ready.ok ? fn() : ctx.skip()), 180_000);

  it('what Python says of its own folder is not taken for the words of the program', () => {
    expect(box._clean('Failed to find real location of D:\\a\\runtime-python\\win-x64\\python.exe\r\n42')).toBe('42');
    expect(box._clean('Failed to find real location of the shop\n')).toBe('Failed to find real location of the shop\n');
  });
  real('nobody is asked to reach the site of the libraries for one that is already there', async () => {
    const asks = async (code, hosts = ['pypi.org', 'files.pythonhosted.org']) => (await box.prepare({ language: 'python', code, hosts }, where))._risk?.what || '';
    expect(await asks('import docx, pandas as pd')).toBe('');
    expect(await asks('import a_library_of_nobody')).toContain('pypi.org');
    expect(await asks("import subprocess, sys\nsubprocess.run([sys.executable, '-m', 'pip', 'install', 'x'])")).toContain('pypi.org');
    // Any other site is still asked for.
    expect(await asks('import docx', ['pypi.org', 'api.example.com'])).toMatch(/api\.example\.com/);
  });

  real('a film the window cannot read becomes one it can; its moments are found again; nothing of it stays behind', async () => {
    const originals = new Originals(db.dataDir);
    fs.mkdirSync(originals.dir, { recursive: true });
    const put = (data) => {
      const id = crypto.randomUUID();
      fs.writeFileSync(path.join(originals.dir, id), data);
      return id;
    };
    const film = fs.readFileSync(new URL('../files/fixtures/film.avi', import.meta.url));
    const before = box.boxes().length;
    const made = await convertMedia({ sandbox: box, originals, id: put(film), name: 'vacances.avi' });
    expect(made).toMatchObject({ name: 'vacances.webm', damaged: 0 });
    const bytes = fs.readFileSync(path.join(originals.dir, made.id));
    expect(bytes.subarray(0, 4).toString('hex')).toBe('1a45dfa3'); // WebM
    const seen = await framesOf({ sandbox: box, originals, id: made.id, name: made.name, from: 0, to: 3, count: 4 });
    expect(seen.map((f) => Math.round(f.time))).toEqual([0, 1, 2, 3]);
    expect(seen[0].dataUrl).toMatch(/^data:image\/jpeg;base64,\/9j/);
    // Not a film: said, with the name of the file, and what to do.
    await expect(convertMedia({ sandbox: box, originals, id: put(Buffer.from('not a film at all'.repeat(50))), name: 'casse.avi' })).rejects.toThrow(/casse\.avi.*MP4/s);
    expect(fs.readdirSync(box.root).filter((n) => n.startsWith('media-'))).toEqual([]);
    expect(box.boxes()).toHaveLength(before);
  });

  real('every one of them opens', async () => {
    const r = await py(
      `import importlib, sys\nfor n in ${JSON.stringify(LIBRARIES.split(', '))}:\n    importlib.import_module(n)\nprint('ALL', sys.version.split()[0])`
    );
    expect(r, r.output).toMatchObject({ status: 'succeeded', output: expect.stringContaining(`ALL ${lock.python.version}`) });
  });

  real('they make a Word, an Excel, a PowerPoint, two PDF and a chart, and read them again', async () => {
    const r = await py(`
from docx import Document
import openpyxl, pandas as pd, matplotlib.pyplot as plt
from pptx import Presentation
from pypdf import PdfReader
from fpdf import FPDF
from reportlab.pdfgen import canvas
d = Document(); d.add_heading('Budget été', 0); t = d.add_table(rows=1, cols=2); t.rows[0].cells[0].text = 'Total'; t.rows[0].cells[1].text = '4 775,14 €'; d.save('budget.docx')
print(Document('budget.docx').tables[0].rows[0].cells[1].text)
pd.DataFrame({'mois': [1, 2], 'coût': [300.0, 315.0]}).to_excel('budget.xlsx', index=False)
print(openpyxl.load_workbook('budget.xlsx').active['B3'].value)
p = Presentation(); s = p.slides.add_slide(p.slide_layouts[0]); s.shapes.title.text = 'Budget'; p.save('budget.pptx')
print(len(Presentation('budget.pptx').slides))
f = FPDF(); f.add_page(); f.set_font('Helvetica', size=14); f.cell(0, 10, 'Total 4775.14'); f.output('budget.pdf')
print(PdfReader('budget.pdf').pages[0].extract_text())
c = canvas.Canvas('autre.pdf'); c.drawString(100, 700, 'Total 4775.14'); c.save()
plt.plot([1, 2, 3], [300, 315, 330.75]); plt.savefig('courbe.png')
`);
    expect(r, r.output).toMatchObject({ status: 'succeeded' });
    expect(r.output).toMatch(/4 775,14 €\s+315\s+1\s+Total 4775\.14/);
    expect(r.files.map((f) => f.name).sort()).toEqual(['autre.pdf', 'budget.docx', 'budget.pdf', 'budget.pptx', 'budget.xlsx', 'courbe.png']);
    for (const f of r.files) expect(f.size, f.name).toBeGreaterThan(500);
  });

  real('a PDF knows the euro sign and the other alphabets, in every style', async () => {
    const r = await py(
      [
        'from fpdf import FPDF',
        'from pypdf import PdfReader',
        'p = FPDF(); p.add_page()',
        "for font, style in (('Arial', 'B'), ('helvetica', ''), ('Times', 'I'), ('Courier', 'BI'), ('Arial', 'BU')):",
        '    p.set_font(font, style, 12)',
        "    p.cell(0, 10, f'{font} 4 775,14 € Ελλάδα Привет', 0, 1)",
        "p.output('a.pdf')",
        "print(PdfReader('a.pdf').pages[0].extract_text().count('4 775,14 € Ελλάδα Привет'))",
      ].join('\n')
    );
    expect(r.output.trim()).toBe('5');
  });
  real('they cannot be changed from a box', async () => {
    const r = await py("import docx, os\ntry:\n    open(docx.__file__, 'a').write('#')\n    print('OUT')\nexcept OSError:\n    print('refused')");
    expect(r.output.trim()).toBe('refused');
  });
});

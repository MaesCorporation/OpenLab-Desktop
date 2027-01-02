// The final state of a session of code, decided by OpenLab from what it sees in the folder: never from what the model says.
//   verified   something proves it works, and nothing is wrong
//   partial    something is wrong, and it is said what
//   unchecked  the work is there, and nothing could check it
//   blocked    it stopped before the end
import { agree } from './agree.mjs';
import fs from 'node:fs';
import path from 'node:path';
import { testCommandOf } from '../code/brief.mjs';
import { testsIn } from '../code/testresult.mjs';
import { walk } from '../code/tools.mjs';
import { runCommand } from '../harness/shell.mjs';
import { tr } from '../i18n.mjs';
import { brokenLinks, checkFile } from './files.mjs';

/** What a file holds, or null when it is not one, or too big. Weighed and read through the same handle. */
function smallFile(file, max) {
  let fd;
  try {
    fd = fs.openSync(file, 'r');
    const stat = fs.fstatSync(fd);
    return stat.isFile() && stat.size <= max ? fs.readFileSync(fd) : null;
  } catch {
    return null;
  } finally {
    if (fd !== undefined) fs.closeSync(fd);
  }
}

const changes = (t) => (/^code_(write|edit|delete)_file$/.test(t.name) && !t.isError && !t.guard) || (t.name === 'code_shell' && !t.isError && /\b(?:sed\s+-i|tee|mv|cp|rm|git\s+(?:apply|checkout|merge)|npm\s+i|Set-Content|Out-File)\b|>/.test(String(t.args?.command).replace(/\d?>\s*(?:&\s*\d|\/dev\/null|\$null|NUL\b)|=>/gi, '')));
const plural = (n, one, many) => (n > 1 ? many : one);

/**
 * @param {{root:string, files:{path:string, status:string}[], tools:object[], ending?:string, runTests?:boolean, signal?:AbortSignal}} p
 *   `files`: what changed in the folder (code/session.mjs); `tools`: the calls of this answer
 * @returns {Promise<{state:'verified'|'partial'|'unchecked'|'blocked', items:{ok:boolean, text:string}[], defects:string[]}|null>} null: nothing was changed
 */
export async function verdict({ root, files, tools, ending = '', runTests = true, signal }) {
  const wrote = tools.some(changes);
  if (!wrote && !['format', 'budget', 'loop', 'stopped'].includes(ending)) return null;
  const items = [];
  const there = files.filter((f) => f.status !== 'deleted');

  // Its tests: the last ones, when nothing changed after them; else they are run again.
  const at = tools.findLastIndex((t) => t.view?.kind === 'shell' && t.view.tests);
  let tests = at >= 0 && !tools.slice(at + 1).some(changes) ? tools[at].view.tests : null;
  let failed = '';
  // Those of the folder, or the ones it ran itself, when that is one plain command.
  const own = at >= 0 ? String(tools[at].args?.command || '').trim() : '';
  const command = testCommandOf(root) || (/^[\w./:@=\\\s*-]+$/.test(own) && !own.includes('\n') ? own : '');
  if (!tests && command && runTests && !signal?.aborted) {
    const r = await runCommand({ command, cwd: root, timeoutMs: 90_000, signal });
    tests = testsIn(r.output);
    if (!tests && !r.aborted) items.push({ ok: r.code === 0, text: r.code === 0 ? tr(`« ${command} » réussit`, `“${command}” succeeds`) : r.timedOut ? tr(`« ${command} » ne finit pas en 90 secondes`, `“${command}” does not end in 90 seconds`) : tr(`« ${command} » échoue`, `“${command}” fails`) });
    if (r.code !== 0) failed = r.output.trim().slice(-1500);
  }
  if (tests?.failed) items.push({ ok: false, text: tr(`${tests.failed} ${plural(tests.failed, 'test échoue', 'tests échouent')} sur ${tests.failed + tests.passed}`, `${tests.failed} of ${tests.failed + tests.passed} tests fail`) });
  else if (tests?.passed) items.push({ ok: true, text: tr(`${tests.passed} ${plural(tests.passed, 'test réussi', 'tests réussis')}`, `${tests.passed} passed ${plural(tests.passed, 'test', 'tests')}`) });

  // The files a program can open again.
  let opened = 0;
  const sound = [];
  for (const f of there.slice(0, 200)) {
    const file = path.join(root, f.path);
    const data = smallFile(file, 20_000_000);
    if (!data) continue;
    // Settings with comments are JSON for their program only.
    if (/(^|\/)(?:tsconfig[\w.-]*|\.\w[\w.-]*|jsconfig)\.json$/.test(f.path)) continue;
    const c = await checkFile(f.path, data);
    if (!c) continue;
    if (c.ok) {
      opened++;
      sound.push({ name: f.path, data });
    }
    else items.push({ ok: false, text: `${f.path} : ${c.why}` });
  }
  if (opened) items.push({ ok: true, text: tr(`${opened} ${plural(opened, 'fichier rouvert', 'fichiers rouverts')}`, `${opened} ${plural(opened, 'file', 'files')} opened again`) });

  // A report and its slides give the same figures.
  const { shared, apart } = await agree(sound);
  for (const text of apart.slice(0, 5)) items.push({ ok: false, text });
  if (shared && !apart.length) items.push({ ok: true, text: tr(`${shared} ${plural(shared, 'chiffre identique', 'chiffres identiques')} d’un fichier à l’autre`, `${shared} ${plural(shared, 'figure', 'figures')} the same from one file to the other`) });

  // The pages: what they call for is there.
  const pages = there.filter((f) => /\.html?$/i.test(f.path)).slice(0, 50);
  if (pages.length) {
    const all = new Set(walk(root));
    let whole = 0;
    for (const f of pages) {
      const missing = brokenLinks(fs.readFileSync(path.join(root, f.path), 'utf-8'), (p) => all.has(p) || all.has(`public/${p}`), f.path);
      if (missing.length) items.push({ ok: false, text: tr(`${f.path} appelle ${missing.slice(0, 3).join(', ')}, qui n’existe pas`, `${f.path} calls for ${missing.slice(0, 3).join(', ')}, which does not exist`) });
      else whole++;
    }
    // A page whose files are there may still do nothing: said, but no proof that it works.
    if (whole) items.push({ ok: true, weak: true, text: tr(`${whole} ${plural(whole, 'page', 'pages')} sans lien cassé`, `${whole} ${plural(whole, 'page', 'pages')} without a broken link`) });
  }

  const wrong = items.filter((i) => !i.ok);
  const proof = items.some((i) => i.ok && !i.weak);
  const state = ['format', 'budget', 'loop', 'stopped'].includes(ending) ? 'blocked' : wrong.length ? 'partial' : proof ? 'verified' : 'unchecked';
  return { state, items: items.map(({ ok, text }) => ({ ok, text })), defects: [...wrong.map((i) => i.text), ...(failed ? [failed] : [])] };
}

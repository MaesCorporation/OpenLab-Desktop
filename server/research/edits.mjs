// A correction sends back only the lines that change, not the whole file. The model writes blocks; the code finds each one
// in the file and replaces it. All of them or none: a file is never left half corrected.
//
//   <<<<<<< AVANT
//   the lines as they are
//   =======
//   the lines as they must be
//   >>>>>>> APRÈS

const BLOCK = /^<{5,}[^\n]*\n(?:([\s\S]*?)\n)?={5,}[ \t]*\n(?:([\s\S]*?)\n)?>{5,}[^\n]*$/gm;

/** The blocks of an answer. */
export const editsOf = (answer) =>
  [
    ...String(answer ?? '')
      .replace(/\r\n/g, '\n')
      .matchAll(BLOCK),
  ].map((m) => ({ before: m[1] ?? '', after: m[2] ?? '' }));

/**
 * @param {string} file
 * @param {{before:string, after:string}[]} edits  `before` must be found once, and once only
 * @returns {{ok:true, text:string} | {ok:false, text:string, at:number, why:'none'|'empty'|'missing'|'several'}} at: the block refused, from 0
 */
export function applyEdits(file, edits) {
  const crlf = file.includes('\r\n');
  let lines = file.replace(/\r\n/g, '\n').split('\n');
  const refused = (at, why) => ({ ok: false, text: file, at, why });
  if (!edits.length) return refused(0, 'none');
  for (const [at, { before, after }] of edits.entries()) {
    if (!before.trim()) return refused(at, 'empty');
    const want = before.split('\n');
    // As it is written, else without looking at the spaces at the end of the lines.
    const places = (same) => lines.map((_l, i) => i).filter((i) => i + want.length <= lines.length && want.every((w, k) => same(lines[i + k], w)));
    let found = places((a, b) => a === b);
    if (!found.length) found = places((a, b) => a.trimEnd() === b.trimEnd());
    if (found.length !== 1) return refused(at, found.length ? 'several' : 'missing');
    lines = [...lines.slice(0, found[0]), ...(after === '' ? [] : after.split('\n')), ...lines.slice(found[0] + want.length)];
  }
  return { ok: true, text: lines.join(crlf ? '\r\n' : '\n') };
}

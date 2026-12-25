// The sentences of a report, whatever wrote it, and a draw that can be made again. Used by sample.mjs.

/** mulberry32: small, and the same everywhere. */
export function dice(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 2 ** 32;
  };
}
export const shuffled = (list, roll) => {
  const out = [...list];
  for (let i = out.length - 1; i > 0; i--) {
    const k = Math.floor(roll() * (i + 1));
    [out[i], out[k]] = [out[k], out[i]];
  }
  return out;
};

/** What a model wrote as an answer. Left out: what is not known, the sources, the limits, the tables of the code. */
const PARTS = /^(?:en bref|ce qui est établi|estimations et avis)/i;
const MARK = '*(non vérifié)*';
/** Lists where the application itself puts what it could not confirm. */
const DOUBT = /^(?:Écrit sans source|Le contrôle ne s’accorde pas)/;

/** `also`: the titles of other parts to read, those of the specialists. */
export function sentencesOf(report, also = []) {
  const out = [];
  let doubt = false;
  for (const part of `\n${report}`.split(/\n## /).slice(1)) {
    const [title, ...lines] = part.split('\n');
    if (!PARTS.test(title) && !also.includes(title.trim())) continue;
    doubt = false;
    for (const line of lines) {
      const plain = line
        .replace(/\[\[(\d+)\]\]\((?:[^()]|\([^()]*\))*\)/g, '[$1]')
        .replace(/\[S(\d+)\]/g, '[$1]')
        .replace(/\[S?\d+(?:\s*[,;]\s*S?\d+)+\]/g, (m) =>
          m
            .match(/\d+/g)
            .map((n) => `[${n}]`)
            .join('')
        )
        .replaceAll(MARK, '⚑')
        .replaceAll('*(contredit par sa source)*', '⚑')
        .replace(/^\s*(?:[-*•]|\d+[.)])\s+/, '')
        .replace(/^#+\s.*$/, '')
        .replace(/\*\*/g, '')
        .trim();
      if (DOUBT.test(plain)) doubt = true;
      if (!plain || plain.endsWith(':') || /^\|[\s:|-]+\|$/.test(plain)) continue;
      // A number after the full stop belongs to the sentence before it.
      for (const raw of plain.replace(/([.!?…])((?:\s*\[\d+\])+)/g, '$2$1').split(/(?<=[.!?…]\s*⚑?)\s+(?=[\p{Lu}«"“\d])/u)) {
        const flagged = doubt || raw.includes('⚑');
        const text = raw.replaceAll('⚑', '').replace(/\s+/g, ' ').trim();
        if ((text.replace(/\[\d+\]/g, '').match(/[\p{L}\d]+/gu) || []).length < 5) continue;
        if (!out.some((s) => s.text === text)) out.push({ text, flagged, part: title.trim() });
      }
    }
  }
  return out;
}

/** The expected facts (`must` in cases.json) found in what the report answers: the code only looks for the words and the figures. */
export function factsFound(report, must, also = []) {
  const said = sentencesOf(report, also)
    .map((s) => s.text)
    .join('\n')
    .replace(/[\u00a0\u202f]/g, ' ');
  return must.filter((m) => new RegExp(m, 'i').test(said)).length;
}

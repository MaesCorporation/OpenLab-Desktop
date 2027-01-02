// Where the tokens a model writes go: `node scripts/bench/wrote.mjs a.log b.log`, logs of duel.mjs --log.
// The tokens of a reply are shared between its words and its calls, by their length.
import fs from 'node:fs';

/** What a call does, seen from what it holds. */
export function kindOf({ name, args }) {
  let a = {};
  try {
    a = JSON.parse(args || '{}');
  } catch {
    return 'appel cassé';
  }
  if (/edit|patch|replace/i.test(name)) return 'modifier un passage';
  if (/write|create/i.test(name)) return 'écrire un fichier entier';
  const c = String(a.command || a.script || '');
  if (!c) return 'lire, chercher';
  if (/COMPLETE_TASK|SUBMIT/i.test(c)) return 'finir';
  if (/<<|>\s*[\w./-]+\.\w+|Set-Content/.test(c) && !/^\s*(node|python3?)\b[^>]*<</.test(c)) return 'écrire un fichier entier';
  if (/\bsed\s+-i|\bperl\s+-\S*i/.test(c)) return 'modifier un passage';
  if (/\b(npm|node|python3?|pytest|jest|go|cargo)\b/.test(c)) return 'lancer, vérifier';
  return 'lire, chercher';
}

for (const f of process.argv.slice(2)) {
  const sum = {};
  const add = (k, tokens) => ((sum[k] ||= { fois: 0, tokens: 0 }).fois++, (sum[k].tokens += tokens));
  let total = 0;
  for (const l of fs.readFileSync(f, 'utf-8').trim().split('\n').map((x) => JSON.parse(x))) {
    const parts = [...(l.said.trim() ? [['paroles' + (l.calls.length ? ' avant une action' : ' seules'), l.said.length]] : []), ...l.calls.filter(Boolean).map((c) => [kindOf(c), c.args.length + c.name.length + 20])];
    const all = parts.reduce((s, [, n]) => s + n, 0) || 1;
    for (const [k, n] of parts) add(k, (l.wrote * n) / all);
    total += l.wrote;
  }
  console.log(`\n${f.split('/').at(-1)} : ${total} tokens écrits`);
  for (const [k, v] of Object.entries(sum).sort((a, b) => b[1].tokens - a[1].tokens)) console.log(`  ${k.padEnd(28)} ${String(Math.round(v.tokens)).padStart(6)}  ${String(Math.round((v.tokens / total) * 100)).padStart(3)} %  ${v.fois} fois`);
}

// Fails CI on any CodeQL finding that is not in .github/codeql/accepted.json.
// Used because results cannot be uploaded to GitHub code scanning on a private
// repository without GitHub Advanced Security: no finding is ever silently dropped.
import fs from 'node:fs';
import path from 'node:path';

const dir = process.argv[2] || 'codeql-results';
const { accepted } = JSON.parse(fs.readFileSync('.github/codeql/accepted.json', 'utf-8'));
const sourceLine = (file, line) => {
  try {
    return fs.readFileSync(file, 'utf-8').split(/\r?\n/)[line - 1] || '';
  } catch {
    return '';
  }
};
// An entry with "at" accepts one finding, on the line that holds these words: another one in the same file still fails.
const used = new Set();
const accepts = (x) =>
  accepted.some((a) => {
    if (a.rule !== x.rule || a.file !== x.file) return false;
    if (!a.at) return true;
    if (used.has(a) || !sourceLine(x.file, x.line).includes(a.at)) return false;
    return used.add(a);
  });

const findings = [];
for (const f of fs.readdirSync(dir).filter((x) => x.endsWith('.sarif'))) {
  const sarif = JSON.parse(fs.readFileSync(path.join(dir, f), 'utf-8'));
  for (const run of sarif.runs || []) {
    for (const r of run.results || []) {
      const loc = r.locations?.[0]?.physicalLocation;
      findings.push({ rule: r.ruleId, file: loc?.artifactLocation?.uri || '?', line: loc?.region?.startLine || 0, text: r.message?.text || '' });
    }
  }
}
for (const x of findings) x.accepted = accepts(x);
const open = findings.filter((x) => !x.accepted);
console.log(`CodeQL: ${findings.length} finding(s), ${findings.length - open.length} accepted, ${open.length} open.`);
for (const x of findings.filter((y) => y.accepted)) console.log(`accepted: ${x.rule} ${x.file}:${x.line}`);
for (const x of open) console.log(`::error file=${x.file},line=${x.line}::${x.rule}: ${x.text}`);
process.exit(open.length ? 1 : 0);

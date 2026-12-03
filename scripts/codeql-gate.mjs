// Fails CI on any CodeQL finding that is not in .github/codeql/accepted.json.
// Used because results cannot be uploaded to GitHub code scanning on a private
// repository without GitHub Advanced Security: no finding is ever silently dropped.
import fs from 'node:fs';
import path from 'node:path';

const dir = process.argv[2] || 'codeql-results';
const { accepted } = JSON.parse(fs.readFileSync('.github/codeql/accepted.json', 'utf-8'));
const isAccepted = (rule, file) => accepted.some((a) => a.rule === rule && a.file === file);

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
const open = findings.filter((x) => !isAccepted(x.rule, x.file));
console.log(`CodeQL: ${findings.length} finding(s), ${findings.length - open.length} accepted, ${open.length} open.`);
for (const x of findings.filter((y) => isAccepted(y.rule, y.file))) console.log(`accepted: ${x.rule} ${x.file}:${x.line}`);
for (const x of open) console.log(`::error file=${x.file},line=${x.line}::${x.rule}: ${x.text}`);
process.exit(open.length ? 1 : 0);

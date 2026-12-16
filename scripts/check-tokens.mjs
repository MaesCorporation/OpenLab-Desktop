// Fails if a hard-coded hex colour appears in src/components or src/App.tsx.
// Colours must come from the CSS tokens of src/index.css (themes, user.css, extensions).
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const files = [path.join(root, 'src', 'App.tsx'), ...fs.readdirSync(path.join(root, 'src', 'components'), { recursive: true }).map((f) => path.join(root, 'src', 'components', f))];
const HEX = /#[0-9a-fA-F]{3}(?:[0-9a-fA-F]{3})?\b/g;
let bad = 0;
for (const f of files) {
  if (!/\.(tsx?|css)$/.test(f)) continue;
  fs.readFileSync(f, 'utf-8')
    .split('\n')
    .forEach((line, i) => {
      for (const m of line.matchAll(HEX)) {
        bad++;
        console.error(`${path.relative(root, f)}:${i + 1}: hard-coded colour ${m[0]} — use a CSS token (var(--…))`);
      }
    });
}
if (bad) process.exit(1);
console.log(`check-tokens: no hard-coded colours in ${files.length} files`);

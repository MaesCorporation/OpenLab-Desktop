import fs from 'node:fs';
import path from 'node:path';

const IGNORED = new Set(['node_modules', '.git', 'dist', 'build', '.next', '__pycache__', 'release']);

export function buildFileTree(rootDir, depth = 0, maxDepth = 4) {
  if (!rootDir || !fs.existsSync(rootDir) || depth > maxDepth) return [];
  const entries = fs.readdirSync(rootDir, { withFileTypes: true });
  const result = [];
  for (const e of entries) {
    if (IGNORED.has(e.name)) continue;
    const fullPath = path.join(rootDir, e.name);
    if (e.isDirectory()) {
      result.push({
        name: e.name,
        path: fullPath,
        type: 'dir',
        children: buildFileTree(fullPath, depth + 1, maxDepth),
      });
    } else {
      result.push({
        name: e.name,
        path: fullPath,
        type: 'file',
      });
    }
  }
  return result.sort((a, b) => (a.type === b.type ? a.name.localeCompare(b.name) : a.type === 'dir' ? -1 : 1));
}

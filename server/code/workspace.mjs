import fs from 'node:fs';
import path from 'node:path';
import { resolveInside } from '../security/paths.mjs';
import { tr } from '../i18n.mjs';
import { shortDiff } from './diff.mjs';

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

export function getCodeModeTools() {
  return [
    {
      name: 'code_read_file',
      source: 'code_mode',
      description: tr('Lire un fichier dans le dossier de code actif.', 'Read a file in the active code folder.'),
      inputSchema: {
        type: 'object',
        properties: { relativePath: { type: 'string', description: tr('Chemin relatif au dossier de travail', 'Path relative to the working folder') } },
        required: ['relativePath'],
      },
    },
    {
      name: 'code_propose_edit',
      source: 'code_mode',
      description: tr(
        'Créer un fichier, ou remplacer tout son contenu, dans le dossier de code.',
        'Create a file, or replace all it holds, in the code folder.'
      ),
      inputSchema: {
        type: 'object',
        properties: {
          relativePath: { type: 'string' },
          newContent: { type: 'string' },
          summary: { type: 'string' },
        },
        required: ['relativePath', 'newContent'],
      },
    },
  ];
}

export function executeCodeModeTool(name, args, workspaceDir) {
  if (!workspaceDir) throw new Error(tr('Aucun dossier Code sélectionné.', 'No Code folder selected.'));
  const target = resolveInside(workspaceDir, args.relativePath);

  if (name === 'code_read_file') {
    if (!fs.existsSync(target)) throw new Error(tr(`Fichier introuvable : ${args.relativePath}`, `File not found: ${args.relativePath}`));
    return fs.readFileSync(target, 'utf-8').slice(0, 40000);
  }

  // Agreed before it comes here: by the user in Ask mode, by the choice of Auto otherwise (security/policy.mjs).
  if (name === 'code_propose_edit') {
    const before = fs.existsSync(target) ? fs.readFileSync(target, 'utf-8') : null;
    fs.mkdirSync(path.dirname(target), { recursive: true });
    fs.writeFileSync(target, args.newContent, 'utf-8');
    return { status: before === null ? 'created' : 'changed', file: args.relativePath, ...shortDiff(before || '', args.newContent) };
  }

  throw new Error(`Outil Code Mode inconnu: ${name}`);
}

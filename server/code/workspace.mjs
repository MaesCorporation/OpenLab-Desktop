import fs from 'node:fs';
import path from 'node:path';
import { resolveInside } from '../security/paths.mjs';
import { tr } from '../i18n.mjs';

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

export function computeLineDiff(oldText, newText) {
  const oldLines = (oldText || '').split('\n');
  const newLines = (newText || '').split('\n');
  const max = Math.max(oldLines.length, newLines.length);
  const diff = [];
  for (let i = 0; i < max; i++) {
    const o = oldLines[i];
    const n = newLines[i];
    if (o === n) {
      diff.push({ type: 'context', line: i + 1, text: o ?? '' });
    } else {
      if (o !== undefined) diff.push({ type: 'remove', line: i + 1, text: o });
      if (n !== undefined) diff.push({ type: 'add', line: i + 1, text: n });
    }
  }
  return diff;
}

export function getCodeModeTools(getWorkspaceDir, pendingDiffs) {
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
        'Proposer la création ou modification d’un fichier avec validation diff par l’utilisateur.',
        'Propose creating or changing a file; the user approves the diff.'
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

export function executeCodeModeTool(name, args, workspaceDir, pendingDiffs, broadcast) {
  if (!workspaceDir) throw new Error(tr('Aucun dossier Code sélectionné.', 'No Code folder selected.'));
  const target = resolveInside(workspaceDir, args.relativePath);

  if (name === 'code_read_file') {
    if (!fs.existsSync(target)) throw new Error(`Fichier introuvable: ${args.relativePath}`);
    return fs.readFileSync(target, 'utf-8').slice(0, 40000);
  }

  if (name === 'code_propose_edit') {
    const oldContent = fs.existsSync(target) ? fs.readFileSync(target, 'utf-8') : '';
    const diffId = `diff_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
    const proposal = {
      id: diffId,
      relativePath: args.relativePath,
      fullPath: target,
      oldContent,
      newContent: args.newContent,
      summary: args.summary || `Modification de ${args.relativePath}`,
      diff: computeLineDiff(oldContent, args.newContent),
      status: 'pending',
    };
    pendingDiffs.set(diffId, proposal);
    broadcast({ type: 'code_diff_proposed', proposal });
    return {
      status: 'pending_approval',
      diffId,
      message: tr(
        `Diff proposé pour ${args.relativePath}. En attente de validation utilisateur.`,
        `Diff proposed for ${args.relativePath}. Waiting for the user to approve it.`
      ),
    };
  }

  throw new Error(`Outil Code Mode inconnu: ${name}`);
}

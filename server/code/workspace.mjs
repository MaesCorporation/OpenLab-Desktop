import fs from 'node:fs';
import path from 'node:path';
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

/** What the agent of a Code session can use. The user accepts each change (code/sessions.mjs). */
export function getCodeModeTools() {
  const relativePath = { type: 'string', description: tr('Chemin relatif au dossier de travail', 'Path relative to the working folder') };
  return [
    {
      name: 'code_list_files',
      source: 'code_mode',
      description: tr(
        'Lister les fichiers du dossier de code, ou chercher un mot dans leurs noms et leur texte.',
        'List the files of the code folder, or look for a word in their names and their text.'
      ),
      inputSchema: {
        type: 'object',
        properties: { query: { type: 'string', description: tr('Mot ou passage à chercher, facultatif', 'Word or passage to look for, optional') } },
      },
    },
    {
      name: 'code_read_file',
      source: 'code_mode',
      description: tr('Lire un fichier dans le dossier de code actif.', 'Read a file in the active code folder.'),
      inputSchema: {
        type: 'object',
        properties: {
          relativePath,
          from: { type: 'integer', description: tr('Première ligne à lire, pour un long fichier', 'First line to read, for a long file') },
        },
        required: ['relativePath'],
      },
    },
    {
      name: 'code_propose_edit',
      source: 'code_mode',
      description: tr(
        'Proposer la création ou la modification d’un fichier : l’utilisateur voit la différence et l’accepte ou la refuse. Donne newContent (tout le fichier), ou find et replace (un passage unique).',
        'Propose creating or changing a file: the user sees the difference and accepts or refuses it. Give newContent (the whole file), or find and replace (one passage, found once).'
      ),
      inputSchema: {
        type: 'object',
        properties: {
          relativePath,
          newContent: { type: 'string' },
          find: { type: 'string' },
          replace: { type: 'string' },
          summary: { type: 'string', description: tr('Ce que cela change, en une phrase', 'What it changes, in one sentence') },
        },
        required: ['relativePath'],
      },
    },
  ];
}

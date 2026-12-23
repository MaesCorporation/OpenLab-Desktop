// The temporary folders of the tests are all inside one, deleted at the end.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

export default function setup() {
  // On a Mac the name of the temporary folder is already long, and a socket has no room for more.
  if (process.platform === 'darwin') return undefined;
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'olt-'));
  for (const k of ['TEMP', 'TMP', 'TMPDIR']) process.env[k] = root;
  // A program still closing keeps its folder: left for the system rather than failing a green run.
  return () => fs.promises.rm(root, { recursive: true, force: true, maxRetries: 5, retryDelay: 300 }).catch(() => {});
}

// What Git says of a folder: its branch, what is not committed, the last commit. Read only. The settings of the
// repository that would start a program are left aside.
import { execFile } from 'node:child_process';

const git = (folder, ...args) =>
  new Promise((resolve) =>
    execFile(
      'git',
      ['--no-optional-locks', '-c', 'core.fsmonitor=false', '-c', 'core.hooksPath=', ...args],
      { cwd: folder, timeout: 4000, windowsHide: true, maxBuffer: 4e6 },
      (err, out) => resolve(err ? null : String(out))
    )
  );

/** @returns {Promise<{changed: number, commit: {hash: string, subject: string, at: string}|null}>} */
export async function gitState(folder) {
  const [status, log] = await Promise.all([
    git(folder, 'status', '--porcelain', '--untracked-files=normal'),
    git(folder, 'log', '-1', '--format=%h%x1f%s%x1f%cI'),
  ]);
  const [hash, subject, at] = (log || '').trim().split('\x1f');
  return { changed: status ? status.split('\n').filter(Boolean).length : 0, commit: hash ? { hash, subject: subject || '', at: at || '' } : null };
}

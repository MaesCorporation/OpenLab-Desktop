// Error messages shown to a paired device must not reveal the computer's file
// layout (user name, data folder, project paths): risk N13 of SECURITY_MODEL.md.
import os from 'node:os';

const WIN_PATH = /[A-Za-z]:[\\/][^\s"'<>|*?]*/g;
const UNC_PATH = /\\\\[^\s"'<>|*?]+/g;
const POSIX_PATH = /(^|[\s"'(=:])(\/(?:Users|home|root|private|var|tmp|opt|etc|mnt|Volumes|Applications|Library)\/[^\s"'<>]*)/g;

/** Replaces absolute paths and the user name with neutral placeholders. */
export function scrubPaths(message, extraRoots = []) {
  let out = String(message ?? '');
  for (const root of extraRoots.filter(Boolean)) out = out.split(root).join('…');
  out = out
    .replace(UNC_PATH, '…')
    .replace(WIN_PATH, '…')
    .replace(POSIX_PATH, (_m, pre) => `${pre}…`);
  let user = '';
  try {
    user = os.userInfo().username;
  } catch {
    // no user info available
  }
  if (user && user.length >= 3) out = out.split(user).join('…');
  return out;
}

// What the Code screen knows of its folder and of the session that is open.
import { useCallback, useEffect, useState } from 'react';
import type { CodeChange, CodeInfo, CodeSession } from '../../types';
import { api } from '../../services/api';

export interface OpenFile {
  /** From the folder of the session, or whole when it comes from the explorer. */
  path: string;
  change?: CodeChange;
}
const NOTHING: CodeInfo = { folder: '', exists: true, branch: '', testCommand: '', changed: 0, commit: null };

export function useCode(on: boolean, id: string | null, folder: string) {
  const [session, setSession] = useState<CodeSession | null>(null);
  const [info, setInfo] = useState<CodeInfo>(NOTHING);
  const [open, setOpen] = useState<OpenFile | null>(null);
  const [stamp, setStamp] = useState(0);
  const reload = useCallback(() => setStamp((n) => n + 1), []);
  useEffect(() => {
    if (!on) return;
    let live = true;
    if (id && !id.startsWith('temporary-'))
      api.codeSession(id).then(
        (s) => live && setSession(s),
        () => live && setSession(null)
      );
    else setSession(null);
    api.codeInfo().then(
      (i) => live && setInfo(i),
      () => live && setInfo(NOTHING)
    );
    return () => {
      live = false;
    };
  }, [on, id, folder, stamp]);
  useEffect(() => setOpen(null), [id, folder]);
  useEffect(() => {
    if (!on) return;
    // The branch may have changed elsewhere: looked at again when the window comes back.
    window.addEventListener('openlab:code-session', reload);
    window.addEventListener('focus', reload);
    return () => {
      window.removeEventListener('openlab:code-session', reload);
      window.removeEventListener('focus', reload);
    };
  }, [on, reload]);
  return { session, info, open, setOpen, reload, id, folder };
}
export type Code = ReturnType<typeof useCode>;

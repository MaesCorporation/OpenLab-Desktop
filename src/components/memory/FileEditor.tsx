// A Markdown file of the memory, read and edited in place. Nothing is saved over a version the user has not seen.
import React, { useEffect, useState } from 'react';
import type { WorkspaceFile } from '../../types';
import { api } from '../../services/api';
import { tx } from '../../i18n';
import { btn } from '../ui';

export const FileEditor: React.FC<{ path: string; rows?: number; help?: string; version?: number; onSaved?: () => void }> = ({ path, rows = 16, help, version = 0, onSaved }) => {
  const [file, setFile] = useState<WorkspaceFile | null>(null);
  const [text, setText] = useState('');
  const [theirs, setTheirs] = useState<{ content: string; hash: string } | null>(null);
  const [state, setState] = useState<{ kind: 'error' | 'saved'; text: string } | null>(null);
  const dirty = file !== null && text !== file.content;

  useEffect(() => {
    let stale = false;
    api
      .openFile(path)
      .then((f) => {
        if (stale) return;
        // Changed outside while nothing is being written here: simply follow it.
        setFile((before) => {
          setText((t) => (before && t !== before.content ? t : f.content));
          return before && before.content !== f.content && text !== before.content ? before : f;
        });
      })
      .catch((e) => !stale && setState({ kind: 'error', text: e.message }));
    return () => {
      stale = true;
    };
    // `text` is only read to know whether something is being written.
  }, [path, version]);

  const save = async (hash: string, content = text) => {
    setState(null);
    try {
      const res = await api.saveFile(path, content, hash);
      if ('conflict' in res) return setTheirs({ content: res.current, hash: res.hash });
      setFile(res);
      setText(res.content);
      setTheirs(null);
      setState({ kind: 'saved', text: tx('Enregistré.', 'Saved.') });
      onSaved?.();
    } catch (e: any) {
      setState({ kind: 'error', text: e.message || String(e) });
    }
  };

  if (!file) return state ? <p className="text-[13px] text-[var(--danger)]">{state.text}</p> : <p className="text-[13px] text-[var(--text-secondary)]">{tx('Ouverture…', 'Opening…')}</p>;
  return (
    <div className="space-y-2" data-testid="file-editor">
      <div className="flex flex-wrap items-center gap-2">
        <code className="text-xs text-[var(--text-secondary)] truncate">{path}</code>
        <span className="ml-auto flex gap-2">
          {dirty && (
            <button onClick={() => setText(file.content)} className={btn.ghost}>
              {tx('Annuler', 'Cancel')}
            </button>
          )}
          <button onClick={() => save(file.hash)} disabled={!dirty || Boolean(theirs)} className={btn.primary}>
            {tx('Enregistrer', 'Save')}
          </button>
        </span>
      </div>
      {help && <p className="text-xs text-[var(--text-secondary)]">{help}</p>}
      {file.problem && <p className="text-[13px] text-[var(--warning)]">{file.problem}</p>}
      {state && (
        <p role={state.kind === 'error' ? 'alert' : 'status'} className={`text-[13px] ${state.kind === 'error' ? 'text-[var(--danger)]' : 'text-[var(--text-secondary)]'}`}>
          {state.text}
        </p>
      )}
      {theirs && (
        <div role="alertdialog" aria-label={tx('Deux versions', 'Two versions')} data-testid="file-conflict" className="p-3 rounded-[var(--radius-panel)] border border-[var(--warning)] space-y-2">
          <p className="text-[13px] text-[var(--text-primary)]">
            {tx('Ce fichier a été modifié ailleurs pendant que vous écriviez. Voici l’autre version. Rien n’est encore enregistré.', 'This file was changed elsewhere while you were writing. Here is the other version. Nothing is saved yet.')}
          </p>
          <pre className="max-h-56 overflow-auto p-2 rounded-[var(--radius-control)] bg-[var(--bg-surface)] text-xs whitespace-pre-wrap text-[var(--text-primary)]">{theirs.content}</pre>
          <div className="flex flex-wrap justify-end gap-2">
            <button
              onClick={() => {
                setFile({ ...file, content: theirs.content, hash: theirs.hash });
                setText(theirs.content);
                setTheirs(null);
              }}
              className={btn.secondary}
            >
              {tx('Prendre l’autre version', 'Take the other version')}
            </button>
            <button onClick={() => save(theirs.hash)} className={btn.primary}>
              {tx('Garder la mienne', 'Keep mine')}
            </button>
          </div>
        </div>
      )}
      <textarea
        value={text}
        rows={rows}
        spellCheck
        onChange={(e) => {
          setText(e.target.value);
          setState(null);
        }}
        onKeyDown={(e) => {
          if ((e.ctrlKey || e.metaKey) && e.key === 's') {
            e.preventDefault();
            if (dirty && !theirs) save(file.hash);
          }
        }}
        aria-label={path}
        className="w-full p-3 rounded-[var(--radius-panel)] bg-[var(--bg-main)] border border-[var(--border-subtle)] text-[13px] leading-relaxed font-mono-code text-[var(--text-primary)]"
      />
    </div>
  );
};

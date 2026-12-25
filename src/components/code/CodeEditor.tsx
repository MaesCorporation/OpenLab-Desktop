// Beside the conversation, only when a file is opened: to read it, to change it, or to see what was changed in it.
import React, { useEffect, useState } from 'react';
import { Save, X } from 'lucide-react';
import { api } from '../../services/api';
import { tx } from '../../i18n';
import { baseName } from '../../lib/code';
import { DiffLines } from '../DiffLines';
import { Sure } from '../dialog';
import { btn } from '../ui';
import type { Code } from './useCode';

export const CodeEditor: React.FC<{ code: Code }> = ({ code }) => {
  const { open, folder } = code;
  const [view, setView] = useState<'diff' | 'file'>('file');
  const [file, setFile] = useState<{ path: string; content: string; whole: boolean } | null>(null);
  const [text, setText] = useState('');
  const [error, setError] = useState('');
  const [saved, setSaved] = useState(false);
  const root = code.session?.folder || folder;
  const whole = open && (/^([a-z]:)?[\\/]/i.test(open.path) ? open.path : `${root.replace(/[\\/]+$/, '')}/${open.path}`);
  const changed = code.session?.changes.find((c) => c.id === open?.change?.id) || open?.change;
  useEffect(() => {
    if (!whole) return;
    let live = true;
    setView(open?.change ? 'diff' : 'file');
    setError('');
    setSaved(false);
    setFile(null);
    api.readCodeFile(whole).then(
      (f) => live && (setFile(f), setText(f.content)),
      (e) => live && setError(e.message)
    );
    return () => {
      live = false;
    };
  }, [whole, open?.change, changed?.status]);
  if (!open || !whole) return null;
  const dirty = Boolean(file && text !== file.content);
  const save = async () => {
    if (!file || !dirty) return;
    setError('');
    try {
      await api.saveCodeFile({ path: file.path, content: text, was: file.content, sessionId: code.id || '' });
      setFile({ ...file, content: text });
      setSaved(true);
      code.reload();
    } catch (e: any) {
      setError(e.message || String(e));
    }
  };
  const close = () => code.setOpen(null);
  const name = open.path.startsWith(root) ? open.path.slice(root.length).replace(/^[\\/]+/, '') : open.path;
  return (
    <aside
      className="w-[44%] min-w-80 max-w-3xl shrink-0 h-full flex flex-col border-l border-[var(--border-subtle)] bg-[var(--bg-main)]"
      aria-label={tx('Fichier ouvert', 'Open file')}
      data-testid="code-editor"
    >
      <div className="flex flex-wrap items-center gap-2 px-3 py-2 border-b border-[var(--border-subtle)]">
        <span className="flex-1 min-w-24 truncate font-mono-code text-xs text-[var(--text-primary)]" title={name}>
          {baseName(name)}
        </span>
        {changed && (
          <span className="segments" role="group" aria-label={tx('Afficher', 'Show')}>
            {(
              [
                ['diff', tx('Différences', 'Differences')],
                ['file', tx('Fichier', 'File')],
              ] as const
            ).map(([id, label]) => (
              <button key={id} type="button" data-on={view === id} aria-pressed={view === id} onClick={() => setView(id)}>
                {label}
              </button>
            ))}
          </span>
        )}
        {view === 'file' && file && (
          <button type="button" disabled={!dirty} onClick={() => void save()} className={btn.primary} data-testid="code-save">
            <Save className="w-3.5 h-3.5" aria-hidden="true" /> {saved && !dirty ? tx('Enregistré', 'Saved') : tx('Enregistrer', 'Save')}
          </button>
        )}
        {dirty ? (
          <Sure
            label={tx('Fermer', 'Close')}
            iconOnly
            icon={<X className="w-4 h-4" aria-hidden="true" />}
            confirm={tx('Fermer sans enregistrer', 'Close without saving')}
            consequence={tx('Ce que vous avez écrit n’est pas enregistré.', 'What you wrote is not saved.')}
            onConfirm={close}
          />
        ) : (
          <button type="button" onClick={close} aria-label={tx('Fermer', 'Close')} className={btn.icon}>
            <X className="w-4 h-4" aria-hidden="true" />
          </button>
        )}
      </div>
      {error && (
        <p role="alert" className="px-3 py-2 text-xs text-[var(--danger)]">
          {error}
        </p>
      )}
      {view === 'diff' && changed ? (
        <div className="flex-1 min-h-0 overflow-auto p-3 space-y-2 [&_pre]:max-h-none">
          {changed.summary && <p className="text-xs text-[var(--text-secondary)]">{changed.summary}</p>}
          <DiffLines lines={changed.lines} />
        </div>
      ) : (
        file && (
          <>
            {!file.whole && (
              <p className="px-3 pt-2 text-xs text-[var(--text-secondary)]">
                {tx(
                  'Fichier très long : seul le début est montré, il ne peut pas être modifié ici.',
                  'Very long file: only the start is shown, it cannot be changed here.'
                )}
              </p>
            )}
            <textarea
              value={text}
              readOnly={!file.whole}
              onChange={(e) => setText(e.target.value)}
              onKeyDown={(e) => {
                if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 's') {
                  e.preventDefault();
                  void save();
                }
              }}
              spellCheck={false}
              wrap="off"
              aria-label={tx(`Contenu de ${name}`, `Content of ${name}`)}
              className="flex-1 min-h-0 resize-none p-3 bg-[var(--bg-main)] text-xs leading-relaxed font-mono-code text-[var(--text-primary)] outline-none"
              data-testid="code-text"
            />
          </>
        )
      )}
    </aside>
  );
};

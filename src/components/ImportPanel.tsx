import React, { useRef, useState } from 'react';
import { Loader2, Upload } from 'lucide-react';
import { api } from '../services/api';
import { batches, readExport } from '../lib/importChats';
import { tx } from '../i18n';

/** Brings in the conversations of another chat app from its data export. */
export const ImportPanel: React.FC = () => {
  const input = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');

  const importFiles = async (files: File[]) => {
    setBusy(true);
    setError('');
    setMessage('');
    let imported = 0;
    let skipped = 0;
    try {
      for (const file of files) {
        const found = await readExport(file).catch(() => []);
        if (!found.length)
          throw new Error(
            tx(
              `Aucune conversation trouvée dans ${file.name}. Choisissez le .zip reçu, ou le fichier conversations.json qu’il contient.`,
              `No conversation found in ${file.name}. Choose the .zip you received, or the conversations.json file inside it.`
            )
          );
        for (const part of batches(found)) {
          const r = await api.importConversations(part);
          imported += r.imported;
          skipped += r.skipped;
        }
      }
    } catch (e: any) {
      setError(e.message || String(e));
    } finally {
      if (imported || skipped)
        setMessage(
          tx(`${imported} conversation(s) importée(s)`, `${imported} conversation(s) imported`) + (skipped ? tx(`, ${skipped} déjà présente(s).`, `, ${skipped} already there.`) : '.')
        );
      setBusy(false);
    }
  };

  return (
    <div className="p-4 rounded-2xl bg-[var(--bg-surface)] border border-[var(--border-subtle)] space-y-3">
      <div className="flex items-start justify-between gap-3">
        <div>
          <h3 className="text-sm font-medium text-[var(--text-primary)]">{tx('Importer vos conversations', 'Import your conversations')}</h3>
          <p className="text-xs text-[var(--text-secondary)] mt-1">
            {tx(
              'Depuis ChatGPT ou Claude : demandez l’export de vos données dans ses réglages, puis choisissez le .zip reçu. Les images et les fichiers joints ne sont pas repris.',
              'From ChatGPT or Claude: ask for a data export in its settings, then choose the .zip you receive. Images and attached files are not included.'
            )}
          </p>
        </div>
        <button
          onClick={() => input.current?.click()}
          disabled={busy}
          className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-[var(--border-subtle)] text-xs text-[var(--text-primary)] hover:bg-[var(--bg-surface-hover)] shrink-0"
        >
          {busy ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Upload className="w-3.5 h-3.5" aria-hidden="true" />}
          {tx('Choisir un fichier', 'Choose a file')}
        </button>
        <input
          ref={input}
          type="file"
          multiple
          accept=".zip,.json"
          className="hidden"
          data-testid="import-file"
          onChange={(e) => {
            const files = Array.from(e.target.files || []);
            e.target.value = '';
            if (files.length) importFiles(files);
          }}
        />
      </div>
      {message && <p role="status" className="text-xs text-[var(--success)]">{message}</p>}
      {error && <p role="alert" className="text-xs text-[var(--danger)]">{error}</p>}
    </div>
  );
};

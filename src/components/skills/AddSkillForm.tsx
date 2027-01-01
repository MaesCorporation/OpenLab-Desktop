// Where to read a skill from: its name, a repository, an address, a folder or an archive. It is shown before anything.
import React, { useRef, useState } from 'react';
import { FileArchive, FolderOpen, Loader2 } from 'lucide-react';
import type { SkillSource } from '../../types';
import { tx } from '../../i18n';
import { btn, field, panel } from '../ui';

const base64 = (file: File) =>
  new Promise<string>((resolve, reject) => {
    const r = new FileReader();
    r.onload = () => resolve(String(r.result).split(',')[1] || '');
    r.onerror = () => reject(r.error);
    r.readAsDataURL(file);
  });

/** @param busy 'read' while the source is being read */
export const AddSkillForm: React.FC<{ busy: string; onRead: (s: SkillSource) => void }> = ({ busy, onRead: read }) => {
  const [input, setInput] = useState('');
  const zip = useRef<HTMLInputElement>(null);
  const bridge = (window as any).electronAPI;
  return (
    <form
      className={`${panel} p-4 space-y-3`}
      onSubmit={(e) => {
        e.preventDefault();
        if (input.trim()) read({ input: input.trim() });
      }}
    >
      <label htmlFor="skill-source" className="block text-[13px] font-medium text-[var(--text-primary)]">
        {tx('Nom sur ClawHub, dépôt GitHub, ou adresse', 'Name on ClawHub, GitHub repository, or address')}
      </label>
      <div className="flex flex-wrap gap-2">
        <input
          id="skill-source"
          value={input}
          onChange={(e) => setInput(e.target.value)}
          placeholder="@auteur/nom"
          autoComplete="off"
          spellCheck={false}
          className={`${field} flex-1 !w-auto min-w-60`}
        />
        <button type="submit" disabled={!input.trim() || Boolean(busy)} data-testid="skill-read" className={btn.primary}>
          {busy === 'read' && <Loader2 className="w-3.5 h-3.5 animate-spin" aria-hidden="true" />}
          {busy === 'read' ? tx('Lecture…', 'Reading…') : tx('Lire avant d’installer', 'Read before installing')}
        </button>
      </div>
      <p className="text-xs text-[var(--text-secondary)]">
        {tx('Par exemple :', 'For example:')} <code>@auteur/nom</code>, <code>nom@1.2.0</code>, <code>propriétaire/dépôt/dossier@version</code>,{' '}
        {tx('ou une adresse clawhub.ai, github.com ou huggingface.co/spaces.', 'or a clawhub.ai, github.com or huggingface.co/spaces address.')}
      </p>
      <div className="flex flex-wrap gap-2">
        {bridge?.selectFolder && (
          <button
            type="button"
            disabled={Boolean(busy)}
            onClick={async () => {
              const path = await bridge.selectFolder();
              if (path) read({ type: 'folder', path });
            }}
            className={btn.secondary}
          >
            <FolderOpen className="w-3.5 h-3.5" aria-hidden="true" /> {tx('Depuis un dossier', 'From a folder')}
          </button>
        )}
        <button type="button" disabled={Boolean(busy)} onClick={() => zip.current?.click()} className={btn.secondary}>
          <FileArchive className="w-3.5 h-3.5" aria-hidden="true" /> {tx('Depuis une archive .zip', 'From a .zip archive')}
        </button>
        <input
          ref={zip}
          type="file"
          accept=".zip,application/zip"
          className="hidden"
          data-testid="skill-zip"
          onChange={async (e) => {
            const file = e.target.files?.[0];
            e.target.value = '';
            if (file) read({ type: 'zip', name: file.name, dataBase64: await base64(file) });
          }}
        />
      </div>
    </form>
  );
};

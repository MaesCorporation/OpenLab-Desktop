import React, { useEffect, useState } from 'react';
import { FolderOpen, FileCode, ChevronRight, ChevronDown, Check, X, GitCompare } from 'lucide-react';
import { api } from '../services/api';
import type { CodeDiffProposal } from '../types';

import { tx } from '../i18n';
interface CodeModeViewProps {
  activeFolder: string;
  onChangeFolder: (folder: string) => void;
  pendingDiffs: CodeDiffProposal[];
  onResolveDiff: (id: string, approved: boolean) => void;
}

const TreeItem: React.FC<{ node: any; onSelectFile: (p: string) => void }> = ({ node, onSelectFile }) => {
  const [open, setOpen] = useState(false);
  if (node.type === 'dir') {
    return (
      <div>
        <button
          onClick={() => setOpen(!open)}
          className="w-full flex items-center gap-1.5 px-2 py-1 rounded hover:bg-[var(--bg-surface)] text-xs text-[var(--text-secondary)] text-left"
        >
          {open ? <ChevronDown className="w-3.5 h-3.5 text-[var(--text-muted)]" /> : <ChevronRight className="w-3.5 h-3.5 text-[var(--text-muted)]" />}
          <span className="truncate">{node.name}</span>
        </button>
        {open && node.children && (
          <div className="pl-3 border-l border-[var(--bg-surface-hover)] ml-2.5">
            {node.children.map((c: any) => (
              <TreeItem key={c.path} node={c} onSelectFile={onSelectFile} />
            ))}
          </div>
        )}
      </div>
    );
  }
  return (
    <button
      onClick={() => onSelectFile(node.path)}
      className="w-full flex items-center gap-1.5 px-2 py-1 rounded hover:bg-[var(--bg-surface)] text-xs text-[var(--text-secondary)] hover:text-[var(--text-primary)] text-left"
    >
      <FileCode className="w-3.5 h-3.5 text-[var(--accent)] shrink-0" />
      <span className="truncate">{node.name}</span>
    </button>
  );
};

export const CodeModeView: React.FC<CodeModeViewProps> = ({
  activeFolder,
  onChangeFolder,
  pendingDiffs,
  onResolveDiff,
}) => {
  const [tree, setTree] = useState<any[]>([]);
  const [selectedFile, setSelectedFile] = useState<{ path: string; content: string } | null>(null);
  const [folderInput, setFolderInput] = useState(activeFolder);

  const loadTree = async (dir: string) => {
    if (!dir) return;
    try {
      const res = await api.getCodeTree(dir);
      setTree(res.tree || []);
    } catch {
      setTree([]);
    }
  };

  const [info, setInfo] = useState<{ branch: string; testCommand: string }>({ branch: '', testCommand: '' });
  useEffect(() => {
    setFolderInput(activeFolder);
    loadTree(activeFolder);
    api
      .codeInfo()
      .then(setInfo)
      .catch(() => setInfo({ branch: '', testCommand: '' }));
  }, [activeFolder]);

  const handleSelectFolder = async () => {
    const electronAPI = (window as any).electronAPI;
    if (electronAPI?.selectFolder) {
      const folder = await electronAPI.selectFolder();
      if (folder) onChangeFolder(folder);
    } else if (folderInput.trim()) {
      onChangeFolder(folderInput.trim());
    }
  };

  const handleOpenFile = async (p: string) => {
    try {
      const res = await api.readCodeFile(p);
      setSelectedFile(res);
    } catch {
      // ignore
    }
  };

  return (
    <div className="w-[340px] shrink-0 h-full border-r border-[var(--bg-surface)] bg-[var(--bg-sidebar)] flex flex-col">
      <div className="p-3 border-b border-[var(--bg-surface)] space-y-2">
        <div className="flex items-center justify-between">
          <span className="text-xs font-semibold uppercase tracking-wider text-[var(--text-secondary)]">
            Workspace Code
          </span>
          <button
            onClick={handleSelectFolder}
            className="flex items-center gap-1 px-2 py-1 rounded-md bg-[var(--bg-surface)] hover:bg-[var(--bg-surface-hover)] text-[11px] text-[var(--text-primary)]"
          >
            <FolderOpen className="w-3 h-3 text-[var(--accent)]" />
            <span>{tx('Ouvrir un dossier', 'Open a folder')}</span>
          </button>
        </div>
        {activeFolder && (
          <div className="flex flex-wrap items-center gap-2 mt-2 text-[11px] text-[var(--text-secondary)]" data-testid="code-folder-info">
            {info.branch && (
              <span title={tx('Branche Git du dossier', 'Git branch of the folder')}>
                {tx('Branche', 'Branch')} <span className="font-mono-code text-[var(--text-primary)]">{info.branch}</span>
              </span>
            )}
            <button
              type="button"
              disabled={!info.testCommand}
              title={info.testCommand ? info.testCommand : tx('Aucune commande de tests trouvée dans ce dossier', 'No test command found in this folder')}
              onClick={() => window.dispatchEvent(new CustomEvent('openlab:run-command', { detail: info.testCommand }))}
              className="px-2 py-1 rounded-md bg-[var(--bg-surface)] hover:bg-[var(--bg-surface-hover)] text-[var(--text-primary)] disabled:opacity-50"
              data-testid="code-run-tests"
            >
              {tx('Lancer les tests', 'Run the tests')}
            </button>
          </div>
        )}
        <div className="flex gap-1">
          <input
            value={folderInput}
            onChange={(e) => setFolderInput(e.target.value)}
            onKeyDown={(e) => e.key === 'Enter' && onChangeFolder(folderInput)}
            placeholder={tx('Chemin du dossier local…', 'Local folder path…')}
            className="flex-1 px-2 py-1 rounded-md bg-[var(--bg-elevated)] border border-[var(--bg-surface-hover)] text-[11px] text-[var(--text-primary)] focus:outline-none focus:border-[var(--accent)]"
          />
        </div>
      </div>

      {/* Pending Diffs */}
      {pendingDiffs.filter((d) => d.status === 'pending').length > 0 && (
        <div className="p-2.5 border-b border-[var(--bg-surface)] bg-[var(--bg-sidebar)] space-y-2 max-h-64 overflow-y-auto">
          <div className="flex items-center gap-1.5 text-xs font-medium text-[var(--accent)]">
            <GitCompare className="w-3.5 h-3.5" />
            <span>{tx('Modifications proposées', 'Proposed changes')}</span>
          </div>
          {pendingDiffs
            .filter((d) => d.status === 'pending')
            .map((d) => (
              <div key={d.id} className="p-2 rounded-lg bg-[var(--bg-sidebar)] border border-[var(--border-subtle)] space-y-1.5">
                <div className="text-[11px] font-mono-code text-[var(--text-primary)] truncate">{d.relativePath}</div>
                <div className="text-[11px] text-[var(--text-secondary)]">{d.summary}</div>
                <div className="flex gap-1.5 pt-1">
                  <button
                    onClick={() => onResolveDiff(d.id, true)}
                    className="flex-1 flex items-center justify-center gap-1 py-1 rounded bg-emerald-600/20 hover:bg-emerald-600/30 text-[var(--success)] text-[11px]"
                  >
                    <Check className="w-3 h-3" /> Appliquer
                  </button>
                  <button
                    onClick={() => onResolveDiff(d.id, false)}
                    className="flex-1 flex items-center justify-center gap-1 py-1 rounded bg-red-600/20 hover:bg-red-600/30 text-[var(--danger)] text-[11px]"
                  >
                    <X className="w-3 h-3" /> Rejeter
                  </button>
                </div>
              </div>
            ))}
        </div>
      )}

      {/* File Tree */}
      <div className="flex-1 overflow-y-auto p-2 space-y-0.5">
        {tree.length === 0 ? (
          <div className="text-xs text-[var(--text-muted)] p-3 text-center">
            {tx('Sélectionnez un dossier local pour explorer et éditer les fichiers avec OpenLab.', 'Pick a local folder to browse and edit its files with OpenLab.')}
          </div>
        ) : (
          tree.map((node) => <TreeItem key={node.path} node={node} onSelectFile={handleOpenFile} />)
        )}
      </div>

      {/* Quick File Preview */}
      {selectedFile && (
        <div className="h-48 border-t border-[var(--bg-surface)] flex flex-col bg-[var(--bg-sidebar)]">
          <div className="px-2.5 py-1 border-b border-[var(--bg-surface)] flex items-center justify-between text-[11px] text-[var(--text-secondary)]">
            <span className="truncate font-mono-code">{selectedFile.path.split(/[\\/]/).pop()}</span>
            <button onClick={() => setSelectedFile(null)} className="hover:text-[var(--text-primary)]">
              <X className="w-3 h-3" />
            </button>
          </div>
          <pre className="flex-1 overflow-auto p-2 text-[11px] font-mono-code text-[var(--text-secondary)] m-0">
            {selectedFile.content}
          </pre>
        </div>
      )}
    </div>
  );
};

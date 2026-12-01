import React, { useEffect, useState } from 'react';
import { FolderOpen, FileCode, ChevronRight, ChevronDown, Check, X, GitCompare } from 'lucide-react';
import { api } from '../services/api';
import type { CodeDiffProposal } from '../types';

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
          className="w-full flex items-center gap-1.5 px-2 py-1 rounded hover:bg-[#242424] text-xs text-[#d4d4d8] text-left"
        >
          {open ? <ChevronDown className="w-3.5 h-3.5 text-[#71717a]" /> : <ChevronRight className="w-3.5 h-3.5 text-[#71717a]" />}
          <span className="truncate">{node.name}</span>
        </button>
        {open && node.children && (
          <div className="pl-3 border-l border-[#2a2a2a] ml-2.5">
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
      className="w-full flex items-center gap-1.5 px-2 py-1 rounded hover:bg-[#242424] text-xs text-[#a1a1aa] hover:text-white text-left"
    >
      <FileCode className="w-3.5 h-3.5 text-[#D97757] shrink-0" />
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

  useEffect(() => {
    setFolderInput(activeFolder);
    loadTree(activeFolder);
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
    <div className="w-[340px] shrink-0 h-full border-r border-[#262626] bg-[#141414] flex flex-col">
      <div className="p-3 border-b border-[#242424] space-y-2">
        <div className="flex items-center justify-between">
          <span className="text-xs font-semibold uppercase tracking-wider text-[#a1a1aa]">
            Workspace Code
          </span>
          <button
            onClick={handleSelectFolder}
            className="flex items-center gap-1 px-2 py-1 rounded-md bg-[#262626] hover:bg-[#303030] text-[11px] text-[#ececec]"
          >
            <FolderOpen className="w-3 h-3 text-[#D97757]" />
            <span>Ouvrir</span>
          </button>
        </div>
        <div className="flex gap-1">
          <input
            value={folderInput}
            onChange={(e) => setFolderInput(e.target.value)}
            onKeyDown={(e) => e.key === 'Enter' && onChangeFolder(folderInput)}
            placeholder="Chemin du dossier local..."
            className="flex-1 px-2 py-1 rounded-md bg-[#1d1d1d] border border-[#303030] text-[11px] text-[#ececec] focus:outline-none focus:border-[#D97757]"
          />
        </div>
      </div>

      {/* Pending Diffs */}
      {pendingDiffs.filter((d) => d.status === 'pending').length > 0 && (
        <div className="p-2.5 border-b border-[#242424] bg-[#1a1614] space-y-2 max-h-64 overflow-y-auto">
          <div className="flex items-center gap-1.5 text-xs font-medium text-[#D97757]">
            <GitCompare className="w-3.5 h-3.5" />
            <span>Modifications proposées</span>
          </div>
          {pendingDiffs
            .filter((d) => d.status === 'pending')
            .map((d) => (
              <div key={d.id} className="p-2 rounded-lg bg-[#141414] border border-[#333333] space-y-1.5">
                <div className="text-[11px] font-mono-code text-[#ececec] truncate">{d.relativePath}</div>
                <div className="text-[11px] text-[#a1a1aa]">{d.summary}</div>
                <div className="flex gap-1.5 pt-1">
                  <button
                    onClick={() => onResolveDiff(d.id, true)}
                    className="flex-1 flex items-center justify-center gap-1 py-1 rounded bg-emerald-600/20 hover:bg-emerald-600/30 text-emerald-400 text-[11px]"
                  >
                    <Check className="w-3 h-3" /> Appliquer
                  </button>
                  <button
                    onClick={() => onResolveDiff(d.id, false)}
                    className="flex-1 flex items-center justify-center gap-1 py-1 rounded bg-red-600/20 hover:bg-red-600/30 text-red-400 text-[11px]"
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
          <div className="text-xs text-[#71717a] p-3 text-center">
            Sélectionnez un dossier local pour explorer et éditer les fichiers avec OpenLab.
          </div>
        ) : (
          tree.map((node) => <TreeItem key={node.path} node={node} onSelectFile={handleOpenFile} />)
        )}
      </div>

      {/* Quick File Preview */}
      {selectedFile && (
        <div className="h-48 border-t border-[#262626] flex flex-col bg-[#111111]">
          <div className="px-2.5 py-1 border-b border-[#242424] flex items-center justify-between text-[11px] text-[#a1a1aa]">
            <span className="truncate font-mono-code">{selectedFile.path.split(/[\\/]/).pop()}</span>
            <button onClick={() => setSelectedFile(null)} className="hover:text-white">
              <X className="w-3 h-3" />
            </button>
          </div>
          <pre className="flex-1 overflow-auto p-2 text-[10px] font-mono-code text-[#d4d4d8] m-0">
            {selectedFile.content}
          </pre>
        </div>
      )}
    </div>
  );
};

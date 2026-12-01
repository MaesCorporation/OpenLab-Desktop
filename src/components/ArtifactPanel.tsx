import React, { useMemo, useState } from 'react';
import { X, Eye, Code2, Copy, Check, Download, Layers } from 'lucide-react';
import type { Artifact } from '../types';

interface ArtifactPanelProps {
  artifact: Artifact;
  onClose: () => void;
}

function buildSandboxHtml(type: Artifact['type'], content: string): string {
  if (type === 'svg') {
    return `<!DOCTYPE html><html><body style="margin:0;display:flex;align-items:center;justify-content:center;min-height:100vh;background:#141414;color:#ececec;">${content}</body></html>`;
  }
  if (type === 'mermaid') {
    return `<!DOCTYPE html>
<html>
<head>
  <script type="module">
    import mermaid from 'https://cdn.jsdelivr.net/npm/mermaid@11/dist/mermaid.esm.min.mjs';
    mermaid.initialize({ startOnLoad: true, theme: 'dark' });
  </script>
</head>
<body style="margin:0;padding:24px;background:#141414;color:#ececec;display:flex;justify-content:center;">
  <div class="mermaid">${content.replace(/</g, '&lt;')}</div>
</body>
</html>`;
  }
  if (type === 'react') {
    const cleaned = content
      .replace(/^import\s+.*from\s+['"][^'"]+['"];?\s*$/gm, '')
      .replace(/export\s+default\s+/g, 'const __DefaultExport__ = ');
    return `<!DOCTYPE html>
<html>
<head>
  <meta charset="utf-8" />
  <script src="https://cdn.tailwindcss.com"></script>
  <script crossorigin src="https://unpkg.com/react@18/umd/react.production.min.js"></script>
  <script crossorigin src="https://unpkg.com/react-dom@18/umd/react-dom.production.min.js"></script>
  <script src="https://unpkg.com/@babel/standalone/babel.min.js"></script>
  <script src="https://unpkg.com/lucide@latest"></script>
</head>
<body class="bg-[#141414] text-[#ececec] min-h-screen p-4">
  <div id="root"></div>
  <script type="text/babel">
    const { useState, useEffect, useMemo, useRef } = React;
    ${cleaned}
    const Target = typeof __DefaultExport__ !== 'undefined' ? __DefaultExport__ : (typeof App !== 'undefined' ? App : () => React.createElement('div', null, 'Composant React rendu'));
    ReactDOM.createRoot(document.getElementById('root')).render(React.createElement(Target));
  </script>
</body>
</html>`;
  }
  // Default: HTML
  if (content.toLowerCase().includes('<html')) return content;
  return `<!DOCTYPE html><html><head><meta charset="utf-8"/><script src="https://cdn.tailwindcss.com"></script></head><body class="bg-[#141414] text-[#ececec] p-4">${content}</body></html>`;
}

export const ArtifactPanel: React.FC<ArtifactPanelProps> = ({ artifact, onClose }) => {
  const [tab, setTab] = useState<'preview' | 'code'>('preview');
  const [versionIdx, setVersionIdx] = useState(Math.max(0, (artifact.versions?.length || 1) - 1));
  const [copied, setCopied] = useState(false);

  const activeVersion = artifact.versions?.[versionIdx] || artifact.versions?.[0];
  const code = activeVersion?.content || '';

  const srcDoc = useMemo(() => buildSandboxHtml(artifact.type, code), [artifact.type, code]);

  const handleCopy = () => {
    navigator.clipboard.writeText(code);
    setCopied(true);
    setTimeout(() => setCopied(false), 1500);
  };

  const handleDownload = () => {
    const ext = artifact.type === 'react' ? 'tsx' : artifact.type === 'mermaid' ? 'mmd' : artifact.type;
    const blob = new Blob([code], { type: 'text/plain;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${artifact.title.replace(/[^a-z0-9_-]/gi, '_')}.${ext}`;
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <aside className="w-[48%] min-w-[380px] max-w-[760px] h-full border-l border-[#2d2d2d] bg-[#141414] flex flex-col">
      {/* Header */}
      <div className="h-12 px-4 border-b border-[#262626] flex items-center justify-between gap-2">
        <div className="flex items-center gap-2 min-w-0">
          <Layers className="w-4 h-4 text-[#D97757] shrink-0" />
          <span className="text-sm font-medium text-[#ececec] truncate">{artifact.title}</span>
        </div>

        <div className="flex items-center gap-1.5">
          {/* Version Selector */}
          {artifact.versions && artifact.versions.length > 0 && (
            <select
              value={versionIdx}
              onChange={(e) => setVersionIdx(Number(e.target.value))}
              className="bg-[#222222] border border-[#333333] rounded-lg px-2 py-1 text-xs text-[#d4d4d8] focus:outline-none"
            >
              {artifact.versions.map((v, i) => (
                <option key={v.id} value={i}>
                  v{v.version}
                </option>
              ))}
            </select>
          )}

          {/* Preview / Code Switcher */}
          <div className="flex bg-[#1f1f1f] border border-[#333333] rounded-lg p-0.5">
            <button
              onClick={() => setTab('preview')}
              className={`flex items-center gap-1 px-2.5 py-1 rounded-md text-xs ${
                tab === 'preview' ? 'bg-[#2a2a2a] text-white' : 'text-[#a1a1aa] hover:text-white'
              }`}
            >
              <Eye className="w-3.5 h-3.5" />
              <span>Aperçu</span>
            </button>
            <button
              onClick={() => setTab('code')}
              className={`flex items-center gap-1 px-2.5 py-1 rounded-md text-xs ${
                tab === 'code' ? 'bg-[#2a2a2a] text-white' : 'text-[#a1a1aa] hover:text-white'
              }`}
            >
              <Code2 className="w-3.5 h-3.5" />
              <span>Code</span>
            </button>
          </div>

          <button
            onClick={handleCopy}
            title="Copier le code"
            className="p-1.5 rounded-lg text-[#a1a1aa] hover:text-white hover:bg-[#262626]"
          >
            {copied ? <Check className="w-4 h-4 text-emerald-400" /> : <Copy className="w-4 h-4" />}
          </button>

          <button
            onClick={handleDownload}
            title="Télécharger"
            className="p-1.5 rounded-lg text-[#a1a1aa] hover:text-white hover:bg-[#262626]"
          >
            <Download className="w-4 h-4" />
          </button>

          <button
            onClick={onClose}
            title="Fermer"
            className="p-1.5 rounded-lg text-[#a1a1aa] hover:text-white hover:bg-[#262626]"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      </div>

      {/* Body */}
      <div className="flex-1 min-h-0 bg-[#191919]">
        {tab === 'preview' ? (
          <iframe
            title={artifact.title}
            srcDoc={srcDoc}
            sandbox="allow-scripts"
            className="w-full h-full border-0 bg-[#141414]"
          />
        ) : (
          <pre className="w-full h-full overflow-auto p-4 text-xs font-mono-code text-[#ececec] leading-relaxed m-0">
            <code>{code}</code>
          </pre>
        )}
      </div>
    </aside>
  );
};

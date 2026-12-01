import React from 'react';
import { Layers, Code2, Eye } from 'lucide-react';
import type { Artifact } from '../types';

interface ArtifactsViewProps {
  artifacts: Artifact[];
  onOpenArtifact: (art: Artifact) => void;
}

export const ArtifactsView: React.FC<ArtifactsViewProps> = ({ artifacts, onOpenArtifact }) => {
  return (
    <div className="flex-1 overflow-y-auto p-6 sm:p-10">
      <div className="max-w-5xl mx-auto space-y-6">
        <div>
          <h1 className="font-editorial text-3xl text-[#ececec]">Artéfacts générés</h1>
          <p className="text-sm text-[#a1a1aa] mt-1">
            Tous vos composants React, pages HTML, SVG et diagrammes Mermaid indexés localement.
          </p>
        </div>

        {artifacts.length === 0 ? (
          <div className="p-12 rounded-2xl bg-[#262626] border border-[#333333] text-center">
            <Layers className="w-10 h-10 text-[#D97757] mx-auto mb-3 opacity-80" />
            <p className="text-sm text-[#ececec]">Aucun artéfact généré pour le moment.</p>
            <p className="text-xs text-[#71717a] mt-1">
              Demandez à l’assistant de créer un composant React, un diagramme Mermaid ou une page HTML.
            </p>
          </div>
        ) : (
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
            {artifacts.map((art) => (
              <div
                key={art.id}
                onClick={() => onOpenArtifact(art)}
                className="p-4 rounded-2xl bg-[#262626] hover:bg-[#2d2d2d] border border-[#333333] cursor-pointer transition-all flex flex-col justify-between gap-3"
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="w-9 h-9 rounded-xl bg-[#D97757]/15 text-[#D97757] flex items-center justify-center shrink-0">
                    <Code2 className="w-4 h-4" />
                  </div>
                  <span className="text-[10px] px-2 py-0.5 rounded-full bg-[#191919] text-[#a1a1aa] border border-[#333333]">
                    {art.type.toUpperCase()} · v{art.current_version}
                  </span>
                </div>
                <div>
                  <h3 className="text-sm font-medium text-[#ececec] truncate">{art.title}</h3>
                  <p className="text-[11px] text-[#71717a] mt-1">
                    Mis à jour le {new Date(art.updated_at).toLocaleDateString('fr-FR')}
                  </p>
                </div>
                <div className="flex items-center gap-1 text-xs text-[#D97757]">
                  <Eye className="w-3.5 h-3.5" /> Ouvrir l’aperçu
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
};

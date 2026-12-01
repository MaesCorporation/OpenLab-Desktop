import React from 'react';
import { Palette, Sparkles, ArrowRight } from 'lucide-react';

interface DesignViewProps {
  onUsePrompt: (prompt: string) => void;
}

const TEMPLATES = [
  {
    title: 'Dashboard Analytics SaaS',
    desc: 'Interface sombre moderne avec graphiques KPI, filtres et tableau interactif React + Tailwind.',
    prompt: 'Génère un artéfact React + Tailwind (bloc ```tsx title="Dashboard Analytics") complet avec des graphiques KPI, filtres par période et tableau de métriques.',
  },
  {
    title: 'Diagramme Architecture Microservices',
    desc: 'Schéma Mermaid complet d’une architecture distribuée avec API Gateway, Bus d’événements et SQLite/Redis.',
    prompt: 'Génère un diagramme Mermaid (bloc ```mermaid title="Architecture Système") détaillant une architecture complète API Gateway + Workers + Cache.',
  },
  {
    title: 'Landing Page Éditoriale Minimaliste',
    desc: 'Page HTML/Tailwind au style typographique chaleureux inspiré d’Anthropic.',
    prompt: 'Génère une landing page HTML + Tailwind complète (bloc ```html title="Landing Éditoriale") au design sombre élégant avec accent terracotta #D97757.',
  },
];

export const DesignView: React.FC<DesignViewProps> = ({ onUsePrompt }) => {
  return (
    <div className="flex-1 overflow-y-auto p-6 sm:p-10">
      <div className="max-w-5xl mx-auto space-y-6">
        <div>
          <h1 className="font-editorial text-3xl text-[#ececec]">Studio Design & UI</h1>
          <p className="text-sm text-[#a1a1aa] mt-1">
            Lancez rapidement des prototypes interactifs rendus en direct dans le panneau d’Artéfacts.
          </p>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
          {TEMPLATES.map((t) => (
            <div
              key={t.title}
              className="p-5 rounded-2xl bg-[#262626] border border-[#333333] flex flex-col justify-between gap-4"
            >
              <div>
                <div className="w-9 h-9 rounded-xl bg-[#D97757]/15 text-[#D97757] flex items-center justify-center mb-3">
                  <Palette className="w-4 h-4" />
                </div>
                <h3 className="text-sm font-semibold text-[#ececec]">{t.title}</h3>
                <p className="text-xs text-[#a1a1aa] mt-1.5 leading-relaxed">{t.desc}</p>
              </div>
              <button
                onClick={() => onUsePrompt(t.prompt)}
                className="flex items-center justify-between px-3 py-2 rounded-xl bg-[#191919] hover:bg-[#303030] text-xs font-medium text-[#ececec]"
              >
                <span className="flex items-center gap-1.5">
                  <Sparkles className="w-3.5 h-3.5 text-[#D97757]" /> Générer
                </span>
                <ArrowRight className="w-3.5 h-3.5" />
              </button>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
};

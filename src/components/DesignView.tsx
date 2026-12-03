import React, { useState } from 'react';
import { Palette, Sparkles, ArrowRight, PenTool } from 'lucide-react';
import type { Artifact } from '../types';
import { ArtifactFrame } from './ArtifactFrame';
import { DesignWorkspace } from './DesignWorkspace';

import { tx } from '../i18n';
interface DesignViewProps {
  artifacts: Artifact[];
  onUsePrompt: (prompt: string) => void;
  onSendToModel: (conversationId: string, prompt: string) => void;
}

const TEMPLATES = [
  {
    get title() {
      return tx('Dashboard Analytics SaaS', 'SaaS analytics dashboard');
    },
    get desc() {
      return tx('Interface sombre moderne avec graphiques KPI, filtres et tableau interactif React + Tailwind.', 'Modern dark interface with KPI charts, filters and an interactive table in React + Tailwind.');
    },
    get prompt() {
      return tx('Génère un artéfact React + Tailwind (bloc ```tsx title="Dashboard Analytics") complet avec des graphiques KPI, filtres par période et tableau de métriques.', 'Generate a complete React + Tailwind artifact (```tsx title="Analytics Dashboard" block) with KPI charts, period filters and a metrics table.');
    },
  },
  {
    get title() {
      return tx('Diagramme Architecture Microservices', 'Microservices architecture diagram');
    },
    get desc() {
      return tx('Schéma Mermaid complet d’une architecture distribuée avec API Gateway, Bus d’événements et SQLite/Redis.', 'Complete Mermaid diagram of a distributed architecture with an API gateway, event bus and SQLite/Redis.');
    },
    get prompt() {
      return tx('Génère un diagramme Mermaid (bloc ```mermaid title="Architecture Système") détaillant une architecture complète API Gateway + Workers + Cache.', 'Generate a Mermaid diagram (```mermaid title="System Architecture" block) detailing a complete API Gateway + Workers + Cache architecture.');
    },
  },
  {
    get title() {
      return tx('Landing Page Éditoriale Minimaliste', 'Minimal editorial landing page');
    },
    get desc() {
      return tx('Page HTML/Tailwind sobre, typographie soignée, une seule couleur d’accent.', 'Clean HTML/Tailwind page, careful typography, a single accent color.');
    },
    get prompt() {
      return tx('Génère une landing page HTML + Tailwind complète (bloc ```html title="Landing Éditoriale") au design sombre élégant avec une seule couleur d’accent.', 'Generate a complete HTML + Tailwind landing page (```html title="Editorial Landing" block) with an elegant dark design and a single accent color.');
    },
  },
];

export const DesignView: React.FC<DesignViewProps> = ({ artifacts, onUsePrompt, onSendToModel }) => {
  const [openId, setOpenId] = useState<string | null>(null);
  const designs = artifacts.filter((a) => a.type === 'html' || a.type === 'react');
  const open = designs.find((a) => a.id === openId);
  if (open) return <DesignWorkspace artifact={open} onBack={() => setOpenId(null)} onSendToModel={onSendToModel} />;
  return (
    <div className="flex-1 overflow-y-auto p-6 sm:p-10">
      <div className="max-w-5xl mx-auto space-y-6">
        <div>
          <h1 className="font-editorial text-3xl text-[var(--text-primary)]">{tx('Studio Design & UI', 'Design & UI studio')}</h1>
          <p className="text-sm text-[var(--text-secondary)] mt-1">
            {tx('Lancez rapidement des prototypes interactifs rendus en direct dans le panneau d’Artéfacts.', 'Quickly start interactive prototypes rendered live in the artifacts panel.')}
          </p>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
          {TEMPLATES.map((t) => (
            <div
              key={t.title}
              className="p-5 rounded-2xl bg-[var(--bg-surface)] border border-[var(--border-subtle)] flex flex-col justify-between gap-4"
            >
              <div>
                <div className="w-9 h-9 rounded-xl bg-[var(--accent)]/15 text-[var(--accent)] flex items-center justify-center mb-3">
                  <Palette className="w-4 h-4" />
                </div>
                <h3 className="text-sm font-semibold text-[var(--text-primary)]">{t.title}</h3>
                <p className="text-xs text-[var(--text-secondary)] mt-1.5 leading-relaxed">{t.desc}</p>
              </div>
              <button
                onClick={() => onUsePrompt(t.prompt)}
                className="flex items-center justify-between px-3 py-2 rounded-xl bg-[var(--bg-main)] hover:bg-[var(--bg-surface-hover)] text-xs font-medium text-[var(--text-primary)]"
              >
                <span className="flex items-center gap-1.5">
                  <Sparkles className="w-3.5 h-3.5 text-[var(--accent)]" /> {tx('Générer', 'Generate')}
                </span>
                <ArrowRight className="w-3.5 h-3.5" />
              </button>
            </div>
          ))}
        </div>

        <section aria-labelledby="designs-title" className="pt-2">
          <h2 id="designs-title" className="text-sm font-semibold text-[var(--text-primary)] mb-3">
            {tx('Vos designs', 'Your designs')}
          </h2>
          {designs.length === 0 ? (
            <p className="text-xs text-[var(--text-muted)]">
              {tx(
                'Les artéfacts HTML et React générés apparaîtront ici pour être revus en cadre Bureau, Tablette ou Mobile.',
                'Generated HTML and React artifacts will show up here, to review in a desktop, tablet or mobile frame.'
              )}
            </p>
          ) : (
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
              {designs.map((a) => (
                <button
                  key={a.id}
                  onClick={() => setOpenId(a.id)}
                  data-testid="design-card"
                  className="text-left rounded-2xl overflow-hidden border border-[var(--border-subtle)] bg-[var(--bg-surface)] hover:border-[var(--border-strong)] focus-visible:outline-2 focus-visible:outline-[var(--accent)]"
                >
                  <div className="h-36 overflow-hidden bg-white border-b border-[var(--border-subtle)] relative" aria-hidden="true">
                    <div style={{ width: 1280, height: 800, transform: 'scale(0.28)', transformOrigin: 'top left' }}>
                      <ArtifactFrame kind={a.type} code={a.versions?.[a.versions.length - 1]?.content || ''} title={a.title} inert className="w-full h-full" style={{ width: 1280, height: 800 }} />
                    </div>
                  </div>
                  <div className="p-3 flex items-center gap-2">
                    <PenTool className="w-4 h-4 text-[var(--text-muted)]" aria-hidden="true" />
                    <span className="text-sm text-[var(--text-primary)] truncate flex-1">{a.title}</span>
                    <span className="text-[10px] text-[var(--text-muted)]">v{a.current_version}</span>
                  </div>
                </button>
              ))}
            </div>
          )}
        </section>
      </div>
    </div>
  );
};

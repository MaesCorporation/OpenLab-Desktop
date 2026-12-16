import React, { useState } from 'react';
import { Palette } from 'lucide-react';
import type { Artifact } from '../types';
import { ArtifactThumb } from './ArtifactsView';
import { DesignWorkspace } from './DesignWorkspace';

import { tx } from '../i18n';
import { btn, EmptyState, Screen } from './ui';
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
  const [count, setCount] = useState(24);
  const designs = artifacts.filter((a) => a.type === 'html' || a.type === 'react');
  const open = designs.find((a) => a.id === openId);
  if (open) return <DesignWorkspace artifact={open} onBack={() => setOpenId(null)} onSendToModel={onSendToModel} />;
  return (
    <Screen
      title="Design"
      context={tx('Partez d’un modèle, puis revoyez le résultat en cadre Bureau, Tablette ou Mobile.', 'Start from a template, then review the result in a desktop, tablet or mobile frame.')}
      width="max-w-5xl"
      testId="design"
    >
      <section aria-labelledby="designs-title" className="space-y-3">
        <h2 id="designs-title" className="text-sm font-semibold text-[var(--text-primary)]">
          {tx('Vos designs', 'Your designs')}
        </h2>
        {designs.length === 0 ? (
          <EmptyState icon={<Palette className="w-7 h-7" />} title={tx('Aucun design pour le moment', 'No design yet')}>
            {tx('Choisissez un modèle ci-dessous, ou demandez une page dans une conversation.', 'Choose a template below, or ask for a page in a chat.')}
          </EmptyState>
        ) : (
          <ul className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-x-4 gap-y-6">
            {designs.slice(0, count).map((a) => (
              <li key={a.id} className="min-w-0">
                <button onClick={() => setOpenId(a.id)} data-testid="design-card" className="block w-full text-left rounded-[var(--radius-panel)] group">
                  <ArtifactThumb artifact={a} className="h-36 rounded-[var(--radius-panel)] border border-[var(--border-subtle)] group-hover:border-[var(--border-strong)]" />
                  <span className="block mt-2 text-sm font-medium text-[var(--text-primary)] truncate">{a.title}</span>
                  <span className="block text-xs text-[var(--text-secondary)]">
                    {a.current_version > 1 ? tx(`${a.current_version} versions`, `${a.current_version} versions`) : tx('1 version', '1 version')}
                  </span>
                </button>
              </li>
            ))}
          </ul>
        )}
        {designs.length > count && (
          <button onClick={() => setCount(count + 24)} className={btn.secondary}>
            {tx(`Afficher la suite (${designs.length - count})`, `Show more (${designs.length - count})`)}
          </button>
        )}
      </section>

      <section aria-labelledby="templates-title" className="space-y-1">
        <h2 id="templates-title" className="text-sm font-semibold text-[var(--text-primary)]">
          {tx('Partir d’un modèle', 'Start from a template')}
        </h2>
        <ul>
          {TEMPLATES.map((t) => (
            <li key={t.title} className="flex flex-wrap items-center gap-x-4 gap-y-2 py-3 border-b border-[var(--border-subtle)] last:border-0">
              <div className="flex-1 basis-64 min-w-0">
                <h3 className="text-sm font-medium text-[var(--text-primary)]">{t.title}</h3>
                <p className="text-[13px] text-[var(--text-secondary)]">{t.desc}</p>
              </div>
              <button onClick={() => onUsePrompt(t.prompt)} aria-label={`${tx('Créer', 'Create')} : ${t.title}`} className={btn.secondary}>
                {tx('Créer', 'Create')}
              </button>
            </li>
          ))}
        </ul>
      </section>
    </Screen>
  );
};

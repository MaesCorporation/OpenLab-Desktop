// Richer artifacts used only for screenshots / demos (tests/e2e/screenshots.mjs).
export const DASHBOARD = `import { useState } from 'react';
import { TrendingUp, Users, ShoppingCart, Euro } from 'lucide-react';

const data = [12, 19, 14, 23, 28, 25, 34, 31, 40, 38, 45, 52];
const months = ['J','F','M','A','M','J','J','A','S','O','N','D'];

function Stat({ icon: Icon, label, value, delta }) {
  return (
    <div className="rounded-2xl bg-white p-4 shadow-sm ring-1 ring-slate-200">
      <div className="flex items-center justify-between text-slate-500 text-sm">
        {label}
        <Icon size={18} />
      </div>
      <div className="mt-2 text-2xl font-semibold text-slate-900">{value}</div>
      <div className="mt-1 text-xs text-emerald-600">{delta}</div>
    </div>
  );
}

export default function Dashboard() {
  const [period, setPeriod] = useState('Année');
  const max = Math.max(...data);
  return (
    <div className="min-h-screen bg-slate-50 p-6 font-sans">
      <div className="flex items-center justify-between">
        <h1 className="text-xl font-semibold text-slate-900">Ventes 2026</h1>
        <div className="flex gap-1 rounded-xl bg-slate-200 p-1 text-sm">
          {['Mois', 'Trimestre', 'Année'].map((p) => (
            <button key={p} onClick={() => setPeriod(p)} className={'rounded-lg px-3 py-1 ' + (period === p ? 'bg-white shadow text-slate-900' : 'text-slate-600')}>{p}</button>
          ))}
        </div>
      </div>
      <div className="mt-5 grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Stat icon={Euro} label="Chiffre d'affaires" value="482 k€" delta="+18 % vs 2025" />
        <Stat icon={ShoppingCart} label="Commandes" value="9 214" delta="+11 %" />
        <Stat icon={Users} label="Clients actifs" value="3 870" delta="+7 %" />
        <Stat icon={TrendingUp} label="Panier moyen" value="52,3 €" delta="+4 %" />
      </div>
      <div className="mt-5 rounded-2xl bg-white p-5 shadow-sm ring-1 ring-slate-200">
        <div className="text-sm text-slate-500">Chiffre d'affaires mensuel (k€)</div>
        <div className="mt-4 flex h-48 items-end gap-2">
          {data.map((v, i) => (
            <div key={i} className="flex h-full flex-1 flex-col items-center justify-end gap-1">
              <div className="w-full rounded-t-lg bg-gradient-to-t from-indigo-500 to-sky-400" style={{ height: (v / max) * 100 + '%' }} />
              <span className="text-[10px] text-slate-400">{months[i]}</span>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}`;

export const FLOW = `graph LR
  U[Utilisateur] --> C{OpenLab}
  C -->|local| O[Ollama / LM Studio]
  C -->|API| R[OpenRouter]
  C --> A[Artéfacts hors ligne]
  C --> M[Serveurs MCP]
  A --> P[Aperçu isolé]`;

export const LOGO_SVG = `<svg xmlns="http://www.w3.org/2000/svg" width="320" height="200" viewBox="0 0 320 200">
  <defs><linearGradient id="g" x1="0" x2="1"><stop offset="0" stop-color="#6366f1"/><stop offset="1" stop-color="#06b6d4"/></linearGradient></defs>
  <rect width="320" height="200" rx="28" fill="url(#g)"/>
  <circle cx="90" cy="100" r="44" fill="#fff" opacity=".9"/>
  <rect x="150" y="70" width="130" height="16" rx="8" fill="#fff" opacity=".9"/>
  <rect x="150" y="98" width="100" height="12" rx="6" fill="#fff" opacity=".6"/>
  <rect x="150" y="120" width="70" height="12" rx="6" fill="#fff" opacity=".4"/>
</svg>`;

// English versions, for the README screenshots taken with the app in English.
export const DASHBOARD_EN = DASHBOARD.replace("useState('Année')", "useState('Year')")
  .replace('>Ventes 2026<', '>Sales 2026<')
  .replace("['Mois', 'Trimestre', 'Année']", "['Month', 'Quarter', 'Year']")
  .replace(`label="Chiffre d'affaires" value="482 k€" delta="+18 % vs 2025"`, 'label="Revenue" value="€482k" delta="+18% vs 2025"')
  .replace('label="Commandes" value="9 214" delta="+11 %"', 'label="Orders" value="9,214" delta="+11%"')
  .replace('label="Clients actifs" value="3 870" delta="+7 %"', 'label="Active customers" value="3,870" delta="+7%"')
  .replace('label="Panier moyen" value="52,3 €" delta="+4 %"', 'label="Average basket" value="€52.30" delta="+4%"')
  .replace(">Chiffre d'affaires mensuel (k€)<", '>Monthly revenue (k€)<');

export const FLOW_EN = `graph LR
  U[User] --> C{OpenLab}
  C -->|local| O[Ollama / LM Studio]
  C -->|API| R[OpenRouter]
  C --> A[Offline artifacts]
  C --> M[MCP servers]
  A --> P[Isolated preview]`;

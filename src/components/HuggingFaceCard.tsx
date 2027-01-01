// Discover and Banyan, the two public servers of Hugging Face: added to OpenLab in one click, and given to an agent in the same one.
import React, { useState } from 'react';
import { Check, Loader2 } from 'lucide-react';
import { api } from '../services/api';
import { tx } from '../i18n';
import { TOOLS_CHANGED } from './agents/shared';
import { btn, panel } from './ui';

/** Their groups of tools: the names that server/mcp/huggingface.mjs gives them. */
const GROUPS = ['mcp__Hugging_Face_Discover__', 'mcp__Hugging_Face_Banyan__'];

interface Props {
  onAdded?: (servers: any[]) => void;
  /** The groups of tools that run now. */
  running: string[];
  /** In the screen of an agent: its tools (null: all of them), and how to give it these. */
  agent?: { tools: string[] | null; give: (groups: string[]) => void };
}

export const HuggingFaceCard: React.FC<Props> = ({ onAdded, running, agent }) => {
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState(false);
  const [error, setError] = useState('');
  const has = done || GROUPS.every((g) => running.includes(g) && (!agent?.tools || agent.tools.includes(g)));
  const add = async () => {
    setBusy(true);
    setError('');
    try {
      const r = await api.addHuggingFace();
      onAdded?.(r.servers);
      agent?.give(r.tools);
      window.dispatchEvent(new Event(TOOLS_CHANGED));
      setDone(true);
      if (r.failed.length)
        setError(
          tx(
            `Ajouté, mais ${r.failed.map((f) => f.name).join(' et ')} ne répond pas encore. OpenLab réessaiera au prochain démarrage.`,
            `Added, but ${r.failed.map((f) => f.name).join(' and ')} does not answer yet. OpenLab will try again at its next start.`
          )
        );
    } catch (e: any) {
      setError(e.message || String(e));
    } finally {
      setBusy(false);
    }
  };
  return (
    <section data-testid="huggingface-card" className={`${panel} p-4 space-y-2`}>
      <div className="flex flex-wrap items-start gap-3">
        <div className="flex-1 min-w-52 space-y-1">
          <h3 className="text-[13px] font-medium text-[var(--text-primary)]">{tx('Hugging Face : Discover et Banyan', 'Hugging Face: Discover and Banyan')}</h3>
          <p className="text-xs text-[var(--text-secondary)]">
            {tx(
              'Discover trouve des skills et des serveurs MCP. Banyan trouve des chiffres publics : Banque mondiale, Eurostat, SEC…',
              'Discover finds skills and MCP servers. Banyan finds public figures: World Bank, Eurostat, SEC…'
            )}
          </p>
          <p className="text-[11px] text-[var(--text-muted)]">
            {tx(
              'Gratuit, sans compte ni clé. Les mots cherchés partent chez Hugging Face ou, s’il est en panne, chez ClawHub et au registre MCP. Rien n’est installé sans vous.',
              'Free, no account or key. The words searched go to Hugging Face or, when it is down, to ClawHub and the MCP registry. Nothing is installed without you.'
            )}
          </p>
        </div>
        {has ? (
          <span role="status" className="inline-flex items-center gap-1.5 min-h-8 text-xs text-[var(--success)]">
            <Check className="w-3.5 h-3.5" aria-hidden="true" />
            {agent ? tx('Cet agent les a', 'This agent has them') : tx('Ajouté', 'Added')}
          </span>
        ) : (
          <button type="button" onClick={() => void add()} disabled={busy} className={btn.secondary} data-testid="huggingface-add">
            {busy && <Loader2 className="w-3.5 h-3.5 animate-spin" aria-hidden="true" />}
            {agent ? tx('Donner à cet agent', 'Give to this agent') : tx('Ajouter', 'Add')}
          </button>
        )}
      </div>
      {has && agent?.tools && !agent.tools.includes('connector_http_fetch') && (
        <p className="text-xs text-[var(--text-secondary)]">
          {tx(
            'Banyan dit où se trouve un chiffre. Pour qu’il l’ouvre et le lise, donnez-lui aussi « Lire une adresse web ».',
            'Banyan says where a figure is. For the agent to open and read it, also give it “Read a web address”.'
          )}
        </p>
      )}
      {error && (
        <p role="alert" className="text-xs text-[var(--warning)]">
          {error}
        </p>
      )}
    </section>
  );
};

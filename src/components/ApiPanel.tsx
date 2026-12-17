// Settings › API and MCP: tokens for other programs, each with a name, what it may do, and an end.
import React, { useEffect, useState } from 'react';
import { Check, Copy, KeyRound, Trash2 } from 'lucide-react';
import { api } from '../services/api';
import { tx, txMap } from '../i18n';
import { Sure } from './dialog';
import { fmtDate } from './proactive/RunCard';
import { btn, field, panel } from './ui';

interface Token {
  id: string;
  name: string;
  scopes: string[];
  hint: string;
  remote: boolean;
  created_at: string;
  expires_at: string | null;
  last_used_at: string | null;
  revoked_at: string | null;
}
interface Call {
  at: string;
  method: string;
  path: string;
  status: number;
  ms: number;
  name: string | null;
}

const SCOPE = txMap({
  'agents:read': ['Voir la liste des agents et des projets', 'See the list of agents and projects'],
  'agents:talk': ['Parler aux agents et lire leurs réponses', 'Talk to the agents and read their answers'],
  'tasks:write': ['Créer des tâches planifiées', 'Create scheduled tasks'],
  'approvals:ask': ['Vous demander un accord', 'Ask for your consent'],
  'activity:read': ['Lire l’activité et les coûts', 'Read the activity and the costs'],
  'memory:read': ['Chercher dans la mémoire (sans ce qui est sensible)', 'Search the memory (without what is sensitive)'],
  'documents:read': ['Chercher dans les documents des projets', 'Search the documents of the projects'],
});
const SCOPES = ['agents:read', 'agents:talk', 'tasks:write', 'approvals:ask', 'activity:read', 'memory:read', 'documents:read'];

const Copyable: React.FC<{ value: string; label: string; testId?: string }> = ({ value, label, testId }) => {
  const [done, setDone] = useState(false);
  return (
    <div className="flex items-start gap-2">
      <code data-testid={testId} className="flex-1 min-w-0 p-2 rounded-[var(--radius-control)] bg-[var(--bg-main)] border border-[var(--border-subtle)] text-xs font-mono-code break-all text-[var(--text-primary)]">
        {value}
      </code>
      <button
        type="button"
        onClick={() => {
          navigator.clipboard.writeText(value);
          setDone(true);
          setTimeout(() => setDone(false), 1500);
        }}
        aria-label={label}
        title={label}
        className={btn.icon}
      >
        {done ? <Check className="w-4 h-4 text-[var(--success)]" aria-hidden="true" /> : <Copy className="w-4 h-4" aria-hidden="true" />}
      </button>
    </div>
  );
};

export const ApiPanel: React.FC = () => {
  const [tokens, setTokens] = useState<Token[]>([]);
  const [journal, setJournal] = useState<Call[]>([]);
  const [url, setUrl] = useState('');
  const [name, setName] = useState('');
  const [scopes, setScopes] = useState<string[]>(['agents:read', 'agents:talk']);
  const [days, setDays] = useState(90);
  const [fresh, setFresh] = useState('');
  const [mcp, setMcp] = useState('');
  const [error, setError] = useState('');
  const load = () =>
    api
      .apiTokens()
      .then((r) => {
        setTokens(r.tokens);
        setJournal(r.journal);
        setUrl(r.url);
      })
      .catch((e) => setError(e.message));
  useEffect(() => {
    load();
    const again = () => load();
    window.addEventListener('openlab:api', again);
    return () => window.removeEventListener('openlab:api', again);
  }, []);
  const live = tokens.filter((t) => !t.revoked_at && !(t.expires_at && t.expires_at < new Date().toISOString()));
  const h3 = 'text-sm font-medium text-[var(--text-primary)]';
  const help = 'text-[13px] text-[var(--text-secondary)]';
  return (
    <div className="space-y-6" data-testid="api-panel">
      <p className={help}>
        {tx(
          'Un jeton permet à un autre programme (un script, Claude Code, un raccourci du téléphone) d’utiliser OpenLab, seulement pour ce que vous cochez. Il ne lit ni vos clés, ni vos fichiers, ni vos réglages. Ce qu’un agent ferait avec un effet vous demande toujours votre accord. Par défaut, il ne marche que sur cet ordinateur.',
          'A token lets another program (a script, Claude Code, a phone shortcut) use OpenLab, only for what you tick. It reads neither your keys, nor your files, nor your settings. What an agent would do with an effect always asks for your consent. By default, it only works on this computer.'
        )}
      </p>

      <section className={`${panel} p-4 space-y-3`}>
        <h3 className={h3}>{tx('Nouveau jeton', 'New token')}</h3>
        <label className="block text-[13px] text-[var(--text-primary)] space-y-1">
          {tx('À quoi sert-il ?', 'What is it for?')}
          <input value={name} maxLength={80} onChange={(e) => setName(e.target.value)} placeholder={tx('Par exemple : Claude Code', 'For example: Claude Code')} className={field} data-testid="token-name" />
        </label>
        <fieldset className="space-y-1">
          <legend className="text-[13px] text-[var(--text-primary)] mb-1">{tx('Ce qu’il peut faire', 'What it may do')}</legend>
          {SCOPES.map((s) => (
            <label key={s} className="flex items-center gap-2 min-h-6 text-[13px] text-[var(--text-primary)] cursor-pointer">
              <input type="checkbox" checked={scopes.includes(s)} onChange={(e) => setScopes(e.target.checked ? [...scopes, s] : scopes.filter((x) => x !== s))} className="accent-[var(--accent)]" />
              {SCOPE[s]}
            </label>
          ))}
        </fieldset>
        <label className="flex items-center gap-2 text-[13px] text-[var(--text-primary)]">
          {tx('Valable', 'Valid for')}
          <select value={days} onChange={(e) => setDays(Number(e.target.value))} className={`${field} !w-auto`}>
            <option value={7}>{tx('7 jours', '7 days')}</option>
            <option value={30}>{tx('30 jours', '30 days')}</option>
            <option value={90}>{tx('90 jours', '90 days')}</option>
            <option value={365}>{tx('un an', 'a year')}</option>
          </select>
        </label>
        {error && (
          <p role="alert" className="text-[13px] text-[var(--danger)]">
            {error}
          </p>
        )}
        <button
          type="button"
          disabled={!name.trim() || !scopes.length}
          data-testid="token-create"
          onClick={async () => {
            setError('');
            try {
              const r = await api.createApiToken({ name, scopes, days });
              setFresh(r.token);
              setName('');
              load();
            } catch (e: any) {
              setError(e.message || String(e));
            }
          }}
          className={btn.primary}
        >
          <KeyRound className="w-4 h-4" aria-hidden="true" /> {tx('Créer le jeton', 'Create the token')}
        </button>
        {fresh && (
          <div role="status" className="space-y-1" data-testid="token-fresh">
            <p className="text-[13px] text-[var(--warning)]">{tx('Copiez-le maintenant : il ne sera plus jamais affiché. Ne le collez que dans le programme à qui il est destiné.', 'Copy it now: it will never be shown again. Paste it only in the program it is meant for.')}</p>
            <Copyable value={fresh} label={tx('Copier le jeton', 'Copy the token')} testId="token-value" />
          </div>
        )}
      </section>

      <section className="space-y-2">
        <h3 className={h3}>{tx('Jetons', 'Tokens')}</h3>
        {tokens.length === 0 ? (
          <p className={help}>{tx('Aucun jeton pour le moment.', 'No token yet.')}</p>
        ) : (
          <ul data-testid="token-list">
            {tokens.map((t) => {
              const gone = t.revoked_at ? tx(`révoqué le ${fmtDate(t.revoked_at)}`, `revoked on ${fmtDate(t.revoked_at)}`) : t.expires_at && t.expires_at < new Date().toISOString() ? tx('expiré', 'expired') : '';
              return (
                <li key={t.id} className="flex flex-wrap items-center gap-x-3 gap-y-1 py-2 border-b border-[var(--border-subtle)] last:border-0">
                  <span className="flex-1 basis-64 min-w-0">
                    <span className={`block text-sm ${gone ? 'text-[var(--text-secondary)]' : 'text-[var(--text-primary)]'}`}>
                      {t.name} <span className="font-mono-code text-xs text-[var(--text-secondary)]">…{t.hint}</span>
                    </span>
                    <span className="block text-xs text-[var(--text-secondary)]">
                      {gone ||
                        [t.scopes.map((s) => SCOPE[s]).join(', '), t.last_used_at ? tx(`utilisé le ${fmtDate(t.last_used_at)}`, `used on ${fmtDate(t.last_used_at)}`) : tx('jamais utilisé', 'never used'), t.expires_at && tx(`jusqu’au ${fmtDate(t.expires_at)}`, `until ${fmtDate(t.expires_at)}`)].filter(Boolean).join(' · ')}
                    </span>
                  </span>
                  {!gone && (
                    <Sure
                      label={tx('Révoquer', 'Revoke')}
                      ariaLabel={`${tx('Révoquer', 'Revoke')} ${t.name}`}
                      iconOnly
                      icon={<Trash2 className="w-4 h-4" aria-hidden="true" />}
                      confirm={tx('Révoquer', 'Revoke')}
                      consequence={tx('Le programme qui l’utilise est refusé dès maintenant.', 'The program that uses it is refused from now on.')}
                      onConfirm={async () => setTokens((await api.revokeApiToken(t.id)).tokens)}
                    />
                  )}
                </li>
              );
            })}
          </ul>
        )}
      </section>

      <section className="space-y-2">
        <h3 className={h3}>{tx('Serveur MCP pour Claude Code et les autres outils', 'MCP server for Claude Code and the other tools')}</h3>
        <p className={help}>{tx('Il donne aux outils qui parlent MCP les capacités du jeton que vous lui confiez. Node.js 18 ou plus est nécessaire.', 'It gives the tools that speak MCP the abilities of the token you give it. Node.js 18 or later is needed.')}</p>
        {mcp ? (
          <div className="space-y-2" data-testid="mcp-setup">
            <p className={help}>{tx('Dans un terminal, remplacez olk_… par votre jeton :', 'In a terminal, replace olk_… with your token:')}</p>
            <Copyable value={`claude mcp add openlab -e OPENLAB_URL=${url} -e OPENLAB_TOKEN=olk_… -- node "${mcp}"`} label={tx('Copier la commande', 'Copy the command')} />
          </div>
        ) : (
          <button
            type="button"
            disabled={!live.length}
            data-testid="mcp-prepare"
            onClick={async () => {
              try {
                const r = await api.prepareMcp();
                setMcp(r.file);
                setUrl(r.url);
              } catch (e: any) {
                setError(e.message || String(e));
              }
            }}
            className={btn.secondary}
          >
            {live.length ? tx('Préparer le serveur MCP', 'Prepare the MCP server') : tx('Créez d’abord un jeton', 'Create a token first')}
          </button>
        )}
      </section>

      {journal.length > 0 && (
        <details>
          <summary className="min-h-6 text-sm font-medium text-[var(--text-primary)] cursor-pointer">{tx(`Derniers appels (${journal.length})`, `Last calls (${journal.length})`)}</summary>
          <ul className="mt-2 text-xs font-mono-code" data-testid="api-journal">
            {journal.map((c, i) => (
              <li key={i} className="flex flex-wrap gap-x-3 py-1 border-b border-[var(--border-subtle)] last:border-0">
                <span className="text-[var(--text-secondary)]">{fmtDate(c.at)}</span>
                <span className="text-[var(--text-primary)]">{c.name}</span>
                <span className="flex-1 min-w-0 break-all text-[var(--text-primary)]">
                  {c.method} {c.path}
                </span>
                <span className={c.status < 400 ? 'text-[var(--success)]' : 'text-[var(--danger)]'}>{c.status}</span>
              </li>
            ))}
          </ul>
        </details>
      )}
    </div>
  );
};

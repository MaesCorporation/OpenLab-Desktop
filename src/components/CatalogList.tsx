import React, { useEffect, useState } from 'react';
import { api } from '../services/api';
import type { CatalogMcp, CatalogSkill, MCPServer } from '../types';
import { tx } from '../i18n';
import { HuggingFaceCard } from './HuggingFaceCard';
import { btn, field } from './ui';

/** Searches a public catalogue as the user types, after a short pause. */
function useCatalog<T>(load: (q: string, from: string) => Promise<{ items: T[] }>) {
  const [q, setQ] = useState('');
  /** '' for the usual catalogue, or 'huggingface'. */
  const [from, setFrom] = useState<'' | 'huggingface'>('');
  const [items, setItems] = useState<T[] | null>(null);
  const [error, setError] = useState('');
  useEffect(() => {
    let live = true;
    const t = setTimeout(() => {
      load(q.trim(), from)
        .then((r) => live && (setItems(r.items), setError('')))
        .catch((e) => live && (setItems([]), setError(e.message || String(e))));
    }, 350);
    return () => {
      live = false;
      clearTimeout(t);
    };
  }, [q, from]);
  const choose = (id: '' | 'huggingface') => {
    setItems(null);
    setFrom(id);
  };
  return { q, setQ, from, setFrom: choose, items, error };
}

const row = 'flex items-start gap-3 py-2.5 border-b border-[var(--border-subtle)]';
/** What Hugging Face says of the use of one: its order is the likeness of the words, never the quality. */
const used = (x: { likes?: number; updated?: string }) =>
  [
    x.likes === undefined ? '' : x.likes ? `${x.likes.toLocaleString()} ${tx('« j’aime »', x.likes > 1 ? 'likes' : 'like')}` : tx('aucun « j’aime »', 'no likes'),
    x.updated ? tx(`modifié le ${new Date(x.updated).toLocaleDateString()}`, `changed on ${new Date(x.updated).toLocaleDateString()}`) : '',
  ]
    .filter(Boolean)
    .map((t) => ` · ${t}`)
    .join('');
const sub = 'text-[11px] text-[var(--text-muted)]';

/** Skills of ClawHub. Choosing one opens the usual preview: nothing is installed before it. */
export const SkillCatalog: React.FC<{ onPick: (ref: string) => void; busy?: boolean }> = ({ onPick, busy }) => {
  const { q, setQ, from, setFrom, items, error } = useCatalog<CatalogSkill>(api.catalogSkills);
  return (
    <section className="space-y-2" data-testid="skill-catalog">
      <h3 className="text-sm font-medium text-[var(--text-primary)]">{tx('Catalogue de skills', 'Catalogue of skills')}</h3>
      <div className="flex flex-wrap items-center gap-2" role="group" aria-label={tx('Catalogue', 'Catalogue')}>
        {([['', 'ClawHub'], ['huggingface', 'Hugging Face']] as const).map(([id, label]) => (
          <button key={id} type="button" aria-pressed={from === id} onClick={() => setFrom(id)} className={`${btn.secondary} ${from === id ? '!border-[var(--accent)]' : ''}`}>
            {label}
          </button>
        ))}
      </div>
      <input
        value={q}
        onChange={(e) => setQ(e.target.value)}
        placeholder={tx('Chercher un skill : agenda, PDF, recettes…', 'Search a skill: calendar, PDF, recipes…')}
        aria-label={tx('Chercher un skill', 'Search a skill')}
        className={field}
      />
      {error && <p className="text-xs text-[var(--danger)]">{error}</p>}
      {items === null && <p className={sub}>{tx('Chargement…', 'Loading…')}</p>}
      {items?.length === 0 && !error && <p className={sub}>{tx('Aucun résultat.', 'No results.')}</p>}
      <ul>
        {items?.map((s) => (
          <li key={s.ref} className={row}>
            <div className="min-w-0 flex-1">
              <div className="text-[13px] text-[var(--text-primary)]">{s.name}</div>
              {s.summary && <p className="text-xs text-[var(--text-secondary)]">{s.summary}</p>}
              <p className={sub}>
                {s.owner ? tx(`Par ${s.owner}`, `By ${s.owner}`) : 'ClawHub'} ·{' '}
                {s.official ? tx('éditeur vérifié par ClawHub', 'publisher verified by ClawHub') : tx('communautaire', 'community')}
                {used(s)}
                {from === '' && ` · ${tx(`${s.downloads.toLocaleString()} téléchargements`, `${s.downloads.toLocaleString()} downloads`)}`}
              </p>
            </div>
            <button type="button" disabled={busy} onClick={() => onPick(s.ref)} className={btn.secondary}>
              {tx('Voir l’aperçu', 'Preview')}
            </button>
          </li>
        ))}
      </ul>
      <p className={sub}>
        {tx(
          'L’aperçu montre tous les fichiers, ce que le skill demande et sa provenance avant toute installation. Un skill du catalogue n’est pas vérifié par OpenLab.',
          'The preview shows every file, what the skill asks for and where it comes from before anything is installed. A catalogue skill is not checked by OpenLab.'
        )}
      </p>
    </section>
  );
};

/** MCP servers of the official registry, added in one click; nothing starts by itself. */
export const McpCatalog: React.FC<{ servers: MCPServer[]; onAdded: (servers: any[]) => void }> = ({ servers, onAdded }) => {
  const { q, setQ, from, setFrom, items, error } = useCatalog<CatalogMcp>(api.catalogMcp);
  const [open, setOpen] = useState('');
  const [values, setValues] = useState<Record<string, string>>({});
  const [note, setNote] = useState('');
  const [fail, setFail] = useState('');
  const add = async (m: CatalogMcp) => {
    setFail('');
    const missing = m.fields.find((f) => f.required && !values[f.name]?.trim());
    if (missing) return setFail(tx(`À remplir : ${missing.name}.`, `Required: ${missing.name}.`));
    const given = Object.fromEntries(m.fields.filter((f) => values[f.name]?.trim()).map((f) => [f.name, values[f.name].trim()]));
    const name = m.name.slice(0, 60);
    const srv =
      m.kind === 'remote'
        ? { name, transport: m.transport, url: m.url, headers: given, enabled: true, auto_start: false }
        : { name, transport: 'stdio', command: 'npx', args: ['-y', m.package!], env: given, enabled: true, auto_start: false };
    try {
      onAdded((await api.saveMCP(srv)).servers);
      setOpen('');
      setValues({});
      setNote(
        tx(
          `${name} est ajouté, arrêté. Démarrez-le dans la liste quand vous voulez. Ses actions demanderont votre accord.`,
          `${name} is added, stopped. Start it in the list when you want. Its actions will ask for your consent.`
        )
      );
    } catch (e: any) {
      setFail(e.message || String(e));
    }
  };
  return (
    <section className="space-y-2" data-testid="mcp-catalog">
      <HuggingFaceCard onAdded={onAdded} running={servers.filter((s) => s.status === 'running').map((s) => `mcp__${s.name.replace(/[^a-zA-Z0-9_]/g, '_')}__`)} />
      <h3 className="pt-2 text-sm font-medium text-[var(--text-primary)]">{tx('Catalogue de serveurs MCP', 'Catalogue of MCP servers')}</h3>
      <div className="flex flex-wrap items-center gap-2" role="group" aria-label={tx('Catalogue', 'Catalogue')}>
        {([['', tx('Registre officiel', 'Official registry')], ['huggingface', 'Hugging Face']] as const).map(([id, label]) => (
          <button key={id} type="button" aria-pressed={from === id} onClick={() => setFrom(id)} className={`${btn.secondary} ${from === id ? '!border-[var(--accent)]' : ''}`}>
            {label}
          </button>
        ))}
      </div>
      <input
        value={q}
        onChange={(e) => setQ(e.target.value)}
        placeholder={tx('Chercher : notes, agenda, GitHub, cartes…', 'Search: notes, calendar, GitHub, maps…')}
        aria-label={tx('Chercher un serveur MCP', 'Search an MCP server')}
        className={field}
      />
      {note && (
        <p role="status" className="text-xs text-[var(--success)]">
          {note}
        </p>
      )}
      {error && <p className="text-xs text-[var(--danger)]">{error}</p>}
      {items === null && <p className={sub}>{tx('Chargement…', 'Loading…')}</p>}
      {items?.length === 0 && !error && <p className={sub}>{tx('Aucun résultat.', 'No results.')}</p>}
      <ul>
        {items?.map((m) => (
          <li key={m.id} className={row}>
            <div className="min-w-0 flex-1 space-y-1">
              <div className="text-[13px] text-[var(--text-primary)]">{m.name}</div>
              {m.description && <p className="text-xs text-[var(--text-secondary)]">{m.description}</p>}
              <p className={sub}>
                {m.id} ·{' '}
                {m.kind === 'remote'
                  ? tx('serveur distant : vos demandes partent vers son adresse', 'remote server: your requests go to its address')
                  : tx('programme lancé sur votre ordinateur (npm)', 'program run on your computer (npm)')}{' '}
                · {tx('non vérifié par OpenLab', 'not checked by OpenLab')}
                {used(m)}
              </p>
              {open === m.id && (
                <div className="space-y-2 pt-1">
                  {m.fields.map((f) => (
                    <label key={f.name} className="block space-y-1 text-xs text-[var(--text-secondary)]">
                      {f.name}
                      {f.required ? ' *' : ''} {f.description && <span className={sub}>— {f.description}</span>}
                      <input
                        type={f.secret ? 'password' : 'text'}
                        autoComplete="off"
                        value={values[f.name] || ''}
                        onChange={(e) => setValues({ ...values, [f.name]: e.target.value })}
                        className={field}
                      />
                    </label>
                  ))}
                  {m.fields.some((f) => f.secret) && (
                    <p className={sub}>
                      {tx(
                        'Les clés vont au coffre chiffré, jamais au modèle ni aux journaux.',
                        'Keys go to the encrypted vault, never to the model or the logs.'
                      )}
                    </p>
                  )}
                  {fail && <p className="text-xs text-[var(--danger)]">{fail}</p>}
                  <button type="button" onClick={() => add(m)} className={btn.primary}>
                    {tx('Ajouter', 'Add')}
                  </button>
                </div>
              )}
            </div>
            {open !== m.id && (
              <button
                type="button"
                onClick={() => {
                  setOpen(m.id);
                  setValues({});
                  setFail('');
                  if (!m.fields.length) add(m);
                }}
                className={btn.secondary}
              >
                {tx('Ajouter', 'Add')}
              </button>
            )}
          </li>
        ))}
      </ul>
    </section>
  );
};

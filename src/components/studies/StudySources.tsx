// Where the studies search besides the web: turn a base on or off, give its key, try it, and add one's own.
import React, { useEffect, useState } from 'react';
import { ChevronDown, Loader2, Plus, Trash2 } from 'lucide-react';
import type { ResearchBase, ResearchBases } from '../../types';
import { api } from '../../services/api';
import { tx } from '../../i18n';
import { Switch } from '../agents/builder/shared';
import { fmtDate } from '../proactive/RunCard';
import { btn, field, panel } from '../ui';

const FAMILIES: [string, () => string][] = [
  ['own', () => tx('Vos sources', 'Your sources')],
  ['science', () => tx('Science et santé', 'Science and health')],
  ['stats', () => tx('Chiffres et données publiques', 'Figures and public data')],
  ['droit', () => tx('Droit', 'Law')],
  ['aides', () => tx('Aides publiques', 'Public funding')],
  ['entreprises', () => tx('Entreprises et marchés', 'Companies and markets')],
  ['code', () => tx('Code et technique', 'Code and technology')],
  ['culture', () => tx('Culture, histoire, livres', 'Culture, history, books')],
  ['actualite', () => tx('Actualité', 'News')],
];
const KINDS: Record<string, { name: () => string; field: () => string; help: () => string; placeholder: string }> = {
  rss: {
    name: () => tx('Un flux RSS', 'An RSS feed'),
    field: () => tx('Adresse du flux', 'Address of the feed'),
    help: () =>
      tx('Votre question ne part pas : OpenLab lit le flux et cherche dedans ici.', 'Your question is not sent: OpenLab reads the feed and looks in it here.'),
    placeholder: 'https://…/rss',
  },
  site: {
    name: () => tx('Un site', 'A site'),
    field: () => tx('Adresse du site', 'Address of the site'),
    help: () => tx('Recherché avec votre moteur web, limité à ce site.', 'Searched with your web engine, limited to this site.'),
    placeholder: 'https://…',
  },
  folder: {
    name: () => tx('Un dossier', 'A folder'),
    field: () => tx('Chemin complet du dossier', 'Full path of the folder'),
    help: () =>
      tx(
        'Choisissez un dossier déjà autorisé dans le connecteur Système de fichiers. Les passages trouvés sont lus par les modèles de l’étude.',
        'Choose a folder already allowed in the File system connector. The passages found are read by the models of the study.'
      ),
    placeholder: '',
  },
  mcp: {
    name: () => tx('Un serveur MCP', 'An MCP server'),
    field: () => tx('Outil de recherche', 'Search tool'),
    help: () => tx('Seuls les outils en lecture seule des serveurs démarrés sont proposés.', 'Only the read-only tools of running servers are listed.'),
    placeholder: '',
  },
};
const label = 'block text-[13px] font-medium text-[var(--text-primary)]';
const faint = 'text-xs text-[var(--text-secondary)]';

const Base: React.FC<{ b: ResearchBase; onChange: (r: Promise<ResearchBases>) => Promise<boolean> }> = ({ b, onChange }) => {
  const [open, setOpen] = useState(false);
  const [key, setKey] = useState('');
  const [values, setValues] = useState<Record<string, string>>(() => Object.fromEntries(b.options.map((o) => [o.id, o.value])));
  const [testing, setTesting] = useState(false);
  const [said, setSaid] = useState<{ ok: boolean; message: string } | null>(null);
  const test = async () => {
    setTesting(true);
    setSaid(null);
    try {
      const r = await api.testResearchBase(b.id);
      setSaid(r);
      await onChange(Promise.resolve(r));
    } catch (e: any) {
      setSaid({ ok: false, message: e.message || String(e) });
    } finally {
      setTesting(false);
    }
  };
  const wrong = said ? !said.ok : Boolean(b.last_error);
  const state = said
    ? said.message
    : b.last_error
      ? `${b.last_error} (${fmtDate(b.last_error_at)})`
      : b.missing
        ? tx('À compléter pour l’utiliser.', 'To be filled in before use.')
        : b.last_ok
          ? tx(`A répondu ${fmtDate(b.last_ok)}.`, `Answered ${fmtDate(b.last_ok)}.`)
          : tx('Pas encore utilisée.', 'Not used yet.');
  return (
    <li className={panel} data-base={b.id}>
      <div className="flex items-center gap-2 pr-3">
        <button
          type="button"
          onClick={() => setOpen(!open)}
          aria-expanded={open}
          data-testid="base-open"
          className="flex-1 min-w-0 min-h-11 flex items-center gap-2 px-3 py-2 text-left"
        >
          <span className="flex-1 min-w-0">
            <span className="block text-[13px] text-[var(--text-primary)]">{b.name}</span>
            <span className={`block text-xs ${b.last_error && b.on ? 'text-[var(--warning)]' : 'text-[var(--text-secondary)]'}`}>
              {b.last_error && b.on
                ? b.last_error
                : b.missing
                  ? `${b.about} · ${b.key && !b.key.optional ? tx('clé à ajouter', 'key to add') : tx('à compléter', 'to fill in')}`
                  : b.where || b.about}
            </span>
          </span>
          <ChevronDown className={`w-4 h-4 shrink-0 text-[var(--text-secondary)] ${open ? 'rotate-180' : ''}`} aria-hidden="true" />
        </button>
        {!b.missing && (
          <Switch on={b.on} label={tx(`Utiliser ${b.name}`, `Use ${b.name}`)} onChange={(enabled) => void onChange(api.saveResearchBase(b.id, { enabled }))} />
        )}
      </div>
      {open && (
        <div className="px-3 pb-3 pt-2 border-t border-[var(--border-subtle)] space-y-3">
          <p className={faint}>
            {b.about}. {b.privacy}
          </p>
          {b.untried && (
            <p className={faint} data-testid="base-untried">
              {tx(
                'Écrite d’après sa documentation, pas encore essayée pour de vrai : testez-la avant de compter dessus.',
                'Written from its documentation, not tried for real yet: test it before relying on it.'
              )}
            </p>
          )}
          {(b.key || b.options.length > 0) && (
            <form
              className="space-y-2"
              onSubmit={async (e) => {
                e.preventDefault();
                if (await onChange(api.saveResearchBase(b.id, { ...(key.trim() ? { key } : {}), ...(b.options.length ? { options: values } : {}) })))
                  setKey('');
              }}
            >
              {b.options.map((o) => (
                <label key={o.id} className="block space-y-1">
                  <span className={label}>{o.label}</span>
                  <input
                    value={values[o.id] || ''}
                    placeholder={o.placeholder}
                    onChange={(e) => setValues({ ...values, [o.id]: e.target.value })}
                    className={field}
                  />
                </label>
              ))}
              {b.key && (
                <label className="block space-y-1">
                  <span className={label}>
                    {b.key.name}
                    {b.key.optional && <span className="font-normal text-[var(--text-secondary)]"> · {tx('facultative', 'optional')}</span>}
                  </span>
                  <input
                    type="password"
                    autoComplete="off"
                    data-testid="base-key"
                    value={key}
                    onChange={(e) => setKey(e.target.value)}
                    placeholder={b.key.has ? tx('Enregistrée. Saisissez-en une autre pour la remplacer.', 'Saved. Type another one to replace it.') : ''}
                    className={`${field} font-mono-code`}
                  />
                </label>
              )}
              <div className="flex flex-wrap items-center gap-2">
                <button type="submit" className={btn.secondary} disabled={!key.trim() && b.options.every((o) => (values[o.id] || '') === o.value)}>
                  {tx('Enregistrer', 'Save')}
                </button>
                {b.key?.has && (
                  <button type="button" className={btn.ghost} onClick={() => void onChange(api.saveResearchBase(b.id, { key: '' }))}>
                    {tx('Effacer la clé', 'Erase the key')}
                  </button>
                )}
                {b.key?.url && (
                  <a href={b.key.url} target="_blank" rel="noreferrer" className={`${faint} underline inline-block min-h-6 leading-6`}>
                    {tx('Où la trouver', 'Where to find it')}
                  </a>
                )}
                {b.key && <span className={faint}>{tx('Elle est chiffrée sur cet ordinateur.', 'It is encrypted on this computer.')}</span>}
              </div>
            </form>
          )}
          <div className="flex flex-wrap items-center gap-3">
            <button type="button" onClick={() => void test()} disabled={testing || b.missing} className={btn.secondary} data-testid="base-test">
              {testing && <Loader2 className="w-3.5 h-3.5 animate-spin" aria-hidden="true" />}
              {testing ? tx('Essai…', 'Trying…') : tx('Tester', 'Test')}
            </button>
            {b.own && (
              <button type="button" onClick={() => void onChange(api.removeResearchBase(b.id))} className={btn.danger}>
                <Trash2 className="w-3.5 h-3.5" aria-hidden="true" /> {tx('Retirer', 'Remove')}
              </button>
            )}
            <p role="status" data-testid="base-state" className={`flex-1 min-w-40 text-xs ${wrong ? 'text-[var(--danger)]' : 'text-[var(--text-secondary)]'}`}>
              {state}
            </p>
          </div>
        </div>
      )}
    </li>
  );
};

const AddBase: React.FC<{ tools: ResearchBases['tools']; onAdd: (r: Promise<ResearchBases>) => Promise<boolean> }> = ({ tools, onAdd }) => {
  const [kind, setKind] = useState('rss');
  const [address, setAddress] = useState('');
  const [name, setName] = useState('');
  const [words, setWords] = useState('');
  const k = KINDS[kind];
  const bridge = (window as any).electronAPI;
  return (
    <form
      className={`${panel} p-3 space-y-3`}
      data-testid="add-base"
      onSubmit={async (e) => {
        e.preventDefault();
        if (await onAdd(api.addResearchBase({ kind, address, name, words }))) [setAddress, setName, setWords].forEach((set) => set(''));
      }}
    >
      <div className="grid gap-3 sm:grid-cols-2">
        <label className="space-y-1">
          <span className={label}>{tx('Ajouter', 'Add')}</span>
          <select value={kind} onChange={(e) => (setKind(e.target.value), setAddress(''))} className={field} data-testid="base-kind">
            {Object.entries(KINDS).map(([id, x]) => (
              <option key={id} value={id}>
                {x.name()}
              </option>
            ))}
          </select>
        </label>
        <div className="space-y-1">
          <label htmlFor="base-address" className={label}>
            {k.field()}
          </label>
          {kind === 'mcp' ? (
            <select id="base-address" value={address} onChange={(e) => setAddress(e.target.value)} className={field}>
              <option value="">{tools.length ? tx('Choisir…', 'Choose…') : tx('Aucun outil disponible', 'No tool available')}</option>
              {tools.map((t) => (
                <option key={t.name} value={t.name}>
                  {t.label}
                </option>
              ))}
            </select>
          ) : (
            <span className="flex gap-2">
              <input
                id="base-address"
                value={address}
                onChange={(e) => setAddress(e.target.value)}
                placeholder={k.placeholder}
                className={field}
                data-testid="base-address"
              />
              {kind === 'folder' && bridge?.selectFolder && (
                <button type="button" className={btn.secondary} onClick={async () => setAddress((await bridge.selectFolder()) || address)}>
                  {tx('Choisir', 'Choose')}
                </button>
              )}
            </span>
          )}
        </div>
        <label className="space-y-1">
          <span className={label}>{tx('Nom (facultatif)', 'Name (optional)')}</span>
          <input value={name} maxLength={80} onChange={(e) => setName(e.target.value)} className={field} />
        </label>
        <label className="space-y-1">
          <span className={label}>{tx('Pour quels sujets ? (facultatif)', 'For which subjects? (optional)')}</span>
          <input
            value={words}
            maxLength={300}
            onChange={(e) => setWords(e.target.value)}
            placeholder={tx('jardin, potager', 'garden, vegetables')}
            className={field}
          />
        </label>
      </div>
      <div className="flex flex-wrap items-center gap-3">
        <button type="submit" disabled={!address.trim()} className={btn.secondary} data-testid="base-add">
          <Plus className="w-4 h-4" aria-hidden="true" /> {tx('Ajouter', 'Add')}
        </button>
        <p className={`${faint} flex-1 min-w-52`}>
          {k.help()} {tx('Sans sujet, elle est proposée pour toutes les études.', 'With no subject, it is suggested for every study.')}
        </p>
      </div>
    </form>
  );
};

export const StudySources: React.FC = () => {
  const [all, setAll] = useState<ResearchBases | null>(null);
  const [error, setError] = useState('');
  const put = async (r: Promise<ResearchBases>) => {
    setError('');
    try {
      const { bases, tools, localOnly } = await r;
      setAll({ bases, tools, localOnly });
      return true;
    } catch (e: any) {
      setError(e.message || String(e));
      return false;
    }
  };
  useEffect(() => void put(api.researchBases()), []);
  const list = (all?.bases || []).filter((b) => b.id !== 'web');
  return (
    <section
      className="space-y-3 pt-4 border-t border-[var(--border-subtle)]"
      data-testid="study-sources"
      aria-label={tx('Sources des études', 'Sources of the studies')}
    >
      <header>
        <h3 className="text-[13px] font-medium text-[var(--text-primary)]">{tx('Sources des études', 'Sources of the studies')}</h3>
        <p className={faint}>
          {tx(
            'En plus du web, une étude peut chercher dans ces bases. OpenLab propose les plus utiles selon la question, et vous montre lesquelles avant de lancer. Une base en panne ne bloque jamais une étude.',
            'Besides the web, a study can search these bases. OpenLab suggests the most useful ones for the question, and shows you which before the launch. A base that is down never blocks a study.'
          )}
        </p>
        {all?.localOnly && (
          <p className="mt-1 text-xs text-[var(--warning)]">
            {tx('Mode local uniquement : aucune de ces bases n’est consultée.', 'Local-only mode: none of these bases is asked.')}
          </p>
        )}
      </header>
      {error && (
        <p role="alert" className="text-xs text-[var(--danger)]">
          {error}
        </p>
      )}
      {FAMILIES.map(([id, name]) => {
        const some = list.filter((b) => (b.own ? 'own' : b.family) === id);
        return (
          some.length > 0 && (
            <details key={id} open={id === 'own'} data-family={id}>
              <summary className="min-h-7 leading-7 cursor-pointer text-[13px] text-[var(--text-primary)]">
                {name()}{' '}
                <span className={faint}>
                  {tx(`${some.filter((b) => b.on).length} sur ${some.length}`, `${some.filter((b) => b.on).length} of ${some.length}`)}
                </span>
              </summary>
              <ul className="pt-1.5 space-y-1.5">
                {some.map((b) => (
                  <Base key={b.id} b={b} onChange={put} />
                ))}
              </ul>
            </details>
          )
        );
      })}
      {all && <AddBase tools={all.tools} onAdd={put} />}
    </section>
  );
};

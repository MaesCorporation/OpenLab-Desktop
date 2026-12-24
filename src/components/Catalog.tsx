// One catalogue for skills and MCP servers: a search, a sort, a few filters, short cards by page. What a source says is
// shown as it is; being popular is never called safe, and nothing is added before its preview.
import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  BadgeCheck,
  Download,
  ExternalLink,
  Languages,
  Laptop,
  Loader2,
  Puzzle,
  Search,
  Server,
  SlidersHorizontal,
  Star,
  TriangleAlert,
  Users,
  Wifi,
} from 'lucide-react';
import type { CatalogMcp, MCPServer, Skill } from '../types';
import { api } from '../services/api';
import { getLang, tx } from '../i18n';
import {
  descriptionOf,
  idOf,
  languageLabel,
  languageSeen,
  languagesOf,
  narrow,
  needsKey,
  noFilters,
  short,
  sorts,
  topicLabel,
  topicsOf,
  type Entry,
  type Filters,
  type Sort,
} from '../lib/catalog';
import { ago } from './agents/shared';
import { useSkillAdd } from './skills/useSkillAdd';
import { btn, field, panel } from './ui';

const PAGE = 12;
const note = 'text-xs text-[var(--text-secondary)]';
const tag =
  'inline-flex items-center gap-1 px-1.5 py-0.5 rounded-[var(--radius-control)] border border-[var(--border-subtle)] text-[11px] text-[var(--text-secondary)]';
export const hostOf = (url = '') => {
  try {
    return new URL(url).host;
  } catch {
    return url;
  }
};

/** Everything to know about a server before it is added: where it runs, what leaves, what it asks for. */
export const ServerPreview: React.FC<{ m: CatalogMcp; onAdded: (servers: MCPServer[], name: string) => void; onClose: () => void }> = ({ m, onAdded, onClose }) => {
  const [values, setValues] = useState<Record<string, string>>({});
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const remote = m.kind === 'remote';
  const add = async () => {
    setError('');
    const missing = m.fields.find((f) => f.required && !values[f.name]?.trim());
    if (missing) return setError(tx(`À remplir : ${missing.name}.`, `Required: ${missing.name}.`));
    const given = Object.fromEntries(m.fields.filter((f) => values[f.name]?.trim()).map((f) => [f.name, values[f.name].trim()]));
    const name = m.name.slice(0, 60);
    setBusy(true);
    try {
      const r = await api.saveMCP(
        remote
          ? { name, transport: m.transport, url: m.url, headers: given, enabled: true, auto_start: false }
          : { name, transport: 'stdio', command: 'npx', args: ['-y', m.package!], env: given, enabled: true, auto_start: false }
      );
      onAdded(r.servers, name);
    } catch (e: any) {
      setError(e.message || String(e));
    } finally {
      setBusy(false);
    }
  };
  const facts: [string, React.ReactNode][] = [
    [
      tx('Provenance', 'Source'),
      <>
        {tx('Registre officiel MCP, publié par', 'Official MCP registry, published by')} {m.owner || m.id}.{' '}
        {tx('Ni le registre ni OpenLab ne l’ont vérifié.', 'Neither the registry nor OpenLab checked it.')}
      </>,
    ],
    [
      tx('Où il tourne', 'Where it runs'),
      remote
        ? tx(`Chez quelqu’un d’autre : ${hostOf(m.url)}`, `At someone else’s: ${hostOf(m.url)}`)
        : tx('Sur cet ordinateur, dans une boîte fermée', 'On this computer, in a closed box'),
    ],
    [
      tx('Ce qui part', 'What leaves'),
      remote
        ? tx(
            `Les demandes que votre modèle lui fait, avec leur contenu, vont à ${hostOf(m.url)}.`,
            `What your model asks of it, with its content, goes to ${hostOf(m.url)}.`
          )
        : tx(
            'Rien, tant que vous ne lui ouvrez pas un site. Son programme est téléchargé depuis npm au premier démarrage.',
            'Nothing, as long as you do not open a site to it. Its program is downloaded from npm at the first start.'
          ),
    ],
    [
      tx('Ce qu’il voit', 'What it sees'),
      remote
        ? tx('Aucun de vos fichiers.', 'None of your files.')
        : tx('Aucun fichier, aucune clé : vous ouvrez les dossiers et les sites un par un.', 'No file, no key: you open folders and sites one by one.'),
    ],
    [
      tx('Il demande', 'It asks for'),
      m.fields.length
        ? m.fields.map((f) => `${f.name}${f.required ? '' : tx(' (facultatif)', ' (optional)')}`).join(', ')
        : tx('Rien de plus.', 'Nothing more.'),
    ],
    ...(m.version ? ([[tx('Version épinglée', 'Pinned version'), m.version]] as [string, React.ReactNode][]) : []),
  ];
  return (
    <div className="mt-3 pt-3 border-t border-[var(--border-subtle)] space-y-3" data-testid="server-preview">
      <h4 className="text-xs font-semibold text-[var(--text-primary)]">{tx('Aperçu de sécurité', 'Security preview')}</h4>
      <dl className="space-y-1.5 text-xs">
        {facts.map(([k, v]) => (
          <div key={k} className="flex flex-col sm:flex-row sm:gap-3">
            <dt className="w-32 shrink-0 text-[var(--text-secondary)]">{k}</dt>
            <dd className="min-w-0 break-words text-[var(--text-primary)]">{v}</dd>
          </div>
        ))}
      </dl>
      {m.fields.map((f) => (
        <label key={f.name} className="block space-y-1 text-xs text-[var(--text-secondary)]">
          <span className="text-[var(--text-primary)]">
            {f.name}
            {f.required ? ' *' : ''}
          </span>{' '}
          {f.description}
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
        <p className={note}>
          {tx('Les clés vont au coffre chiffré, jamais au modèle ni aux journaux.', 'Keys go to the encrypted vault, never to the model or the logs.')}
        </p>
      )}
      {error && (
        <p role="alert" className="text-xs text-[var(--danger)]">
          {error}
        </p>
      )}
      <div className="flex flex-wrap items-center gap-2">
        <button type="button" onClick={() => void add()} disabled={busy} className={btn.primary} data-testid="server-add">
          {tx('Ajouter', 'Add')}
        </button>
        <button type="button" onClick={onClose} className={btn.ghost}>
          {tx('Fermer', 'Close')}
        </button>
        <span className={note}>{tx('Il est ajouté arrêté : vous le démarrez quand vous voulez.', 'It is added stopped: you start it when you want.')}</span>
      </div>
    </div>
  );
};

const Card: React.FC<{ e: Entry; busy: boolean; open: boolean; there: boolean; onLook: () => void; children?: React.ReactNode }> = ({
  e,
  busy,
  open,
  there,
  onLook,
  children,
}) => {
  const said = descriptionOf(e);
  const [shown, setShown] = useState('');
  const [state, setState] = useState<'' | 'busy' | string>('');
  const foreign = languageSeen(said) && languageSeen(said) !== getLang();
  const translate = async () => {
    if (shown) return setShown('');
    setState('busy');
    try {
      setShown((await api.translate(said)).text);
      setState('');
    } catch (x: any) {
      setState(x.message || String(x));
    }
  };
  return (
    <li
      className={`${panel} p-3.5 min-w-0 flex flex-col ${open ? 'sm:col-span-2 !border-[var(--border-strong)]' : ''}`}
      data-testid="catalog-card"
      data-type={e.type}
      data-id={idOf(e)}
    >
      <div className="flex items-start gap-3">
        <span className="w-8 h-8 shrink-0 rounded-[var(--radius-control)] bg-[var(--bg-surface)] flex items-center justify-center text-[var(--text-secondary)]">
          {e.type === 'skill' ? <Puzzle className="w-4 h-4" aria-hidden="true" /> : <Server className="w-4 h-4" aria-hidden="true" />}
        </span>
        <div className="flex-1 min-w-0">
          <h4 className="text-[13px] font-medium text-[var(--text-primary)] break-words">{e.name}</h4>
          <p className={`${note} truncate`}>
            {e.type === 'skill' ? 'Skill' : tx('Serveur MCP', 'MCP server')}
            {e.owner && ` · ${tx('par', 'by')} ${e.owner}`} ·{' '}
            {e.type === 'mcp' ? tx('registre MCP', 'MCP registry') : e.source === 'github' ? 'GitHub' : 'ClawHub'}
          </p>
        </div>
      </div>
      <p className={`mt-2 text-xs text-[var(--text-primary)] break-words ${open ? '' : 'line-clamp-3'}`} lang={shown ? getLang() : undefined}>
        {shown || said || tx('Sans description.', 'No description.')}
      </p>
      {foreign && (
        <button
          type="button"
          onClick={() => void translate()}
          disabled={state === 'busy'}
          className="mt-1 self-start inline-flex items-center gap-1 text-xs underline text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
          data-testid="translate"
        >
          {state === 'busy' ? <Loader2 className="w-3 h-3 animate-spin" aria-hidden="true" /> : <Languages className="w-3 h-3" aria-hidden="true" />}
          {shown ? tx('Voir l’original', 'See the original') : tx('Traduire', 'Translate')}
        </button>
      )}
      {state && state !== 'busy' && <p className="mt-1 text-xs text-[var(--warning)]">{state}</p>}
      <div className="mt-2 flex flex-wrap gap-1">
        {e.type === 'skill' ? (
          e.official ? (
            <span
              className={tag}
              title={tx('L’éditeur est vérifié par ClawHub. Son contenu ne l’est pas.', 'The publisher is verified by ClawHub. Its content is not.')}
            >
              <BadgeCheck className="w-3 h-3" aria-hidden="true" /> {tx('Éditeur vérifié', 'Verified publisher')}
            </span>
          ) : (
            <span className={tag}>
              <Users className="w-3 h-3" aria-hidden="true" /> {tx('Communautaire', 'Community')}
            </span>
          )
        ) : (
          <>
            <span className={tag}>
              {e.kind === 'remote' ? <Wifi className="w-3 h-3" aria-hidden="true" /> : <Laptop className="w-3 h-3" aria-hidden="true" />}
              {e.kind === 'remote' ? tx('À distance', 'Remote') : tx('Sur cet ordinateur', 'On this computer')}
            </span>
            <span className={tag}>{tx('Non vérifié', 'Not verified')}</span>
            {needsKey(e) && <span className={tag}>{tx('Demande une clé', 'Asks for a key')}</span>}
          </>
        )}
        {e.type === 'skill' && e.doubt && (
          <span className={`${tag} !text-[var(--warning)] !border-[var(--warning)]`}>
            <TriangleAlert className="w-3 h-3" aria-hidden="true" /> {tx('Signalé par ClawHub', 'Flagged by ClawHub')}
          </span>
        )}
      </div>
      <div className="mt-auto pt-3 flex flex-wrap items-center gap-x-3 gap-y-2">
        <span className={`flex-1 flex flex-wrap items-center gap-x-3 gap-y-0.5 ${note}`}>
          {e.downloads !== null && (
            <span
              className="inline-flex items-center gap-1"
              title={
                e.type === 'mcp'
                  ? tx('Téléchargements du dernier mois, selon npm', 'Downloads of the last month, says npm')
                  : tx('Téléchargements', 'Downloads')
              }
            >
              <Download className="w-3 h-3" aria-hidden="true" /> {short(e.downloads)}
            </span>
          )}
          {e.stars !== null && (
            <span className="inline-flex items-center gap-1" title={tx('Étoiles', 'Stars')}>
              <Star className="w-3 h-3" aria-hidden="true" /> {short(e.stars)}
            </span>
          )}
          {e.updatedAt && <span title={tx('Dernière mise à jour', 'Last update')}>{ago(e.updatedAt)}</span>}
        </span>
        {there ? (
          <span className="text-xs text-[var(--success)]">{tx('Déjà ajouté', 'Already added')}</span>
        ) : (
          !open && (
            <button type="button" onClick={onLook} disabled={busy} className={btn.secondary} data-testid="catalog-look">
              {tx('Voir avant d’ajouter', 'See before adding')}
            </button>
          )
        )}
      </div>
      {children}
    </li>
  );
};

export const Catalog: React.FC<{
  /** Both kinds, or one only. */
  only?: 'skill' | 'mcp';
  /** Words to begin with: those of the mission, for instance. */
  start?: string;
  servers: MCPServer[];
  skills: Skill[];
  onServers: (s: MCPServer[]) => void;
  onSkill: (id: string, s: Skill[]) => void;
}> = ({ only, start = '', servers, skills, onServers, onSkill }) => {
  const [q, setQ] = useState(start);
  const [f, setF] = useState<Filters>(noFilters(only || 'all'));
  const [found, setFound] = useState<{ skills: Entry[]; mcp: Entry[]; nextSkill: string; nextMcp: string } | null>(null);
  const [errors, setErrors] = useState<string[]>([]);
  const [shown, setShown] = useState(PAGE);
  const [more, setMore] = useState(false);
  const [filtering, setFiltering] = useState(false);
  const [open, setOpen] = useState('');
  const [said, setSaid] = useState('');
  const turn = useRef(0);
  const add = useSkillAdd((id, all) => {
    setSaid(tx(`« ${all.find((s) => s.id === id)?.name || id} » est installé.`, `“${all.find((s) => s.id === id)?.name || id}” is installed.`));
    onSkill(id, all);
  });
  const wants = { skill: f.type !== 'mcp', mcp: f.type !== 'skill' };
  /** Both sources answer on their own: one that is silent does not hide the other. */
  const load = async (cursors?: { skill: string; mcp: string }) => {
    const mine = ++turn.current;
    const ask = { q: q.trim(), sort: f.sort === 'fit' ? '' : f.sort };
    const [a, b] = await Promise.allSettled([
      wants.skill && (!cursors || cursors.skill) ? api.catalogSkills({ ...ask, source: f.source, cursor: cursors?.skill }) : null,
      wants.mcp && (!cursors || cursors.mcp) ? api.catalogMcp({ ...ask, cursor: cursors?.mcp }) : null,
    ]);
    if (mine !== turn.current) return;
    setErrors([a, b].flatMap((x) => (x.status === 'rejected' ? [x.reason?.message || String(x.reason)] : [])));
    const s = a.status === 'fulfilled' ? a.value : null;
    const m = b.status === 'fulfilled' ? b.value : null;
    setFound((was) => ({
      skills: [...(cursors ? was?.skills || [] : []), ...(s?.items || []).map((x) => ({ type: 'skill' as const, ...x }))],
      mcp: [...(cursors ? was?.mcp || [] : []), ...(m?.items || []).map((x) => ({ type: 'mcp' as const, ...x }))],
      nextSkill: s?.next || '',
      nextMcp: m?.next || '',
    }));
  };
  useEffect(() => {
    setShown(PAGE);
    setOpen('');
    const t = setTimeout(() => void load(), found ? 350 : 0);
    return () => clearTimeout(t);
  }, [q, f.sort, f.source, f.type]);

  // Without a sort, one of each in turn: a kind never hides behind the other.
  const all = useMemo(() => {
    const [a, b] = [found?.skills || [], found?.mcp || []];
    const seen = new Set<string>();
    return Array.from({ length: Math.max(a.length, b.length) }, (_, i) => [a[i], b[i]])
      .flat()
      .filter((e): e is Entry => Boolean(e) && !seen.has(idOf(e)) && Boolean(seen.add(idOf(e))));
  }, [found]);
  const list = narrow(all, f);
  const next = { skill: found?.nextSkill || '', mcp: found?.nextMcp || '' };
  const change = (patch: Partial<Filters>) => (setF({ ...f, ...patch }), setShown(PAGE));
  const active = [f.where, f.official, f.open, f.topic, f.language].filter(Boolean).length;
  const isThere = (e: Entry) =>
    e.type === 'mcp'
      ? servers.some((s) =>
          e.kind === 'remote'
            ? s.url === e.url
            : s.args?.some((x) => x === e.package || x.replace(/(.)@[^@/]*$/, '$1') === e.package?.replace(/(.)@[^@/]*$/, '$1'))
        )
      : skills.some(
          (s) =>
            s.external?.origin &&
            (e.source === 'github'
              ? (s.external.origin as any).repo === e.ref
              : `@${(s.external.origin as any).owner}/${(s.external.origin as any).slug}` === e.ref)
        );
  const later = async () => {
    if (shown < list.length) return setShown(shown + PAGE);
    setMore(true);
    await load(next);
    setMore(false);
    setShown(shown + PAGE);
  };
  const pick = <T extends string>(label: string, value: T, options: [T, string][], onPick: (v: T) => void, testId?: string) => (
    <label className={`flex items-center gap-1.5 ${note}`}>
      {label}
      <select value={value} onChange={(e) => onPick(e.target.value as T)} data-testid={testId} className={`${field} !w-auto !py-1.5 !text-[13px]`}>
        {options.map(([id, text]) => (
          <option key={id} value={id}>
            {text}
          </option>
        ))}
      </select>
    </label>
  );
  return (
    <section className="space-y-3" data-testid="catalogue">
      <div className="relative">
        <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-[var(--text-secondary)] pointer-events-none" aria-hidden="true" />
        <input
          type="search"
          value={q}
          onChange={(e) => setQ(e.target.value)}
          data-testid="catalogue-search"
          placeholder={tx('Un mot-clé : agenda, PDF, GitHub, météo…', 'A keyword: calendar, PDF, GitHub, weather…')}
          aria-label={tx('Chercher dans le catalogue', 'Search the catalogue')}
          className={`${field} !pl-9`}
        />
      </div>
      <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
        {!only && (
          <div className="segments" role="group" aria-label={tx('Type', 'Type')}>
            {(
              [
                ['all', tx('Tout', 'All')],
                ['skill', 'Skills'],
                ['mcp', tx('Serveurs MCP', 'MCP servers')],
              ] as const
            ).map(([id, label]) => (
              <button
                key={id}
                type="button"
                data-on={f.type === id}
                data-kind={id}
                aria-pressed={f.type === id}
                onClick={() => change({ type: id, where: '', topic: '', official: false })}
              >
                {label}
              </button>
            ))}
          </div>
        )}
        {pick<Sort>(tx('Trier par', 'Sort by'), f.sort, sorts(), (sort) => change({ sort }), 'catalogue-sort')}
        <button type="button" onClick={() => setFiltering(!filtering)} aria-expanded={filtering} className={btn.ghost} data-testid="catalogue-filters">
          <SlidersHorizontal className="w-4 h-4" aria-hidden="true" /> {tx('Filtres', 'Filters')}
          {active > 0 && ` (${active})`}
        </button>
      </div>
      {filtering && (
        <div className={`${panel} p-3 flex flex-wrap items-center gap-x-4 gap-y-2.5`}>
          {wants.skill &&
            pick(
              tx('Source des skills', 'Source of the skills'),
              f.source,
              [
                ['catalog', 'ClawHub'],
                ['github', 'GitHub'],
              ],
              (source) => change({ source }),
              'catalogue-source'
            )}
          {wants.mcp &&
            pick(
              tx('Les serveurs tournent', 'Servers run'),
              f.where,
              [
                ['', tx('partout', 'anywhere')],
                ['local', tx('sur cet ordinateur', 'on this computer')],
                ['remote', tx('à distance', 'remotely')],
              ],
              (where) => change({ where })
            )}
          {wants.skill &&
            topicsOf(all).length > 0 &&
            pick(tx('Domaine', 'Domain'), f.topic, [['', tx('tous', 'all')], ...topicsOf(all).map((t): [string, string] => [t, topicLabel(t)])], (topic) =>
              change({ topic })
            )}
          {languagesOf(all).length > 1 &&
            pick(
              tx('Langue de la description', 'Language of the description'),
              f.language,
              [['', tx('toutes', 'all')], ...languagesOf(all).map((l): [string, string] => [l, languageLabel(l)])],
              (language) => change({ language })
            )}
          {(
            [
              wants.skill && ['official', tx('Éditeur vérifié', 'Verified publisher')],
              wants.mcp && ['open', tx('Sans clé à donner', 'Without a key to give')],
            ].filter(Boolean) as ['official' | 'open', string][]
          ).map(([id, label]) => (
            <label key={id} className={`flex items-center gap-1.5 cursor-pointer ${note}`}>
              <input type="checkbox" checked={f[id]} onChange={(e) => change({ [id]: e.target.checked })} className="accent-[var(--accent)]" /> {label}
            </label>
          ))}
          {active > 0 && (
            <button type="button" onClick={() => setF({ ...noFilters(only || 'all'), type: f.type, sort: f.sort, source: f.source })} className={btn.ghost}>
              {tx('Effacer les filtres', 'Clear the filters')}
            </button>
          )}
        </div>
      )}
      {said && (
        <p role="status" className="text-xs text-[var(--success)]" data-testid="catalogue-said">
          {said}
        </p>
      )}
      {add.said}
      {errors.map((e) => (
        <p key={e} role="alert" className="text-xs text-[var(--warning)]">
          {e}
        </p>
      ))}
      {!found ? (
        <p className={`flex items-center gap-2 ${note}`}>
          <Loader2 className="w-3.5 h-3.5 animate-spin" aria-hidden="true" /> {tx('Recherche…', 'Searching…')}
        </p>
      ) : (
        !list.length &&
        !errors.length && (
          <p className={note}>
            {active ? tx('Rien avec ces filtres.', 'Nothing with these filters.') : tx('Aucun résultat pour ces mots.', 'No result for these words.')}
          </p>
        )
      )}
      <ul className="grid gap-2.5 sm:grid-cols-2" aria-label={tx('Résultats', 'Results')}>
        {list.slice(0, shown).map((e) => {
          const id = idOf(e);
          return (
            <Card
              key={id}
              e={e}
              busy={Boolean(add.busy)}
              open={open === id}
              there={isThere(e)}
              onLook={() => (setSaid(''), e.type === 'skill' ? void add.read({ input: e.ref }) : setOpen(id))}
            >
              {e.type === 'mcp' && open === id && (
                <ServerPreview
                  m={e}
                  onClose={() => setOpen('')}
                  onAdded={(all, name) => {
                    setOpen('');
                    setSaid(
                      tx(`« ${name} » est ajouté, arrêté. Démarrez-le en haut de la page.`, `“${name}” is added, stopped. Start it at the top of the page.`)
                    );
                    onServers(all);
                  }}
                />
              )}
              {add.busy && e.type === 'skill' && add.busy === e.ref && (
                <p role="status" className={`mt-2 flex items-center gap-1.5 ${note}`}>
                  <Loader2 className="w-3 h-3 animate-spin" aria-hidden="true" /> {tx('Lecture de ses fichiers…', 'Reading its files…')}
                </p>
              )}
            </Card>
          );
        })}
      </ul>
      <div className="flex flex-wrap items-center gap-3">
        {found && list.length > 0 && (
          <span className={note} data-testid="catalogue-count">
            {tx(`${Math.min(shown, list.length)} affichés`, `${Math.min(shown, list.length)} shown`)}
          </span>
        )}
        {(shown < list.length || next.skill || next.mcp) && (
          <button type="button" onClick={() => void later()} disabled={more} className={btn.secondary} data-testid="catalogue-more">
            {more && <Loader2 className="w-3.5 h-3.5 animate-spin" aria-hidden="true" />} {tx('Voir la suite', 'Show more')}
          </button>
        )}
      </div>
      <p className={`flex items-start gap-1.5 ${note}`}>
        <ExternalLink className="w-3.5 h-3.5 mt-px shrink-0" aria-hidden="true" />
        {tx(
          'Ces listes viennent de l’extérieur. Beaucoup de téléchargements ne veut pas dire sûr : lisez l’aperçu avant d’ajouter.',
          'These lists come from outside. Many downloads does not mean safe: read the preview before adding.'
        )}
      </p>
    </section>
  );
};

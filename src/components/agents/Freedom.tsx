// How far an agent, a specialist or a study goes alone: the level, its limits, the rule of each tool, and what it did.
import React, { useEffect, useState } from 'react';
import { Ban, Hand, Download, X } from 'lucide-react';
import type { Freedom, FreedomJournal, FreedomLevel, ToolRule } from '../../types';
import { api } from '../../services/api';
import { download } from '../projects/shared';
import { tx } from '../../i18n';
import { btn, field, panel } from '../ui';

export const noFreedom = (): Freedom => ({ level: 'ask', minutes: 0, hosts: [], recipients: [], pay: { cap: 0, payees: [] } });

export const levelText = (l: FreedomLevel) =>
  ({
    read: [
      tx('Lire seulement', 'Read only'),
      tx('Il cherche et lit. Il ne change, n’envoie et ne lance rien.', 'It searches and reads. It changes, sends and runs nothing.'),
    ],
    ask: [
      tx('Demander avant d’agir', 'Ask before acting'),
      tx(
        'Il lit librement, travaille dans sa boîte fermée, et vous demande avant chaque action au-dehors.',
        'It reads freely, works in its closed box, and asks you before each action outside.'
      ),
    ],
    free: [
      tx('Liberté totale et mode auto', 'Full freedom and auto mode'),
      tx(
        'Il fait tout seul, sans demander à chaque étape, dans les limites que vous fixez.',
        'It does everything alone, without asking at each step, within the limits you set.'
      ),
    ],
  })[l];

const euros = (n: number) => n.toLocaleString(tx('fr-FR', 'en-US'), { style: 'currency', currency: 'EUR' });

export const LevelChoice: React.FC<{ value: FreedomLevel; onChange: (l: FreedomLevel) => void; name: string; legend?: string; wide?: boolean }> = ({
  value,
  onChange,
  name,
  legend,
  wide,
}) => (
  <fieldset data-testid="freedom-level">
    <legend className={wide ? 'sr-only' : 'mb-1.5 text-[13px] font-medium text-[var(--text-primary)]'}>{legend || tx('Sa liberté', 'Its freedom')}</legend>
    <div className={`grid grid-cols-1 gap-2 ${wide ? 'lg:grid-cols-3' : ''}`}>
      {(['read', 'ask', 'free'] as const).map((l) => {
        const [label, help] = levelText(l);
        return (
          <label key={l} className={`${panel} flex items-start gap-2.5 p-3 cursor-pointer text-[13px] ${value === l ? '!border-[var(--accent)]' : ''}`}>
            <input type="radio" name={name} value={l} checked={value === l} onChange={() => onChange(l)} className="mt-0.5 accent-[var(--accent)]" />
            <span className="text-[var(--text-primary)]">
              {label}
              <span className="block text-xs text-[var(--text-secondary)]">{help}</span>
            </span>
          </label>
        );
      })}
    </div>
  </fieldset>
);

/** One per line or separated by commas: kept as typed until the field is left. */
export const ListField: React.FC<{
  setting?: string;
  id: string;
  label: string;
  help: string;
  value: string[];
  onChange: (v: string[]) => void;
  placeholder?: string;
}> = ({ id, label, help, value, onChange, placeholder, setting }) => {
  const [text, setText] = useState(value.join(', '));
  const joined = value.join(', ');
  useEffect(() => setText(joined), [joined]);
  return (
    <div data-setting={setting}>
      <label htmlFor={id} className="mb-1.5 block text-[13px] font-medium text-[var(--text-primary)]">
        {label}
      </label>
      <input
        id={id}
        data-testid={id}
        value={text}
        placeholder={placeholder}
        onChange={(e) => setText(e.target.value)}
        onBlur={() =>
          onChange(
            text
              .split(/[\n,;]/)
              .map((x) => x.trim())
              .filter(Boolean)
          )
        }
        className={field}
      />
      <p className="mt-1 text-xs text-[var(--text-secondary)]">{help}</p>
    </div>
  );
};

/** The limits of a level that acts alone. The budget of the model and the folders have their own fields. */
export const LimitFields: React.FC<{ value: Freedom; onChange: (f: Freedom) => void; id: string; time?: boolean }> = ({ value, onChange, id, time = true }) => {
  const [contacts, setContacts] = useState<{ id: string; name: string }[]>([]);
  useEffect(() => {
    api
      .channels()
      .then((r) =>
        setContacts(
          r.sessions
            .filter((x) => x.allowed)
            .map((x) => ({
              id: x.id,
              name: `${r.channels.find((c) => c.id === x.channel)?.label || x.channel} · ${x.title || tx('discussion', 'discussion')}`,
            }))
        )
      )
      .catch(() => {});
  }, []);
  const set = (p: Partial<Freedom>) => onChange({ ...value, ...p });
  const known = new Set(contacts.map((c) => c.id));
  const others = value.recipients.filter((r) => !known.has(r));
  return (
    <div className="space-y-4" data-testid="freedom-limits">
      {time && (
        <div data-setting="minutes">
          <label htmlFor={`${id}-minutes`} className="mb-1.5 block text-[13px] font-medium text-[var(--text-primary)]">
            {tx('Durée d’un travail, au plus', 'Longest work')}
          </label>
          <div className="flex items-center gap-2 text-[13px] text-[var(--text-secondary)]">
            <input
              id={`${id}-minutes`}
              data-testid={`${id}-minutes`}
              type="number"
              min={0}
              max={1440}
              value={value.minutes || ''}
              onChange={(e) => set({ minutes: Math.max(0, Math.min(1440, Math.floor(Number(e.target.value)) || 0)) })}
              className={`${field} !w-24`}
            />
            {tx('minutes. Vide : la durée habituelle d’OpenLab.', 'minutes. Empty: the usual time of OpenLab.')}
          </div>
        </div>
      )}
      <ListField
        setting="hosts"
        id={`${id}-hosts`}
        label={tx('Sites où il peut agir seul', 'Sites where it may act alone')}
        value={value.hosts}
        onChange={(hosts) => set({ hosts })}
        placeholder={tx('Tous', 'All')}
        help={tx(
          'Vide : tous les sites publics. Sinon, les autres vous sont demandés. Votre réseau privé est demandé, sauf s’il est écrit ici.',
          'Empty: all public sites. Otherwise the others are asked of you. Your private network is asked, unless it is written here.'
        )}
      />
      <div data-setting="recipients">
        {contacts.length > 0 && (
          <fieldset className="mb-2">
            <legend className="mb-1 text-[13px] font-medium text-[var(--text-primary)]">
              {tx('Discussions où il peut écrire seul', 'Discussions where it may write alone')}
            </legend>
            {contacts.map((c) => (
              <label key={c.id} className="flex items-center gap-2 py-0.5 text-[13px] text-[var(--text-primary)]">
                <input
                  type="checkbox"
                  className="accent-[var(--accent)]"
                  checked={value.recipients.includes(c.id)}
                  onChange={(e) => set({ recipients: e.target.checked ? [...value.recipients, c.id] : value.recipients.filter((x) => x !== c.id) })}
                />
                {c.name}
              </label>
            ))}
          </fieldset>
        )}
        <ListField
          id={`${id}-recipients`}
          label={
            contacts.length ? tx('Autres destinataires', 'Other recipients') : tx('Destinataires à qui il peut écrire seul', 'Recipients it may write to alone')
          }
          value={others}
          onChange={(v) => set({ recipients: [...value.recipients.filter((r) => known.has(r)), ...v] })}
          placeholder={value.recipients.length ? '' : tx('Tous ceux qu’il peut joindre', 'Anyone it can reach')}
          help={tx('Une adresse e-mail, par exemple. Rien de choisi : tous.', 'An e-mail address, for example. Nothing chosen: everyone.')}
        />
      </div>
      <fieldset data-setting="pay" className={`${panel} p-3 space-y-3`}>
        <legend className="px-1 text-[13px] font-medium text-[var(--text-primary)]">{tx('Achats et paiements', 'Purchases and payments')}</legend>
        <div className="flex flex-wrap items-center gap-2 text-[13px] text-[var(--text-secondary)]">
          <label htmlFor={`${id}-cap`} className="text-[var(--text-primary)]">
            {tx('Plafond', 'Cap')}
          </label>
          <input
            id={`${id}-cap`}
            data-testid={`${id}-cap`}
            type="number"
            min={0}
            step="0.01"
            value={value.pay.cap || ''}
            placeholder="0"
            onChange={(e) => set({ pay: { ...value.pay, cap: Math.max(0, Number(e.target.value) || 0) } })}
            className={`${field} !w-28`}
          />
          {tx('€ par mois', '€ a month')}
        </div>
        <ListField
          id={`${id}-payees`}
          label={tx('Sites qu’il peut payer seul', 'Sites it may pay alone')}
          value={value.pay.payees}
          onChange={(payees) => set({ pay: { ...value.pay, payees } })}
          placeholder={tx('Aucun', 'None')}
          help={tx(
            'Sans plafond et sans site, chaque paiement vous est demandé, avec son montant et son destinataire. Au-delà du plafond, il est refusé. Votre banque peut vous demander de confirmer vous-même.',
            'Without a cap and a site, each payment is asked of you, with its amount and payee. Beyond the cap, it is refused. Your bank may ask you to confirm yourself.'
          )}
        />
      </fieldset>
    </div>
  );
};

const wordOf = (r: ToolRule | undefined) => (typeof r === 'string' ? r : r?.rule || '');

/** Forbidden, asked, or always allowed for it, with the reach and the end of that permission. */
export const RuleSelect: React.FC<{
  value: ToolRule | undefined;
  onChange: (r: ToolRule | '') => void;
  label: string;
  level: FreedomLevel;
  files?: boolean;
  /** It only reads, and reads freely when the agent asks before acting. */
  reads?: boolean;
}> = ({ value, onChange, label, level, files, reads }) => {
  const word = wordOf(value);
  const bridge = (window as any).electronAPI;
  const always = typeof value === 'object' ? value : null;
  const [now] = useState(Date.now);
  const days = always?.until ? Math.max(1, Math.ceil((Date.parse(always.until) - now) / 86400_000)) : 0;
  const usual = {
    read: tx('Selon sa liberté : lire', 'By its freedom: read'),
    ask: reads ? tx('Selon sa liberté : lire', 'By its freedom: read') : tx('Selon sa liberté : demander', 'By its freedom: ask'),
    free: tx('Selon sa liberté : seul', 'By its freedom: alone'),
  }[level];
  return (
    <span className="flex flex-col items-end gap-1">
      <select
        value={word}
        onChange={(e) => onChange(e.target.value === 'always' ? { rule: 'always', hosts: [], folders: [], until: '' } : (e.target.value as ToolRule | ''))}
        aria-label={`${tx('Permission', 'Permission')} : ${label}`}
        className={`${field} !w-64`}
      >
        <option value="">{usual}</option>
        <option value="deny">{tx('Interdit', 'Forbidden')}</option>
        <option value="ask">{tx('Demander accord', 'Ask for consent')}</option>
        <option value="always" disabled={level === 'read'}>
          {tx('Toujours autoriser pour lui', 'Always allow for it')}
        </option>
        {word === 'read' && <option value="read">{tx('Lecture seule', 'Read only')}</option>}
      </select>
      {always && (
        <span className="flex flex-wrap items-center justify-end gap-1.5 text-xs text-[var(--text-secondary)]" data-testid="rule-reach">
          {files && (
            <>
              {always.folders.map((f) => (
                <button
                  key={f}
                  type="button"
                  title={f}
                  onClick={() => onChange({ ...always, folders: always.folders.filter((x) => x !== f) })}
                  aria-label={`${tx('Retirer', 'Remove')} ${f}`}
                  className={btn.ghost}
                >
                  {f.split(/[\\/]/).at(-1)} <X className="w-3 h-3" aria-hidden="true" />
                </button>
              ))}
              {bridge?.selectFolder && (
                <button
                  type="button"
                  onClick={async () => {
                    const f = await bridge.selectFolder();
                    if (f && !always.folders.includes(f)) onChange({ ...always, folders: [...always.folders, f] });
                  }}
                  className={btn.ghost}
                >
                  {always.folders.length ? tx('Autre dossier', 'Another folder') : tx('Tous ses dossiers · choisir', 'All its folders · choose')}
                </button>
              )}
            </>
          )}
          {!files && (
            <input
              defaultValue={always.hosts.join(', ')}
              onBlur={(e) =>
                onChange({
                  ...always,
                  hosts: e.target.value
                    .split(/[\s,;]+/)
                    .map((x) => x.trim())
                    .filter(Boolean),
                })
              }
              placeholder={tx('tous les sites', 'all sites')}
              aria-label={`${tx('Sites', 'Sites')} : ${label}`}
              className={`${field} !w-36 !py-1 !text-xs`}
            />
          )}
          <select
            value={days ? String([1, 7, 30].find((d) => days <= d) || 30) : ''}
            onChange={(e) => onChange({ ...always, until: e.target.value ? new Date(Date.now() + Number(e.target.value) * 86400_000).toISOString() : '' })}
            aria-label={`${tx('Durée', 'Duration')} : ${label}`}
            className={`${field} !w-32 !py-1 !text-xs`}
          >
            <option value="">{tx('sans fin', 'no end')}</option>
            <option value="1">{tx('1 jour', '1 day')}</option>
            <option value="7">{tx('7 jours', '7 days')}</option>
            <option value="30">{tx('30 jours', '30 days')}</option>
          </select>
          <button type="button" onClick={() => onChange('')} className={btn.ghost}>
            {tx('Révoquer', 'Revoke')}
          </button>
        </span>
      )}
    </span>
  );
};

/** What it did, asked or was refused under this freedom, and one click to take it back. */
export const JournalPanel: React.FC<{ kind: 'agent' | 'study'; id: string; freedom: Freedom; rules: number; onTakenBack: () => void; stamp?: number }> = ({
  kind,
  id,
  freedom,
  rules,
  onTakenBack,
  stamp,
}) => {
  const [j, setJ] = useState<FreedomJournal | null>(null);
  const [error, setError] = useState('');
  useEffect(() => {
    let on = true;
    const load = () =>
      api
        .freedomJournal(kind, id)
        .then((r) => on && setJ(r))
        .catch((e) => on && setError(e.message));
    void load();
    const t = setInterval(load, 5000);
    return () => {
      on = false;
      clearInterval(t);
    };
  }, [kind, id, stamp]);
  const back = async () => {
    try {
      await api.takeBack(kind, id);
      onTakenBack();
    } catch (e: any) {
      setError(e.message);
    }
  };
  const word = { allow: tx('fait seul', 'done alone'), ask: tx('demandé', 'asked'), deny: tx('refusé', 'refused') };
  return (
    <div className="space-y-3 text-[13px]" data-testid="freedom-journal" data-setting="journal">
      <div className="flex flex-wrap items-center gap-2">
        <button
          type="button"
          data-setting="take-back"
          onClick={back}
          disabled={freedom.level !== 'free' && !rules && !freedom.pay.cap}
          className={btn.danger}
          data-testid="take-back"
        >
          <Hand className="w-4 h-4" aria-hidden="true" /> {tx('Reprendre la main', 'Take back control')}
        </button>
        <button
          type="button"
          disabled={!j?.actions.length}
          onClick={() => download(`journal-${kind}-${id.slice(0, 20)}.json`, JSON.stringify(j, null, 2))}
          className={btn.secondary}
        >
          <Download className="w-4 h-4" aria-hidden="true" /> {tx('Exporter le journal', 'Export the journal')}
        </button>
        {freedom.pay.cap > 0 && (
          <span className="text-xs text-[var(--text-secondary)]" data-testid="freedom-spent">
            {tx('Dépensé seul ce mois', 'Spent alone this month')} : {euros(j?.spent || 0)} / {euros(freedom.pay.cap)}
          </span>
        )}
      </div>
      <p className="text-xs text-[var(--text-secondary)]">
        {tx('En un clic, il redemande avant d’agir, dès sa prochaine action.', 'In one click, it asks again before acting, from its very next action.')}
      </p>
      {error && <p className="text-[var(--danger)]">{error}</p>}
      <ul
        className="max-h-64 overflow-y-auto divide-y divide-[var(--border-subtle)]"
        tabIndex={0}
        aria-label={tx('Journal de ses actions', 'Journal of its actions')}
      >
        {j?.actions.map((a) => (
          <li key={a.id} className="py-2" data-decision={a.decision}>
            <span className="text-[var(--text-primary)]">{a.what || a.tool}</span>
            <span className="block text-xs text-[var(--text-secondary)]">
              {new Date(a.at).toLocaleString(tx('fr-FR', 'en-US'))} · {a.author} ·{' '}
              {a.decision === 'deny' && <Ban className="inline w-3 h-3 text-[var(--danger)]" aria-hidden="true" />} {word[a.decision]}
              {a.reason && ` · ${a.reason}`}
            </span>
          </li>
        ))}
        {j && !j.actions.length && <li className="py-2 text-xs text-[var(--text-secondary)]">{tx('Aucune action pour l’instant.', 'No action yet.')}</li>}
      </ul>
    </div>
  );
};

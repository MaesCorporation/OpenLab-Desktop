// The construction sheet of a complete application: what it keeps, what it does, who uses it. The user changes it and agrees to
// it before anything is made; the same sheet, changed later, gives a new version.
import React, { useId, useState } from 'react';
import { Check, Plus, X } from 'lucide-react';
import type { AppPart, AppSheet as Sheet, AppTable, ResearchStudy } from '../../types';
import { tx } from '../../i18n';
import { btn, field, panel } from '../ui';

const label = 'block text-[13px] font-medium text-[var(--text-primary)]';
const quiet = 'text-xs text-[var(--text-secondary)]';
type Field = AppTable['fields'][number];
const types = (): [Field['type'], string][] => [
  ['text', tx('Texte', 'Text')],
  ['long', tx('Texte long', 'Long text')],
  ['number', tx('Nombre', 'Number')],
  ['money', tx('Montant (€)', 'Amount (€)')],
  ['date', tx('Date', 'Date')],
  ['time', tx('Heure', 'Time')],
  ['yesno', tx('Oui ou non', 'Yes or no')],
  ['choice', tx('Choix', 'Choice')],
  ['link', tx('Lien vers…', 'Link to…')],
];
const values = (): [NonNullable<AppPart['type']>, string][] => types().filter(([k]) => !['long', 'choice', 'link'].includes(k)) as [NonNullable<AppPart['type']>, string][];

/** Read first, in a few lines; changed only by who wants to. */
const Block: React.FC<{ title: string; hint?: string; lines: React.ReactNode[]; none?: string; start?: boolean; name: string; children: React.ReactNode }> = ({ title, hint, lines, none, start, name, children }) => {
  const [open, setOpen] = useState(Boolean(start));
  return (
    <section className="space-y-2" data-testid={`app-${name}`}>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 className={label}>{title}</h3>
        <button type="button" onClick={() => setOpen(!open)} aria-expanded={open} className={`${btn.ghost} text-xs`}>
          {open ? tx('Fermer', 'Close') : tx('Changer', 'Change')}
          <span className="sr-only"> {title}</span>
        </button>
      </div>
      {open ? (
        <>
          {hint && <p className={quiet}>{hint}</p>}
          {children}
        </>
      ) : lines.length ? (
        <ul className="space-y-1 text-[13px] text-[var(--text-secondary)]">
          {lines.map((l, i) => (
            <li key={i}>{l}</li>
          ))}
        </ul>
      ) : (
        <p className={quiet}>{none}</p>
      )}
    </section>
  );
};
const said = (name: string, rest: string) => (
  <>
    <span className="text-[var(--text-primary)]">{name}</span>
    {tx(' : ', ': ')}
    {rest}
  </>
);

/** The names of the code, in the words of the fields. */
const inWords = (how: string, tables: AppTable[]) => {
  const names = new Map(tables.flatMap((t) => [...t.fields.map((f): [string, string] => [f.key || '', f.label.toLowerCase()]), [t.key, t.many] as [string, string]]));
  return how.replace(/[a-z][a-z0-9]*(?:_[a-z0-9]+)+/g, (k) => (names.has(k) ? tx(`« ${names.get(k)} »`, `“${names.get(k)}”`) : k));
};

/** What the application will answer, on small examples: this is what the person agrees to. */
const Examples: React.FC<{ says?: string[] }> = ({ says = [] }) =>
  says.length > 0 && (
    <details className="mt-0.5 text-xs">
      <summary className="cursor-pointer">{tx(`Exemple : ${says[0]}`, `Example: ${says[0]}`)}</summary>
      <ul className="mt-1 space-y-0.5 pl-4">
        {says.slice(1).map((e, i) => (
          <li key={i}>{e}</li>
        ))}
      </ul>
    </details>
  );

/** Lines of one kind: a name, and in one sentence what must be done. */
const Parts: React.FC<{
  title: string;
  hint: string;
  name: string;
  list: AppPart[];
  tables: AppTable[] | null;
  known: AppTable[];
  typed?: boolean;
  most: number;
  onChange: (l: AppPart[]) => void;
}> = ({ title, hint, name, list, tables, known, typed, most, onChange }) => {
  const set = (i: number, patch: Partial<AppPart>) => onChange(list.map((x, k) => (k === i ? { ...x, ...patch } : x)));
  return (
    <Block title={title} hint={hint} name={name} lines={list.map((x) => (
        <>
          {said(x.label, inWords(x.how, known))}
          <Examples says={x.says} />
        </>
      ))} none={tx('Rien de prévu.', 'Nothing planned.')}>
      {list.map((x, i) => (
        <div key={i} className="flex flex-wrap items-start gap-2">
          <input
            value={x.label}
            maxLength={50}
            onChange={(e) => set(i, { label: e.target.value })}
            aria-label={tx(`${title}, nom ${i + 1}`, `${title}, name ${i + 1}`)}
            placeholder={tx('Nom', 'Name')}
            className={`${field} !w-52`}
          />
          {tables && (
            <select value={x.table} onChange={(e) => set(i, { table: e.target.value })} aria-label={tx(`${title}, données ${i + 1}`, `${title}, data ${i + 1}`)} className={`${field} !w-36`}>
              {tables.map((t) => (
                <option key={t.key} value={t.key}>
                  {t.many}
                </option>
              ))}
            </select>
          )}
          {typed && (
            <select value={x.type} onChange={(e) => set(i, { type: e.target.value as AppPart['type'] })} aria-label={tx(`${title}, sorte ${i + 1}`, `${title}, kind ${i + 1}`)} className={`${field} !w-36`}>
              {values().map(([k, l]) => (
                <option key={k} value={k}>
                  {l}
                </option>
              ))}
            </select>
          )}
          <textarea
            value={x.how}
            rows={2}
            maxLength={300}
            onChange={(e) => set(i, { how: e.target.value, says: undefined })}
            aria-label={tx(`${title}, comment ${i + 1}`, `${title}, how ${i + 1}`)}
            placeholder={tx('Comment, en une phrase', 'How, in one sentence')}
            className={`${field} !w-auto flex-1 basis-64 resize-y`}
          />
          <button type="button" onClick={() => onChange(list.filter((_x, k) => k !== i))} aria-label={tx(`Retirer ${x.label || title}`, `Remove ${x.label || title}`)} className={btn.icon}>
            <X className="w-3.5 h-3.5" aria-hidden="true" />
          </button>
        </div>
      ))}
      <button
        type="button"
        disabled={list.length >= most}
        onClick={() => onChange([...list, { label: '', how: '', ...(tables ? { table: tables[0].key } : {}), ...(typed ? { type: 'number' as const } : {}) }])}
        className={btn.secondary}
      >
        <Plus className="w-4 h-4" aria-hidden="true" /> {tx('Ajouter', 'Add')}
      </button>
    </Block>
  );
};

const Table: React.FC<{ t: AppTable; tables: AppTable[]; onChange: (t: AppTable) => void; onRemove: () => void }> = ({ t, tables, onChange, onRemove }) => {
  const set = (i: number, patch: Partial<Field>) => onChange({ ...t, fields: t.fields.map((f, k) => (k === i ? { ...f, ...patch } : f)) });
  return (
    <fieldset className={`${panel} p-3 space-y-2`} data-testid="app-table">
      <legend className="sr-only">{t.many || tx('Données', 'Data')}</legend>
      <div className="flex flex-wrap items-center gap-2">
        <input value={t.one} maxLength={30} onChange={(e) => onChange({ ...t, one: e.target.value })} aria-label={tx('Nom, au singulier', 'Name, singular')} placeholder={tx('au singulier', 'singular')} className={`${field} !w-44`} />
        <input value={t.many} maxLength={30} onChange={(e) => onChange({ ...t, many: e.target.value })} aria-label={tx('Nom, au pluriel', 'Name, plural')} placeholder={tx('au pluriel', 'plural')} className={`${field} !w-44 font-medium`} />
        <button type="button" disabled={tables.length < 2} onClick={onRemove} className={btn.ghost}>
          {tx('Retirer', 'Remove')}
          <span className="sr-only"> {t.many}</span>
        </button>
      </div>
      {t.fields.map((f, i) => (
        <div key={i} className="flex flex-wrap items-center gap-2">
          <input value={f.label} maxLength={40} onChange={(e) => set(i, { label: e.target.value })} aria-label={tx(`${t.many}, champ ${i + 1}`, `${t.many}, field ${i + 1}`)} className={`${field} !w-52`} />
          <select
            value={f.type}
            onChange={(e) => set(i, { type: e.target.value as Field['type'], ...(e.target.value === 'link' ? { to: tables.find((x) => x !== t)?.key || t.key } : {}) })}
            aria-label={tx(`Sorte de ${f.label || i + 1}`, `Kind of ${f.label || i + 1}`)}
            className={`${field} !w-36`}
          >
            {types().map(([k, l]) => (
              <option key={k} value={k}>
                {l}
              </option>
            ))}
          </select>
          {f.type === 'choice' && (
            <input
              value={(f.choices || []).join(', ')}
              onChange={(e) => set(i, { choices: e.target.value.split(/,\s?/) })}
              aria-label={tx(`Choix de ${f.label}, séparés par des virgules`, `Choices of ${f.label}, separated by commas`)}
              placeholder={tx('Au moins deux, séparés par des virgules', 'Two at least, separated by commas')}
              className={`${field} !w-auto flex-1 basis-56`}
            />
          )}
          {f.type === 'link' && (
            <select value={f.to} onChange={(e) => set(i, { to: e.target.value })} aria-label={tx(`${f.label} mène à`, `${f.label} leads to`)} className={`${field} !w-40`}>
              {tables.map((x) => (
                <option key={x.key} value={x.key}>
                  {x.many}
                </option>
              ))}
            </select>
          )}
          <label className="flex items-center gap-1.5 min-h-6 text-xs text-[var(--text-secondary)]">
            <input type="checkbox" checked={Boolean(f.required)} disabled={f.type === 'yesno'} onChange={(e) => set(i, { required: e.target.checked })} className="w-4 h-4 accent-[var(--accent)]" />
            {tx('obligatoire', 'required')}
          </label>
          <button type="button" disabled={t.fields.length < 2} onClick={() => onChange({ ...t, fields: t.fields.filter((_x, k) => k !== i) })} aria-label={tx(`Retirer le champ ${f.label}`, `Remove the field ${f.label}`)} className={btn.icon}>
            <X className="w-3.5 h-3.5" aria-hidden="true" />
          </button>
        </div>
      ))}
      <button type="button" disabled={t.fields.length >= 10} onClick={() => onChange({ ...t, fields: [...t.fields, { label: '', type: 'text' }] })} className={btn.secondary}>
        <Plus className="w-4 h-4" aria-hidden="true" /> {tx('Ajouter un champ', 'Add a field')}
      </button>
    </fieldset>
  );
};

const ACCOUNTS = () => [
  { label: tx('Responsable', 'Manager'), can: 'all' as const },
  { label: tx('Équipe', 'Team'), can: 'write' as const },
  { label: tx('Lecture seule', 'Read only'), can: 'read' as const },
];

export const AppSheet: React.FC<{
  study: ResearchStudy;
  sheet: Sheet;
  busy: boolean;
  /** A new version of an application that is there. */
  again?: boolean;
  onAgree: (sheet: Sheet, network: boolean) => void;
  onClose?: () => void;
}> = ({ study, sheet, busy, again, onAgree, onClose }) => {
  const [s, setS] = useState(sheet);
  const [network, setNetwork] = useState(true);
  const id = useId();
  const source = (cites: number[]) =>
    cites
      .map((n) => study.sources.find((x) => x.n === n))
      .filter((x) => x !== undefined)
      .map((x) => `[${x.n}] ${x.title}`)
      .join(', ');
  const full = (l: AppPart[]) => l.every((x) => x.label.trim() && x.how.trim());
  const ready =
    s.name.trim() &&
    s.goal.trim() &&
    s.tables.every((t) => t.one.trim() && t.many.trim() && t.fields.every((f) => f.label.trim() && (f.type !== 'choice' || (f.choices || []).filter((c) => c.trim()).length > 1))) &&
    [s.rules, s.computed, s.actions, s.indicators].every(full);
  return (
    <section
      className={`${panel} bg-[var(--bg-main)] !border-[var(--accent)] p-4 space-y-5`}
      data-testid="app-sheet"
      aria-label={tx('Fiche de l’application', 'Sheet of the application')}
    >
      <div>
        <h2 className="text-sm font-semibold text-[var(--text-primary)]">
          {again ? tx('Changer la fiche : une nouvelle version', 'Change the sheet: a new version') : tx('Fiche de l’application : à vous de valider', 'Sheet of the application: yours to validate')}
        </h2>
        <p className="text-[13px] text-[var(--text-secondary)]">
          {again
            ? tx('Vos données sont gardées. Un champ retiré n’est plus montré, mais ce qui y était écrit reste dans le fichier.', 'Your data are kept. A field taken out is no longer shown, but what was written in it stays in the file.')
            : tx('Rien n’est construit avant votre accord. Changez ce que vous voulez.', 'Nothing is built before you agree. Change what you want.')}
        </p>
        {s.plain && (
          <p role="alert" className="mt-1 text-[13px] text-[var(--warning)]">
            {tx('Le modèle n’a pas su dire ce que votre sujet demande : cette fiche est générale. Changez-la avant de valider.', 'The model could not say what your subject needs: this sheet is general. Change it before you validate.')}
          </p>
        )}
      </div>
      <div className="grid gap-3 md:grid-cols-[14rem_1fr]">
        <label className={label}>
          {tx('Nom', 'Name')}
          <input value={s.name} maxLength={40} onChange={(e) => setS({ ...s, name: e.target.value })} className={`${field} mt-1.5`} data-testid="app-name" />
        </label>
        <label className={label}>
          {tx('But', 'Goal')}
          <input value={s.goal} maxLength={300} onChange={(e) => setS({ ...s, goal: e.target.value })} className={`${field} mt-1.5`} />
        </label>
      </div>
      <Block
        title={tx('Ce qu’elle garde', 'What it keeps')}
        name="tables"
        start={s.plain}
        lines={s.tables.map((t) => said(t.many, t.fields.map((f) => (f.type === 'choice' ? `${f.label} (${(f.choices || []).join(', ')})` : f.label)).join(', ')))}
      >
        {s.tables.map((t, i) => (
          <Table
            key={t.key}
            t={t}
            tables={s.tables}
            onChange={(x) => setS({ ...s, tables: s.tables.map((y, k) => (k === i ? x : y)) })}
            onRemove={() =>
              setS({
                ...s,
                tables: s.tables.filter((x) => x !== t).map((x) => ({ ...x, fields: x.fields.map((f) => (f.to === t.key ? { ...f, type: 'text' as const, to: undefined } : f)) })),
                rules: s.rules.filter((x) => x.table !== t.key),
                computed: s.computed.filter((x) => x.table !== t.key),
                actions: s.actions.filter((x) => x.table !== t.key),
              })
            }
          />
        ))}
        <button
          type="button"
          disabled={s.tables.length >= 5}
          onClick={() => setS({ ...s, tables: [...s.tables, { key: `new${Date.now()}`, one: '', many: '', fields: [{ label: tx('Nom', 'Name'), type: 'text', required: true }] }] })}
          className={btn.secondary}
        >
          <Plus className="w-4 h-4" aria-hidden="true" /> {tx('Ajouter une sorte de données', 'Add a kind of data')}
        </button>
      </Block>
      <Parts
        title={tx('Règles', 'Rules')}
        hint={tx('Ce que l’application refuse, pour éviter une vraie erreur.', 'What the application refuses, to avoid a real mistake.')}
        name="rules"
        list={s.rules}
        tables={s.tables}
        known={s.tables}
        most={5}
        onChange={(rules) => setS({ ...s, rules })}
      />
      <Parts
        title={tx('Calculé tout seul', 'Computed by itself')}
        hint={tx('Une valeur que personne n’écrit : un retard, un reste, un total.', 'A value nobody writes: a delay, what is left, a total.')}
        name="computed"
        list={s.computed}
        tables={s.tables}
        typed
        known={s.tables}
        most={5}
        onChange={(computed) => setS({ ...s, computed })}
      />
      <Parts
        title={tx('Boutons d’action', 'Action buttons')}
        hint={tx('Ce qui se fait en un clic sur une ligne.', 'What is done in one click on a line.')}
        name="actions"
        list={s.actions}
        tables={s.tables}
        known={s.tables}
        most={5}
        onChange={(actions) => setS({ ...s, actions })}
      />
      <Parts
        title={tx('Chiffres de l’accueil', 'Figures of the first screen')}
        hint={tx('Ce qu’il faut voir en ouvrant l’application.', 'What must be seen when the application opens.')}
        name="indicators"
        list={s.indicators}
        tables={null}
        typed
        known={s.tables}
        most={4}
        onChange={(indicators) => setS({ ...s, indicators })}
      />
      {((s.refused || []).length > 0 || (s.clashes || []).length > 0) && (
        <div className="space-y-1" data-testid="app-refused">
          <h3 className={label}>{tx('Écarté : ce que ces données ne permettent pas', 'Set aside: what these data do not allow')}</h3>
          <ul className="space-y-1 text-[13px] text-[var(--text-secondary)]">
            {(s.clashes || []).map((x, i) => (
              <li key={`c${i}`} className="text-[var(--warning)]">
                {x.a === x.b ? tx(`« ${x.a} » refuse toutes les lignes.`, `“${x.a}” refuses every line.`) : tx(`« ${x.a} » et « ${x.b} » : aucune ligne ne peut suivre les deux.`, `“${x.a}” and “${x.b}”: no line can follow both.`)}
              </li>
            ))}
            {(s.refused || []).map((x, i) => (
              <li key={i}>{said(x.label, x.why)}</li>
            ))}
          </ul>
        </div>
      )}
      <div className="grid gap-4 md:grid-cols-2">
        <div>
          <label className="flex items-center gap-2 text-[13px] font-medium text-[var(--text-primary)]">
            <input type="checkbox" checked={s.roles.length > 0} onChange={(e) => setS({ ...s, roles: e.target.checked ? ACCOUNTS() : [] })} className="w-4 h-4 accent-[var(--accent)]" data-testid="app-accounts" />
            {tx('Des comptes, avec des droits différents', 'Accounts, with different rights')}
          </label>
          <p className={quiet}>{s.roles.length ? s.roles.map((r) => r.label).join(', ') : tx('Sans compte : qui ouvre l’application voit et change tout.', 'Without an account: whoever opens the application sees and changes everything.')}</p>
        </div>
        <label className={label}>
          {tx('Ce qu’elle ne fera pas, une ligne chacun', 'What it will not do, one line each')}
          <textarea value={s.out.join('\n')} rows={3} onChange={(e) => setS({ ...s, out: e.target.value.split('\n') })} className={`${field} mt-1.5 resize-y`} />
        </label>
      </div>
      {s.choices.length > 0 && (
        <div className="space-y-1">
          <h3 className={label}>{tx('Pourquoi ces choix', 'Why these choices')}</h3>
          <ul className="space-y-1 text-[13px] text-[var(--text-secondary)]">
            {s.choices.map((c, i) => (
              <li key={i}>
                <span className="text-[var(--text-primary)]">{c.what}</span>
                {c.why && ` : ${c.why}`} <span className="text-xs">({source(c.cites) || tx('choix de l’équipe, sans source', 'choice of the team, without a source')})</span>
              </li>
            ))}
          </ul>
        </div>
      )}
      <div className="space-y-1 border-t border-[var(--border-subtle)] pt-4">
        <label className="flex items-start gap-2 text-[13px] text-[var(--text-primary)]">
          <input type="checkbox" checked={network} onChange={(e) => setNetwork(e.target.checked)} className="mt-0.5 w-4 h-4 shrink-0 accent-[var(--accent)]" aria-describedby={`${id}-network`} data-testid="app-network" />
          {tx('Autoriser le téléchargement des paquets depuis registry.npmjs.org', 'Allow the packages to be downloaded from registry.npmjs.org')}
        </label>
        <p id={`${id}-network`} className={`${quiet} pl-6`}>
          {tx(
            'Une vingtaine de paquets connus, aux versions exactes (React et Vite), dans une boîte fermée, et rien vers un autre site. Une seule fois : ils servent ensuite à toutes vos applications. Sans cet accord, tout est écrit et testé, sauf les écrans.',
            'About twenty known packages, at exact versions (React and Vite), in a closed box, and nothing to another site. Only once: they then serve all your applications. Without this agreement, everything is written and tested, except the screens.'
          )}
        </p>
      </div>
      <label className={label}>
        {tx('Façon de construire', 'Way of building')}
        <select value={s.way || ''} onChange={(e) => setS({ ...s, way: (e.target.value || undefined) as Sheet['way'] })} className={`${field} mt-1.5 block !w-auto max-w-full`} data-testid="app-way">
          <option value="">{tx('Choisie par OpenLab, après un court essai du modèle', 'Chosen by OpenLab, after a short trial of the model')}</option>
          <option value="guided">{tx('Pas à pas : OpenLab fait l’ossature', 'Step by step: OpenLab makes the frame')}</option>
          <option value="supple">{tx('Plus souple : le modèle réfléchit davantage', 'More supple: the model thinks more')}</option>
          <option value="free">{tx('Libre : le modèle fait toute l’application', 'Free: the model makes the whole application')}</option>
        </select>
      </label>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className={`flex-1 basis-72 ${quiet}`}>
          {tx(
            'Une application pour cet ordinateur, avec sa base de données. Elle n’est pas faite pour être publiée telle quelle.',
            'An application for this computer, with its database. It is not made to be published as it is.'
          )}
        </p>
        {onClose && (
          <button type="button" onClick={onClose} className={btn.ghost}>
            {tx('Annuler', 'Cancel')}
          </button>
        )}
        <button type="button" disabled={busy || !ready} onClick={() => onAgree({ ...s, out: s.out.filter((x) => x.trim()) }, network)} className={btn.primary} data-testid="app-agree">
          <Check className="w-4 h-4" aria-hidden="true" /> {again ? tx('Construire la nouvelle version', 'Build the new version') : tx('Valider et construire', 'Validate and build')}
        </button>
      </div>
    </section>
  );
};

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

/** Read first, in one or two sentences; the exact fields and rules open below, and are changed only by who wants to. */
const Block: React.FC<{ title: string; hint?: string; say: React.ReactNode; lines?: React.ReactNode[]; open: boolean; onToggle: () => void; name: string; children: React.ReactNode }> = ({ title, hint, say, lines = [], open, onToggle, name, children }) => (
  <section className="space-y-1" data-testid={`app-${name}`}>
    <div className="flex items-start justify-between gap-2">
      <h3 className={`${label} pt-1.5`}>{title}</h3>
      <button type="button" onClick={onToggle} aria-expanded={open} className={`${btn.ghost} shrink-0 text-xs underline underline-offset-2`}>
        {open ? tx('Fermer', 'Close') : tx('Changer', 'Change')}
        <span className="sr-only"> {title}</span>
      </button>
    </div>
    {open ? (
      <div className="space-y-2">
        {hint && <p className={quiet}>{hint}</p>}
        {children}
      </div>
    ) : (
      <>
        <div className="text-[13px] text-[var(--text-primary)] break-words">{say}</div>
        {lines.length > 0 && (
          <Detail name={title}>
            <ul className="mt-1 space-y-1 pl-4 text-[13px] text-[var(--text-secondary)] break-words">
              {lines.map((l, i) => (
                <li key={i}>{l}</li>
              ))}
            </ul>
          </Detail>
        )}
      </>
    )}
  </section>
);

/** Closed by default: everything exact or technical is in one of these. */
const Detail: React.FC<{ name: string; more?: string; children: React.ReactNode }> = ({ name, more, children }) => (
  <details>
    <summary className={`cursor-pointer py-1 ${quiet}`}>
      {tx('Voir le détail', 'See the detail')}
      {more}
      {!more && <span className="sr-only"> : {name}</span>}
    </summary>
    {children}
  </details>
);

/** « Retard » in a sentence: « retard »; a name that starts in capitals stays as written. */
const low = (x: string) => (/^\p{Lu}(\p{Ll}|\s|['’])/u.test(x) ? x[0].toLowerCase() + x.slice(1) : x);
const listed = (names: string[]) => names.map((x) => x.trim()).filter(Boolean).map(low).join(', ');
const end = (x: string) => (/[.!?…]$/.test(x.trim()) ? x.trim() : `${x.trim()}.`);
const sentence = (start: string, names: string[]) => (listed(names) ? end(`${start}${listed(names)}`) : '');

/** The sheet in a few short sentences, written by the code: it follows every change. */
const summary = (s: Sheet, again?: boolean) => {
  const name = s.name.trim();
  const first = again ? tx('Voici la nouvelle version que je vais construire', 'Here is the new version I will build') : tx('Voici l’application que je vais construire', 'Here is the application I will build');
  return [
    name ? `${first}${tx(' : « ', ': “')}${name}${tx(' ».', '”.')}` : `${first}.`,
    s.goal.trim() ? end(`${tx('À quoi elle sert : ', 'What it is for: ')}${s.goal.trim()}`) : '',
    sentence(tx('Elle enregistrera : ', 'It will keep a record of: '), s.tables.map((t) => t.many)),
    sentence(tx('Elle calculera pour vous : ', 'It will work out for you: '), s.computed.map((x) => x.label)),
    sentence(tx('En l’ouvrant, vous verrez : ', 'When you open it, you will see: '), s.indicators.map((x) => x.label)),
  ].filter(Boolean);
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
      <summary className="cursor-pointer py-1">{tx(`Exemple : ${says[0]}`, `Example: ${says[0]}`)}</summary>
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
  /** How the one sentence starts. */
  starts: string;
  none: string;
  open: boolean;
  onToggle: () => void;
}> = ({ title, hint, name, list, tables, known, typed, most, onChange, starts, none, open, onToggle }) => {
  const set = (i: number, patch: Partial<AppPart>) => onChange(list.map((x, k) => (k === i ? { ...x, ...patch, says: undefined, was: undefined, asked: undefined } : x)));
  // The first of `says` repeats the person's own sentence when it was read again: it is not an example.
  const example = list.flatMap((x) => (x.says || []).slice(x.was ? 1 : 0))[0];
  return (
    <Block
      title={title}
      hint={hint}
      name={name}
      open={open}
      onToggle={onToggle}
      say={
        <>
          <p>{sentence(starts, list.map((x) => x.label)) || none}</p>
          {example && <p className={quiet}>{tx(`Exemple : ${example}`, `Example: ${example}`)}</p>}
          {list
            .filter((x) => x.asked)
            .map((x, i) => (
              <p key={i} className="text-[var(--warning)]">
                {said(x.label, tx('je n’ai pas trouvé d’exemple sûr : vérifiez cette phrase. ', 'I found no sure example: check this sentence. '))}
                {tx(`« ${inWords(x.how, known)} »`, `“${inWords(x.how, known)}”`)}
              </p>
            ))}
        </>
      }
      lines={list.map((x) => (
        <>
          {said(x.label, inWords(x.how, known))}
          {x.was && x.says && <p className="text-xs">{x.says[0]}</p>}
          <Examples says={x.says?.slice(x.was ? 1 : 0)} />
        </>
      ))}
    >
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
            onChange={(e) => set(i, { how: e.target.value })}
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

const may = (can: 'all' | 'write' | 'read') => (can === 'all' ? tx('peut tout faire', 'can do everything') : can === 'write' ? tx('peut ajouter et modifier', 'can add and change') : tx('peut seulement regarder', 'can only look'));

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
  /** Asks for a correction of the sheet, as it is on the screen. */
  onMend?: (said: string, sheet: Sheet) => void;
  onAsk?: (text: string, sheet: Sheet) => void;
  onClose?: () => void;
}> = ({ study, sheet, busy, again, onAgree, onMend, onAsk, onClose }) => {
  const [s, setS] = useState(sheet);
  const [network, setNetwork] = useState(true);
  const [opened, setOpened] = useState<Record<string, boolean>>(sheet.plain ? { tables: true } : {});
  const id = useId();
  const blocks = ['tables', 'rules', 'computed', 'actions', 'indicators', 'out'];
  const allOpen = blocks.every((k) => opened[k]);
  const block = (k: string) => ({ open: Boolean(opened[k]), onToggle: () => setOpened((o) => ({ ...o, [k]: !o[k] })) });
  /** The bar at the bottom never hides what has the keyboard. */
  const reveal = (e: React.FocusEvent<HTMLElement>) => {
    const bar = e.currentTarget.querySelector('[data-testid=app-bar]');
    const el = e.target;
    // After the browser's own scroll to what takes the focus.
    requestAnimationFrame(() => {
      if (bar && !bar.contains(el) && el.getBoundingClientRect().bottom > bar.getBoundingClientRect().top) el.scrollIntoView({ block: 'center' });
    });
  };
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
  const out = s.out.map((x) => x.trim()).filter(Boolean);
  const example = s.tables.find((t) => t.one.trim() && t.fields.some((f) => f.label.trim()));
  return (
    <section
      className={`${panel} bg-[var(--bg-main)] !border-[var(--accent)] p-4 space-y-5 text-left`}
      data-testid="app-sheet"
      aria-label={tx('Fiche de l’application', 'Sheet of the application')}
      onFocus={reveal}
    >
      <div className="space-y-2">
        <h2 className="text-xs font-medium text-[var(--text-secondary)]">
          {again ? tx('Changer la fiche : une nouvelle version', 'Change the sheet: a new version') : tx('Fiche de l’application : à vous de valider', 'Sheet of the application: yours to validate')}
        </h2>
        <div className="space-y-1 text-[15px] leading-6 text-[var(--text-primary)] break-words" data-testid="app-summary">
          {summary(s, again).map((x, i) => (
            <p key={i} className={i === 0 ? 'font-semibold' : ''}>
              {x}
            </p>
          ))}
        </div>
        {s.need && (
          <p className="text-[13px] text-[var(--text-primary)]" data-testid="app-need">
            <strong className="font-semibold">{tx('Votre besoin, compris ainsi : ', 'Your need, understood as: ')}</strong>
            {s.need}
          </p>
        )}
        {(s.remarks || []).length > 0 && (
          <div className="space-y-1 text-[13px]" data-testid="app-remarks">
            <h3 className={label}>{tx('Contradicteur : et si c’était faux ?', 'Contradictor: what if it were wrong?')}</h3>
            <ul className="space-y-1">
              {s.remarks!.map((r) => (
                <li key={r.what} className="flex flex-wrap items-baseline gap-x-2 text-[var(--text-primary)]">
                  <span className="min-w-0 flex-1 basis-72 break-words">{r.what}</span>
                  {onAsk && (
                    <button type="button" disabled={busy} onClick={() => onAsk(r.what, s)} className="min-h-6 underline" data-do="ask-remark">
                      {tx('Corriger', 'Correct')}
                    </button>
                  )}
                  <button type="button" disabled={busy} onClick={() => setS({ ...s, remarks: s.remarks!.filter((x) => x !== r) })} className="min-h-6 underline">
                    {tx('Laisser ainsi', 'Leave it')}
                  </button>
                </li>
              ))}
            </ul>
          </div>
        )}
        {study.report.build?.note && <p className="text-[13px] text-[var(--warning)]" data-testid="sheet-note">{study.report.build.note}</p>}
        {(study.report.build?.changed || []).length > 0 && (
          <div className="text-[13px] text-[var(--text-primary)]" data-testid="sheet-changed">
            <strong className="font-semibold">{tx('Ce qui change', 'What changes')}</strong>
            <ul className="list-disc pl-5">
              {study.report.build!.changed!.map((x) => (
                <li key={x}>{x}</li>
              ))}
            </ul>
          </div>
        )}
        {again && <p className={quiet}>{tx('Vos données sont gardées. Un champ retiré n’est plus montré, mais ce qui y était écrit reste dans le fichier.', 'Your data are kept. A field taken out is no longer shown, but what was written in it stays in the file.')}</p>}
        {s.plain && (
          <p role="alert" className="text-[13px] text-[var(--warning)]">
            {tx('Le modèle n’a pas su dire ce que votre sujet demande : cette fiche est générale. Changez-la avant de construire.', 'The model could not say what your subject needs: this sheet is general. Change it before you build.')}
          </p>
        )}
      </div>
      <div className="grid gap-3 md:grid-cols-[14rem_1fr]">
        <label className={label}>
          {tx('Son nom', 'Its name')}
          <input value={s.name} maxLength={40} onChange={(e) => setS({ ...s, name: e.target.value })} className={`${field} mt-1.5`} data-testid="app-name" />
        </label>
        <label className={label}>
          {tx('À quoi elle sert', 'What it is for')}
          <input value={s.goal} maxLength={300} onChange={(e) => setS({ ...s, goal: e.target.value })} className={`${field} mt-1.5`} />
        </label>
      </div>
      <Block
        title={tx('Les informations enregistrées', 'The information it keeps')}
        name="tables"
        {...block('tables')}
        say={
          <>
            <p>{sentence(tx('Elle garde la liste de ces éléments : ', 'It keeps a list of these: '), s.tables.map((t) => t.many))}</p>
            {example && (
              <p className={quiet}>
                {tx(`Exemple, pour chaque ${low(example.one)} : `, `Example, for each ${low(example.one)}: `)}
                {end(listed(example.fields.slice(0, 3).map((f) => f.label)))}
              </p>
            )}
          </>
        }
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
        title={tx('Ce que l’application vérifiera', 'What the application will check')}
        hint={tx('Ce qu’elle refuse, pour éviter une erreur.', 'What it refuses, to avoid a mistake.')}
        starts={tx('Elle vérifiera : ', 'It will check: ')}
        none={tx('Rien de particulier à vérifier.', 'Nothing special to check.')}
        {...block('rules')}
        name="rules"
        list={s.rules}
        tables={s.tables}
        known={s.tables}
        most={5}
        onChange={(rules) => setS({ ...s, rules })}
      />
      <Parts
        title={tx('Ce qu’elle calculera pour vous', 'What it will work out for you')}
        hint={tx('Une valeur que personne n’écrit : un retard, un reste, un total.', 'A value nobody writes: a delay, what is left, a total.')}
        starts={tx('Sans que vous l’écriviez, elle calculera : ', 'Without you writing it, it will work out: ')}
        none={tx('Aucun calcul.', 'No calculation.')}
        {...block('computed')}
        name="computed"
        list={s.computed}
        tables={s.tables}
        typed
        known={s.tables}
        most={5}
        onChange={(computed) => setS({ ...s, computed })}
      />
      <Parts
        title={tx('Les boutons dans l’application', 'The buttons in the application')}
        hint={tx('Ce qui se fait en un clic sur une ligne.', 'What is done in one click on a line.')}
        starts={tx('En un clic, vous pourrez : ', 'In one click, you will be able to: ')}
        none={tx('Pas de bouton spécial.', 'No special button.')}
        {...block('actions')}
        name="actions"
        list={s.actions}
        tables={s.tables}
        known={s.tables}
        most={5}
        onChange={(actions) => setS({ ...s, actions })}
      />
      <Parts
        title={tx('Ce que vous verrez en ouvrant l’application', 'What you will see when you open it')}
        hint={tx('Les chiffres du premier écran.', 'The figures of the first screen.')}
        starts={tx('Dès l’ouverture : ', 'As soon as it opens: ')}
        none={tx('Aucun chiffre sur le premier écran.', 'No figure on the first screen.')}
        {...block('indicators')}
        name="indicators"
        list={s.indicators}
        tables={null}
        typed
        known={s.tables}
        most={4}
        onChange={(indicators) => setS({ ...s, indicators })}
      />
      <Block
        title={tx('Ce qu’elle ne fera pas', 'What it will not do')}
        name="out"
        {...block('out')}
        say={
          <ul className="space-y-0.5">
            {out.map((x, i) => (
              <li key={i}>{end(x)}</li>
            ))}
            <li>{tx('Elle marche sur cet ordinateur. Elle n’est pas faite pour être mise sur Internet telle quelle.', 'It works on this computer. It is not made to be put on the Internet as it is.')}</li>
          </ul>
        }
      >
        <textarea
          value={s.out.join('\n')}
          rows={3}
          onChange={(e) => setS({ ...s, out: e.target.value.split('\n') })}
          aria-label={tx('Ce qu’elle ne fera pas, une ligne chacun', 'What it will not do, one line each')}
          className={`${field} resize-y`}
        />
        <p className={quiet}>{tx('Une chose par ligne.', 'One thing per line.')}</p>
      </Block>
      {(s.assumed || []).length > 0 && (
        <div className="space-y-1.5" data-testid="app-assumed">
          <h3 className={label}>{tx('Supposé par l’équipe, à vérifier', 'Supposed by the team, to be checked')}</h3>
          <p className={quiet}>{tx('Corrigez ce qui est faux : la fiche sera refaite et remontrée avant la construction.', 'Correct what is wrong: the sheet will be made again and shown to you before anything is built.')}</p>
          {s.assumed!.map((x, i) => (
            <input
              key={i}
              value={x.what}
              maxLength={200}
              aria-label={tx(`Supposition ${i + 1}`, `Supposition ${i + 1}`)}
              onChange={(e) => setS({ ...s, assumed: s.assumed!.map((y, k) => (k === i ? { what: e.target.value, asked: y.asked ?? y.what } : y)) })}
              className={field}
            />
          ))}
        </div>
      )}
      {(s.real || []).length > 0 && (
        <div className="space-y-1" data-testid="app-real">
          <h3 className={label}>{tx('Cas réels qui seront essayés', 'Real cases that will be tried')}</h3>
          <p className={quiet}>
            {tx(
              'Écrits d’après votre demande, sans voir les règles. S’il y a un écart, faites-le corriger, ou dites que c’est voulu.',
              'Written from your request, without seeing the rules. If there is a gap, have it corrected, or say that it is meant.'
            )}
          </p>
          <ul className="space-y-1.5 text-[13px] text-[var(--text-secondary)] break-words">
            {s.real!.map((x, i) => (
              <li key={`${i}${x.said}`} className="flex items-start gap-2">
                <span className="min-w-0 flex-1" title={x.words}>
                  {said(x.said, x.refused ? tx('à refuser', 'to be refused') : tx('à accepter', 'to be accepted'))}
                  {x.meant ? (
                    <span className="block text-xs">{tx('C’est voulu : accepté par vous.', 'It is meant: accepted by you.')}</span>
                  ) : (
                    x.gap && (
                      <span className="block space-y-1.5">
                        <span className="block text-[var(--warning)]">{tx(`Écart : ${x.gap}`, `Gap: ${x.gap}`)}</span>
                        <span className="flex flex-wrap gap-2">
                          {onMend && (
                            <button type="button" disabled={busy} onClick={() => onMend(x.said, s)} className={btn.secondary} data-do="mend">
                              {tx('Corriger', 'Correct')}
                            </button>
                          )}
                          <button type="button" disabled={busy} onClick={() => setS({ ...s, real: s.real!.map((y, k) => (k === i ? { ...y, meant: true } : y)) })} className={btn.ghost} data-do="meant">
                            {tx('C’est voulu', 'It is meant')}
                          </button>
                        </span>
                      </span>
                    )
                  )}
                </span>
                <button
                  type="button"
                  onClick={() => setS({ ...s, real: s.real!.filter((_, k) => k !== i) })}
                  aria-label={tx(`Retirer le cas « ${x.said} »`, `Remove the case “${x.said}”`)}
                  className="shrink-0 min-h-6 px-1 underline"
                >
                  {tx('Retirer', 'Remove')}
                </button>
              </li>
            ))}
          </ul>
        </div>
      )}
      {((s.refused || []).length > 0 || (s.clashes || []).length > 0) && (
        <div className="space-y-1" data-testid="app-refused">
          <h3 className={label}>{tx('Mis de côté : impossible avec ces informations', 'Set aside: not possible with this information')}</h3>
          <ul className="space-y-1 text-[13px] text-[var(--text-secondary)] break-words">
            {(s.clashes || []).map((x, i) => (
              <li key={`c${i}`} className="text-[var(--warning)]">
                {x.a === x.b ? tx(`« ${x.a} » refuserait tout ce que vous écrivez.`, `“${x.a}” would refuse everything you write.`) : tx(`« ${x.a} » et « ${x.b} » se contredisent : on ne peut pas respecter les deux.`, `“${x.a}” and “${x.b}” contradict each other: nothing can follow both.`)}
              </li>
            ))}
            {(s.refused || []).map((x, i) => (
              <li key={i}>{said(x.label, x.why)}</li>
            ))}
          </ul>
        </div>
      )}
      <div className="space-y-1">
        <label className="flex items-center gap-2 min-h-6 text-[13px] font-medium text-[var(--text-primary)]">
          <input type="checkbox" checked={s.roles.length > 0} onChange={(e) => setS({ ...s, roles: e.target.checked ? ACCOUNTS() : [] })} className="w-4 h-4 shrink-0 accent-[var(--accent)]" aria-describedby={`${id}-accounts`} data-testid="app-accounts" />
          {tx('Créer des comptes (chacun se connecte)', 'Create accounts (each person signs in)')}
        </label>
        <p id={`${id}-accounts`} className={`${quiet} pl-6`}>
          {s.roles.length ? tx('Avec des comptes : ce que chacun peut faire dépend de son compte.', 'With accounts: what each person can do depends on their account.') : tx('Sans comptes : tout le monde peut voir et modifier.', 'Without accounts: everyone can see and change everything.')}
        </p>
        {s.roles.length > 0 && (
          <ul className={`${quiet} pl-6`}>
            {s.roles.map((r, i) => (
              <li key={i}>{said(r.label, may(r.can))}</li>
            ))}
          </ul>
        )}
      </div>
      <div className="space-y-1">
        <label className="flex items-center gap-2 min-h-6 text-[13px] font-medium text-[var(--text-primary)]">
          <input type="checkbox" checked={network} onChange={(e) => setNetwork(e.target.checked)} className="w-4 h-4 shrink-0 accent-[var(--accent)]" aria-describedby={`${id}-network`} data-testid="app-network" />
          {tx('Télécharger les briques nécessaires pour construire l’application', 'Download the building blocks the application needs')}
        </label>
        <div className="pl-6">
          <p id={`${id}-network`} className={quiet}>
            {network
              ? tx('Elles viennent d’Internet, une seule fois, puis servent à toutes vos applications.', 'They come from the Internet, only once, then serve all your applications.')
              : tx('Sans elles : tout est écrit et testé, sauf les écrans.', 'Without them: everything is written and tested, except the screens.')}
          </p>
          <Detail name={tx('les briques', 'the building blocks')}>
            <p className={`mt-1 ${quiet}`}>
              {tx(
                'Une vingtaine de paquets connus, aux versions exactes (React et Vite), pris sur registry.npmjs.org, dans une boîte fermée, et rien vers un autre site. Sans cet accord, tout est écrit et testé, sauf les écrans.',
                'About twenty known packages, at exact versions (React and Vite), taken from registry.npmjs.org, in a closed box, and nothing to another site. Without this agreement, everything is written and tested, except the screens.'
              )}
            </p>
          </Detail>
        </div>
      </div>
      <Detail name={tx('réglages et raisons des choix', 'settings and reasons for the choices')} more={tx(' : réglages et raisons des choix', ': settings and reasons for the choices')}>
        <div className="mt-2 space-y-3">
          <label className={label}>
            {tx('Comment la construire', 'How to build it')}
            <select value={s.way || ''} onChange={(e) => setS({ ...s, way: (e.target.value || undefined) as Sheet['way'] })} className={`${field} mt-1.5 block !w-auto max-w-full`} data-testid="app-way">
              <option value="">{tx('Automatique : OpenLab choisit après un court essai', 'Automatic: OpenLab chooses after a short trial')}</option>
              <option value="guided">{tx('Pas à pas : OpenLab prépare la structure', 'Step by step: OpenLab prepares the structure')}</option>
              <option value="supple">{tx('Plus souple : le modèle réfléchit davantage', 'More supple: the model thinks more')}</option>
              <option value="free">{tx('Libre : le modèle fait toute l’application', 'Free: the model makes the whole application')}</option>
            </select>
          </label>
          {s.choices.length > 0 && (
            <div className="space-y-1">
              <h3 className={label}>{tx('Pourquoi ces choix', 'Why these choices')}</h3>
              <ul className="space-y-1 text-[13px] text-[var(--text-secondary)] break-words">
                {s.choices.map((c, i) => (
                  <li key={i}>
                    <span className="text-[var(--text-primary)]">{c.what}</span>
                    {c.why && ` : ${c.why}`} <span className="text-xs">({source(c.cites) || tx('choix de l’équipe, sans source', 'choice of the team, without a source')})</span>
                  </li>
                ))}
              </ul>
            </div>
          )}
        </div>
      </Detail>
      <div className="sticky -bottom-5 z-10 -mx-4 !-mb-4 flex flex-wrap items-center justify-end gap-2 rounded-b-[var(--radius-panel)] border-t border-[var(--border-subtle)] bg-[var(--bg-main)] px-4 py-3" data-testid="app-bar">
        <p className={`flex-1 basis-56 ${quiet}`}>
          {ready ? tx('Rien n’est construit avant votre accord.', 'Nothing is built before you agree.') : tx('Remplissez les cases vides pour pouvoir construire.', 'Fill in the empty boxes to be able to build.')}
        </p>
        {onClose && (
          <button type="button" onClick={onClose} className={btn.ghost}>
            {tx('Annuler', 'Cancel')}
          </button>
        )}
        <button type="button" onClick={() => setOpened(Object.fromEntries(blocks.map((k) => [k, !allOpen])))} aria-expanded={allOpen} className={btn.secondary} data-testid="app-change-all">
          {allOpen ? tx('Tout refermer', 'Close everything') : tx('Tout modifier', 'Change everything')}
        </button>
        <button type="button" disabled={busy || !ready} onClick={() => onAgree({ ...s, out: s.out.filter((x) => x.trim()) }, network)} className={btn.primary} data-testid="app-agree">
          <Check className="w-4 h-4" aria-hidden="true" /> {again ? tx('Construire la nouvelle version', 'Build the new version') : tx('Construire mon application', 'Build my application')}
        </button>
      </div>
    </section>
  );
};

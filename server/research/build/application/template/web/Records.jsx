// The records of a table: the list, with its search, its filters and its sort, and the page of one record.
import { useEffect, useState } from 'react';
import { show } from '../shared/show.mjs';
import { words } from '../shared/words.mjs';
import { texts } from './texts.mjs';
import { ask } from './api.js';
import { Field } from './Form.jsx';
import { Confirm, Dialog, Empty, Loading, Trouble, useAsk } from './parts.jsx';

const SIZE = 50;
const valueOf = (f, r) => ('_computed' in r && f.key in r._computed ? show(f, r._computed[f.key]) : show(f, r[f.key], r._labels?.[f.key]));

/** The actions of the business on one record. Some of them ask for a value first. */
export function Actions({ table, record, onDone, tell, small = false }) {
  const [open, setOpen] = useState(null);
  const [value, setValue] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const run = async (a, given) => {
    setBusy(true);
    setError('');
    try {
      await ask(`records/${table.key}/${record.id}/actions/${a.key}`, { method: 'POST', body: { value: given } });
      setOpen(null);
      setValue('');
      tell(`${a.label}${words.colon}${words.done}`);
      onDone();
    } catch (err) {
      if (a.ask) setError(err.fields?.value || err.message);
      else tell(err.message, true);
    }
    setBusy(false);
  };
  return (
    <>
      {record._actions.slice(0, small ? 1 : 9).map((a) => (
        <button
          key={a.key}
          type="button"
          className={small ? 'small' : 'main'}
          disabled={busy}
          aria-label={small ? `${a.label}, ${record._title}` : undefined}
          onClick={() => (a.ask ? setOpen(a) : run(a))}
        >
          {a.label}
        </button>
      ))}
      {open && (
        <Dialog title={open.label} onClose={() => setOpen(null)}>
          <form
            noValidate
            onSubmit={(e) => {
              e.preventDefault();
              void run(open, value);
            }}
          >
            <Field field={{ required: true, ...open.ask, key: 'value' }} prefix="ask" value={value} error={error} onChange={setValue} />
            <div className="row end">
              <button type="button" onClick={() => setOpen(null)}>
                {words.cancel}
              </button>
              <button type="submit" className="main" disabled={busy}>
                {words.confirm}
              </button>
            </div>
          </form>
        </Dialog>
      )}
    </>
  );
}

/** Lines on a wide screen, cards on a phone: the same markup, each cell says its column. */
export function Lines({ table, rows, go, tell, onDone, can, columns }) {
  return (
    <table className="lines">
      <thead>
        <tr>
          {columns.map((c) => (
            <th key={c.key} scope="col" className={['number', 'money'].includes(c.type) ? 'right' : ''}>
              {c.label}
            </th>
          ))}
          <th scope="col">
            <span className="hidden">{words.actions}</span>
          </th>
        </tr>
      </thead>
      <tbody>
        {rows.map((r) => (
          <tr key={r.id}>
            {columns.map((c, i) => (
              <td key={c.key} data-label={c.label} className={['number', 'money'].includes(c.type) ? 'right' : ''}>
                {i === 0 ? (
                  <a href={`#/${table.key}/${r.id}`}>{valueOf(c, r) || r._title}</a>
                ) : c.type === 'choice' && r[c.key] ? (
                  <span className={`tag t${c.choices.indexOf(r[c.key]) % 6}`}>{r[c.key]}</span>
                ) : (
                  valueOf(c, r) || <span className="quiet">–</span>
                )}
              </td>
            ))}
            <td className="right">
              {can('write') && <Actions table={table} record={r} onDone={onDone} tell={tell} small />}{' '}
              {!(can('write') && r._actions.length) && (
                <button type="button" className="small" aria-label={`${words.open}, ${r._title}`} onClick={() => go(`${table.key}/${r.id}`)}>
                  {words.open}
                </button>
              )}
            </td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}
/** What a list shows first: the name, what is computed, then the other fields. */
export const columnsOf = (table) => {
  const name = table.fields.find((f) => f.key === table.title);
  const rest = table.fields.filter((f) => f !== name && f.type !== 'long');
  return [name, ...rest.slice(0, 4), ...table.computed.slice(0, 3)];
};

export function List({ table, tables, title, go, tell, can }) {
  const [typed, setTyped] = useState('');
  const [q, setQ] = useState('');
  const [is, setIs] = useState({});
  const [sort, setSort] = useState('');
  const [page, setPage] = useState(0);
  useEffect(() => {
    const t = setTimeout(() => (setQ(typed), setPage(0)), 200);
    return () => clearTimeout(t);
  }, [typed]);
  const [key, dir] = sort.split(' ');
  const params = new URLSearchParams({ q, sort: key, dir: dir || 'asc', page: String(page), ...Object.fromEntries(Object.entries(is).map(([k, v]) => [`is.${k}`, v])) });
  const { data, error, again } = useAsk(`records/${table.key}?${params}`);
  const filters = table.fields.filter((f) => ['choice', 'link', 'yesno'].includes(f.type)).slice(0, 3);
  const asked = Boolean(q || Object.values(is).some(Boolean));
  const add = can('write') && (
    <button type="button" className="main" onClick={() => go(`${table.key}/new`)} data-do="add">
      {texts[table.key]?.add || `${words.add}${words.colon}${table.one}`}
    </button>
  );
  return (
    <section data-screen={title}>
      <div className="head">
        <div>
          <h1>{title}</h1>
          {texts[table.key]?.intro && <p className="quiet">{texts[table.key].intro}</p>}
        </div>
        {add}
      </div>
      <div className="tools" role="search">
        <label>
          {words.search}
          <input type="search" value={typed} onChange={(e) => setTyped(e.target.value)} data-do="search" />
        </label>
        {filters.map((f) => (
          <Filter key={f.key} field={f} value={is[f.key] || ''} onChange={(v) => (setIs({ ...is, [f.key]: v }), setPage(0))} />
        ))}
        <label>
          {words.sortBy}
          <select value={sort} onChange={(e) => (setSort(e.target.value), setPage(0))}>
            <option value="">{words.lastAdded}</option>
            {table.fields
              .filter((f) => f.type !== 'long')
              .flatMap((f) => [
                <option key={f.key} value={`${f.key} asc`}>{`${f.label} ↑`}</option>,
                <option key={`${f.key}-`} value={`${f.key} desc`}>{`${f.label} ↓`}</option>,
              ])}
          </select>
        </label>
      </div>
      {error ? (
        <Trouble error={error} again={again} />
      ) : !data ? (
        <Loading />
      ) : !data.total ? (
        asked ? (
          <Empty title={words.noMatch}>
            <button type="button" onClick={() => (setTyped(''), setQ(''), setIs({}))}>
              {words.showAll}
            </button>
          </Empty>
        ) : (
          <Empty title={texts[table.key]?.empty || words.nothingYet(table.many)}>{add}</Empty>
        )
      ) : (
        <>
          <p className="quiet" role="status" data-total={data.total}>
            {data.total} {data.total > 1 ? table.many : table.one}
          </p>
          <Lines table={table} tables={tables} rows={data.rows} go={go} tell={tell} onDone={again} can={can} columns={columnsOf(table)} />
          {data.total > SIZE && (
            <div className="row">
              <button type="button" disabled={!page} onClick={() => setPage(page - 1)}>
                {words.before}
              </button>
              <span className="quiet">
                {page * SIZE + 1}–{Math.min(data.total, (page + 1) * SIZE)} / {data.total}
              </span>
              <button type="button" disabled={(page + 1) * SIZE >= data.total} onClick={() => setPage(page + 1)}>
                {words.after}
              </button>
            </div>
          )}
        </>
      )}
    </section>
  );
}
function Filter({ field, value, onChange }) {
  const linked = useAsk(field.type === 'link' ? `choices/${field.to}` : 'health');
  const list = field.type === 'choice' ? field.choices.map((c) => [c, c]) : field.type === 'yesno' ? [['1', words.yes], ['0', words.no]] : (linked.data?.choices || []).map((c) => [c.id, c.label]);
  return (
    <label>
      {field.label}
      <select value={value} onChange={(e) => onChange(e.target.value)}>
        <option value="">{words.all}</option>
        {list.map(([v, l]) => (
          <option key={v} value={v}>
            {l}
          </option>
        ))}
      </select>
    </label>
  );
}

export function One({ table, tables, id, go, tell, can }) {
  const { data, error, again } = useAsk(`records/${table.key}/${id}`);
  const [asking, setAsking] = useState(false);
  const [busy, setBusy] = useState(false);
  const [refused, setRefused] = useState('');
  if (error) return <Trouble error={error} again={again} />;
  if (!data) return <Loading />;
  const r = data.record;
  const remove = async () => {
    setBusy(true);
    try {
      await ask(`records/${table.key}/${id}`, { method: 'DELETE' });
      tell(words.removed);
      go(table.key);
    } catch (err) {
      setRefused(err.message);
      setBusy(false);
    }
  };
  return (
    <section data-screen={`${words.sheet}${words.colon}${table.many}`}>
      <p>
        <a href={`#/${table.key}`}>← {table.many}</a>
      </p>
      <div className="head">
        <h1>
          {r._title} {r.is_example ? <span className="tag">{words.example}</span> : null}
        </h1>
        {can('write') && (
          <div className="row">
            <Actions table={table} record={r} onDone={again} tell={tell} />
            <button type="button" onClick={() => go(`${table.key}/${id}/change`)} data-do="change">
              {words.change}
            </button>
            <button type="button" onClick={() => (setRefused(''), setAsking(true))} data-do="remove">
              {words.remove}
            </button>
          </div>
        )}
      </div>
      <dl className="card facts">
        {[...table.fields, ...table.computed].map((f) => (
          <div key={f.key} className={f.type === 'long' ? 'whole' : ''}>
            <dt>{f.label}</dt>
            <dd>
              {f.type === 'link' && r[f.key] ? <a href={`#/${f.to}/${r[f.key]}`}>{r._labels[f.key]}</a> : valueOf(f, r) || <span className="quiet">–</span>}
            </dd>
          </div>
        ))}
      </dl>
      {data.holds.map((h) => {
        const t = tables.find((x) => x.key === h.table);
        const start = `${t.key}/new?${h.field}=${id}`;
        return (
          <section key={`${h.table}-${h.field}`} className="held">
            <div className="head">
              <h2>
                {t.many} <span className="quiet">({h.total})</span>
              </h2>
              {can('write') && (
                <button type="button" onClick={() => go(start)}>
                  {texts[t.key]?.add || `${words.add}${words.colon}${t.one}`}
                </button>
              )}
            </div>
            {h.rows.length ? (
              <Lines table={t} rows={h.rows} go={go} tell={tell} onDone={again} can={can} columns={columnsOf(t).filter((c) => c.key !== h.field)} />
            ) : (
              <p className="quiet">{words.nothingYet(t.many)}</p>
            )}
          </section>
        );
      })}
      {asking && (
        <Confirm title={`${words.remove}${words.colon}${r._title}`} text={words.sure} yes={words.removeYes} busy={busy} error={refused} onYes={remove} onClose={() => setAsking(false)} />
      )}
    </section>
  );
}

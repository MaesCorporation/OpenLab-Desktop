// The form of a record. It refuses at once what app.json does not allow; the server checks it again, with the rules of the business.
import { useEffect, useState } from 'react';
import { check, MAX, validate } from '../shared/validate.mjs';
import { words } from '../shared/words.mjs';
import { ask } from './api.js';
import { Loading, Trouble, useAsk } from './parts.jsx';

function Link({ field, id, value, onChange, described, invalid, can, go }) {
  const { data, error } = useAsk(`choices/${field.to}`);
  if (error) return <p className="wrong">{error.message}</p>;
  if (!data) return <Loading />;
  return (
    <>
      <select id={id} value={value ?? ''} onChange={(e) => onChange(e.target.value)} aria-describedby={described} aria-invalid={invalid} required={field.required}>
        <option value="">{words.choose}</option>
        {data.choices.map((c) => (
          <option key={c.id} value={c.id}>
            {c.label}
          </option>
        ))}
      </select>
      {!data.choices.length && can && (
        <button type="button" className="plain" onClick={() => go(`${field.to}/new`)}>
          {words.nothingToChoose}
        </button>
      )}
    </>
  );
}

/** One field, with its label, its error, and the right keyboard on a phone. */
export function Field({ field, value, error, onChange, prefix = 'f', can, go }) {
  const id = `${prefix}-${field.key}`;
  const described = error ? `${id}-error` : undefined;
  const common = { id, 'aria-describedby': described, 'aria-invalid': Boolean(error), required: field.required };
  const set = (e) => onChange(e.target.value);
  if (field.type === 'yesno')
    return (
      <label className="tick" htmlFor={id}>
        <input id={id} type="checkbox" checked={Boolean(value)} onChange={(e) => onChange(e.target.checked)} /> {field.label}
      </label>
    );
  return (
    <div className={`field ${field.type === 'long' ? 'whole' : ''}`}>
      <label htmlFor={id}>
        {field.label}
        {field.required && <span className="quiet"> {words.required}</span>}
      </label>
      {field.type === 'choice' ? (
        <select {...common} value={value ?? ''} onChange={set}>
          <option value="">{words.choose}</option>
          {field.choices.map((c) => (
            <option key={c}>{c}</option>
          ))}
        </select>
      ) : field.type === 'link' ? (
        <Link field={field} id={id} value={value} onChange={onChange} described={described} invalid={Boolean(error)} can={can} go={go} />
      ) : field.type === 'long' ? (
        <textarea {...common} rows={4} maxLength={MAX.long} value={value ?? ''} onChange={set} />
      ) : ['number', 'money'].includes(field.type) ? (
        <input {...common} inputMode="decimal" autoComplete="off" value={value ?? ''} onChange={set} />
      ) : (
        <input {...common} type={['date', 'time'].includes(field.type) ? field.type : 'text'} maxLength={field.type === 'text' ? MAX.text : undefined} autoComplete="off" value={value ?? ''} onChange={set} />
      )}
      {error && (
        <p id={`${id}-error`} className="wrong">
          {error}
        </p>
      )}
    </div>
  );
}

export function Form({ table, id, start, go, tell, can }) {
  const old = useAsk(id ? `records/${table.key}/${id}` : 'health');
  const [values, setValues] = useState(id ? null : start);
  const [errors, setErrors] = useState({});
  const [busy, setBusy] = useState(false);
  const record = id && old.fresh ? old.data?.record : null;
  useEffect(() => {
    if (record) setValues(record);
  }, [record]);
  if (id && old.error) return <Trouble error={old.error} again={old.again} />;
  if (!values) return <Loading />;
  const back = () => go(id ? `${table.key}/${id}` : table.key);
  const save = async (e) => {
    e.preventDefault();
    const { errors: wrong } = validate(table, values);
    setErrors(wrong);
    const first = table.fields.find((f) => wrong[f.key]);
    if (first) return document.getElementById(`f-${first.key}`)?.focus();
    setBusy(true);
    try {
      const body = Object.fromEntries(table.fields.map((f) => [f.key, values[f.key] ?? null]));
      const { record: saved } = await ask(`records/${table.key}${id ? `/${id}` : ''}`, { method: id ? 'PUT' : 'POST', body });
      tell(id ? words.changed : words.added);
      go(`${table.key}/${saved.id}`);
    } catch (err) {
      setErrors(err.fields || { _: err.message });
      setBusy(false);
    }
  };
  const change = (f) => (v) => {
    setValues({ ...values, [f.key]: v });
    if (errors[f.key]) setErrors({ ...errors, [f.key]: check(f, v).error });
  };
  return (
    <section data-screen={`${words.form}${words.colon}${table.many}`}>
      <h1>{id ? `${words.change}${words.colon}${values._title || ''}` : `${words.add}${words.colon}${table.one}`}</h1>
      {/* noValidate: the errors are said beside each field, in the language of the application. */}
      <form onSubmit={save} noValidate className="card">
        {errors._ && (
          <p className="wrong" role="alert">
            {errors._}
          </p>
        )}
        <div className="fields">
          {table.fields.map((f) => (
            <Field key={f.key} field={f} value={values[f.key]} error={errors[f.key]} onChange={change(f)} can={can('write')} go={go} />
          ))}
        </div>
        <div className="row end">
          <button type="button" onClick={back}>
            {words.cancel}
          </button>
          <button type="submit" className="main" disabled={busy} data-do="save">
            {busy ? words.saving : words.save}
          </button>
        </div>
      </form>
    </section>
  );
}

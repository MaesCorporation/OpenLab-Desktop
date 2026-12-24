// Coming in, and who may do it: only there when the application has roles.
import { useState } from 'react';
import { words } from '../shared/words.mjs';
import { ask } from './api.js';
import { Confirm, Loading, Trouble, useAsk } from './parts.jsx';

const Line = ({ id, label, ...more }) => (
  <div className="field">
    <label htmlFor={id}>{label}</label>
    <input id={id} required {...more} />
  </div>
);

/** The first time, the person who opens it makes the account that can do everything: there is no password known in advance. */
export function Door({ name, first, onIn }) {
  const [who, setWho] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const enter = async (e) => {
    e.preventDefault();
    setBusy(true);
    try {
      await ask(first ? 'first' : 'sign-in', { method: 'POST', body: { name: who, password } });
      onIn();
    } catch (err) {
      setError(err.message);
      setBusy(false);
    }
  };
  return (
    <main className="door" data-screen={words.signIn}>
      <h1>{name}</h1>
      <p className="quiet">{first ? words.firstPerson : words.signInWhy}</p>
      <form onSubmit={enter} noValidate className="card">
        {error && (
          <p className="wrong" role="alert">
            {error}
          </p>
        )}
        <Line id="who" label={words.yourName} autoComplete="username" value={who} onChange={(e) => setWho(e.target.value)} />
        <Line id="password" label={words.password} type="password" autoComplete={first ? 'new-password' : 'current-password'} value={password} onChange={(e) => setPassword(e.target.value)} />
        <button type="submit" className="main" disabled={busy} data-do="enter">
          {first ? words.createAccount : words.signIn}
        </button>
      </form>
    </main>
  );
}

export function People({ roles, me, tell }) {
  const { data, error, again } = useAsk('people');
  const blank = { name: '', password: '', role: roles.at(-1).key };
  const [one, setOne] = useState(blank);
  const [wrong, setWrong] = useState('');
  const [leaving, setLeaving] = useState(null);
  if (error) return <Trouble error={error} again={again} />;
  if (!data) return <Loading />;
  const add = async (e) => {
    e.preventDefault();
    try {
      await ask('people', { method: 'POST', body: one });
      setOne(blank);
      setWrong('');
      tell(words.added);
      again();
    } catch (err) {
      setWrong(err.message);
    }
  };
  const remove = async () => {
    try {
      await ask(`people/${leaving.id}`, { method: 'DELETE' });
      setLeaving(null);
      tell(words.removed);
      again();
    } catch (err) {
      setWrong(err.message);
      setLeaving(null);
    }
  };
  const set = (k) => (e) => setOne({ ...one, [k]: e.target.value });
  return (
    <section data-screen={words.people}>
      <h1>{words.people}</h1>
      <ul className="card names">
        {data.people.map((p) => (
          <li key={p.id} className="row">
            <strong>{p.name}</strong> <span className="tag">{roles.find((r) => r.key === p.role)?.label}</span>
            {p.id !== me.id && (
              <button type="button" className="small" onClick={() => setLeaving(p)} aria-label={`${words.remove}, ${p.name}`}>
                {words.remove}
              </button>
            )}
          </li>
        ))}
      </ul>
      <h2>{words.addPerson}</h2>
      <form onSubmit={add} noValidate className="card">
        {wrong && (
          <p className="wrong" role="alert">
            {wrong}
          </p>
        )}
        <div className="fields">
          <Line id="p-name" label={words.theirName} autoComplete="off" value={one.name} onChange={set('name')} />
          <Line id="p-password" label={words.password} type="password" autoComplete="new-password" value={one.password} onChange={set('password')} />
          <div className="field">
            <label htmlFor="p-role">{words.role}</label>
            <select id="p-role" value={one.role} onChange={set('role')}>
              {roles.map((r) => (
                <option key={r.key} value={r.key}>
                  {r.label} ({words.can[r.can]})
                </option>
              ))}
            </select>
          </div>
        </div>
        <div className="row end">
          <button type="submit" className="main">
            {words.addPerson}
          </button>
        </div>
      </form>
      {leaving && <Confirm title={`${words.remove}${words.colon}${leaving.name}`} text={words.personGone} yes={words.removeYes} onYes={remove} onClose={() => setLeaving(null)} />}
    </section>
  );
}

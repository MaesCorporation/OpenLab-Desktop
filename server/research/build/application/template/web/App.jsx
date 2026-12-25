// The frame around the screens: the menu, the messages, and which screen an address leads to.
import { useCallback, useEffect, useState } from 'react';
import { words } from '../shared/words.mjs';
import { ask } from './api.js';
import { Agenda } from './Agenda.jsx';
import { Form } from './Form.jsx';
import { Home } from './Home.jsx';
import { Loading, Trouble, useAsk } from './parts.jsx';
import { Door, People } from './People.jsx';
import { List, One } from './Records.jsx';

const RANK = { read: 1, write: 2, all: 3 };
const here = () => window.location.hash.replace(/^#\/?/, '');
const go = (to) => {
  window.location.hash = `/${to}`;
};

export function App() {
  const { data, error, again } = useAsk('app');
  const [place, setPlace] = useState(here);
  const [said, setSaid] = useState(null);
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    const on = () => {
      setPlace(here());
      document.getElementById('main')?.focus({ preventScroll: true });
      window.scrollTo(0, 0);
    };
    window.addEventListener('hashchange', on);
    return () => window.removeEventListener('hashchange', on);
  }, []);
  // What was added or deleted elsewhere changes the first screen: asked again when it is opened.
  useEffect(() => again(), [place, again]);
  const tell = useCallback((text, bad = false) => setSaid({ text, bad, at: Date.now() }), []);
  useEffect(() => {
    if (!said) return undefined;
    const t = setTimeout(() => setSaid(null), 6000);
    return () => clearTimeout(t);
  }, [said]);

  if (error) return <Trouble error={error} again={again} />;
  if (!data) return <Loading />;
  if (data.closed) return <Door name={data.name} first={data.closed === 'first'} onIn={again} />;
  const { app, person, examples, empty } = data;
  const can = (what) => !app.roles.length || RANK[person?.can] >= RANK[what];
  const [path, search = ''] = place.split('?');
  const [a = '', b, c] = path.split('/');
  const screen = app.screens.find((s) => s.key === a) || (a ? null : app.screens[0]);
  const table = app.tables.find((t) => t.key === (screen?.table || a));
  const shared = { go, tell, can };
  const drop = async () => {
    setBusy(true);
    try {
      const { left } = await ask('examples', { method: 'DELETE' });
      tell(left ? words.examplesLeft(left) : words.examplesOut);
      again();
      go('');
    } catch (err) {
      tell(err.message, true);
    }
    setBusy(false);
  };
  const leave = async () => {
    await ask('sign-out', { method: 'POST' }).catch(() => {});
    go('');
    again();
  };
  const start = Object.fromEntries(new URLSearchParams(search));
  let content;
  if (a === 'people' && app.roles.length && can('all')) content = <People roles={app.roles} me={person} tell={tell} />;
  else if (screen?.kind === 'home') content = <Home key={examples} app={app} title={screen.title} empty={empty} onChange={again} {...shared} />;
  else if (screen?.kind === 'agenda') content = <Agenda table={table} title={screen.title} day={screen.day} time={screen.time} {...shared} />;
  else if (table && b === 'new' && can('write')) content = <Form key={place} table={table} start={start} {...shared} />;
  else if (table && c === 'change' && can('write')) content = <Form key={place} table={table} id={b} {...shared} />;
  else if (table && b) content = <One key={place} table={table} tables={app.tables} id={b} {...shared} />;
  else if (table) content = <List key={`${a}${examples}`} table={table} tables={app.tables} title={screen?.title || table.many} {...shared} />;
  else
    content = (
      <section>
        <h1>{words.gone}</h1>
        <a href="#/">{app.screens[0].title}</a>
      </section>
    );
  const link = (key, title) => (
    <a key={key} href={`#/${key}`} aria-current={(a || app.screens[0].key) === key ? 'page' : undefined}>
      {title}
    </a>
  );
  return (
    <>
      <a className="skip" href="#main" onClick={(e) => (e.preventDefault(), document.getElementById('main').focus())}>
        {words.skip}
      </a>
      <header>
        <div className="inside">
          <strong className="name">{app.name}</strong>
          <nav aria-label={words.menu}>
            {app.screens.map((s) => link(s.key, s.title))}
            {app.roles.length > 0 && can('all') && link('people', words.people)}
          </nav>
        </div>
      </header>
      {examples > 0 && (
        <div className="examples" role="note">
          <div className="inside row">
            <span>{words.examplesHere(examples)}</span>
            {can('all') && (
              <button type="button" className="small" disabled={busy} onClick={drop}>
                {words.examplesDrop}
              </button>
            )}
          </div>
        </div>
      )}
      <main id="main" tabIndex={-1}>
        {content}
      </main>
      <div className={`said ${said?.bad ? 'bad' : ''}`} role="status">
        {said?.text}
      </div>
      <footer>
        <div className="inside row">
          <span className="quiet">{words.where}</span>
          {can('all') && (
            <a href="/api/backup" download>
              {words.backup}
            </a>
          )}
          {person && (
            <button type="button" className="plain" onClick={leave}>
              {words.signOut} ({person.name})
            </button>
          )}
        </div>
      </footer>
    </>
  );
}

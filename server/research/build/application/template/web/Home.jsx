// The first screen: the figures of the business, what comes next, and a way to begin when there is nothing yet.
import { useState } from 'react';
import { show } from '../shared/show.mjs';
import { words } from '../shared/words.mjs';
import { texts } from './texts.mjs';
import { ask } from './api.js';
import { Empty, Loading, Trouble, useAsk } from './parts.jsx';
import { columnsOf, Lines } from './Records.jsx';
import { dayIn } from './Agenda.jsx';

export function Home({ app, title, empty, go, tell, can, onChange }) {
  const { data, error, again } = useAsk('home');
  const [busy, setBusy] = useState(false);
  const agenda = app.screens.find((s) => s.kind === 'agenda');
  const main = app.tables.find((t) => t.key === (agenda?.table || app.main));
  const examples = async () => {
    setBusy(true);
    try {
      const { added } = await ask('examples', { method: 'POST' });
      tell(words.examplesIn(added));
      onChange();
      again();
    } catch (err) {
      tell(err.message, true);
    }
    setBusy(false);
  };
  return (
    <section data-screen={title}>
      <h1>{title}</h1>
      <p className="quiet">{texts.home?.intro || app.goal}</p>
      {error ? (
        <Trouble error={error} again={again} />
      ) : !data ? (
        <Loading />
      ) : (
        <>
          {!empty && data.figures.length > 0 && (
            <dl className="figures">
              {data.figures.map((f) => (
                <div key={f.label} className="card">
                  <dt>{f.label}</dt>
                  <dd>{show(f, f.value) || '–'}</dd>
                </div>
              ))}
            </dl>
          )}
          {empty ? (
            <Empty title={words.begin}>
              <div className="row middle">
                {can('write') &&
                  app.order.slice(0, 2).map((k) => {
                    const t = app.tables.find((x) => x.key === k);
                    return (
                      <button key={k} type="button" className="main" onClick={() => go(`${k}/new`)}>
                        {texts[k]?.add || `${words.add}${words.colon}${t.one}`}
                      </button>
                    );
                  })}
                {can('all') && (
                  <button type="button" disabled={busy} onClick={examples} data-do="examples">
                    {words.loadExamples}
                  </button>
                )}
              </div>
              <p className="quiet">{words.examplesWhy}</p>
            </Empty>
          ) : (
            <Next app={app} table={main} day={agenda?.day} go={go} tell={tell} can={can} onDone={again} />
          )}
        </>
      )}
    </section>
  );
}

function Next({ table, day, go, tell, can, onDone }) {
  const query = day ? `day=${day}&from=${dayIn(0)}&sort=${day}&dir=asc` : '';
  const { data, again } = useAsk(`records/${table.key}?${query}`);
  if (!data) return <Loading />;
  return (
    <section className="held">
      <h2>{day ? `${words.next}${words.colon}${table.many}` : `${words.last}${words.colon}${table.many}`}</h2>
      {data.rows.length ? (
        <Lines table={table} rows={data.rows.slice(0, 6)} go={go} tell={tell} can={can} onDone={() => (again(), onDone())} columns={columnsOf(table)} />
      ) : (
        <p className="quiet">{day ? words.nothingNext : words.nothingYet(table.many)}</p>
      )}
      <p>
        <a href={`#/${table.key}`}>{words.seeAll(table.many)}</a>
      </p>
    </section>
  );
}

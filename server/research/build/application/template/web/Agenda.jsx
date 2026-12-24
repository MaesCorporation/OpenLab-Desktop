// A week at a glance: each record on its day.
import { useState } from 'react';
import { locale, words } from '../shared/words.mjs';
import { Loading, Trouble, useAsk } from './parts.jsx';

const DAY = 86_400_000;
const iso = (d) => new Date(d.getTime() - d.getTimezoneOffset() * 60_000).toISOString().slice(0, 10);
export const dayIn = (n) => iso(new Date(Date.now() + n * DAY));
const said = (day, how) => new Date(`${day}T00:00:00Z`).toLocaleDateString(locale, { timeZone: 'UTC', ...how });

export function Agenda({ table, title, day, time, go, can }) {
  const [week, setWeek] = useState(0);
  const [now] = useState(() => ({ today: dayIn(0), sinceMonday: (new Date().getDay() + 6) % 7 }));
  const days = Array.from({ length: 7 }, (_, i) => dayIn(week * 7 + i - now.sinceMonday));
  const { data, error, again } = useAsk(`records/${table.key}?day=${day}&from=${days[0]}&to=${days[6]}&sort=${time || day}&dir=asc`);
  // Its day is already said by its place: here, what it is and what it is linked to.
  const own = table.fields.find((f) => f.key === table.title);
  const named = table.fields.find((f) => f.type === 'text');
  const nameOf = (r) => [own.type === 'text' && r._title, ...Object.values(r._labels), named && named !== own && r[named.key]].filter(Boolean).slice(0, 3).join(' · ') || r._title;
  return (
    <section data-screen={title}>
      <div className="head">
        <div>
          <h1>{title}</h1>
          <p className="quiet" role="status">
            {said(days[0], { day: 'numeric', month: 'long' })} – {said(days[6], { day: 'numeric', month: 'long', year: 'numeric' })}
          </p>
        </div>
        <div className="row">
          <button type="button" onClick={() => setWeek(week - 1)}>
            {words.weekBefore}
          </button>
          <button type="button" disabled={!week} onClick={() => setWeek(0)}>
            {words.thisWeek}
          </button>
          <button type="button" onClick={() => setWeek(week + 1)}>
            {words.weekAfter}
          </button>
        </div>
      </div>
      {error ? (
        <Trouble error={error} again={again} />
      ) : !data ? (
        <Loading />
      ) : (
        <ol className="week">
          {days.map((d) => (
            <li key={d} className={d === now.today ? 'today' : ''}>
              <h2>
                {said(d, { weekday: 'long' })} <span className="quiet">{said(d, { day: 'numeric', month: 'short' })}</span>
              </h2>
              {data.rows
                .filter((r) => r[day] === d)
                .map((r) => (
                  <button key={r.id} type="button" className="event" onClick={() => go(`${table.key}/${r.id}`)}>
                    {time && r[time] && <strong>{r[time]} </strong>}
                    {nameOf(r)}
                  </button>
                ))}
              {can('write') && (
                <button type="button" className="plain" onClick={() => go(`${table.key}/new?${day}=${d}`)} aria-label={`${words.add}, ${said(d, { weekday: 'long', day: 'numeric', month: 'long' })}`}>
                  + {words.add}
                </button>
              )}
            </li>
          ))}
        </ol>
      )}
    </section>
  );
}

// A small chart of a table: bars, lines or parts of a whole. The table beside it holds the same figures.
import React, { useState } from 'react';
import type { FileChart } from '../../types';
import { tx } from '../../i18n';

/** Beyond, colours would no longer be told apart. */
export const MAX_SERIES = 6;
const MAX_POINTS = 60;
const W = 560;
const H = 260;
const PAD = { top: 12, right: 14, bottom: 34, left: 56 };
const colour = (i: number) => `var(--series-${(i % MAX_SERIES) + 1})`;
const say = (v: number | null) => (v === null ? '—' : v.toLocaleString(tx('fr-FR', 'en-US'), { maximumFractionDigits: 2 }));
const short = (v: number) => v.toLocaleString(tx('fr-FR', 'en-US'), { notation: 'compact', maximumFractionDigits: 1 });

/** Round values for the axis, zero among them. */
function steps(low: number, high: number) {
  const raw = (high - low || 1) / 4;
  const tens = 10 ** Math.floor(Math.log10(raw));
  const step = [1, 2, 2.5, 5, 10].find((k) => k * tens >= raw)! * tens;
  const out: number[] = [];
  for (let v = Math.floor(low / step) * step; v <= high + step * 0.999; v += step) out.push(Number(v.toPrecision(12)));
  return out;
}

export const Chart: React.FC<{ chart: FileChart }> = ({ chart }) => {
  const [at, setAt] = useState<number | null>(null);
  const series = chart.series.slice(0, chart.kind === 'pie' ? 1 : MAX_SERIES).map((s) => ({ ...s, values: s.values.slice(0, MAX_POINTS) }));
  const labels = (series[0]?.labels || []).slice(0, MAX_POINTS);
  const n = Math.max(0, ...series.map((s) => s.values.length));
  if (!n) return <p className="text-xs text-[var(--text-secondary)]">{tx('Ce graphique n’a pas de valeurs.', 'This chart has no values.')}</p>;
  const legend = (names: string[]) =>
    names.length > 1 && (
      <ul className="flex flex-wrap gap-x-4 gap-y-1 text-xs text-[var(--text-secondary)]">
        {names.map((name, i) => (
          <li key={i} className="flex items-center gap-1.5">
            <span className="w-2.5 h-2.5 rounded-sm" style={{ background: colour(i) }} aria-hidden="true" /> {name || tx(`Série ${i + 1}`, `Series ${i + 1}`)}
          </li>
        ))}
      </ul>
    );
  const told =
    `${chart.title ? `${chart.title}. ` : ''}${series.map((s) => `${s.name || ''} : ${s.values.map((v, i) => `${labels[i] || i + 1} ${say(v)}`).join(', ')}`).join('. ')}`.slice(
      0,
      1500
    );
  const box = (inside: React.ReactNode, names: string[]) => (
    <figure className="m-0 space-y-2" data-testid="file-chart" data-kind={chart.kind}>
      {chart.title && <figcaption className="text-[13px] font-medium text-[var(--text-primary)]">{chart.title}</figcaption>}
      <svg viewBox={`0 0 ${W} ${H}`} role="img" aria-label={told} className="block w-full max-w-2xl" onMouseLeave={() => setAt(null)}>
        {inside}
      </svg>
      <p className="min-h-4 text-xs text-[var(--text-secondary)] tabular-nums" aria-live="off">
        {at !== null &&
          [labels[at] || at + 1, ...series.map((s) => (series.length > 1 ? `${s.name || ''} ${say(s.values[at] ?? null)}` : say(s.values[at] ?? null)))].join(
            ' · '
          )}
      </p>
      {legend(names)}
    </figure>
  );

  if (chart.kind === 'pie') {
    // Small parts go together: no more colours than can be told apart.
    const parts = series[0].values.map((v, i) => ({ v: Math.max(0, v || 0), name: labels[i] || String(i + 1), i })).filter((p) => p.v > 0);
    parts.sort((a, b) => b.v - a.v);
    const shown =
      parts.length > MAX_SERIES
        ? [...parts.slice(0, MAX_SERIES - 1), { v: parts.slice(MAX_SERIES - 1).reduce((a, p) => a + p.v, 0), name: tx('Autres', 'Others'), i: -1 }]
        : parts;
    const all = shown.reduce((a, p) => a + p.v, 0) || 1;
    const [cx, cy, r] = [W / 2, H / 2, 108];
    return box(
      shown.map((p, k) => {
        const angle = (n: number) => (shown.slice(0, n).reduce((a, q) => a + q.v, 0) / all) * Math.PI * 2 - Math.PI / 2;
        const [from, turn] = [angle(k), angle(k + 1)];
        const point = (a: number, d = r) => `${cx + Math.cos(a) * d} ${cy + Math.sin(a) * d}`;
        const mid = (from + turn) / 2;
        const right = Math.cos(mid) >= 0;
        return (
          <g key={k} onMouseEnter={() => setAt(p.i < 0 ? null : p.i)}>
            {shown.length === 1 ? (
              <circle cx={cx} cy={cy} r={r} fill={colour(k)} />
            ) : (
              <path
                d={`M${cx} ${cy} L${point(from)} A${r} ${r} 0 ${turn - from > Math.PI ? 1 : 0} 1 ${point(turn)} Z`}
                fill={colour(k)}
                stroke="var(--bg-elevated)"
                strokeWidth={2}
              />
            )}
            {p.v / all > 0.03 && (
              <text
                x={cx + Math.cos(mid) * (r + 12)}
                y={cy + Math.sin(mid) * (r + 12)}
                dy="0.35em"
                textAnchor={right ? 'start' : 'end'}
                className="fill-[var(--text-primary)] text-[11px]"
              >
                {p.name.slice(0, 22)} {Math.round((p.v / all) * 100)} %
              </text>
            )}
          </g>
        );
      }),
      []
    );
  }

  const values = series.flatMap((s) => s.values.filter((v): v is number => v !== null));
  const ticks = steps(Math.min(0, ...values), Math.max(0, ...values));
  const [low, high] = [ticks[0], ticks.at(-1)!];
  const y = (v: number) => PAD.top + ((high - v) / (high - low || 1)) * (H - PAD.top - PAD.bottom);
  const slot = (W - PAD.left - PAD.right) / n;
  const x = (i: number) => PAD.left + slot * (i + 0.5);
  const bar = Math.min(34, (slot * 0.76) / series.length);
  const every = Math.ceil(n / 10);
  return box(
    <>
      {ticks.map((t) => (
        <g key={t}>
          <line x1={PAD.left} x2={W - PAD.right} y1={y(t)} y2={y(t)} stroke={t === 0 ? 'var(--border-strong)' : 'var(--border-subtle)'} strokeWidth={1} />
          <text x={PAD.left - 8} y={y(t)} dy="0.35em" textAnchor="end" className="fill-[var(--text-secondary)] text-[11px] tabular-nums">
            {short(t)}
          </text>
        </g>
      ))}
      {labels.map(
        (l, i) =>
          i % every === 0 && (
            <text key={i} x={x(i)} y={H - PAD.bottom + 18} textAnchor="middle" className="fill-[var(--text-secondary)] text-[11px]">
              {l.length * 6 > slot * every ? `${l.slice(0, Math.max(3, Math.floor((slot * every) / 6.5)))}…` : l}
            </text>
          )
      )}
      {at !== null && <rect x={PAD.left + slot * at} y={PAD.top} width={slot} height={H - PAD.top - PAD.bottom} fill="var(--bg-surface-hover)" opacity={0.6} />}
      {chart.kind === 'line'
        ? series.map((s, k) => {
            const d = s.values.map((v, i) => (v === null ? '' : `${i === 0 || s.values[i - 1] === null ? 'M' : 'L'}${x(i)} ${y(v)}`)).join('');
            return (
              <g key={k}>
                <path d={d} fill="none" stroke={colour(k)} strokeWidth={2} strokeLinejoin="round" strokeLinecap="round" />
                {s.values.map(
                  (v, i) =>
                    v !== null &&
                    (n <= 24 || i === at) && (
                      <circle key={i} cx={x(i)} cy={y(v)} r={i === at ? 5 : 4} fill={colour(k)} stroke="var(--bg-elevated)" strokeWidth={2} />
                    )
                )}
              </g>
            );
          })
        : series.map((s, k) =>
            s.values.map((v, i) => {
              if (v === null) return null;
              const left = x(i) - (bar * series.length) / 2 + bar * k + 1;
              const [top, bottom] = [Math.min(y(v), y(0)), Math.max(y(v), y(0))];
              return (
                <rect
                  key={`${k}-${i}`}
                  x={left}
                  y={top}
                  width={Math.max(1, bar - 2)}
                  height={Math.max(1, bottom - top)}
                  rx={Math.min(3, bar / 4)}
                  fill={colour(k)}
                />
              );
            })
          )}
      {Array.from({ length: n }, (_, i) => (
        <rect key={i} x={PAD.left + slot * i} y={0} width={slot} height={H} fill="transparent" onMouseEnter={() => setAt(i)} />
      ))}
    </>,
    series.map((s) => s.name)
  );
};

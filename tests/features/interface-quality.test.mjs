// What can be checked of the interface without opening it: the contrast of the colours, the week view.
import fs from 'node:fs';
import { describe, expect, it } from 'vitest';
import { upcoming } from '../../server/scheduler/cron.mjs';

const css = fs.readFileSync(new URL('../../src/index.css', import.meta.url), 'utf-8');

/** oklch(L C h) as the luminance of WCAG. */
function luminance(v) {
  const [L, C, h] = v.match(/[\d.]+/g).map(Number);
  const a = C * Math.cos((h * Math.PI) / 180);
  const b = C * Math.sin((h * Math.PI) / 180);
  const [l, m, s] = [L + 0.3963377774 * a + 0.2158037573 * b, L - 0.1055613458 * a - 0.0638541728 * b, L - 0.0894841775 * a - 1.291485548 * b].map((x) => x ** 3);
  const rgb = [4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s, -1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s, -0.0041960863 * l - 0.7034186147 * m + 1.7076147010 * s].map((x) => Math.min(1, Math.max(0, x)));
  return 0.2126 * rgb[0] + 0.7152 * rgb[1] + 0.0722 * rgb[2];
}
const ratio = (a, b) => {
  const [x, y] = [luminance(a), luminance(b)].sort((m, n) => n - m);
  return (x + 0.05) / (y + 0.05);
};
/** Every token of a theme, with its accent and its contrast applied. */
function tokens(theme, accent = 'neutral', contrast = 'normal') {
  const out = {};
  for (const [, selectors, body] of css.matchAll(/(:root[^{]*)\{([^}]*)\}/g))
    for (const s of selectors.split(',').map((x) => x.trim())) {
      const want = { theme, accent, contrast };
      const asked = [...s.matchAll(/\[data-(\w+)='(\w+)'\]/g)];
      if (asked.every(([, k, v]) => want[k] === v)) for (const [, k, v] of body.matchAll(/(--[\w-]+):\s*(oklch\([^)]*\))/g)) out[k] = v;
    }
  return out;
}

describe('contrast (WCAG 2.2 AA)', () => {
  for (const theme of ['dark', 'light'])
    for (const contrast of ['normal', 'high'])
      it(`${theme}, ${contrast}: text 4.5, focus and accent 3`, () => {
        const t = tokens(theme, 'neutral', contrast);
        for (const bg of ['--bg-main', '--bg-sidebar', '--bg-elevated', '--bg-surface', '--bg-surface-hover']) {
          for (const ink of ['--text-primary', '--text-secondary', '--text-muted', '--danger', '--success', '--warning', '--info']) expect(ratio(t[ink], t[bg]), `${ink} on ${bg}`).toBeGreaterThanOrEqual(4.5);
          expect(ratio(t['--focus'], t[bg]), `focus on ${bg}`).toBeGreaterThanOrEqual(3);
        }
      });
  it('every accent carries a readable text', () => {
    for (const theme of ['dark', 'light'])
      for (const accent of ['neutral', 'blue', 'violet', 'emerald', 'amber', 'rose']) {
        const t = tokens(theme, accent);
        expect(ratio(t['--accent-fg'], t['--accent']), `${theme} ${accent}`).toBeGreaterThanOrEqual(4.5);
        expect(ratio(t['--accent-fg'], t['--accent-hover']), `${theme} ${accent} hover`).toBeGreaterThanOrEqual(4.5);
      }
  });
});

describe('the coming week', () => {
  const task = (patch) => ({ id: 't', name: 'T', cron_expr: '0 9 * * *', enabled: true, ...patch });
  it('one line per task and per day, in order, without the paused ones', () => {
    const out = upcoming([task(), task({ id: 'q', cron_expr: '*/15 * * * *' }), task({ id: 'off', enabled: false })]);
    expect(out.filter((r) => r.taskId === 't')).toHaveLength(7);
    expect(out.filter((r) => r.taskId === 'q').length).toBeLessThanOrEqual(8);
    expect(Math.max(...out.map((r) => r.times))).toBe(96);
    expect(out.some((r) => r.taskId === 'off')).toBe(false);
    expect(out.map((r) => r.at)).toEqual(out.map((r) => r.at).toSorted());
  });
  it('a schedule that cannot be read is left out', () => {
    expect(upcoming([task({ cron_expr: 'pas du cron' })])).toEqual([]);
  });
});

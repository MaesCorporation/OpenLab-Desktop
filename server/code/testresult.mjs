// How many tests passed, read in what the test program printed: never in what a model says of it.
/** The colours a terminal would show: an escape, a bracket, a number, a letter. */
const COLOUR = new RegExp(`${String.fromCharCode(27)}\\[[0-9;]*[A-Za-z]`, 'g');
export const withoutColours = (s) => String(s || '').replace(COLOUR, '');

const N = (m, i = 1) => (m ? Number(m[i]) : null);

/** @returns {{passed:number, failed:number}|null} null: this is not the output of tests */
export function testsIn(output) {
  const t = withoutColours(output);
  // node --test
  const pass = N(/^(?:#|ℹ)\s*pass (\d+)/m.exec(t));
  if (pass !== null) return { passed: pass, failed: N(/^(?:#|ℹ)\s*fail (\d+)/m.exec(t)) || 0 };
  // vitest, jest: "Tests  2 failed | 18 passed (20)", "Tests: 1 failed, 5 passed, 6 total"
  const line = /^\s*Tests:?\s+(.*\d+ (?:passed|failed).*)$/m.exec(t)?.[1];
  if (line) return { passed: N(/(\d+) passed/.exec(line)) || 0, failed: N(/(\d+) failed/.exec(line)) || 0 };
  // cargo
  const cargo = [...t.matchAll(/^test result: \w+\. (\d+) passed; (\d+) failed/gm)];
  if (cargo.length) return cargo.reduce((s, m) => ({ passed: s.passed + N(m), failed: s.failed + N(m, 2) }), { passed: 0, failed: 0 });
  // pytest: "== 3 failed, 12 passed in 0.5s =="
  const py = /^=+ (.*\d+ (?:passed|failed|errors?).*) in [\d.]+/m.exec(t)?.[1];
  if (py) return { passed: N(/(\d+) passed/.exec(py)) || 0, failed: (N(/(\d+) failed/.exec(py)) || 0) + (N(/(\d+) error/.exec(py)) || 0) };
  // mocha
  const mocha = N(/^\s*(\d+) passing\b/m.exec(t));
  if (mocha !== null) return { passed: mocha, failed: N(/^\s*(\d+) failing\b/m.exec(t)) || 0 };
  // go test -v
  const go = [...t.matchAll(/^\s*--- (PASS|FAIL):/gm)];
  return go.length ? { passed: go.filter((m) => m[1] === 'PASS').length, failed: go.filter((m) => m[1] === 'FAIL').length } : null;
}

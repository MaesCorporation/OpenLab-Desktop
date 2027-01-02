// A small model can write the same lines without end, until its limit: seen on a public exercise, nineteen minutes out of
// thirty for one command, which was cut in its middle and never run. Noticed while it writes, and stopped there.
// After the rule of Gemini CLI (loopDetectionService.ts, Apache-2.0: the same piece ten times, close to each other), written
// again here and stricter: nothing else between the pieces, and a certain length, so that a table or a ruler is left alone.
const TIMES = 10;
const LONG = 1500;
const PERIOD = 400;
const MARK = 40;

/** Does this text end with the same piece, again and again? */
export function runsAway(text) {
  if (text.length < LONG) return false;
  const before = text.lastIndexOf(text.slice(-MARK), text.length - MARK - 1);
  const period = text.length - MARK - before;
  if (before < 0 || period > PERIOD) return false;
  const size = Math.max(LONG, TIMES * period);
  if (text.length < size) return false;
  const end = text.slice(-size);
  return end.slice(period) === end.slice(0, -period);
}

/** The same, told as it is written: looks only every few hundred characters. */
export function repeatWatch() {
  let seen = 0;
  return (text) => {
    if (text.length < seen) seen = 0; // another text
    if (text.length - seen < 300) return false;
    seen = text.length;
    return runsAway(text);
  };
}

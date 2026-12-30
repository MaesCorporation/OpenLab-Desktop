/** Taken out until nothing is left to take: « <scr<b>ipt> » is not a tag any more after one pass, and is one after it. */
export function strip(text, pattern) {
  let now = String(text);
  for (let before = ''; before !== now; ) {
    before = now;
    now = now.replace(pattern, '');
  }
  return now;
}

// What WCAG 2.2 AA asks and a script can see: names, contrast, target size, sideways scrolling.
// `AUDIT` is evaluated in the page and returns a list of sentences; an empty list is a pass.

/* eslint-disable no-undef -- runs in the page */
function audit() {
  const out = [];
  const seen = new Set();
  const add = (rule, el, detail = '') => {
    const where = (el.getAttribute?.('data-testid') || el.innerText || el.getAttribute?.('placeholder') || el.className || el.tagName).toString().trim().replace(/\s+/g, ' ').slice(0, 50);
    const line = `${rule}: <${el.tagName.toLowerCase()}> ${where}${detail && ` (${detail})`}`;
    if (seen.has(line)) return;
    seen.add(line);
    out.push(line);
  };
  const ctx = Object.assign(document.createElement('canvas'), { width: 1, height: 1 }).getContext('2d', { willReadFrequently: true });
  const rgba = (css) => {
    ctx.clearRect(0, 0, 1, 1);
    ctx.fillStyle = css;
    ctx.fillRect(0, 0, 1, 1);
    const [r, g, b, a] = ctx.getImageData(0, 0, 1, 1).data;
    return [r, g, b, a / 255];
  };
  const over = (top, under) => [0, 1, 2].map((i) => top[i] * top[3] + under[i] * (1 - top[3])).concat(1);
  const lum = (c) => {
    const [r, g, b] = c.map((v) => (v / 255 <= 0.04045 ? v / 255 / 12.92 : ((v / 255 + 0.055) / 1.055) ** 2.4));
    return 0.2126 * r + 0.7152 * g + 0.0722 * b;
  };
  const ratio = (a, b) => {
    const [x, y] = [lum(a), lum(b)].sort((m, n) => n - m);
    return (x + 0.05) / (y + 0.05);
  };
  /** A window covers the rest of the page: only what is in it counts. */
  const root = [...document.querySelectorAll('[role=dialog][aria-modal=true]')].at(-1) || document.body;
  const visible = (el) => {
    const r = el.getBoundingClientRect();
    const s = getComputedStyle(el);
    return r.width > 1 && r.height > 1 && s.visibility !== 'hidden' && el.checkVisibility() && !el.closest('[aria-hidden=true], iframe');
  };
  const behind = (el) => {
    const layers = [];
    for (let e = el; e; e = e.parentElement) {
      const s = getComputedStyle(e);
      if (s.backgroundImage !== 'none' && e !== el) return null; // not a plain colour
      const c = rgba(s.backgroundColor);
      if (c[3] > 0) layers.push(c);
      if (c[3] === 1) break;
    }
    return layers.reverse().reduce((under, c) => over(c, under), [255, 255, 255, 1]);
  };
  const name = (el) =>
    (
      el.getAttribute('aria-label') ||
      (el.getAttribute('aria-labelledby') || '').split(' ').map((i) => document.getElementById(i)?.innerText || '').join(' ') ||
      [...(el.labels || [])].map((l) => l.innerText).join(' ') ||
      el.innerText ||
      el.title ||
      el.querySelector?.('img')?.alt ||
      ''
    ).trim();

  for (const el of root.querySelectorAll('button, a[href], input, select, textarea, [role=button], [role=tab], [role=option], [role=radio], [role=switch]')) {
    if (el.type === 'hidden' || !visible(el)) continue;
    if (!name(el)) add('no name', el, el.placeholder ? `only a placeholder: ${el.placeholder}` : '');
    const r = el.getBoundingClientRect();
    // A link in the middle of a sentence is as tall as its line.
    const inText = getComputedStyle(el).display === 'inline' || [...el.parentElement.childNodes].some((n) => n.nodeType === 3 && n.data.trim().length > 2);
    const big = el.closest('label')?.getBoundingClientRect();
    if (!inText && Math.min(r.width, r.height) < 24 && !(big && Math.min(big.width, big.height) >= 24)) add('target under 24 px', el, `${Math.round(r.width)}×${Math.round(r.height)}`);
  }
  const walk = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
  for (let n = walk.nextNode(); n; n = walk.nextNode()) {
    const el = n.parentElement;
    if (!n.data.trim() || !el || !visible(el) || el.closest('option, [disabled], [aria-disabled=true], script, style, pre code') || el.closest('label')?.control?.disabled) continue;
    const s = getComputedStyle(el);
    let faded = 1;
    for (let e = el; e; e = e.parentElement) faded *= Number(getComputedStyle(e).opacity);
    const under = behind(el);
    if (!under || faded < 0.05) continue;
    const ink = rgba(s.color);
    ink[3] *= faded;
    const size = parseFloat(s.fontSize);
    const need = size >= 24 || (size >= 18.66 && Number(s.fontWeight) >= 700) ? 3 : 4.5;
    const got = ratio(over(ink, under), under);
    if (got < need - 0.05) add(`contrast ${got.toFixed(1)} of ${need}`, el);
  }
  const side = document.documentElement.scrollWidth - innerWidth;
  if (side > 1) add('the page scrolls sideways', document.body, `${side} px`);
  for (const el of root.querySelectorAll('div, section, aside, main, ul')) {
    const s = getComputedStyle(el);
    // An area that scrolls up and down, and sideways too without having been asked to.
    if (s.overflowY === 'auto' && el.scrollWidth - el.clientWidth > 1 && !el.className.toString().includes('overflow-x') && !el.className.toString().includes('overflow-auto') && visible(el)) add('an area scrolls sideways', el, `${el.scrollWidth - el.clientWidth} px`);
  }
  for (const el of root.querySelectorAll('img')) if (visible(el) && !el.hasAttribute('alt')) add('image without text', el);
  if (root === document.body && document.querySelectorAll('h1').length !== 1) add(`${document.querySelectorAll('h1').length} main headings`, document.body);
  return out;
}

export const AUDIT = `(${audit.toString()})()`;

/** No colour is still changing: a contrast measured in the middle of a fade means nothing. */
export const SETTLED = "document.getAnimations().every((a) => a.playState !== 'running')";

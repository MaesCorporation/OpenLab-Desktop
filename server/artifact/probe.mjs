// Tries an artifact inside its own frame, when the application asks for it: every button is pressed once, every screen is
// looked at, and what breaks is told. It reads nothing but the page of the artifact, and sends the result to the application only.

/** Runs in the frame: nothing of this file is there, only what is written in this function. */
function probe() {
  const errors = [];
  const keep = (m) => errors.length < 10 && !errors.includes(m) && errors.push(String(m).slice(0, 300));
  window.addEventListener('error', (e) => keep(e.message || e.error));
  window.addEventListener('unhandledrejection', (e) => keep((e.reason && e.reason.message) || e.reason));
  const pause = (ms) => new Promise((r) => setTimeout(r, ms));
  const seen = (el) => {
    const r = el.getBoundingClientRect();
    // Put out of the page on purpose, for the keyboard only: nobody can press it there.
    return r.width > 0 && r.height > 0 && r.right > 0 && getComputedStyle(el).visibility !== 'hidden';
  };
  const textOf = (el) => (el.getAttribute('aria-label') || el.innerText || el.value || el.title || '').replace(/\s+/g, ' ').trim();
  let acted = 0;
  new MutationObserver((l) => (acted += l.length)).observe(document.documentElement, { subtree: true, childList: true, attributes: true, characterData: true });
  document.addEventListener('invalid', () => acted++, true);

  async function run(id, most) {
    const screens = [];
    const wide = {};
    const words = [];
    const tried = new Map(); // a button by its screen and its words: { times, alive, at }
    const started = Date.now();
    let clicks = 0;
    const place = (el) => el.closest('[data-screen]')?.getAttribute('data-screen') || '';
    const look = () => {
      for (const s of document.querySelectorAll('[data-screen]'))
        if (seen(s) && !screens.includes(s.getAttribute('data-screen'))) screens.push(s.getAttribute('data-screen'));
      const width = Math.max(document.documentElement.scrollWidth, document.body ? document.body.scrollWidth : 0);
      const on = [...document.querySelectorAll('[data-screen]')].filter(seen).map((s) => s.getAttribute('data-screen'))[0] || '';
      if (width > window.innerWidth + 1) wide[on] = Math.max(wide[on] || 0, width - window.innerWidth);
      const said = document.body ? document.body.innerText : '';
      for (const m of said.match(/\bundefined\b|\bNaN\b|\[object Object\]|lorem ipsum/gi) || []) if (!words.includes(m) && words.length < 10) words.push(m);
    };
    const isDone = (el) => el.getAttribute('aria-current') || el.getAttribute('aria-pressed') === 'true' || el.getAttribute('aria-selected') === 'true';
    const controls = () =>
      [...document.querySelectorAll('button, a[href], [role=button], [role=tab], input[type=submit], input[type=button], summary')]
        .filter((el) => seen(el) && !el.disabled && el.getAttribute('aria-disabled') !== 'true' && !isDone(el))
        .map((el) => {
          // The name of a line, or a count, changes from one to the next: the same button all the same.
          const label = textOf(el).slice(0, 60) || el.tagName.toLowerCase();
          return { el, label, screen: place(el), key: `${place(el)}|${label.split(', ')[0].replace(/\d+/g, '#')}` };
        });
    const fill = () => {
      for (const el of document.querySelectorAll('input, textarea, select')) {
        if (!seen(el) || el.disabled || el.readOnly) continue;
        const type = el.type;
        const proto = el.tagName === 'TEXTAREA' ? HTMLTextAreaElement : el.tagName === 'SELECT' ? HTMLSelectElement : HTMLInputElement;
        if (['checkbox', 'radio', 'file', 'button', 'submit', 'range', 'color'].includes(type) || el.value) continue;
        const v =
          type === 'date'
            ? '2026-01-15'
            : type === 'time'
              ? '10:30'
              : type === 'email'
                ? 'nom@example.com'
                : type === 'number' || el.inputMode === 'decimal' || el.inputMode === 'numeric'
                  ? '12'
                  : 'Test';
        const last = el.tagName === 'SELECT' ? el.options[el.options.length - 1]?.value : v;
        // The way React sees it.
        Object.getOwnPropertyDescriptor(proto.prototype, 'value').set.call(el, last ?? '');
        el.dispatchEvent(new Event(el.tagName === 'SELECT' ? 'change' : 'input', { bubbles: true }));
      }
    };
    /** @returns {Promise<boolean>} did something change? */
    const press = async (el) => {
      await pause(20);
      const before = acted;
      const top = window.scrollY;
      const out = el.matches('a[href]') && !el.getAttribute('href').startsWith('#');
      // An address elsewhere leaves the page: it is not followed, and is not called dead.
      const hold = (e) => e.preventDefault();
      if (out) document.addEventListener('click', hold, { capture: true, once: true });
      clicks++;
      el.click();
      for (let i = 0; i < 6; i++) {
        await pause(40);
        if (acted > before || window.scrollY !== top) break;
      }
      return out || acted > before || window.scrollY !== top;
    };
    await pause(300);
    look();
    while (clicks < most && Date.now() - started < 25_000) {
      const now = controls();
      const fresh = now.filter((c) => !tried.has(c.key));
      // Once without an effect: again later, once the page has changed.
      const again = now.filter((c) => tried.has(c.key) && !tried.get(c.key).alive && tried.get(c.key).times < 3 && tried.get(c.key).at < clicks - 1);
      // Inside a screen before leaving it.
      let one = fresh.find((c) => c.screen) || again.find((c) => c.screen) || fresh[0] || again[0];
      if (!one) {
        const waits = [...tried.values()].some((t) => !t.alive && t.times < 3);
        // Another screen, the one gone to the least.
        one = waits ? now.filter((c) => tried.get(c.key).alive).sort((a, b) => tried.get(a.key).times - tried.get(b.key).times)[0] : null;
        if (!one || tried.get(one.key).times > 6) break;
      }
      const t = tried.get(one.key) || { times: 0, alive: false, label: one.label, screen: one.screen };
      if (t.times && !t.alive) fill();
      tried.set(one.key, t);
      const did = await press(one.el);
      t.times++;
      t.at = clicks;
      t.alive ||= did;
      look();
    }
    parent.postMessage(
      {
        source: 'openlab-artifact',
        type: 'tried',
        id,
        report: {
          errors,
          screens,
          words,
          clicks,
          buttons: tried.size,
          dead: [...tried.values()]
            .filter((t) => !t.alive)
            .map((t) => (t.screen ? `${t.screen} › ${t.label}` : t.label))
            .slice(0, 20),
          wide: Object.entries(wide).map(([screen, by]) => ({ screen, by })),
        },
      },
      '*'
    );
  }
  window.addEventListener('message', (e) => {
    if (e.source === parent && e.data?.type === 'openlab:try') void run(e.data.id, Math.min(200, Number(e.data.most) || 120));
  });
}

export const probeScript = `(${probe.toString()})();`;

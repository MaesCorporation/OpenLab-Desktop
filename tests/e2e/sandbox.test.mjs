// The closed box in the real application: a program in a chat, its files, a site asked for, a stop, the settings.
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { fakeModel, toolCall } from '../proactive/helpers.mjs';
import { AUDIT, SETTLED } from './audit.mjs';
import { binary, Driver, sleep, until } from './driver.mjs';

const REPORT = `import fs from 'node:fs';
fs.writeFileSync('ventes.csv', 'mois;total\\njanvier;40\\nfévrier;2\\n');
try { fs.writeFileSync('../../../../dehors.txt', 'x'); console.log('DEHORS'); } catch (e) { console.log('écriture dehors refusée'); }
console.log('Total : 42');`;

const WORD = `import os, sys, numpy, pandas, matplotlib.pyplot
from docx import Document
d = Document()
d.add_paragraph('4 775,14 €')
d.save('budget.docx')
where = os.path.dirname(sys.base_prefix if os.name == 'nt' else os.path.realpath(sys.base_prefix)).lower()
print(Document('budget.docx').paragraphs[0].text, '·', 'python de l’application' if 'resources' in where or 'copy-' in sys.base_prefix else sys.base_prefix)`;

describe.skipIf(!binary)('sandbox', () => {
  const app = new Driver();
  let model;
  let state;
  const CARD = '[data-testid=sandbox-card]';
  const last = (sel) => app.ev(`[...document.querySelectorAll(${JSON.stringify(sel)})].at(-1)?.innerText || ''`);
  const click = (sel) => app.ev(`[...document.querySelectorAll(${JSON.stringify(sel)})].at(-1).click(); true`);
  const send = async (text) => {
    await app.fill('textarea', text);
    await app.ev("document.querySelector('textarea').focus(); true");
    await app.key('Enter');
  };
  /** The programs are in the trace of the answer, folded: opened as a user would. */
  const unfold = () =>
    app.ev(`[...document.querySelectorAll('[data-testid=thinking-block] > button[aria-expanded=false]')].forEach((b) => b.click()); setTimeout(() => document.querySelectorAll('[data-testid=trace-action] > div > details').forEach((d) => (d.open = true)), 50); true`);
  const says = (t) => until(() => app.ev(`document.body.innerText.includes(${JSON.stringify(t)})`), t, 60_000);
  const audit = async ({ busy = false } = {}) => {
    // While a question waits, the wheel keeps turning and « Réflexion… » keeps pulsing: read at full strength, not halfway.
    if (busy) {
      await sleep(600);
      await app.ev("document.getAnimations().filter((a) => a.effect?.getTiming().iterations === Infinity).forEach((a) => (a.pause(), (a.currentTime = 0))); true");
    } else await until(() => app.ev(SETTLED), 'colours settled', 10_000);
    expect((await app.ev(AUDIT)).filter((l) => !l.startsWith('0 main headings'))).toEqual([]);
  };
  const program = (code, more) => toolCall('sandbox_run', { language: 'javascript', code, ...more });

  beforeAll(async () => {
    model = await fakeModel((b) => {
      const asked = String(b.messages.filter((m) => m.role === 'user').at(-1).content);
      if (/rate/.test(asked) && b.messages.filter((m) => m.role === 'tool').length < 5 && !/repris/.test(b.messages.at(-1).content))
        return program(b.messages.at(-1).role === 'tool' ? "console.log('repris')" : "throw new Error('première erreur')", { why: 'Se corrige' });
      if (b.messages.at(-1).role === 'tool')
        return /Word/.test(asked) ? 'Le document est prêt.' : /site/.test(asked) ? 'Je n’ai pas pu lire ce site.' : /longtemps/.test(asked) ? 'Le calcul a été arrêté.' : 'Le total est 42, dans ventes.csv.';
      if (/longtemps/.test(asked)) return program("console.log('je compte'); setInterval(() => console.log('encore'), 300);", { why: 'Compte sans fin' });
      if (/site/.test(asked)) return program('console.log(1)', { why: 'Lit un site', hosts: ['api.exemple.fr'] });
      if (/Word/.test(asked)) return toolCall('sandbox_run', { language: 'python', code: WORD, why: 'Écrit un document Word' });
      return program(REPORT, { why: 'Additionne les ventes de l’année' });
    });
    await app.start();
    await app.welcome();
    await app.size(1910, 1075);
    await app.api('/api/providers', {
      id: 'fake',
      name: 'Modèle de test',
      type: 'openai-compat',
      base_url: model.url,
      enabled: true,
      config: { kind: 'local' },
    });
    const { settings } = await app.api('/api/bootstrap');
    await app.api('/api/settings/assistant', { value: { ...settings.assistant, defaultModel: 'fake:m' } });
    await app.api('/api/projects', { name: 'Boutique' });
    await app.send('Page.reload');
    await app.ready();
    state = await app.api('/api/sandbox');
  }, 180_000);
  afterAll(async () => {
    await app.dispose();
    await model?.close();
  });

  it('the packaged application closes its boxes on this system', () => {
    expect(state).toMatchObject({ ok: true });
  });

  it('a program runs without a question, cannot write outside, and its file is kept', async () => {
    await send('Fais le total des ventes');
    await says('Le total est 42');
    await unfold();
    await until(async () => /^Terminé · .+ · Boîte fermée par /.test(await last('[data-testid=sandbox-status]')), 'the card of the program', 20_000);
    // The file is with the answer, in the conversation; the card only names it.
    await until(async () => /ventes\.csv[\s\S]*octets/.test(await last('[data-testid=made-file]')), 'the file of the program', 15_000);
    await until(async () => (await last('[data-testid=sandbox-joined]')) === 'Joints à la réponse : ventes.csv', 'its name on the card', 5000);
    expect(await app.ev("document.querySelectorAll('[data-testid=sandbox-file]').length")).toBe(0);
    await app.ev(`[...document.querySelectorAll('${CARD} details')].forEach((d) => (d.open = true)); true`);
    const card = await last(CARD);
    // The card shows the program too: only what it printed counts.
    expect(card).toMatch(/^écriture dehors refusée$/m);
    expect(card).not.toMatch(/^DEHORS$/m);
    await audit();
    await app.shot2('d3-programme-dans-la-boite');
    await click('[data-testid=sandbox-keep]');
    await until(() => app.ev("!!document.querySelector('[data-testid=sandbox-keep-library]')"), 'where to keep');
    await click('[data-testid=sandbox-keep-library]');
    await says('Gardé dans la Bibliothèque.');
    expect((await app.api('/api/files')).files).toMatchObject([{ name: 'ventes.csv', origin: { kind: 'chat' } }]);
  }, 120_000);

  it('Python and the Word library come with the application: nothing to install, no network', async () => {
    // Opened as soon as it folds, when the answer begins: finished, the answer is drawn again, and the detail stays open.
    await app.ev(`(() => {
      const blocks = () => [...document.querySelectorAll('[data-testid=thinking-block] > button')];
      const before = blocks().length;
      new MutationObserver((_, o) => {
        const b = blocks();
        if (b.length <= before || b.at(-1).getAttribute('aria-expanded') !== 'false') return;
        o.disconnect();
        b.at(-1).click();
      }).observe(document.body, { childList: true, subtree: true, attributes: true });
      return true;
    })()`);
    await send('Écris un document Word');
    await says('Le document est prêt.');
    // The card of this answer loads its run after the text is there: until then, the last one is the card before.
    await until(
      async () => {
        await app.ev(`[...document.querySelectorAll('[data-testid=trace-action] > div > details, ${CARD} details')].forEach((d) => (d.open = true)); true`);
        return /^4 775,14 € · python de l’application$/m.test(await last(CARD));
      },
      'the card of this answer',
      20_000
    );
    expect(await last('[data-testid=sandbox-status]')).toMatch(/^Terminé · /);
    await app.shot2('d3-python-word-dans-la-boite');
  }, 180_000);

  it('a site is asked for by name, and can be refused', async () => {
    // In Auto nothing is asked: this is the mode that asks.
    await click('[data-testid=composer-mode]');
    await click('[data-mode=Demander]');
    await send('Lis ce site');
    await says('Laisser cette boîte joindre api.exemple.fr');
    await app.ev("document.querySelector('[data-testid=approval] details').open = true; true");
    expect(await app.ev('document.body.innerText')).toContain('Le programme reste dans sa boîte');
    expect(await last('[data-testid=sandbox-limits]')).toContain('120 secondes');
    expect(await app.ev('document.body.innerText')).not.toContain('Autoriser aussi la suite');
    await audit({ busy: true });
    await app.shot2('d3-accord-site');
    await app.mustClick('Refuser');
    await says('Je n’ai pas pu lire ce site.');
    await click('[data-testid=composer-mode]');
    await click('[data-mode=Auto]');
    expect((await app.api('/api/sandbox/runs')).runs).toHaveLength(2);
  }, 120_000);

  it('is seen while it runs, and stopped by the user', async () => {
    await send('Calcule longtemps');
    await until(
      async () => (await unfold()) && app.ev(`!!document.querySelector('${CARD}[data-status=running]') && [...document.querySelectorAll('${CARD}')].at(-1).innerText.includes('encore')`),
      'live output',
      60_000
    );
    await app.shot2('d3-en-direct');
    await click('[data-testid=sandbox-stop]');
    await says('Le calcul a été arrêté.');
    await unfold();
    await sleep(300);
    expect(await last('[data-testid=sandbox-status]')).toContain('Arrêté à votre demande.');
  }, 120_000);

  it('the error of a program that was corrected is folded, never hidden', async () => {
    await send('Un programme qui rate');
    await until(async () => (await unfold()) && (await app.ev(`[...document.querySelectorAll('${CARD}')].slice(-2).map((c) => c.dataset.status).join()`)) === 'failed,succeeded', 'two programs', 30_000);
    const cards = `[...document.querySelectorAll('${CARD}')].slice(-2)`;
    await until(() => app.ev(`!${cards}[0].querySelector('details').open`), 'folded', 5000);
    // Its row in the trace opens a moment after the click: a text inside a closed row reads as nothing.
    await until(async () => (await app.ev(`${cards}[0].querySelector('[data-testid=sandbox-status]').innerText`)).startsWith('Terminé avec une erreur'), 'the error is told', 5000);
    expect(await app.ev(`${cards}[0].textContent`)).toContain('première erreur');
  }, 90_000);

  it('settings: the honest state, a site always allowed, the journal; the Library shows the kept file', async () => {
    await click('[data-testid=profile-menu]');
    await app.mustClick('Paramètres');
    await app.mustClick('Bac à sable');
    await until(() => app.ev("document.querySelector('[data-testid=sandbox-state]')?.dataset.ok === 'true'"), 'state', 60_000);
    expect(await app.ev("document.querySelectorAll('[data-testid=sandbox-run]').length")).toBe(5);
    // In the journal there is no answer beside the card: it gives the file itself.
    const opened = await app.ev("(() => { const r = [...document.querySelectorAll('[data-testid=sandbox-run]')].at(-1); r.click(); return r.innerText; })()");
    expect(opened).toContain('·');
    await until(async () => /ventes\.csv[\s\S]*Enregistrer/.test(await last('[data-testid=sandbox-file]')), 'the file in the journal', 10_000);
    await audit();
    await app.shot2('d3-reglages');
    await app.key('Escape');
    await app.mustClick('Bibliothèque');
    await until(() => app.ev("!!document.querySelector('[data-testid=library-files]')"), 'kept files');
    expect(await last('[data-testid=library-files]')).toContain('ventes.csv');
    await audit();
    await app.shot2('d3-bibliotheque');
  }, 120_000);
});

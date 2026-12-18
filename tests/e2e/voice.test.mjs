// Speaking with a model, in the packaged app: a real microphone stream (made by the browser), a transcription
// and a voice that are stood in for. What is checked is the conversation, not how well a model hears.
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { fakeModel } from '../proactive/helpers.mjs';
import { AUDIT, SETTLED } from './audit.mjs';
import { binary, Driver, sleep, until } from './driver.mjs';

/** In the page: what the engine would answer, and a voice that takes its time. */
const STAND_INS = `(() => {
  const real = window.fetch;
  window.heard = ['Quelle heure est-il ?'];
  window.sounds = [];
  window.fetch = (url, o) => {
    if (String(url).endsWith('/api/transcribe')) {
      if (o?.method !== 'POST') return Promise.resolve(new Response('{"ready":true}'));
      window.sounds.push(JSON.parse(o.body).wav.length);
      return new Promise((r) => setTimeout(() => r(new Response(JSON.stringify({ text: window.heard.shift() || '' }))), 120));
    }
    return real(url, o);
  };
  window.said = [];
  let queue = [];
  let now = null;
  const next = () => {
    if (now || !queue.length) return;
    now = queue.shift();
    window.said.push(now.text);
    now.onstart?.();
    now.timer = setTimeout(() => { const u = now; now = null; u.onend?.(); next(); }, 400);
  };
  const voice = { name: 'Voix de test', lang: 'fr-FR', localService: true, default: true, voiceURI: 'test' };
  Object.defineProperty(window, 'SpeechSynthesisUtterance', { value: function (text) { this.text = text; } });
  Object.defineProperty(window, 'speechSynthesis', { value: { getVoices: () => [voice, { ...voice, name: 'Autre voix', voiceURI: 'autre' }], speak: (u) => { queue.push(u); next(); }, cancel: () => { queue = []; if (now) clearTimeout(now.timer); now = null; } } });
  return true;
})()`;

describe.skipIf(!binary)('voice', () => {
  const app = new Driver({ args: ['--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream'] });
  let model;
  const one = (sel) => app.ev(`document.querySelector(${JSON.stringify(sel)})?.innerText || ''`);
  const press = (sel) => until(() => app.ev(`(() => { const b = document.querySelector(${JSON.stringify(sel)}); if (!b || b.disabled) return false; b.click(); return true; })()`), sel, 15_000);
  const phase = (name) => until(() => app.ev(`document.querySelector('[data-testid=voice-bar]')?.dataset.phase === '${name}'`), `phase ${name}`, 15_000);
  const audit = async () => {
    for (const t of ['light', 'dark']) {
      await app.ev(`document.documentElement.dataset.theme = '${t}'; true`);
      await until(() => app.ev(SETTLED), 'colours settled', 10_000); // they fade from one theme to the other
      expect((await app.ev(AUDIT)).filter((l) => !l.startsWith('0 main headings'))).toEqual([]);
    }
  };
  const boot = () => app.api('/api/bootstrap');

  beforeAll(async () => {
    model = await fakeModel(async (b, _n, res) => {
      const text = JSON.stringify(b.messages.at(-1).content);
      const parts = /longue/.test(text) ? Array.from({ length: 30 }, (_, i) => `Phrase numéro ${i + 1}. `) : ['Il est ', 'midi. ', 'Bon appétit', ' à vous !'];
      res.writeHead(200, { 'Content-Type': 'text/event-stream' });
      for (const p of parts) {
        res.write(`data: ${JSON.stringify({ choices: [{ delta: { content: p } }] })}\n\n`);
        await sleep(90);
      }
      res.end('data: [DONE]\n\n');
    });
    await app.start();
    await app.welcome();
    await app.size(1280);
    await app.api('/api/providers', { id: 'fake', name: 'Modèle de test', type: 'openai-compat', base_url: model.url, enabled: true, config: { kind: 'local' } });
    const { settings } = await boot();
    await app.api('/api/settings/assistant', { value: { ...settings.assistant, defaultModel: 'fake:m' } });
    await app.send('Page.reload');
    await app.ready();
    await app.ev(STAND_INS);
  }, 120_000);
  afterAll(async () => {
    await app.dispose();
    await model?.close();
  });

  it('asks, answers aloud from the first sentence, and says how long it took', async () => {
    await press('[data-testid=voice-chat]');
    await phase('idle');
    await audit();
    await app.shot2('voix-prete');
    await press('[data-testid=voice-talk]');
    await phase('listening');
    expect(await one('[data-testid=voice-bar]')).toContain('Micro ouvert');
    await audit();
    await app.shot2('voix-ecoute');
    await sleep(1300); // the test microphone beeps once a second
    await press('[data-testid=voice-talk]');
    await phase('speaking');
    await audit();
    await until(() => app.ev('window.said.length === 2'), 'both sentences');
    expect(await app.ev('window.said')).toEqual(['Il est midi.', 'Bon appétit à vous !']);
    await phase('idle');
    expect(await one('[data-testid=voice-times]')).toMatch(/transcription .* s, premier mot .* s, réponse complète .* s/);
    await app.shot2('voix-temps');
    expect(await app.ev('window.sounds[0] > 1000')).toBe(true); // a real recording left the microphone
    const { conversations } = await boot();
    expect(conversations[0].title).toBe('Quelle heure est-il ?');
  });

  it('is cut in the middle of an answer, by a click, and listens again', async () => {
    await app.ev("window.heard.push('Une réponse longue'); window.said.length = 0; true");
    await press('[data-testid=voice-talk]');
    await phase('listening');
    await sleep(1300);
    await press('[data-testid=voice-talk]');
    await phase('speaking');
    await until(() => app.ev('window.said.length >= 2'), 'it speaks');
    await app.shot2('voix-interruption');
    await press('[data-testid=voice-talk]');
    await phase('listening');
    const n = await app.ev('window.said.length');
    await sleep(1200);
    expect(await app.ev('window.said.length')).toBe(n); // nothing more was said
    expect(n).toBeLessThan(10);
    await app.key('Escape');
    await phase('idle');
    // Two quick taps, the second while the microphone is still opening: it closes, and nothing is sent.
    await app.ev("window.heard.length = 0; window.heard.push('ne doit pas partir'); true");
    await app.ev("(() => { const b = document.querySelector('[data-testid=voice-talk]'); b.click(); b.click(); return true; })()");
    await phase('idle');
    await sleep(1500);
    expect(await app.ev("document.querySelector('[data-testid=voice-bar]').dataset.phase")).toBe('idle');
    expect(await app.ev('window.heard.length')).toBe(1); // nothing was sent to be transcribed
    await app.ev('window.heard.length = 0; true');
    await press('[data-testid=voice-close]');
    await until(() => app.ev("!document.querySelector('[data-testid=voice-bar]')"), 'closed');
  });

  it('dictation fills the text, which can be corrected before it is sent', async () => {
    const before = (await boot()).conversations.length;
    await app.ev("window.heard.push('Bonjour, voisi ma question'); true");
    await press('[data-testid=dictate]');
    await until(() => app.ev("document.querySelector('[data-testid=dictate]').getAttribute('aria-pressed') === 'true'"), 'recording');
    await sleep(1300);
    await press('[data-testid=dictate]');
    await until(() => app.ev("document.querySelector('textarea').value.includes('voisi')"), 'text');
    expect((await boot()).conversations).toHaveLength(before);
    await app.fill('textarea', 'Bonjour, voici ma question');
    await app.shot2('voix-dictee-corrigee');
  });

  it('a voice note goes in a project, with its sound', async () => {
    await app.api('/api/projects', { name: 'Réunion' });
    await press('[data-testid=sidebar-project]');
    await app.mustClick('Documents', "document.querySelector('[data-testid=project-detail] [role=tablist]')");
    await app.ev("window.heard.push('Rappeler le fournisseur lundi.'); true");
    await press('[data-testid=voice-note]');
    await until(async () => (await one('[data-testid=voice-note]')).includes('Micro ouvert'), 'recording');
    await sleep(1300);
    await press('[data-testid=voice-note]');
    await until(() => app.ev("document.querySelector('[data-testid=note-form] textarea')?.value === 'Rappeler le fournisseur lundi.'"), 'transcribed');
    await until(() => app.ev("!!document.querySelector('[data-testid=note-sound]')"), 'sound');
    await audit();
    await app.shot2('voix-note-projet');
    await app.mustClick('Enregistrer', "document.querySelector('[data-testid=note-form]')");
    await until(async () => (await one('[data-testid=project-documents]')).includes('Note vocale'), 'saved');
    const [p] = (await boot()).projects;
    expect(p.documents[0].audio_id).toMatch(/^[0-9a-f-]{36}$/);
    await app.mustClick('Note vocale du', "document.querySelector('[data-testid=project-documents]')");
    await app.mustClick('En faire une tâche');
    await until(() => app.ev("[...document.querySelectorAll('textarea')].some((t) => t.value === 'Rappeler le fournisseur lundi.')"), 'task form');
    expect(app.errors).toEqual([]);
  });
});

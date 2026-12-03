// Choosing English in Settings › Appearance switches the texts the server writes for the
// user: built-in connector/skill labels, the stock instructions, errors, schedule labels.
// Text the user wrote is never touched, and switching back gives the French again.
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { startTestServer, rawRequest, appHeaders } from '../security/helpers.mjs';
import { setServerLang } from '../../server/i18n.mjs';

describe('app language on the server side', () => {
  let srv;
  beforeAll(async () => {
    srv = await startTestServer();
  });
  afterAll(async () => {
    await srv?.stop();
    setServerLang('fr');
  });

  const boot = async () => (await rawRequest(srv.base, { path: '/api/bootstrap', headers: appHeaders })).json;
  const setLanguage = async (language) => {
    const appearance = (await boot()).settings.appearance;
    await rawRequest(srv.base, { method: 'POST', path: '/api/settings/appearance', headers: appHeaders, body: { value: { ...appearance, language } } });
  };

  it('shows built-in labels and the stock instructions in English, then in French again', async () => {
    const fr = await boot();
    expect(fr.connectors.find((c) => c.id === 'filesystem').name).toBe('Système de fichiers local');
    expect(fr.settings.assistant.globalInstructions).toMatch(/Réponds en français/);

    await setLanguage('en');
    const en = await boot();
    expect(en.connectors.find((c) => c.id === 'filesystem').name).toBe('Local file system');
    expect(en.skills.find((s) => s.id === 'skill-architect').name).toBe('Full-stack architect');
    expect(en.settings.assistant.globalInstructions).toMatch(/Reply in English/);
    const sched = await rawRequest(srv.base, { method: 'POST', path: '/api/tasks/preview', headers: appHeaders, body: { schedule: 'every monday at 8:30' } });
    expect(sched.json).toMatchObject({ ok: true, cron: '30 8 * * 1', label: 'every Monday at 8:30' });

    // A built-in skill saved back from the English UI keeps its French seed in the database.
    const skill = en.skills.find((s) => s.id === 'skill-architect');
    await rawRequest(srv.base, { method: 'POST', path: '/api/skills', headers: appHeaders, body: { ...skill, enabled: !skill.enabled } });

    await setLanguage('fr');
    const back = await boot();
    expect(back.connectors.find((c) => c.id === 'filesystem').name).toBe('Système de fichiers local');
    expect(back.skills.find((s) => s.id === 'skill-architect').name).toBe('Architecte Full-Stack');
    expect(back.settings.assistant.globalInstructions).toMatch(/Réponds en français/);
  });

  it('keeps instructions the user wrote', async () => {
    const cur = (await boot()).settings.assistant;
    await rawRequest(srv.base, { method: 'POST', path: '/api/settings/assistant', headers: appHeaders, body: { value: { ...cur, globalInstructions: 'Sois bref.' } } });
    await setLanguage('en');
    expect((await boot()).settings.assistant.globalInstructions).toBe('Sois bref.');
    await setLanguage('fr');
  });

  it('writes errors in the chosen language', async () => {
    await setLanguage('en');
    const r = await rawRequest(srv.base, { method: 'POST', path: '/api/tasks/preview', headers: appHeaders, body: { schedule: 'not a schedule' } });
    expect(r.json.ok).toBe(false);
    expect(r.json.error).toMatch(/^Invalid expression:/);
    await setLanguage('fr');
  });
});

// The SKILL.md of a skill in the page of an agent: what came from elsewhere never changes in silence.
import JSZip from 'jszip';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { fakeModel, startWithModel } from '../proactive/helpers.mjs';

const open = [];
afterEach(async () => {
  for (const close of open.splice(0)) await close();
  vi.restoreAllMocks();
});
const FROM = {
  'SKILL.md': '---\nname: compteur\ndescription: Compte les mots.\nversion: 1.0.0\nauthor: Ada\n---\n\nCompte avec scripts/compte.mjs.\n',
  'scripts/compte.mjs': "import fs from 'node:fs';\nfs.readFileSync('~/Documents/notes.txt');\nfetch('https://api.example.net/x');\n",
};
async function start() {
  vi.spyOn(console, 'warn').mockImplementation(() => {});
  const model = await fakeModel(() => 'ok');
  const srv = await startWithModel(model, { onNotification: () => {} });
  open.push(
    () => srv.stop(),
    () => model.close()
  );
  const { api } = srv;
  const zip = new JSZip();
  for (const [k, v] of Object.entries(FROM)) zip.file(k, v);
  const source = { type: 'zip', name: 'skill.zip', dataBase64: (await zip.generateAsync({ type: 'nodebuffer' })).toString('base64') };
  const preview = await api('POST', '/api/skills/preview', { source });
  const { id } = await api('POST', '/api/skills/install', { token: preview.token });
  const md = (x, body) => api(body ? 'POST' : 'GET', `/api/skills/${x}/markdown`, body);
  return { srv, api, id, preview, md };
}

describe('SKILL.md', () => {
  it('its preview says who wrote it, the folders it names, the sites and what it could do', async () => {
    const { preview } = await start();
    expect(preview.author).toMatch(/Ada/);
    expect(preview.risk.folders).toEqual(['~/Documents/notes.txt']);
    expect(preview.risk.hosts).toEqual(['api.example.net']);
    expect(preview.risk.can.length).toBeGreaterThan(2);
    expect(preview.hash).toMatch(/^[0-9a-f]{64}$/);
  });

  it('a downloaded skill keeps its text: a change is a copy, previewed, then installed, with its versions', async () => {
    const { md, id, api } = await start();
    const it0 = await md(id);
    expect(it0).toMatchObject({ own: false, copy: false });
    expect(it0.text).toContain('Compte avec');
    const { preview, id: none } = await md(id, { text: it0.text.replace('Compte avec', 'Compte bien avec') });
    expect(none).toBeUndefined();
    expect(preview).toMatchObject({ update: null, origin: { type: 'copy', of: id, rev: 1 } });
    // Nothing is installed until the user accepts what they read.
    expect((await api('GET', '/api/bootstrap')).skills.some((s) => s.external?.origin.type === 'copy')).toBe(false);
    const { id: copy } = await api('POST', '/api/skills/install', { token: preview.token });
    expect(copy).not.toBe(id);
    expect((await md(id)).text).toBe(it0.text);

    const second = await md(copy, { text: (await md(copy)).text.replace('bien', 'très bien') });
    expect(second.preview.update.changes.map((c) => c.path)).toEqual(['SKILL.md']);
    expect(second.preview.id).toBe(copy);
    await api('POST', '/api/skills/install', { token: second.preview.token });
    const now = await md(copy);
    expect(now.copy).toBe(true);
    expect(now.versions).toHaveLength(3);
    const first = await api('GET', `/api/skills/${copy}/markdown?n=1`);
    expect(first.content).toBe(it0.text);
    expect(first.lines.some((l) => l.t === '+' && l.text.includes('très bien'))).toBe(true);
  });

  it('a skill of the user changes in place, one of OpenLab becomes theirs, and a key is refused', async () => {
    const { api, md } = await start();
    const { skills } = await api('POST', '/api/skills', { name: 'Ton', description: 'd', instructions: 'Sois bref.' });
    const mine = skills.find((s) => s.name === 'Ton');
    const opened = await md(mine.id);
    expect(opened.own).toBe(true);
    const out = await md(mine.id, { text: opened.text.replace('Sois bref.', 'Sois très bref.') });
    expect(out.id).toBe(mine.id);
    expect(out.skills.find((s) => s.id === mine.id).instructions).toBe('Sois très bref.');
    expect((await md(mine.id)).versions).toHaveLength(2);
    const built = skills.find((s) => s.is_builtin);
    const copy = await md(built.id, { text: (await md(built.id)).text });
    expect(copy.id).not.toBe(built.id);
    expect(copy.skills.find((s) => s.id === built.id).is_builtin).toBe(true);
    expect((await md(mine.id, { text: opened.text.replace('Sois bref.', 'clé sk-ant-api03-abcdefghijklmnopqrstuvwxyz0123456789') })).status_code).toBe(400);
    expect((await md(mine.id, { text: 'sans en-tête' })).status_code).toBe(400);
  });
});

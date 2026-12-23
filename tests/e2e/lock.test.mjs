// The lock of the packaged app: comfort at the next start, a question before what matters, and nothing readable on the disk.
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { AUDIT } from './audit.mjs';
import { binary, Driver, until } from './driver.mjs';

const PASSWORD = 'Un-Cheval-Correct-42';
/** On Linux without a keyring nothing is kept: OpenLab says it, and asks each time. */
const files = (dir) =>
  fs.readdirSync(dir, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? files(path.join(dir, e.name)) : [path.join(dir, e.name)]));

describe.skipIf(!binary)('the lock', () => {
  const app = new Driver();
  const text = () => app.ev('document.body.innerText');
  const unlock = async () => {
    await until(() => app.ev("!!document.querySelector('#lk-pw')"), 'lock screen');
    await app.fill('#lk-pw', PASSWORD);
  };
  const press = (label) => app.mustClick(label);
  const home = () => until(() => app.ev("!!document.querySelector('aside nav')"), 'home');
  const settings = async () => {
    await app.ev("document.querySelector('[data-testid=profile-menu]').click(); true");
    await until(() => app.ev("!!document.querySelector('[role=menuitem]')"), 'menu');
    await app.ev("document.querySelector('[role=menuitem]').click(); true");
    await until(() => app.ev("!!document.querySelector('[data-testid=lock-delay]')"), 'settings');
  };
  let canStay;

  beforeAll(async () => {
    await app.start();
    await app.size(1910, 1075);
    await app.fill('#acc-user', 'camille');
    await app.fill('#acc-pw', PASSWORD);
    await app.fill('#acc-pw2', PASSWORD);
    await press('Créer mon compte');
    await until(() => app.ev("!!document.querySelector('[data-testid=recovery-code]')"), 'code');
    await app.ev("document.querySelector('input[type=checkbox]').click(); true");
    await press('Continuer');
    await until(() => app.ev("!!document.querySelector('[data-testid=onboarding-pass], [data-testid=onboarding-skip]')"), 'welcome');
  }, 120_000);
  afterAll(() => app.dispose());

  it('offers to stay unlocked, ticked, and says what it means', async () => {
    await app.restart();
    await until(() => app.ev("!!document.querySelector('#lk-pw')"), 'lock screen');
    canStay = await app.ev("!!document.querySelector('[data-testid=stay-open]')");
    if (!canStay) return expect(await text()).toContain('n’est pas disponible');
    expect(await app.ev("document.querySelector('[data-testid=stay-open]').checked")).toBe(true);
    expect(await text()).toContain('n’est jamais enregistré');
    expect(await app.ev("[...document.querySelectorAll('#lk-delay option')].map((o) => o.innerText)")).toEqual([
      'Après 15 minutes sans activité',
      'Après 1 heure sans activité',
      'Après 8 heures sans activité',
      'Jamais sur cet ordinateur',
    ]);
    expect(await app.ev(AUDIT)).toEqual([]);
    await app.shot2('d1-deverrouiller');
  }, 90_000);

  it('does not ask again after a restart, and the password is nowhere', async () => {
    await unlock();
    await press('Déverrouiller');
    await until(() => app.ev("!document.querySelector('#lk-pw')"), 'open');
    if (!canStay) return;
    await app.restart();
    await until(
      async () =>
        !/verrouillé/.test(await text()) &&
        (await app.ev("!!document.querySelector('[data-testid=onboarding-pass], [data-testid=onboarding-skip], aside nav')")),
      'opened by itself'
    );
    for (const f of files(app.profile)) {
      let raw;
      try {
        raw = fs.readFileSync(f);
      } catch {
        continue; // held by the app
      }
      expect(raw.includes(PASSWORD), path.basename(f)).toBe(false);
    }
  }, 90_000);

  it('asks who is there before the lock is changed, then not again', async () => {
    if (!canStay) return;
    await app.api('/api/settings/onboarding', { value: { done: true } }).catch(() => {});
    if (await app.ev("!!document.querySelector('[data-testid=onboarding-skip]')"))
      await app.ev("document.querySelector('[data-testid=onboarding-skip]').click(); true");
    if (await app.ev("!!document.querySelector('[data-testid=onboarding-pass]')"))
      await app.ev("document.querySelector('[data-testid=onboarding-pass]').click(); true");
    await home();
    await settings();
    await app.ev("document.querySelector('[data-testid=lock-sleep]').click(); true");
    await until(() => app.ev("!!document.querySelector('[data-testid=confirm-identity]')"), 'question');
    expect(await app.ev(AUDIT)).toEqual([]);
    await app.shot2('d1-confirmer');
    await app.fill('[data-testid=confirm-identity] input', PASSWORD);
    await app.ev("document.querySelector('[data-testid=confirm-identity] button[type=submit]').click(); true");
    await until(() => app.ev("document.querySelector('[data-testid=lock-sleep]').checked"), 'changed');
    await app.ev(
      "(() => { const s = document.querySelector('[data-testid=lock-delay]'); s.value = '-1'; s.dispatchEvent(new Event('change', { bubbles: true })); return true; })()"
    );
    await until(() => app.ev("document.querySelector('[data-testid=lock-delay]').value === '-1'"), 'at each start');
    expect(await app.ev("!!document.querySelector('[data-testid=confirm-identity]')")).toBe(false);
    await app.ev("document.querySelector('[data-testid=lock-journal]').open = true; true");
    expect(await app.ev("document.querySelector('[data-testid=lock-journal]').innerText")).toMatch(
      /Identité confirmée, avec le mot de passe[\s\S]*session gardée sur cet ordinateur/
    );
    await app.shot2('d1-reglages-verrou');
  }, 60_000);

  it('at each start: the password again', async () => {
    if (!canStay) return;
    await app.restart();
    await until(() => app.ev("!!document.querySelector('#lk-pw')"), 'lock screen');
  }, 60_000);
});

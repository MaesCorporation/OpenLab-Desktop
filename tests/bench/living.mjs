// One figure of a real study changes: which results are marked, what an update writes, and what the model is asked. It starts
// from the profile that results.mjs kept: give it a copy, which is changed.
//
//   OPENLAB_E2E_BINARY=<path of the application> node tests/bench/living.mjs --out <folder with profile/> --fact "Loyer" --value 1500
//
//   --fact    words of the label of the fact; --value: its new value; --why: where it comes from
//   --update  the results to update, by recipe (default: all those that are marked)
//
// The files of each updated result are written in <folder>/after/<recipe>. Vitest never runs this file.
import fs from 'node:fs';
import path from 'node:path';
import { parseArgs } from 'node:util';

const { values: o } = parseArgs({
  options: {
    out: { type: 'string' },
    fact: { type: 'string' },
    value: { type: 'string' },
    why: { type: 'string', default: 'Devis' },
    update: { type: 'string', default: '' },
  },
});
const out = path.resolve(o.out || '.');
const profile = path.join(out, 'profile');
if (!o.out || !o.fact || !o.value || !fs.existsSync(profile) || !fs.existsSync(process.env.OPENLAB_E2E_BINARY || '')) {
  console.error('--out (with its profile), --fact, --value and OPENLAB_E2E_BINARY are needed: see the top of tests/bench/living.mjs');
  process.exit(1);
}
process.env.OPENLAB_E2E_BINARY = path.resolve(process.env.OPENLAB_E2E_BINARY);
const { Driver } = await import('../e2e/driver.mjs');
const app = new Driver();
fs.rmSync(app.profile, { recursive: true, force: true });
app.profile = profile;
const bytes = async (id) =>
  Buffer.from(
    await app.ev(`fetch('/api/files/${id}', { headers: { 'X-OpenLab-App': window.electronAPI.getAppSecret() } })
      .then((r) => r.arrayBuffer()).then((b) => { let s = ''; for (const c of new Uint8Array(b)) s += String.fromCharCode(c); return btoa(s); })`),
    'base64'
  );
const get = async (id) => (await app.api(`/api/research/${id}`)).study;

try {
  await app.start();
  await app.ready();
  const { studies } = await app.api('/api/research');
  const home = studies.find((s) => s.status === 'done' && !s.from_id && studies.some((x) => x.from_id === s.id));
  const { facts } = await app.api(`/api/research/${home.id}/facts`);
  const fact = facts.find((f) => f.value !== null && f.how !== 'sum' && f.label.includes(o.fact));
  if (!fact) throw new Error(`no fact says “${o.fact}”`);
  console.log(`F${fact.n} ${fact.label}: ${fact.shown} → ${o.value}`);
  const said = await app.api(`/api/research/${home.id}/fact`, { n: fact.n, value: o.value, why: o.why });
  if (said.error) throw new Error(said.error);
  const all = [{ id: home.id, recipe: 'study' }, ...(await get(home.id)).made_from];
  for (const r of all) {
    const { due } = (await get(r.id)).report.living || {};
    console.log(`\n${r.recipe}: ${due ? `${due.count} place(s), ${due.files.map((f) => `${f.name} ${f.count}`).join(', ')}` : 'not marked'}`);
    if (!due) continue;
    const { difference } = await app.api(`/api/research/${r.id}/update`);
    for (const f of difference.files) {
      for (const p of f.places) console.log(`  ${f.name} | ${p.where}\n    - ${p.before}\n    + ${p.after}${p.read ? '\n    (read again by the model)' : ''}`);
      for (const a of f.asks) console.log(`  ${f.name} ? ${a.why}\n    ${a.mine}\n    ${a.now}`);
    }
    if (o.update && !o.update.split(',').includes(r.recipe)) continue;
    const before = (await get(r.id)).measure;
    const from = Date.now();
    const choices = Object.fromEntries(difference.files.flatMap((f) => f.asks.map((a) => [a.id, 'new'])));
    const now = await app.api(`/api/research/${r.id}/update`, { choices });
    if (now.error) {
      console.log(`  not updated: ${now.error}`);
      continue;
    }
    const s = now.study;
    const calls = (k) => (s.measure?.[k] || 0) - (before?.[k] || 0);
    console.log(`  updated in ${Math.round((Date.now() - from) / 1000)} s, ${calls('calls')} call(s), ${calls('tokens_in')} + ${calls('tokens_out')} tokens`);
    console.log(`  ${s.events.at(-1).body.replaceAll('\n', '\n  ')}`);
    const folder = path.join(out, 'after', r.recipe);
    fs.mkdirSync(folder, { recursive: true });
    fs.writeFileSync(path.join(folder, 'result.md'), s.markdown);
    for (const f of s.events.at(-1).data.files || []) fs.writeFileSync(path.join(folder, f.name), await bytes(f.id));
    if (s.report.build?.artifact_id) fs.writeFileSync(path.join(folder, 'page.html'), (await app.api(`/api/research/${r.id}/page`)).page.content);
  }
} catch (err) {
  console.error(String(err.stack || err));
  process.exitCode = 1;
} finally {
  await app.quit().catch(() => {});
}

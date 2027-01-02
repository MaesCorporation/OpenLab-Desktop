// Settings › Browser: OpenLab's own browser, what agents may do with it, and the journal of what they did.
import React, { useEffect, useState } from 'react';
import { Download, Eye, Globe, Trash2 } from 'lucide-react';
import { api, type BrowserLogEntry, type BrowserSettings } from '../services/api';
import { tx, txMap } from '../i18n';
import { Sure } from './dialog';
import { fmtDate } from './proactive/RunCard';
import { btn, field, panel } from './ui';

const OUTCOME = txMap({
  ok: ['fait', 'done'],
  page_check: ['vérification demandée par le site', 'check asked by the site'],
  injection: ['texte adressé à un agent, ignoré', 'text addressed to an agent, ignored'],
  never: ['refusé : jamais par un agent', 'refused: never by an agent'],
  password: ['refusé : mot de passe', 'refused: password'],
  site_blocked: ['refusé : site interdit', 'refused: forbidden site'],
  user_control: ['attendu : vous aviez la main', 'waited: you had control'],
  guard: ['limite atteinte', 'limit reached'],
});
const TOOL = txMap({
  browser_open: ['ouvre', 'opens'],
  browser_snapshot: ['relit', 'reads'],
  browser_click: ['clique', 'clicks'],
  browser_type: ['écrit', 'types'],
  browser_select: ['choisit', 'chooses'],
  browser_scroll: ['fait défiler', 'scrolls'],
  browser_back: ['revient', 'goes back'],
  browser_wait: ['attend', 'waits'],
  browser_screenshot: ['prend une capture', 'takes a picture'],
  browser_close: ['ferme un onglet', 'closes a tab'],
});
const OUTCOMES = ['ok', 'page_check', 'injection', 'never', 'password', 'site_blocked', 'user_control', 'guard'];
const TOOLS = [
  'browser_open',
  'browser_snapshot',
  'browser_click',
  'browser_type',
  'browser_select',
  'browser_scroll',
  'browser_back',
  'browser_wait',
  'browser_screenshot',
  'browser_close',
];

/** The picture kept after an act the user agreed to. Loaded with the app's credentials, shown from memory. */
const Proof: React.FC<{ path: string; alt: string }> = ({ path, alt }) => {
  const [src, setSrc] = useState('');
  useEffect(() => {
    let url = '';
    api.browserShot(path).then((b) => b && setSrc((url = URL.createObjectURL(b))));
    return () => {
      if (url) URL.revokeObjectURL(url);
    };
  }, [path]);
  return src ? <img src={src} alt={alt} className="mt-2 max-w-full rounded-[var(--radius-panel)] border border-[var(--border-subtle)]" /> : null;
};

export const BrowserPanel: React.FC = () => {
  const [entries, setEntries] = useState<BrowserLogEntry[]>([]);
  const [available, setAvailable] = useState(true);
  const [cfg, setCfg] = useState<BrowserSettings>({ enabled: true, blockedSites: [], maxActions: 30, keepProofs: true });
  const [sites, setSites] = useState('');
  const [step, setStep] = useState(0);
  const [said, setSaid] = useState('');
  const [logins, setLogins] = useState<{ host: string; username: string }[]>([]);
  const [login, setLogin] = useState({ site: '', username: '', password: '' });
  const [error, setError] = useState('');

  const load = async () => {
    try {
      const r = await api.browserLog();
      setEntries(r.entries);
      setAvailable(r.available);
      setCfg(r.settings);
      setSites(r.settings.blockedSites.join('\n'));
      setLogins((await api.browserLogins()).logins);
    } catch (e: any) {
      setError(e.message || String(e));
    }
  };
  useEffect(() => {
    load();
  }, []);
  const save = async (next: Partial<BrowserSettings>) => {
    setError('');
    try {
      await api.saveSetting('browser', { ...cfg, ...next });
      await load();
      setSaid(tx('Enregistré.', 'Saved.'));
    } catch (e: any) {
      setError(e.message || String(e));
    }
  };

  // Replay: from the oldest step to the newest, one at a time.
  const steps = [...entries].reverse();
  const shown = steps[Math.min(step, Math.max(0, steps.length - 1))];

  return (
    <div className="space-y-6" data-testid="browser-panel">
      <section className={`${panel} p-4 space-y-3`}>
        <h3 className="text-sm font-medium text-[var(--text-primary)]">{tx('Le navigateur d’OpenLab', 'OpenLab’s browser')}</h3>
        <p className="text-[13px] text-[var(--text-secondary)]">
          {tx(
            'Un Chromium sur cet ordinateur, dans un profil à part : ses cookies, ses connexions et son historique ne sont pas ceux de votre navigateur personnel. Les agents y cherchent et y naviguent ; vous pouvez les regarder faire, et prendre la main à tout moment. Ils n’y tapent jamais de mot de passe. Envoyer, réserver, s’inscrire, publier, supprimer ou payer vous est demandé à chaque fois, sauf à un agent que vous avez laissé libre, dans les limites que vous avez fixées.',
            'A Chromium on this computer, in a profile of its own: its cookies, logins and history are not those of your personal browser. Agents search and browse in it; you can watch them, and take over at any time. They never type a password there. Sending, booking, signing up, publishing, deleting or paying is asked of you each time, except of an agent you set free, within the limits you chose.'
          )}
        </p>
        {!available && cfg.enabled && (
          <p className="text-xs text-[var(--warning)]">
            {tx('Le navigateur n’existe que dans l’application de bureau.', 'The browser only exists in the desktop app.')}
          </p>
        )}
        <div className="flex flex-wrap items-center gap-2">
          <label className="flex items-center gap-2 min-h-6 text-[13px] text-[var(--text-primary)]">
            <input
              type="checkbox"
              checked={cfg.enabled}
              onChange={(e) => save({ enabled: e.target.checked })}
              className="accent-[var(--accent)]"
              data-testid="browser-enabled"
            />
            {tx('Les agents peuvent utiliser le navigateur', 'Agents may use the browser')}
          </label>
          <button
            type="button"
            onClick={() => api.showBrowser().catch((e) => setError(e.message))}
            disabled={!available}
            className={btn.secondary}
            data-testid="browser-show"
          >
            <Eye className="w-4 h-4" aria-hidden="true" /> {tx('Voir le navigateur', 'Show the browser')}
          </button>
        </div>
        <p className="text-xs text-[var(--text-secondary)]">
          {tx(
            'Un agent n’a le navigateur que si ses outils le permettent (réglages de l’agent). En mode local uniquement, il n’est jamais utilisé.',
            'An agent only has the browser if its tools allow it (the agent’s settings). In local-only mode, it is never used.'
          )}
        </p>
      </section>

      <section className={`${panel} p-4 space-y-3`}>
        <h3 className="text-sm font-medium text-[var(--text-primary)]">{tx('Limites', 'Limits')}</h3>
        <form
          onSubmit={(e) => {
            e.preventDefault();
            save({ blockedSites: sites.split(/[\s,]+/).filter(Boolean) });
          }}
          className="space-y-1.5"
        >
          <label htmlFor="blocked-sites" className="block text-[13px] font-medium text-[var(--text-primary)]">
            {tx('Sites interdits à tous les agents', 'Sites forbidden to all agents')}
          </label>
          <textarea
            id="blocked-sites"
            rows={3}
            value={sites}
            onChange={(e) => setSites(e.target.value)}
            placeholder="banque.exemple"
            className={`${field} font-mono-code`}
            data-testid="blocked-sites"
          />
          <p className="text-xs text-[var(--text-secondary)]">
            {tx(
              'Un domaine par ligne. Ses sous-domaines sont interdits aussi. Vous, vous pouvez toujours y aller.',
              'One domain per line. Its subdomains are forbidden too. You can still go there yourself.'
            )}
          </p>
          <button type="submit" className={btn.secondary}>
            {tx('Enregistrer', 'Save')}
          </button>
        </form>
        <div className="flex flex-wrap items-center gap-2">
          <label htmlFor="max-actions" className="text-[13px] text-[var(--text-primary)]">
            {tx('Actions au plus par travail', 'Actions at most per work')}
          </label>
          <input
            id="max-actions"
            type="number"
            min={5}
            max={200}
            value={cfg.maxActions}
            onChange={(e) => setCfg({ ...cfg, maxActions: Number(e.target.value) })}
            onBlur={() => save({ maxActions: cfg.maxActions })}
            className={`${field} !w-24`}
          />
          {cfg.maxActions === 30 && <span className="text-xs text-[var(--text-secondary)]">{tx('Un grand modèle peut aller jusqu’à 200, tant que vous laissez 30.', 'A large model can go up to 200, as long as you leave 30.')}</span>}
        </div>
        <label className="flex items-center gap-2 min-h-6 text-[13px] text-[var(--text-primary)]">
          <input type="checkbox" checked={cfg.keepProofs} onChange={(e) => save({ keepProofs: e.target.checked })} className="accent-[var(--accent)]" />
          {tx('Garder une capture après chaque action que vous avez acceptée', 'Keep a picture after each action you accepted')}
        </label>
      </section>

      <section className={`${panel} p-4 space-y-3`} aria-labelledby="browser-journal">
        <div className="flex flex-wrap items-center gap-2">
          <h3 id="browser-journal" className="flex-1 text-sm font-medium text-[var(--text-primary)]">
            {tx('Journal', 'Journal')} ({entries.length})
          </h3>
          <button
            type="button"
            disabled={!entries.length}
            onClick={async () => {
              const b = await api.browserExport();
              if (!b) return;
              const a = document.createElement('a');
              a.href = URL.createObjectURL(b);
              a.download = 'openlab-journal-navigateur.json';
              a.click();
              setTimeout(() => URL.revokeObjectURL(a.href), 1000);
            }}
            className={btn.secondary}
          >
            <Download className="w-4 h-4" aria-hidden="true" /> {tx('Exporter', 'Export')}
          </button>
          <Sure
            label={tx('Effacer le journal', 'Erase the journal')}
            icon={<Trash2 className="w-4 h-4" aria-hidden="true" />}
            confirm={tx('Effacer', 'Erase')}
            consequence={tx('Tout le journal et ses captures sont effacés.', 'The whole journal and its pictures are erased.')}
            disabled={!entries.length}
            onConfirm={async () => {
              setEntries((await api.eraseBrowserLog()).entries);
              setStep(0);
            }}
          />
        </div>
        {!entries.length ? (
          <p className="text-[13px] text-[var(--text-secondary)]">{tx('Aucune action pour le moment.', 'No action yet.')}</p>
        ) : (
          <>
            <div className="flex flex-wrap items-center gap-2" data-testid="browser-replay">
              <button type="button" onClick={() => setStep(Math.max(0, step - 1))} disabled={step <= 0} className={btn.secondary}>
                {tx('Étape précédente', 'Previous step')}
              </button>
              <span role="status" className="text-xs text-[var(--text-secondary)]">
                {tx(`Étape ${Math.min(step, steps.length - 1) + 1} sur ${steps.length}`, `Step ${Math.min(step, steps.length - 1) + 1} of ${steps.length}`)}
              </span>
              <button type="button" onClick={() => setStep(Math.min(steps.length - 1, step + 1))} disabled={step >= steps.length - 1} className={btn.secondary}>
                {tx('Étape suivante', 'Next step')}
              </button>
            </div>
            {shown && (
              <div
                className="p-3 rounded-[var(--radius-panel)] border border-[var(--border-subtle)] text-[13px] text-[var(--text-primary)]"
                data-testid="browser-step"
              >
                <p>
                  <span className="font-medium">{fmtDate(shown.at)}</span> · {TOOLS.includes(shown.tool) ? TOOL[shown.tool as 'browser_open'] : shown.tool} ·{' '}
                  {OUTCOMES.includes(shown.outcome) ? OUTCOME[shown.outcome as 'ok'] : shown.outcome}
                  {shown.consent && ` · ${tx('accord donné', 'consent given')}`}
                </p>
                {shown.target && <p className="text-[var(--text-secondary)]">{shown.target}</p>}
                {shown.url && <p className="text-xs text-[var(--text-secondary)] break-all">{shown.url}</p>}
                {shown.detail && <p className="text-xs text-[var(--text-secondary)]">{shown.detail}</p>}
                {shown.shot && <Proof path={shown.shot} alt={tx('Capture de la page après l’action', 'Picture of the page after the action')} />}
              </div>
            )}
            <ul className="max-h-72 overflow-auto divide-y divide-[var(--border-subtle)]">
              {entries.map((e) => (
                <li key={e.id}>
                  <button
                    type="button"
                    onClick={() => setStep(steps.findIndex((x) => x.id === e.id))}
                    className="w-full text-left py-1.5 text-xs text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
                  >
                    <Globe className="inline w-3.5 h-3.5 mr-1" aria-hidden="true" />
                    {fmtDate(e.at)} · {TOOLS.includes(e.tool) ? TOOL[e.tool as 'browser_open'] : e.tool} ·{' '}
                    {OUTCOMES.includes(e.outcome) ? OUTCOME[e.outcome as 'ok'] : e.outcome} · {e.url.replace(/^https?:\/\//, '').slice(0, 60)}
                  </button>
                </li>
              ))}
            </ul>
          </>
        )}
      </section>

      <section className={`${panel} p-4 space-y-3`} aria-labelledby="browser-logins">
        <h3 id="browser-logins" className="text-sm font-medium text-[var(--text-primary)]">
          {tx('Identifiants enregistrés', 'Saved logins')}
        </h3>
        <p className="text-[13px] text-[var(--text-secondary)]">
          {tx(
            'Pour un site où vous vous connectez souvent. Le mot de passe est chiffré sur cet ordinateur ; il n’est jamais montré à un agent ni écrit dans un journal. C’est vous qui le faites remplir, avec le bouton « Remplir mon identifiant » de la fenêtre du navigateur, sur ce site seulement.',
            'For a site you often log in to. The password is encrypted on this computer; it is never shown to an agent nor written in a journal. You have it filled in yourself, with the “Fill in my login” button of the browser window, on that site only.'
          )}
        </p>
        {logins.length > 0 && (
          <ul className="divide-y divide-[var(--border-subtle)]" data-testid="browser-logins-list">
            {logins.map((l) => (
              <li key={l.host} className="flex items-center gap-2 py-1.5 text-[13px] text-[var(--text-primary)]">
                <span className="flex-1">
                  {l.host} · {l.username}
                </span>
                <Sure
                  label={tx('Oublier', 'Forget')}
                  ariaLabel={tx(`Oublier l’identifiant de ${l.host}`, `Forget the login of ${l.host}`)}
                  iconOnly
                  icon={<Trash2 className="w-4 h-4" aria-hidden="true" />}
                  confirm={tx('Oublier', 'Forget')}
                  consequence={tx('Le mot de passe enregistré est effacé de cet ordinateur.', 'The saved password is erased from this computer.')}
                  onConfirm={async () => setLogins((await api.removeBrowserLogin(l.host)).logins)}
                />
              </li>
            ))}
          </ul>
        )}
        <form
          onSubmit={async (e) => {
            e.preventDefault();
            setError('');
            try {
              setLogins((await api.saveBrowserLogin(login.site, login.username, login.password)).logins);
              setLogin({ site: '', username: '', password: '' });
              setSaid(tx('Identifiant enregistré.', 'Login saved.'));
            } catch (err: any) {
              setError(err.message || String(err));
            }
          }}
          className="grid gap-2 sm:grid-cols-[1fr_1fr_1fr_auto] items-end"
        >
          <label className="text-xs text-[var(--text-secondary)]">
            {tx('Site', 'Site')}
            <input
              value={login.site}
              onChange={(e) => setLogin({ ...login, site: e.target.value })}
              placeholder="exemple.fr"
              autoComplete="off"
              className={field}
            />
          </label>
          <label className="text-xs text-[var(--text-secondary)]">
            {tx('Identifiant', 'User name')}
            <input value={login.username} onChange={(e) => setLogin({ ...login, username: e.target.value })} autoComplete="off" className={field} />
          </label>
          <label className="text-xs text-[var(--text-secondary)]">
            {tx('Mot de passe', 'Password')}
            <input
              type="password"
              value={login.password}
              onChange={(e) => setLogin({ ...login, password: e.target.value })}
              autoComplete="new-password"
              className={field}
            />
          </label>
          <button type="submit" disabled={!login.site || !login.username || !login.password} className={btn.secondary}>
            {tx('Enregistrer', 'Save')}
          </button>
        </form>
      </section>

      <section className={`${panel} p-4 space-y-3`}>
        <h3 className="text-sm font-medium text-[var(--text-primary)]">{tx('Profil du navigateur', 'Profile of the browser')}</h3>
        <p className="text-[13px] text-[var(--text-secondary)]">
          {tx(
            'Ses cookies, ses connexions, son historique et son cache. Les effacer ferme ses onglets et déconnecte de tous les sites.',
            'Its cookies, logins, history and cache. Erasing them closes its tabs and logs out of every site.'
          )}
        </p>
        <Sure
          label={tx('Effacer tout le profil', 'Erase the whole profile')}
          icon={<Trash2 className="w-4 h-4" aria-hidden="true" />}
          confirm={tx('Effacer', 'Erase')}
          consequence={tx(
            'Les connexions aux sites sont perdues ; il faudra vous reconnecter.',
            'The logins to sites are lost; you will have to log in again.'
          )}
          disabled={!available}
          onConfirm={async () => {
            await api.clearBrowserProfile();
            setSaid(tx('Profil effacé.', 'Profile erased.'));
          }}
        />
      </section>
      {(said || error) && (
        <p role={error ? 'alert' : 'status'} className={`text-xs ${error ? 'text-[var(--danger)]' : 'text-[var(--text-secondary)]'}`}>
          {error || said}
        </p>
      )}
    </div>
  );
};

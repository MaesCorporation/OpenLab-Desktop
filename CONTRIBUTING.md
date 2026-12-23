# Contributing to OpenLab

Thanks for helping! Issues and pull requests are welcome in English or French.

## Getting started

```bash
npm ci
npm run dev        # Vite + Electron with hot reload
```

Node.js 24 is required (Electron 45 embeds Node 24; the backend uses `node:sqlite`).

`node scripts/python-runtime.cjs` prepares the Python of the closed boxes (45 s, once); without it, tests that need it
are skipped. `--update` looks for newer versions: review the diff of `python.lock.json`.

## Before opening a pull request

```bash
npm run typecheck
npm run lint
npm test                 # unit, security, integrity
npm run dist:dir && npm run test:e2e   # end-to-end on the packaged app (UI or Electron changes)
```

- Keep changes focused; explain the *why* in the description.
- UI: use the CSS tokens (`var(--bg-surface)`, `var(--text-primary)`, `var(--accent)`…). No hard-coded colours in
  `src/components` — CI checks it.
- Text: French is the source language. Add strings to `src/i18n/fr.ts` and `src/i18n/en.ts` for the main chrome.
- Accessibility: buttons with only an icon need an `aria-label`; keep WCAG AA contrast in both themes.
- Security-sensitive areas (local API, IPC, artifact frame, tools, extensions, storage) need a test in
  `tests/security` and an update of [SECURITY_MODEL.md](SECURITY_MODEL.md) when a threat or protection changes.
- Never commit API keys, tokens or personal data. Test data uses `.invalid` domains and the mock model in
  `tests/e2e/mock-openai.mjs`.
- Don't use third-party brand names, logos or visuals in the app or docs beyond plain, factual references to
  supported providers.

## Checks on GitHub

Each push of a pull request is checked on Windows and Linux: code, packaged app, tests of the packaged app. CodeQL and the
search for secrets run at each push too. A new push cancels the check it replaces.

Macs are scarce on GitHub, so one is asked only when the work is ready:

- **Actions > CI > Run workflow**: choose the branch, leave “Include Mac” ticked. Or `gh workflow run ci.yml --ref <branch> -f mac=true`.
- Or put the label `macos-ci` on the pull request. While it is there, each push asks for a Mac again.
- The main branch and releases always have it.

Before merging, the version that is merged must be green on Windows, Linux and Mac, packaged app included. For pull
requests stacked on each other, one final check with Mac on the last branch is enough to decide, as it holds all the
others. Each merge is then checked again on the main branch, on the three systems. Until the Mac is green, the
description of the pull request says that it has not been checked.

## Project layout

| Path | What |
|---|---|
| `electron/` | Main process, preload bridge, tray, updates |
| `server/` | Local backend (HTTP + WebSocket), AI router, storage, security, scheduler, RAG, customization |
| `src/` | React renderer (`components/`, `extensions/` slots, `theme/`, `i18n/`) |
| `tests/` | `security/`, `integrity/`, `providers/`, `features/`, `e2e/` |
| `docs/` | Customization guide, screenshots |
| `examples/extensions/` | Sample declarative extensions |

## Releases

Maintainers bump `package.json` `version`, update [CHANGELOG.md](CHANGELOG.md), then push a `vX.Y.Z` tag. See
[.github/workflows/release.yml](.github/workflows/release.yml).

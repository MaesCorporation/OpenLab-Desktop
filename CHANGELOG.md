# Changelog

All notable changes are listed here. Format: [Keep a Changelog](https://keepachangelog.com/), versions follow
[Semantic Versioning](https://semver.org/).

## [1.0.1] — 2026-12-03

### Added
- First-launch wizard: finds the local AI servers that answer on this computer (Ollama, LM Studio, llama.cpp, custom
  endpoint) and lets you pick a model, or add a cloud key. Nothing is enabled without a click.
- Search highlights the matching words, ranks results by relevance and works with the keyboard (↑ ↓ Enter Esc).
- Editable keyboard shortcuts (Profile menu → Keyboard shortcuts), with conflict detection.
- Notification sounds (the existing "Sound effects" setting now works) and the "Native alerts" setting is honoured.
- Settings → Tool permissions: every tool with its kind (read-only, side effect, diff-reviewed) and a per-tool choice
  (default, always allow, always ask, deny).
- Code mode terminal: run your own commands in the workspace folder, streamed output, stop button, history. The model
  has no access to it and paired devices are refused.

- Plugins (API v2): JavaScript plugins that add tools for the model, composer buttons and a side panel, installed from
  GitHub (pinned to a commit, every file hashed) or a local folder after a review of their permissions. They run in a
  sandboxed frame that can only reach the hosts they declare. Example in `examples/plugins/word-tools`, guide in
  `docs/plugins.md`.

- Remote control secured with Tailscale: when Tailscale is installed, OpenLab serves itself at an HTTPS address on
  your private Tailscale network (encrypted, reachable only by your devices). Tailscale is optional; the local network
  without Tailscale (plain HTTP, not encrypted) is now a separate option, off by default, enabled only after a warning.

- Full English interface (Settings › Appearance › Language): every screen, server message, tool description,
  built-in connector and skill, date and amount follows the chosen language. Scheduled tasks understand English
  phrases ("every Monday at 8:30am"). README screenshots are now in English.
- Chat: the model's reasoning is shown live; a clear message when the output limit is reached; response length
  "Auto" by default (the model's own maximum) with an optional limit up to 128K tokens; Chat/Code switch in the
  sidebar.

### Fixed
- One live answer per conversation, and Stop really stops the model.
- The page language (`<html lang>`) matches the interface from the first paint; the settings window is announced as
  a dialog to screen readers.

### Security
- N4/N4b: remote control no longer opens the unencrypted local network by itself; Tailscale recommended and explained.
- P1–P6: plugin isolation, declared network hosts enforced by CSP, approval for plugin tools, integrity checks,
  disabled-on-install and on permission growth, refused to paired devices.
- C9: the HTTP connector checks the address again when connecting (DNS rebinding).
- N13: local paths and the user name are removed from error messages sent to paired devices.
- E2: IPC sender check moved to `electron/ipc-guard.cjs` and unit-tested.
- C1: tool results reach the model wrapped as untrusted data.
- C5: on a paired browser, artifacts run only after a click.

## [1.0.0] — 2026-12-02

First public version.

### Added
- Chat with local (Ollama, LM Studio, vLLM, llama.cpp) and cloud providers (OpenAI-compatible APIs, Gemini,
  OpenRouter…) with streaming, tools, reasoning effort and per-message usage.
- Artifacts (React/TSX, HTML, SVG, Mermaid) rendered offline in a sandboxed frame: preview, code, side by side,
  version diff, full screen, own window, gallery with live thumbnails, model updates of existing artifacts.
- Design workspace: Desktop/Tablet/Mobile frames, version history, pinned comments sent to the model, TSX/HTML and
  PNG export.
- Real token and cost accounting (provider-reported usage, OpenRouter prices or your own), monthly budget alerts,
  usage widget and settings.
- Projects with a local knowledge base (PDF, DOCX, text; optional Ollama embeddings).
- Scheduled tasks (cron or French phrases), run history, catch-up.
- MCP servers, skills, file and web-search connectors with Auto/Ask/Plan approval policy.
- Optional local account lock (password + recovery code) sealing API keys; phone pairing for remote control.
- Themes (dark/light/system, six accents, text size, compact), French/English interface, profile menu, keyboard
  shortcuts.
- Customization layers (`theme.json`, `layout.json`, `user.css`, declarative extensions), hot reload, restore
  points, `.olprofile` export/import, "Personnaliser avec l'IA", `--safe-mode`.
- Tray, launch at login, auto-updates from GitHub Releases.
- Data integrity: WAL, migrations, integrity check with automatic recovery, daily and pre-migration backups.

### Security
- Hardened Electron (sandbox, context isolation, fuses, CSP), per-launch API secret, origin/host checks, SSRF guard,
  path confinement, encrypted secrets, fuzzed API. See SECURITY_MODEL.md.

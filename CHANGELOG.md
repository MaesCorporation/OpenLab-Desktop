# Changelog

All notable changes are listed here. Format: [Keep a Changelog](https://keepachangelog.com/), versions follow
[Semantic Versioning](https://semver.org/).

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

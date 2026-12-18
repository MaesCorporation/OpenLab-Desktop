<p align="center">
  <img src="build/icon.png" width="96" alt="OpenLab logo">
</p>

<h1 align="center">OpenLab</h1>

<p align="center">
  A local-first desktop studio for any AI model — chat, artifacts, projects, scheduled tasks and design reviews,<br>
  with your data on your computer.
</p>

<p align="center">
  <a href="https://github.com/MaesCorporation/OpenLab-Desktop/releases">Download</a> ·
  <a href="docs/extensions.md">Customize</a> ·
  <a href="SECURITY_MODEL.md">Security model</a> ·
  <a href="README.fr.md">Français</a>
</p>

![OpenLab — React artifact rendered next to the conversation](docs/screenshots/03-react-artifact.png)

## What it does

- **Any model, local or remote.** Ollama, LM Studio, vLLM and llama.cpp on your machine; OpenAI, Google Gemini,
  Groq, Mistral, DeepSeek, OpenRouter and any OpenAI-compatible API in the cloud. Local by default: nothing leaves
  your computer unless you add a cloud provider.
- **Artifacts.** React (TSX), HTML, SVG and Mermaid render offline in a sandboxed frame (no network, no access to
  the app). Preview, code, side by side, version diff, full screen, own window, gallery with live thumbnails. The
  model can update an existing artifact; you can ask it to fix a rendering error.
- **Design workspace.** Review HTML/React artifacts in Desktop, Tablet and Mobile frames, browse versions, pin
  comments on the preview and send them to the model as one revision request. Export TSX/HTML or PNG.
- **Real usage and costs.** Tokens (input, cache, output, reasoning) as reported by each provider; prices from your
  own overrides or OpenRouter's catalogue, marked as estimates — never invented. Monthly budget with alerts.
- **Projects.** Chats, agents, artifacts, documents (PDF, DOCX, text, notes) and tasks about one subject, on one page.
  Answers show the extracts they were given. Measured studies compare models on your own questions: the criteria are
  frozen first, and the verdict is computed by the code, never by a model. Export and import in one file.
- **Moving in.** Bring your chats, projects, documents and memories from the official export of ChatGPT or Claude. You see
  everything before it is written, a newer export adds only what is new, and one gesture takes an import away.
- **Voice, on your computer.** Dictate, or hold a whole conversation: speech is transcribed locally and answers are read by
  the voices of your system. Voice notes go in your projects. Nothing is sent to an online voice service.
- **An API, and an MCP server.** Let a script or Claude Code talk to your agents with a token that does only what you
  allowed. See [docs/api.md](docs/api.md) (in French).
- **On a server, if you want (in preparation).** Your agents available while your computer is off, behind a passphrase.
  Not yet ready to be put online: see [docs/hosting.md](docs/hosting.md) (in French).
- **Scheduled tasks.** Cron or plain-language schedules ("tous les lundis à 9h"), run history, catch-up after sleep.
- **A personal assistant, and a catalogue.** At the first start, an assistant that remembers, prepares and reminds you
  in time. Then one agent for each domain of life (family, work, money and paperwork, learning, small business), each
  with a sheet that says what it does and never does, and tools limited to its domain.
- **Agents.** Give each one a mission, a model (local first), its own memory, tools, budget and tasks, then talk to it
  like in any chat. An agent can take the first step, says why, and waits for your consent before anything that sends,
  changes or deletes. One switch pauses everything. Guide: [docs/agents-guide.md](docs/agents-guide.md) (in French).
- **Memory you can read.** Your profile, goals and memories are Markdown files you can edit with any editor.
- **From your phone.** Talk to your agents and answer their requests from Telegram, Discord, Slack, the official
  WhatsApp API, Signal, Matrix, Microsoft Teams, Google Chat or e-mail, with one bot per agent if you wish. All are off by
  default and not yet tried with real accounts.
- **Tools, under your control.** MCP servers, file and web connectors with an approval policy
  (Auto / Ask / Plan), SSRF protection and folder confinement.
- **Skills from elsewhere.** Install them from ClawHub, GitHub, a folder or an archive, in the open AgentSkills format.
  You see everything first, you choose which agents get them, and each script asks for your consent.
  See [docs/skills.md](docs/skills.md) (in French).
- **An honest web search.** Tavily, Brave or your own SearXNG. The sources come from the search, not from the model, and
  a search that found nothing says so.
- **Lock and remote.** Optional local account (password + recovery code) that also seals your API keys; optional
  pairing of a phone, encrypted through [Tailscale](https://tailscale.com) (recommended; without it the local
  network connection is not encrypted).
- **Make it yours.** Dark, light or system theme, six accents, text size, French or English. Colour tokens,
  `user.css`, layout and declarative extensions in your data folder, hot-reloaded, with restore points and a safe
  mode — or describe the look you want and let the model propose a theme you preview before applying.
  See [docs/extensions.md](docs/extensions.md).
- **Plugins.** Install plugins from GitHub or a folder: they add tools, buttons and panels, run sandboxed, and can only
  reach the sites they declare. You review permissions and files before installing. See [docs/plugins.md](docs/plugins.md).

| | |
|---|---|
| ![Design workspace](docs/screenshots/12-design-tablet.png) | ![Light theme, artifact gallery](docs/screenshots/11-light-theme.png) |
| ![Mermaid diagram](docs/screenshots/05-mermaid-artifact.png) | ![Customization](docs/screenshots/10-customization.png) |

## Install

Download the installer for your system from the
[Releases page](https://github.com/MaesCorporation/OpenLab-Desktop/releases). No Node.js or other runtime needed.

| System | File | Notes |
|---|---|---|
| Windows 10/11 (x64, ARM64) | `OpenLab-Setup-<version>-<arch>.exe` | Until builds are code-signed, SmartScreen shows a warning: *More info → Run anyway*. |
| macOS 12+ (Apple Silicon, Intel) | `OpenLab-<version>-<arch>.dmg` | Unsigned builds: right-click the app → *Open* the first time. |
| Linux (x64) | `.AppImage` or `.deb` | AppImage: `chmod +x OpenLab-*.AppImage` then run it. |

Each release lists SHA-256 checksums. OpenLab checks GitHub Releases for updates (can be turned off in
*Settings › Application de bureau*).

**First steps:** start OpenLab → optionally protect it with a password → *Settings › Fournisseurs et modèles* to enable Ollama
or LM Studio (or add an API key) → pick the model under the message box.

Your data lives in `%APPDATA%\OpenLab\openlab` (Windows), `~/Library/Application Support/OpenLab/openlab` (macOS)
or `~/.config/OpenLab/openlab` (Linux), with automatic daily backups. Uninstalling keeps it.

## Build from source

Requires Node.js 24 and npm.

```bash
git clone https://github.com/MaesCorporation/OpenLab-Desktop.git
cd OpenLab-Desktop
npm ci
npm run dev          # development (Vite + Electron)
npm test             # unit, security and integrity tests
npm run dist:dir     # unpacked app in release/
npm run test:e2e     # end-to-end tests on the packaged app
npm run dist         # installers for the current OS
```

Releases: bump `version` in `package.json`, commit, then `git tag v1.2.3 && git push --tags`. The
[release workflow](.github/workflows/release.yml) builds and tests on Windows, macOS and Linux and uploads the
installers to a draft release. Signing secrets are optional and documented in that file.

## Security

OpenLab treats model output, tool results and artifacts as untrusted. The renderer has no Node.js, the local API
needs a per-launch secret, artifacts run in an isolated frame without network, Electron fuses are set, data is
written atomically with backups. Threats, protections, tests and open risks are listed in
[SECURITY_MODEL.md](SECURITY_MODEL.md). To report a vulnerability, see [SECURITY.md](SECURITY.md).

## Status

Version 1.1 is tested automatically (unit, security, integrity and end-to-end tests on the packaged binary) on
Windows, macOS and Linux in CI. What is **not** verified yet:

- providers were exercised against a local OpenAI-compatible test server and protocol unit tests, not yet against
  every real cloud API;
- messaging (Telegram, Discord, Slack, WhatsApp, Signal, Matrix, Teams, Google Chat, e-mail) was tested against simulated
  services, not with real accounts;
- macOS and Linux builds are tested in CI but have not been tried by hand;
- builds are not code-signed until signing certificates are configured.

Feedback and bug reports are welcome — see [CONTRIBUTING.md](CONTRIBUTING.md).

## License

[MIT](LICENSE). Bundled fonts (Inter, Newsreader, JetBrains Mono) are under the SIL Open Font License. Artifact
libraries (React, Babel, Tailwind CSS, Lucide, Mermaid) keep their own licenses and are pinned with checksums in
[vendor.lock.json](vendor.lock.json).

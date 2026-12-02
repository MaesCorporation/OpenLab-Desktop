# Customizing OpenLab — themes, layout, user.css and extensions

*[Version française plus bas](#version-française).*

OpenLab's look and parts of its layout can be changed **without touching the app's code**. Every
customization is **data** (JSON and CSS): nothing you drop in the data folder is executed.

## Where the files go

All files live in the OpenLab data folder:

| OS | Data folder |
| --- | --- |
| Windows | `%APPDATA%\OpenLab\openlab\` |
| macOS | `~/Library/Application Support/OpenLab/openlab/` |
| Linux | `~/.config/OpenLab/openlab/` |

Layers are applied in this order, each one overriding the previous:

1. **Defaults** — built into the app (`src/index.css`), dark and light.
2. **`theme.json`** — colour tokens.
3. **`layout.json`** — hide parts of the UI, turn extensions off.
4. **`user.css`** — your own CSS, using the stable `[data-ol-slot]` selectors.
5. **`extensions/<id>/manifest.json`** — packaged tokens, CSS and message templates.

Changes are picked up **live** (hot reload). Each change made from the app first saves a **restore
point** (`restore-points/`, last 20 kept): *Settings › Personnalisation › Profils et restauration*.

### Safe mode

If a customization makes the UI unusable, start OpenLab with `--safe-mode`:

```powershell
& "$env:LOCALAPPDATA\Programs\OpenLab\OpenLab.exe" --safe-mode
```

All layers are ignored (and can't be modified) until the next normal start.

## `theme.json`

```json
{
  "all":   { "--font-sans": "'Inter', sans-serif" },
  "dark":  { "--accent": "oklch(0.8 0.1 220)", "--bg-main": "oklch(0.2 0.01 260)" },
  "light": { "--accent": "oklch(0.5 0.15 250)" }
}
```

Available tokens: `--bg-main`, `--bg-sidebar`, `--bg-elevated`, `--bg-surface`, `--bg-surface-hover`,
`--border-subtle`, `--border-strong`, `--text-primary`, `--text-secondary`, `--text-muted`,
`--accent`, `--accent-hover`, `--accent-fg` (text on accent), `--danger`, `--success`, `--warning`,
`--info`, `--code-inline`, `--scrollbar`, `--scrollbar-hover`, `--font-sans`, `--font-serif`,
`--font-mono`.

Validation: names must match `--[a-z][a-z0-9-]*`; values may only contain colours, numbers, lengths
and font names. `url()`, `expression`, `;`, `{`, `}` are refused. Rejected entries are listed in
*Settings › Personnalisation*. Keep WCAG AA contrast (4.5:1 for text).

## `layout.json`

```json
{
  "hidden": ["sidebar.footer:usage"],
  "disabledExtensions": ["nord-night"]
}
```

`hidden` takes `"<slot>:<contribution id>"` entries. Built-in contributions: `sidebar.footer:usage`
(usage widget), `chat.composer.toolbar:extension-prompts` (extension message templates).

## `user.css` and stable selectors

`user.css` is injected as plain text. `@import` and remote `url()` are removed (only
`data:image/…` URLs are kept); the app's Content-Security-Policy blocks remote loads anyway.

Stable selectors (they will not be renamed within API v1):

| Selector | Part of the UI |
| --- | --- |
| `[data-ol-slot="sidebar"]` | the whole sidebar |
| `[data-ol-slot="sidebar.header"]` | logo / app name |
| `[data-ol-slot="sidebar.nav"]` | main navigation |
| `[data-ol-slot="sidebar.sections"]` | extra sections above recents |
| `[data-ol-slot="sidebar.recents"]` | recent conversations header |
| `[data-ol-slot="sidebar.footer"]` | usage widget area |
| `[data-ol-slot="chat.header"]` | top bar |
| `[data-ol-slot="chat.message.footer"]` | under each assistant message |
| `[data-ol-slot="chat.composer.toolbar"]` | composer buttons |
| `[data-ol-slot="settings.appearance"]`, `[data-ol-slot="settings.customization"]` | settings panels |

Root attributes: `html[data-theme="dark|light"]`, `html[data-accent="neutral|blue|violet|emerald|amber|rose"]`,
`html[data-density="comfortable|compact"]`.

## Extensions (API v1)

An extension is a folder `extensions/<id>/` with a `manifest.json`:

```json
{
  "id": "writing-prompts",
  "name": "Writing templates",
  "version": "1.0.0",
  "apiVersion": 1,
  "description": "Message templates in the composer toolbar.",
  "contributes": {
    "tokens": { "dark": { "--accent": "oklch(0.8 0.1 220)" } },
    "css": "style.css",
    "prompts": [{ "title": "Summarize", "text": "Summarize this text in 5 points:\n\n" }]
  }
}
```

Rules:

- `id` = folder name, `[a-z0-9-]`, 2–41 characters. `apiVersion` must be `1`.
- `contributes.tokens`: same format and validation as `theme.json`.
- `contributes.css`: a file **inside** the extension folder (symlinks and `..` that leave the
  folder are refused), max 256 KB, sanitized like `user.css`.
- `contributes.prompts`: up to 20 `{ title, text }` message templates, shown in the composer
  toolbar (slot `chat.composer.toolbar`).
- Extensions **cannot run code** in API v1. A broken extension is reported in
  *Settings › Personnalisation* and skipped; the rest of the app keeps working.

Slots defined by API v1: `sidebar.header`, `sidebar.nav`, `sidebar.sections`, `sidebar.footer`,
`chat.header`, `chat.message.footer`, `chat.composer.toolbar`, `artifact.renderers`,
`settings.tabs`, `views`, `commands`, `shortcuts`. Each rendered contribution is isolated by its own
error boundary. Contributions with code (views, commands) are reserved to built-in modules for now.

Examples: [`examples/extensions/`](../examples/extensions/) — copy a folder into your data folder's
`extensions/`.

## Profiles (`.olprofile`)

*Settings › Personnalisation › Exporter* saves `theme.json`, `layout.json` and `user.css` in one
`.olprofile` JSON file (no API keys, no conversations). *Importer* validates the file and writes it
after creating a restore point.

## “Personnaliser avec l'IA”

Describe the look you want; your default model returns token proposals. You see a **diff**
(before → after, with colour swatches) and can **preview** it live. Nothing is written until you
click *Appliquer*, and a restore point is created first. Values are validated like `theme.json`.

---

## Version française

L'apparence d'OpenLab et une partie de sa disposition se modifient **sans toucher au code** : tout
est **donnée** (JSON et CSS), rien n'est exécuté.

**Emplacement** : dossier de données d'OpenLab (voir le tableau ci-dessus), par exemple
`%APPDATA%\OpenLab\openlab\` sous Windows.

**Ordre des couches** : valeurs par défaut → `theme.json` → `layout.json` → `user.css` →
`extensions/<id>/manifest.json`. Les changements sont pris en compte à chaud. Chaque modification
faite depuis l'application crée d'abord un **point de restauration** (les 20 derniers sont gardés).

**Mode sans échec** : lancer OpenLab avec `--safe-mode` ignore toutes les couches jusqu'au prochain
démarrage normal.

**`theme.json`** : jetons de couleur par mode (`all`, `dark`, `light`). Noms `--[a-z0-9-]`, valeurs
limitées aux couleurs, nombres, longueurs et polices ; `url()`, `expression`, `;`, `{`, `}` sont
refusés. Gardez un contraste AA.

**`layout.json`** : `hidden` (`"emplacement:contribution"`, par ex. `sidebar.footer:usage`) et
`disabledExtensions`.

**`user.css`** : CSS libre, injecté comme texte ; `@import` et `url()` distantes sont retirés.
Utilisez les sélecteurs stables `[data-ol-slot="…"]` du tableau ci-dessus.

**Extensions (API v1)** : un dossier `extensions/<id>/` avec `manifest.json` pouvant fournir des
jetons, un fichier CSS interne au dossier et jusqu'à 20 modèles de messages. Pas de code exécutable.
Une extension cassée est signalée et ignorée, le reste de l'application fonctionne. Exemples dans
[`examples/extensions/`](../examples/extensions/).

**Profils `.olprofile`** : export/import du thème, de la disposition et de `user.css` (ni clés ni
conversations), avec point de restauration.

**Personnaliser avec l'IA** : le modèle propose des jetons ; vous voyez les différences et un
aperçu avant de valider. Rien n'est écrit sans votre clic sur *Appliquer*.

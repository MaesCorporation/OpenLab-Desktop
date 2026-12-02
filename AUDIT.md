# Audit OpenLab — phase 1

Date : 2026-12-01 · Base auditée : état du dossier avant tout commit (pas d'historique Git).

## Méthode

- Lecture complète de `electron/`, `server/**` et `src/App.tsx`, `src/services/api.ts`, `src/types`, `Sidebar`, `ArtifactPanel`, `index.css`, `index.html`. Les autres composants ont été parcourus par recherche ciblée.
- `npm ci` : OK (456 paquets, 6 vulnérabilités « moderate » signalées par `npm audit`, toutes dans l'outillage de build).
- `npm run build` (tsc + vite) : OK, bundle JS de 494 kB.
- Tests dynamiques sur un backend lancé avec une base **jetable** (`CLAUDE_DATA_DIR` temporaire, port 3999), puis arrêté et supprimé.
- Électron 45.5.0 embarque **Node 24.22.3**. Test en `ELECTRON_RUN_AS_NODE=1` : `node:sqlite` fonctionne sans flag et **FTS5 est disponible**. Décision : on garde `node:sqlite` et on ne passe pas à `better-sqlite3`, ce qui évite toute recompilation native.

Légende du statut : ✅ confirmé · ❌ infirmé · ◐ partiellement vrai · 🆕 constat absent de la liste initiale.
Gravité : **C** critique · **H** haute · **M** moyenne · **B** basse.

---

## Bloquants distribution (§2.1)

| # | Constat | Statut | Grav. | Preuve | Correction prévue (phase) |
|---|---|---|---|---|---|
| D1 | `build.files` n'inclut pas `server/` | ✅ | C | `package.json` : `dist/**`, `electron/**` seulement | Ajouter `server/**`, `vendor/**`, et sortir `server/` de l'asar (`asarUnpack`) si nécessaire (3) |
| D2 | Backend lancé via `spawn('node')` | ✅ | C | `main.cjs:12` : `process.execPath.includes('electron') ? 'node' : …` | `utilityProcess.fork()` ; `node:sqlite` validé dans Node 24 d'Electron 45 (3) |
| D3 | `dist` limité à `--win` | ✅ | H | `package.json` | Cibles NSIS, DMG, AppImage et deb, plus les scripts `dist:*` (7) |
| D4 | Google Fonts dans `index.html` | ✅ | M | `index.html:7-11` | `@fontsource/*` embarqué (3) |
| D5 | CDN dans les artéfacts (tailwind, unpkg react@18, react-dom, babel, `lucide@latest`, mermaid via jsDelivr) | ✅ | H | `ArtifactPanel.tsx:19,36-40,55` | Dossier `vendor/` servi par le backend (3, puis 6) |
| D6 | Données personnelles en dur | ✅ | H | `db.mjs:225-230` (nom, rôle, e-mail), `App.tsx:293-294,351`, `Sidebar.tsx:196`, `WelcomeView.tsx:32`, `package.json` `author` | Profil vide neutre, initiales calculées, fallback « Vous » (3) |
| D7 | Marque « Claude » dans les noms techniques | ✅ | M | `claude-local-data`, `CLAUDE_DATA_DIR`, `CLAUDE_PORT`, `claude_local.sqlite`, `claude_remote_token`, `.claude-desktop-local`, `package-lock` `name`, classe CSS `.prose-claude` | Renommage `openlab` + migration douce de `userData/claude-local-data` **et** de `~/.claude-desktop-local` (dossier réellement présent sur cette machine) (3) |
| D8  🆕 | **L'app packagée ne peut pas joindre son backend** | 🆕 | C | `api.ts:getBaseUrl()` renvoie `''` hors port 5173. Sous `file://`, `fetch('/api/…')` vise `file:///api/…`, et l'URL WebSocket devient `file:///ws` | Le preload expose l'URL du backend et le secret de session. Fallback `http://127.0.0.1:<port>` (2/3) |
| D9 🆕 | Fenêtre macOS : le backend est tué à la fermeture des fenêtres, mais `activate` recrée une fenêtre sans backend | 🆕 | M | `main.cjs:54-57` | Cycle de vie du backend lié à `app.quit`, zone de notification (3/6) |

## Sécurité (§2.2)

| # | Constat | Statut | Grav. | Preuve | Correction prévue (phase 2) |
|---|---|---|---|---|---|
| S0 🆕 | **RCE déclenchée par un site web (drive-by)** : CORS `*` combiné à l'exemption localhost permet à **n'importe quelle page web ouverte dans le navigateur de l'utilisateur** d'appeler l'API | 🆕 | **C** | Test : preflight `Origin: https://evil.example` → `200` + `ACAO: *`. Un `POST /api/mcp` puis `/start` depuis cette origine a **exécuté une commande** (fichier PoC créé). La même voie permet aussi de lire les clés API (`/api/bootstrap`) et de modifier les paramètres | Secret Electron par lancement, jeton par appareil pour tout le reste, CORS restreint à l'origine de l'app, vérification de `Host` contre le DNS rebinding |
| S1 | Contournement d'authentification via le tunnel : toute requête venant de `127.0.0.1` est autorisée | ✅ | C | `index.mjs:159-167`. Test : `GET /api/bootstrap` sans jeton → `200` | Comme S0 : exemption uniquement via l'en-tête secret transmis par le preload |
| S2 | Écoute sur `0.0.0.0` et remote activé par défaut | ✅ | H | `netstat` : `0.0.0.0:3999 LISTENING` ; seed `remote.enabled: true` | `127.0.0.1` par défaut, `0.0.0.0` seulement si le remote est activé explicitement (redémarrage de l'écoute) |
| S3 | `/ws` sans authentification | ✅ | H | Test : connexion WS ouverte sans jeton | Vérification à l'`upgrade` (secret ou jeton d'appareil) |
| S4 | `/api/bootstrap` renvoie les clés API et le jeton remote | ✅ | H | Test : `remoteInfo.token` et `settings.remote.token` présents ; `providers[].api_key` renvoyé en clair | Masquage `sk-…abcd`, champ `hasKey`, le secret n'est jamais renvoyé |
| S5 | Révocation factice (un seul jeton partagé) | ✅ | H | `sessions.token` aléatoire mais jamais vérifié ; `isAuthorized` compare au jeton global | Jeton par appareil (appairage QR ou code à 6 chiffres), stocké haché (SHA-256), révocable individuellement |
| S6 | Shell activé par défaut, `requireConfirmation` ignoré | ✅ | C | Seed `shell.enabled: 1` ; `registry.mjs` : `exec(args.command)`. Test : `shell enabled = true` | Shell désactivé par défaut, approbation obligatoire via S7 |
| S7 | `executionMode` jamais appliqué | ✅ | C | `index.mjs:266` lit `executionMode` mais ne le transmet pas à `streamChat` | Politique Auto / Demander / Plan, événement `tool_approval_required`, endpoint d'approbation, « toujours autoriser » par outil |
| S8 | Filesystem autorise tout `~` | ✅ | H | Test : `allowedPaths = ["C:\\Users\\<user>"]` ; de plus `executeTool` **ne vérifie même pas** `allowedPaths` | Aucun dossier par défaut et contrôle réel du chemin (realpath + préfixe avec séparateur) |
| S9 | `webSecurity: false` | ✅ | H | `main.cjs:33` | `true`, CORS restreint |
| S10 | Clés API en clair dans SQLite | ✅ | H | `providers.api_key TEXT` | `safeStorage` via IPC main ↔ backend. Sous Linux sans trousseau (`basic_text`), avertissement visible (2/3) |
| S11 | Traversée de répertoire dans le service statique | ❌ (non exploitable aujourd'hui) | B | `/..%2f..`, `%2e%2e`, `%5c` testés : le chemin n'est jamais décodé et l'URL WHATWG normalise `..`, donc on retombe sur `index.html` | Durcissement quand même : décodage, `resolve`, vérification de préfixe avec `path.sep`, refus de `\0` |
| S12 | Artéfacts : iframe à sandboxer | ◐ | H | `sandbox="allow-scripts"` **déjà** présent, sans `allow-same-origin`. **Mais** une iframe à origine opaque peut quand même `fetch('http://127.0.0.1:3847/api/…')` : CORS `*` et l'exemption localhost rendent la sandbox inefficace | Corrigé par S0 et S1. Les ressources vendor sont servies sur une route publique en lecture seule |
| S13 🆕 | Lecture de **n'importe quel fichier** via `/api/code/file?path=` | 🆕 | C | Test : `C:\Windows\win.ini` renvoyé | Restreindre au dossier de travail actif |
| S14 🆕 | Listing de n'importe quel dossier via `/api/code/tree?folder=` | 🆕 | H | `index.mjs:548-550` | Même restriction |
| S15 🆕 | Vérification de préfixe faible dans le mode Code : `startsWith(workspace)` accepte `C:\proj-evil` quand le dossier de travail est `C:\proj` | 🆕 | M | `workspace.mjs:84` | `path.relative` + refus de `..` et des chemins absolus |
| S16 🆕 | SSRF vers l'API locale : le connecteur `http_rest` (actif par défaut) permet à un modèle (ou à une injection de prompt) d'appeler `http://127.0.0.1:3847/api/*` en étant traité comme local | 🆕 | H | `registry.mjs` `connector_http_fetch`, sans aucun filtre | Disparaît avec S1. On bloque aussi loopback/LAN par défaut, et POST/PUT/DELETE passent par approbation |
| S17 🆕 | Scripts de skills exécutés via `exec` sans approbation | 🆕 | H | `skills/manager.mjs:executeSkillTool` | Classés « à effet de bord », donc soumis à S7 |
| S18 🆕 | Les approbations de diff passent par une diffusion WS sans authentification (n'importe quel client LAN voit le contenu des fichiers) | 🆕 | M | `code_diff_proposed` diffusé à tous | Corrigé par S3 |

## Tokens et coûts (§2.3)

| # | Constat | Statut | Grav. | Preuve | Correction prévue (phase 4) |
|---|---|---|---|---|---|
| T1 | Tarif fixe 1,5 $ / 5 $ par M | ✅ | H | `router.mjs` : `(totalIn * 1.5 + totalOut * 5.0) / 1e6` | Tarif du modèle, figé dans `usage_logs` |
| T2 | Pas de `stream_options.include_usage` | ✅ | H | `_streamOpenAICompat` body | À ajouter, après vérification dans la doc de chaque fournisseur |
| T3 | OpenRouter : coût réel non lu | ✅ | M | — | À lire dans la réponse. Le paramètre exact sera vérifié dans la doc actuelle d'OpenRouter avant implémentation |
| T4 | Anthropic : cache non compté | ◐ | M | `input_tokens` / `output_tokens` déjà lus ; `cache_read_input_tokens` / `cache_creation_input_tokens` ignorés | Comptage du cache avec son propre tarif |
| T5 | Contexte Ollama figé à 32768 | ✅ | M | `catalog.mjs` | `/api/show` (`model_info.*.context_length`) |
| T6 | OpenRouter tronqué à 120 modèles | ✅ | M | `slice(0, 120)` | Liste complète + recherche |
| T7 | `STATIC_CATALOG` daté et non éditable | ✅ | M | Prix codés en dur (modèles 2024-2025) | Découverte via `/models` quand elle existe ; prix éditables, « prix inconnu » sinon |
| T8 🆕 | Estimation `caractères / 4` ajoutée **à chaque tour d'outil** sans être signalée comme estimée | 🆕 | M | `router.mjs` : `totalIn += result.tokensIn \|\| …` | Drapeau `is_estimated` |
| T9 🆕 | Gemini : `usageMetadata` jamais lu, tokens toujours à 0 puis estimés | 🆕 | M | `_streamGemini` renvoie `tokensIn: 0` | Lire `usageMetadata` |
| T10 🆕 | Le message assistant n'enregistre ni latence ni tokens de cache ; l'UI n'affiche que `tokens_out` | 🆕 | M | `ChatView.tsx:183` | Ligne de métadonnées complète (§5) |

## Manques fonctionnels (§2.4) et bugs relevés

| # | Constat | Statut | Grav. | Correction prévue |
|---|---|---|---|---|
| F1 | Pas de fournisseur vLLM ; tests `provider.id === 'lmstudio' \|\| …` codés en dur | ✅ | M | Champ `kind`, vLLM, endpoints OpenAI-compatibles multiples (4/6) |
| F2 | DuckDuckGo Instant Answer présenté comme moteur de recherche | ✅ | M | SearXNG, Brave ou Tavily, ou libellé honnête (6) |
| F3 | Cron maison (`@daily` à 9 h, pas de noms, pas de fuseau), tâches seulement si l'app est ouverte | ✅ | M | `croner`, fuseau, rattrapage, zone de notification (6) |
| F4 | RAG par hachage seulement, pas d'extraction PDF/DOCX | ✅ | M | Embeddings Ollama en option + extraction (6) |
| F5 | MCP stdio : échec silencieux si `npx`/`uvx` est absent | ◐ | M | L'erreur `spawn` n'est pas interceptée (`proc.on('error')` absent), d'où un timeout de 15 s. Détection préalable plus message clair (6) |
| F6 🆕 | **Boucle d'outils Anthropic cassée** : le message assistant contenant les `tool_use` est renvoyé en texte simple, donc le `tool_result` suivant référence un `tool_use_id` inconnu et l'API répond 400 | 🆕 | H | Format correct des blocs `tool_use` / `tool_result` (4) |
| F7 🆕 | Gemini : les résultats d'outils sont renvoyés comme texte utilisateur (pas de `functionResponse`) ; id d'appel non unique | 🆕 | M | (4) |
| F8 🆕 | `reasoning_effort` envoyé tel quel à OpenRouter, dont l'API attend un objet `reasoning` (à confirmer dans la doc) | 🆕 | B | (4) |
| F9 🆕 | `upsertArtifact` crée toujours un nouvel artéfact (aucun id renvoyé au modèle) : le modèle ne peut pas modifier un artéfact existant | 🆕 | M | (6) |
| F10 🆕 | Recherche FTS limitée aux messages (pas les titres, projets ni artéfacts), sans extraits surlignés | 🆕 | B | (6) |
| F11 🆕 | 649 couleurs hexadécimales codées en dur dans `src/components` et `App.tsx` | 🆕 | M | Variables de thème (5) |
| F12 🆕 | Aucun ESLint, Prettier ni test ; pas de dépôt Git ; pas de `.gitignore` | 🆕 | M | (1, 7, 9) |
| F13 🆕 | `vite.config.ts` en ESM dans un paquet CommonJS (avertissement Vite 8) | 🆕 | B | Renommer en `vite.config.mts` (3) |
| F14 🆕 | Saisie vocale : `alert()` quand Web Speech est indisponible, ce qui est le cas sous Electron (pas de clé Google) | 🆕 | B | Masquer le bouton quand l'API est absente (6) |

## Points qui modifient le plan

Aucun n'impose de changer l'ordre des phases, mais trois ajustements comptent :

1. **S0 (RCE depuis un site web)** est plus grave que les points listés au départ. La phase 2 le traite en premier ; il se règle avec la même refonte de l'authentification que S1.
2. **D8** : l'app packagée est aujourd'hui inutilisable, même avec le backend embarqué. Le canal preload (URL du backend + secret) sert à la fois la phase 2 (secret) et la phase 3 (URL). Il est donc construit dès la phase 2.
3. **`node:sqlite` est conservé** : il est validé dans le runtime d'Electron 45, ce qui évite `better-sqlite3` et `electron-rebuild`, ainsi que la complexité des builds natifs sur 3 OS en CI.

## Remarques

- Aucune clé ni aucun jeton dans le dépôt (recherche `sk-…`, `AKIA…`, `ghp_…`, `AIza…`). Pas d'historique Git à purger.
- Une base de l'ancienne version existe dans `~/.claude-desktop-local/` sur cette machine. Elle sera migrée, jamais supprimée.

---

## Vérification — phase 2 (sécurité)

Date : 2026-12-02. Chaque ligne est couverte par un test automatisé de `tests/security/` (`npm run test:security`, 71 tests) qui échoue si la protection régresse. Contrôle de mutation : en désactivant volontairement la vérification d'`Origin` et le confinement du connecteur fichiers, 3 tests échouent, puis 71/71 passent une fois le code restauré.

| # | Attaque rejouée | Avant (audit) | Après | Test |
|---|---|---|---|---|
| S0 | `POST /api/mcp` puis `/start` depuis `Origin: https://evil.example`, sans identifiant | 200 + `ACAO: *`, **commande exécutée** | 401, aucun en-tête CORS, aucun serveur créé, aucun fichier PoC | `api-hardening › blocks the drive-by MCP spawn` |
| S0 | Preflight `OPTIONS` cross-origin | 200 + `ACAO: *` | 204 sans aucun `Access-Control-*` | `answers preflights without any Access-Control-Allow-*` |
| S0 | Requête avec le bon secret mais `Origin` étrangère (CSRF) | — | 403 | `rejects a foreign Origin even with a valid secret` |
| S0 | DNS rebinding (`Host: evil.example`) | accepté | 403 | `rejects an unknown Host header` |
| S1 | `GET /api/bootstrap` depuis 127.0.0.1 sans jeton (cas du tunnel) | 200 | 401 | `rejects an API call from 127.0.0.1 without credentials` |
| S2 | Adresse d'écoute avec le remote désactivé | `0.0.0.0` | `127.0.0.1` seulement ; écoute LAN ajoutée/retirée à l'activation | `listens on loopback only…`, `turning remote control off…` |
| S3 | WebSocket sans jeton | ouverte | 401 ; cross-site avec secret : 403 | `refuses a WebSocket without credentials`, `refuses a cross-site WebSocket` |
| S4 | Clés et jeton dans `/api/bootstrap` | en clair | `api_key: ''`, masque `sk-o…abcd`, `has_key` ; plus de jeton remote | `masks provider keys…` |
| S5 | Révocation | factice (jeton partagé) | jeton par appareil (haché, usage unique du code, 5 essais max, limite par IP) ; révocation immédiate en HTTP **et** sur un WebSocket déjà ouvert ; désactiver le remote invalide tous les appareils | `pairs a device, restricts it, and revokes it immediately`, `invalidates a pairing code after 5 wrong attempts`, `pairing endpoint is rate-limited per IP` |
| S6 | Shell actif par défaut | actif | désactivé (base neuve **et** migration des bases existantes) | `fresh database…`, `migrates a pre-migration database…` |
| S7 | Mode d'exécution ignoré | jamais appliqué | Auto / Demander / Plan appliqués dans le routeur ; tâches planifiées : refus des outils qui demandent une approbation | `S7 — execution policy` (6 tests) |
| S8 | Lecture hors des dossiers autorisés | tout `~`, `allowedPaths` jamais vérifié | aucun dossier par défaut ; chemin réel vérifié (jonctions/symlinks, `..`, préfixe voisin) | `filesystem connector reads nothing until…`, `follows symlinks/junctions…` |
| S9 | `webSecurity: false` | oui | `webSecurity: true`, `sandbox: true`, navigation et popups bloquées, IPC vérifiant l'expéditeur | vérifié manuellement (Electron dev) — test e2e prévu en phase 3 |
| S10 | Clés en clair dans SQLite | oui | `enc:v1:` (AES-256-GCM) ; clé protégée par `safeStorage` (API asynchrone, `keyStorage: os` vérifié sous Windows) | `masks provider keys… and encrypts them at rest`, `Crypto helpers` |
| S11 | Traversée de répertoire (8 variantes encodées, `dist/` et `vendor/`) | non exploitable | non exploitable + décodage/normalisation explicites | `S11 — static file serving` (8 tests) |
| S12 | Artéfact (origine opaque `null`) qui appelle l'API | possible (CORS `*` + exemption localhost) | 403 | `S12 — a sandboxed artifact…` |
| S13 | `/api/code/file?path=C:\Windows\win.ini` | contenu renvoyé | 403 | `refuses to read a file outside the workspace` |
| S14 | `/api/code/tree?folder=~` | listé | 403 | `refuses to list a folder outside the workspace` |
| S15 | Préfixe voisin `C:\proj-evil` | accepté | refusé | `does not confuse a sibling prefix…` |
| S16 | Connecteur HTTP vers `127.0.0.1:3847`, métadonnées cloud, `0x7f000001`, `file://` | possible | refusé (DNS résolu, IP privées/loopback/link-local bloquées, redirections non suivies) | `S16 — SSRF guard` (23 tests), `HTTP connector refuses to call the local API` |
| S17 | Script de skill sans approbation | exécuté | classé « effet de bord », donc soumis à la politique | `classifies tools by side effect` |
| S18 | Diffs de code diffusés à tout le LAN | oui | WebSocket authentifié | voir S3 |

### Parcours normal vérifié dans la vraie app (Electron dev, profil isolé `OPENLAB_USER_DATA_DIR`)

- Le backend tourne dans le `utilityProcess` d'Electron (aucun Node système nécessaire) et écoute sur `127.0.0.1:3847`.
- La fenêtre obtient son secret par le preload : `GET /api/bootstrap` renvoie 200. Le même `fetch` sans secret depuis la page renvoie 401.
- Message envoyé depuis l'interface vers un modèle compatible OpenAI (serveur de test `tests/e2e/mock-openai.mjs`) : réponse en streaming, artéfact HTML créé et affiché dans une iframe `sandbox="allow-scripts"`.
- Appel d'outil à effet de bord (HTTP POST) : la carte d'approbation affiche la requête exacte. Après « Refuser », rien n'est exécuté et le modèle reçoit le refus.
- Au redémarrage, les données sont relues et la clé est déchiffrée via `safeStorage` (`keyStorage: os`). Aucun avertissement de dépréciation.

### Ce qui n'est pas encore vérifié

- **Binaire packagé** : pas encore testé (phase 3 : `server/` absent du build, D1).
- Pas encore de test e2e automatisé sur Electron (Playwright), ni de CSP sur le renderer : prévu avec le durcissement Electron de la phase 3 (fuses, CSP, iframe d'artéfacts servie avec sa propre CSP).
- DNS rebinding contre le connecteur HTTP : la résolution est contrôlée avant la requête, mais l'adresse n'est pas épinglée pendant la connexion (fenêtre TOCTOU). À traiter dans la campagne offensive.
- Les jetons d'appareil n'expirent pas encore (ils sont seulement révocables). Expiration prévue dans `SECURITY_MODEL.md`.

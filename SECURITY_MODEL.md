# Modèle de menaces d'OpenLab

> Document vivant. Chaque menace a une protection, un test automatisé qui échoue si la protection régresse, et un statut. Une menace sans test, ou dont le test est en échec, est un **risque ouvert** : elle figure comme tel ici et dans le rapport final. Ce document ne prétend pas qu'OpenLab est « sûr » ; il montre ce qui est prouvé et ce qui ne l'est pas encore.

Dernière mise à jour : 2026-12-02 (fin de l'étape 3 : packaging, intégrité des données, durcissement Electron).
Tests : `npm test` (Vitest : `tests/security/`, `tests/integrity/`) et `npm run test:e2e` (sur le **binaire packagé**, `tests/e2e/`). Exécutés en CI sur Windows, macOS et Linux (`.github/workflows/ci.yml`) — la CI n'a pas encore tourné faute de dépôt distant.

---

## 1. Ce qu'on protège (actifs)

| Actif | Où | Pourquoi c'est sensible |
|---|---|---|
| **A1** Machine de l'utilisateur | OS, fichiers, processus | OpenLab peut exécuter des commandes, lancer des serveurs MCP, écrire des fichiers |
| **A2** Clés API des fournisseurs | SQLite (`providers.api_key`) | Facturation à l'utilisateur, accès à ses comptes |
| **A3** Conversations, projets, documents RAG | SQLite, dossier de données | Données personnelles et professionnelles |
| **A4** Fichiers des dossiers autorisés et du dossier Code | Disque | Code source, documents |
| **A5** Secret de la fenêtre, jetons d'appareil | Mémoire (secret), SQLite (hash des jetons), stockage local des appareils | Donnent accès à toute l'API |
| **A6** Intégrité de la base et de la configuration | SQLite, fichiers de config utilisateur | Une corruption fait perdre l'historique |
| **A7** Intégrité de l'application elle-même | Binaire, asar, mises à jour | Un binaire modifié contrôle tout |

## 2. Qui attaque (acteurs)

| Acteur | Capacité supposée |
|---|---|
| **T1** Site web visité dans un navigateur de la machine | Exécute du JS, envoie des requêtes vers `127.0.0.1`, peut faire du DNS rebinding, ouvrir des WebSockets |
| **T2** Appareil du réseau local (Wi-Fi public, colocataire) | Atteint les ports ouverts sur le LAN |
| **T3** Internet via le tunnel cloudflared | Atteint l'API par une URL publique, le trafic arrive depuis `127.0.0.1` |
| **T4** Contenu non fiable lu par le modèle (page web, fichier, réponse MCP, document RAG) | Injection de prompt : pousse le modèle à appeler des outils |
| **T5** Modèle lui-même (réponse malveillante ou hallucinée) | Produit des appels d'outils, du Markdown, des artéfacts arbitraires |
| **T6** Artéfact généré | Code HTML/JS exécuté dans l'app |
| **T7** Extension, skill, serveur MCP ou profil tiers | Code ou configuration installés par l'utilisateur |
| **T8** Appareil appairé volé ou compromis | Possède un jeton d'appareil valide |
| **T9** Panne : coupure, disque plein, kill pendant une écriture, mise à jour ratée | Corruption ou perte de données |
| **T10** Chaîne d'approvisionnement | Dépendance npm compromise, ressource embarquée modifiée |

Hors périmètre : un logiciel malveillant qui s'exécute déjà avec les droits de l'utilisateur (il peut lire la base comme OpenLab). On réduit néanmoins ce qu'il obtient (clés chiffrées par le trousseau de l'OS).

## 3. Frontières de confiance

```
 ┌───────────────────────── machine de l'utilisateur ──────────────────────────┐
 │  Fenêtre Electron (renderer, sandbox)  ──IPC vérifié──►  Process principal │
 │        │  secret par lancement (X-OpenLab-App)                │ port de    │
 │        ▼                                                      ▼ messages   │
 │  ┌──────────── Backend (utilityProcess, 127.0.0.1) ─────────────────────┐   │
 │  │ API HTTP/WS ── politique d'outils ── connecteurs / MCP / skills ────┼──► OS, fichiers
 │  │      ▲                                   │                           │   │
 │  └──────┼───────────────────────────────────┼───────────────────────────┘   │
 │         │ iframe artéfact (origine opaque)  └──► fournisseurs IA (HTTPS)    │
 │  Navigateur de l'utilisateur (sites web T1) ──✗ (pas de CORS, Host/Origin)  │
 └─────────┼───────────────────────────────────────────────────────────────────┘
           │ LAN (si remote activé) / tunnel (T2, T3) : jeton d'appareil exigé
```

1. **Renderer → backend** : seul le secret par lancement (transmis via IPC dont l'expéditeur est vérifié) authentifie la fenêtre. L'adresse IP ne donne jamais aucun droit.
2. **Réseau → backend** : jeton d'appareil, seulement si le contrôle à distance est activé. Routes d'administration réservées à l'app de bureau.
3. **Modèle → outils** : toute sortie du modèle, et tout contenu qu'il a lu, est non fiable. Les effets de bord passent par la politique d'exécution, quel que soit le texte.
4. **Artéfact → app** : iframe sandboxée sans `allow-same-origin`. L'origine `null` est refusée par l'API.
5. **Extension → app** (étape 5 et suivantes) : uniquement via l'API d'extension, avec des permissions déclarées.

## 4. Surfaces d'attaque

| Surface | Entrée | Contrôles |
|---|---|---|
| API HTTP `/api/*` | En-têtes, chemins, requêtes, corps JSON | Host/Origin, authentification, liste blanche des paramètres, schémas minimaux, limite de taille |
| WebSocket `/ws` | Upgrade, sous-protocoles, trames | Host/Origin, authentification par sous-protocole, `maxPayload`, trames entrantes ignorées |
| Fichiers statiques `/`, `/vendor/*` | Chemins encodés | Décodage unique, normalisation, confinement au dossier |
| Appairage `/api/pair` | Code à 6 chiffres | Usage unique, 5 min, 5 échecs max, limite par IP |
| IPC Electron | Canaux `openlab:*`, `window:*`, `dialog:*` | Expéditeur = cadre principal de notre fenêtre, chargé depuis notre origine |
| Outils (connecteurs, MCP, skills, mode Code) | Arguments générés par le modèle | Politique Auto/Demander/Plan, confinement des chemins, garde SSRF |
| Rendu Markdown et artéfacts | Sortie du modèle | `react-markdown` sans HTML brut ; iframe sandboxée |
| Import (MCP JSON, SKILL.md, futurs `.olprofile`/extensions) | Fichiers de l'utilisateur | Étape 7 |
| Mise à jour | Releases GitHub | Étape 9 |

---

## 5. Menaces, protections, tests, statut

Légende : ✅ protégé et testé · 🟡 partiel (protection présente, test ou couverture incomplets) · ⏳ prévu (étape indiquée) · ❌ risque ouvert sans plan immédiat.

### 5.1 API locale et réseau

| ID | Menace | Protection | Test | Statut |
|---|---|---|---|---|
| N1 | Un site web visité appelle l'API (CSRF, `fetch` no-cors, formulaire) et fait exécuter une commande (constat S0 de l'audit) | Aucune exemption par IP ; secret ou jeton obligatoire ; aucun en-tête CORS ; `Origin` étrangère refusée | `api-hardening › blocks the drive-by MCP spawn`, `rejects a foreign Origin even with a valid secret`, `answers preflights without any Access-Control-Allow-*`, `S12 — a sandboxed artifact…` (requête `text/plain`) | ✅ |
| N2 | DNS rebinding : `evil.example` résolu vers 127.0.0.1 | `Host` vérifié contre la liste des écoutes réelles | `rejects an unknown Host header` | ✅ |
| N3 | WebSocket cross-site ou sans jeton | Mêmes contrôles à l'upgrade | `refuses a WebSocket without credentials`, `refuses a cross-site WebSocket` | ✅ |
| N4 | Accès depuis le LAN sans jeton | Écoute sur 127.0.0.1 seulement par défaut ; contrôle à distance désactivé par défaut ; en l'activant, le réseau local **reste fermé** tant que l'utilisateur ne l'autorise pas explicitement (case séparée, avertissement « non chiffré » à confirmer) ; jeton exigé | `listens on loopback only…`, `turning remote control off…`, `the unencrypted local network opens only when the user allows it`, e2e `remote control: off by default…` | ✅ |
| N4b | Écoute du trafic téléphone ↔ ordinateur (Wi-Fi partagé, réseau public) | **Tailscale** (recommandé) : réseau privé chiffré WireGuard entre les appareils de l'utilisateur + adresse HTTPS `*.ts.net` à certificat valide (`tailscale serve`, vers 127.0.0.1) ; le jeton d'appareil reste exigé ; OpenLab ne remplace ni ne coupe une configuration `tailscale serve` qu'il n'a pas créée, et la retire quand le contrôle à distance est désactivé ou l'app fermée. **Sans Tailscale, le réseau local est en HTTP non chiffré** : l'interface le dit avant activation et sur chaque adresse d'appairage | `tests/security/tailscale.test.mjs` (CLI simulée : 9 tests), e2e (mention et avertissement affichés) | ✅ avec Tailscale — ⚠️ réseau local sans Tailscale : non chiffré (voir section 6) |
| N5 | Trafic du tunnel traité comme local | Le tunnel exige le remote activé, et les requêtes arrivent sans secret, donc jeton d'appareil exigé | `rejects an API call from 127.0.0.1 without credentials` | ✅ (test d'un vrai tunnel : ⏳ étape 8) |
| N6 | Vol ou rejeu de jeton : comparaison non constante, stockage en clair | `timingSafeEqual` ; SHA-256 en base ; jeton jamais renvoyé | `rejects a wrong secret of the same length`, `pairs a device… (stored hashed only)` | ✅ |
| N7 | Jeton révoqué encore utilisable (HTTP ou WS déjà ouvert) | Révocation en base + fermeture des sockets de l'appareil | `pairs a device, restricts it, and revokes it immediately` | ✅ |
| N8 | Jeton d'appareil valable indéfiniment | Expiration après 30 jours sans activité (révocation automatique) | `robustness › expires a token unused for more than 30 days` | ✅ (durée absolue max : ⏳ étape 8) |
| N9 | Force brute de l'appairage ou de l'authentification | Code : 5 échecs puis invalidation, 10 essais par IP toutes les 10 min ; authentification : 429 après 50 échecs par IP en 5 min, sans jamais bloquer un identifiant valide | `invalidates a pairing code after 5 wrong attempts`, `pairing endpoint is rate-limited per IP`, `robustness › answers 429 after repeated failures, while valid credentials keep working` | ✅ |
| N10 | Secret dans les URL (journaux, historique, Referer) | Aucun identifiant accepté depuis l'URL ; WS : sous-protocole `openlab.auth.*`, jamais renvoyé par le serveur | `ignores credentials placed in the URL`, `accepts the app secret and never echoes it back` | ✅ — exception assumée : `?pair=` porte un code à usage unique de 5 min |
| N11 | Données sensibles dans les réponses (clés, jeton remote) | Clés masquées (`sk-o…abcd`, `has_key`) ; paramètres filtrés | `masks provider keys…`, fuzz `no secret` | ✅ |
| N12 | Données sensibles dans les journaux | Aucune journalisation des en-têtes ni des corps | `robustness › no app secret or provider key in anything the server printed` | ✅ |
| N13 | Chemins internes dans les messages d'erreur | Erreurs de validation en 4xx sans chemin ; pour un appareil appairé, chaque message d'erreur (HTTP et flux de chat) passe par `scrubPaths` : chemins Windows, UNC et POSIX, dossier de données et nom d'utilisateur remplacés par « … » ; l'app de bureau garde le message complet | `fuzz : aucune trace de pile`, `N13 — local paths are hidden from paired devices` | ✅ |
| N14 | Appareil appairé (T8) qui élève ses droits : config MCP, connecteurs, shell, dossier Code, permissions d'outils | Routes d'administration réservées à l'app : MCP, connecteurs, skills, fournisseurs, remote, appareils, code, `settings/{remote,toolPermissions,codeWorkspace}` | `pairs a device, restricts it…` (8 routes) | ✅ — l'escalade via `codeWorkspace` a été **trouvée par le fuzzing de cette étape** et corrigée |
| N15 | Entrées malformées qui font planter le serveur ou atteignent SQLite | Liste blanche des clés de paramètres ; schémas minimaux ; corps limité à 25 Mo (lecture arrêtée au dépassement) ; JSON objet uniquement | `robustness › input limits` (6 tests), fuzz déterministe de 300 requêtes avec **zéro réponse 5xx exigée**, trames WS aléatoires | ✅ — 13 réponses 500 trouvées puis corrigées pendant cette étape |
| N16 | Pollution de prototype par JSON | `JSON.parse` ne pollue pas ; aucune fusion profonde d'objets non fiables | fuzz `__proto__` / `constructor.prototype` | ✅ |
| N17 | Traversée de répertoire (statique et `/vendor`) | Décodage, normalisation, `path.relative`, refus de `\0` | `S11 — static file serving` (8 variantes) | ✅ |
| N18 | Un programme muni d'un jeton d'API en fait trop, ou un jeton volé sert longtemps | Routes séparées (`/api/v1/`) qui ne mènent à rien d'autre ; droits cochés un par un ; aucune clé, aucun fichier, aucun réglage ; ce qu'un agent fait avec un effet demande l'accord ; jeton affiché une fois, gardé haché, à durée limitée, 60 appels par minute, chaque appel noté, révocation immédiate ; refusé s'il vient du réseau, d'un tunnel ou d'une page web | `api › tokens`, `api › what a token may do`, `e2e/api` | ✅ (un programme qui lit le jeton sur l'ordinateur peut s'en servir jusqu'à sa révocation) |
| N19 | Mode serveur (préparé, pas encore ouvert sur Internet) : la machine est volée ou copiée, la phrase secrète devinée, un téléphone non appairé ou une page lance un programme | La clé qui protège les secrets n'existe sur le disque que chiffrée par la phrase secrète (scrypt N=2^17, AES-256-GCM) ; rien ne démarre avant elle ; chaque essai faux double l'attente, jusqu'à 15 min ; compte obligatoire avant tout appareil ; un seul nom d'hôte accepté ; adresse réelle lue seulement derrière un relais privé ; HTTPS par Caddy ; scripts des skills, shell et terminal coupés sur un serveur | `host › the vault…`, `host › a server…`, `host › no program…` | 🟡 prouvé sur cet ordinateur et dans Docker derrière Caddy (HTTPS vérifié), jamais sur un vrai VPS ; la base reste en clair sur le disque du serveur |

### 5.2 Electron

| ID | Menace | Protection | Test | Statut |
|---|---|---|---|---|
| E1 | Renderer avec accès Node | `contextIsolation`, `nodeIntegration: false`, `sandbox: true`, `webSecurity: true` | `e2e/packaged › E1 — the renderer has no Node.js and only the minimal bridge` (binaire packagé) | ✅ |
| E2 | Preload trop large, IPC abusé par un cadre tiers | Preload minimal (liste vérifiée) ; chaque handler vérifie `event.senderFrame` = cadre principal de la fenêtre principale, sur l'origine de l'app (`electron/ipc-guard.cjs`) ; paramètres validés | `tests/security/ipc-guard.test.mjs` (sous-cadre, autre fenêtre, autre origine, `about:blank`, `data:`), e2e : liste exacte des fonctions du pont | ✅ |
| E3 | Navigation ou popup vers une origine inattendue | `will-navigate` bloqué hors origine de l'app ; `setWindowOpenHandler` : `https:` seulement, ouvert dans le navigateur système ; `<webview>` interdit | `e2e/packaged › E3 — popups are refused and the window cannot leave the app` | ✅ |
| E4 | Absence de CSP sur le renderer | CSP servie avec l'UI : `script-src 'self'`, `object-src 'none'`, `frame-ancestors 'none'`, aucun script inline dans le build | `vendor-and-frame › E4`, `e2e/packaged › E4 — … inline scripts do not run` | ✅ |
| E5 | `RunAsNode`, `--inspect`, `NODE_OPTIONS`, asar modifié | Fuses : `RunAsNode` off, `EnableNodeCliInspectArguments` off, `EnableNodeOptionsEnvironmentVariable` off, `EnableEmbeddedAsarIntegrityValidation` on, `OnlyLoadAppFromAsar` on | `e2e/packaged › E5 — Electron fuses are set in the binary` | ✅ (la validation d'intégrité de l'asar est effective sur Windows et macOS, pas sous Linux : limite d'Electron) |
| E6 | Audit de configuration Electron | — | — | ⏳ étape 8 (Electronegativity ou équivalent maintenu, en CI) |
| E7 | Secret ou clé de données hérités par les processus enfants (MCP, shell) via l'environnement | Transmis par le port de messages du `utilityProcess`, jamais par une variable d'environnement | revue de code ; test d'environnement d'un enfant ⏳ étape 3 | 🟡 |

### 5.3 Contenu non fiable : modèles, outils, artéfacts

| ID | Menace | Protection | Test | Statut |
|---|---|---|---|---|
| C1 | Injection de prompt (document ou page piégé) qui fait exécuter une commande | La décision d'exécuter dépend uniquement de la politique (mode + permissions par outil, réglables dans Paramètres → Permissions des outils), jamais du contenu ; outils à effet de bord soumis à approbation ; **chaque résultat d'outil est encadré `<donnees_outil … fiable="non">`** et le modèle est prévenu que c'est une donnée, pas une consigne ; le texte rapporté par un artéfact est cité comme donnée | `S7 — execution policy`, `C1 — tool outputs are marked as untrusted data`, `e2e › tool approval` | ✅ — le marquage réduit le risque sans le supprimer : la barrière reste l'approbation |
| C2 | Mode Plan contourné | Outils à effet de bord ni proposés au modèle, ni exécutables | `Plan: no side effects at all…` | ✅ |
| C3 | Tâche planifiée (sans utilisateur) qui exécute un outil à risque | L'exécution s'arrête et attend un accord (voir 5.8) ; sans file d'exécution, refus | `…headless runs refuse it`, `proactive/approvals` | ✅ |
| C4 | Artéfact qui appelle l'API locale, lit l'app ou s'échappe | Iframe `/artifact-frame` `sandbox="allow-scripts"` sans `allow-same-origin` ; CSP propre (`default-src 'none'`, `connect-src 'none'`, **`sandbox allow-scripts`**, qui rend le document opaque même ouvert dans sa propre fenêtre) ; origine `null` refusée par l'API | `S12…`, `vendor-and-frame › C4/C5`, sonde dans le binaire packagé, `e2e › opens an artifact in its own window, still sandboxed` (origine `null`, réseau et stockage bloqués, pas de pont) | ✅ |
| C5 | Artéfact qui exfiltre via le réseau, ou dépend d'Internet | Bibliothèques locales `/vendor` (versions exactes + SHA-256) ; `connect-src 'none'` ; `img-src` sans `https:` ; **toute requête de sous-cadre hors de l'origine de l'app est annulée** dans le processus principal (`session.webRequest.onBeforeRequest`, plus `will-frame-navigate`), donc un artéfact ne peut pas naviguer sa propre iframe vers une URL qui porterait ses données | `vendor-and-frame`, sonde e2e (`fetchNet: blocked`, Tailwind appliqué hors ligne), `e2e › C5 — an artifact cannot navigate its own frame to another site` (un serveur local à l'écoute ne reçoit jamais `/leak`) | ✅ dans l'app de bureau — sur un navigateur appairé, sans cette garde, un artéfact ne s'exécute qu'après un clic (« Exécuter l'aperçu »), avec l'explication du risque |
| C6 | XSS par le Markdown du modèle | `react-markdown` n'interprète pas le HTML brut ; liens `javascript:` neutralisés | `e2e › hostile model output (raw HTML, script, javascript: link) is displayed as text, never executed` (modèle factice qui renvoie `<img onerror>`, `<script>`, `javascript:` et `<iframe>`) | ✅ |
| C7 | Lecture de fichiers hors des dossiers autorisés (`..`, liens symboliques, jonctions, préfixe voisin, `\0`) | Aucun dossier par défaut ; résolution du chemin réel ; `path.relative` | `S8/S15 — path confinement` (5 tests, dont jonction Windows) | ✅ Windows ; UNC et Unicode trompeur ⏳ étape 8 ; macOS et Linux via la CI |
| C8 | Shell : exécution sans consentement, commande affichée différente de l'exécutée | Désactivé par défaut ; approbation obligatoire en Auto ; la carte affiche `args.command` exactement tel que transmis à `exec` | `fresh database…`, `migrates…`, `classifies tools…` | 🟡 l'exécution passe par un shell (`exec`) : la commande affichée est exactement celle exécutée, mais elle est interprétée par le shell. Choix explicite (l'utilisateur approuve une ligne de commande) |
| C9 | SSRF : outils HTTP vers loopback, LAN ou métadonnées cloud (y compris IP en hexa ou décimal, DNS rebinding) | Vérification de l'URL, puis **la connexion elle-même passe par une résolution DNS contrôlée** (`guardedLookup`) : une adresse privée est refusée au moment de se connecter, donc un nom qui répond « public » au contrôle puis « privé » à la connexion échoue ; redirections jamais suivies ; réseau local seulement si l'utilisateur l'autorise dans le connecteur | `S16 — SSRF guard`, `C9 — DNS is checked again at connect time` (un serveur local à l'écoute n'est jamais atteint) | ✅ |
| C10 | Mode Code : écriture hors du dossier de travail | `resolveInside` + diff à approuver | `does not confuse a sibling prefix`, `refuses .. and absolute escapes` | ✅ |

### 5.4 Extensions, skills, serveurs MCP

| ID | Menace | Protection | Test | Statut |
|---|---|---|---|---|
| X1 | Serveur MCP importé lancé automatiquement (commande arbitraire) | Création, import et démarrage réservés à l'app de bureau ; l'import enregistre les serveurs **sans démarrage automatique** (`auto_start` désactivé), refuse les entrées mal formées, et l'interface affiche chaque commande avant confirmation ; commande absente → message clair (Node.js/npx, uv/uvx) | `tests/security/mcp-import.test.mjs`, `pairs a device… (POST /api/mcp → 403)` | ✅ |
| X2 | Script de skill exécuté sans approbation | Classé « effet de bord », donc politique d'approbation. Pour un skill installé, la demande nomme le script, ses arguments, son dossier et son empreinte ; un accord durable ne vaut que pour ce script, tant qu'il ne change pas | `classifies tools by side effect`, `packages › a run without the user waits…` | ✅ |
| X5 | Skill malveillant installé sans être lu | Aperçu obligatoire : tous les fichiers, ce que le skill demande, provenance, avis du registre, signes repérés ; seul ce qui a été montré est installé (jeton à usage unique) ; aucune autre route n'installe un skill : l'ancien import direct est supprimé, et un skill écrit par l'utilisateur n'est qu'un texte, sans commande ni dossier ; refus de ce que ClawHub a classé malveillant ; l'interface ne dit jamais qu'un skill est sûr | `packages › no route installs a skill without its preview`, `criterion b…`, `sources › help to read…` | 🟡 les signes sont des motifs connus : un code malveillant peut leur échapper. C'est l'accord avant chaque script qui bloque |
| X6 | Archive ou dépôt qui écrit ailleurs (zip slip, lien, flux NTFS, nom réservé, bombe) | Chemins vérifiés tels qu'ils sont écrits dans l'archive ; liens refusés ; 300 fichiers, 2 Mo par fichier, 15 Mo au total, comptés pendant la décompression | `sources › zip archives`, `sources › names that would leave the folder` | ✅ |
| X8 | Programme écrit par un modèle, ou script de skill, qui lit vos fichiers et vos clés, écrit ailleurs, joint le réseau local ou sature l'ordinateur | Boîte du système (voir la limite 11) : son dossier seulement, environnement vide, aucun réseau sauf un relais d'OpenLab qui n'ouvre que les hôtes acceptés et refuse les adresses privées ; temps, mémoire, nombre de programmes et disque bornés ; sortie masquée et journalisée ; aucun accord durable pour sortir de la boîte ; Node, Python et ses bibliothèques viennent avec l'application, chaque fichier vérifié par son empreinte (`vendor.lock.json`, `python.lock.json`), en lecture seule dans la boîte | `security/python.test.mjs`, `security/sandbox.test.mjs` (vraies boîtes, Windows, Linux et macOS), `security/sandbox-api.test.mjs`, `e2e/sandbox.test.mjs` (binaire packagé) | ✅ |
| X11 | Serveur MCP local qui lit vos fichiers, vos clés, ou envoie vos données ailleurs | Même boîte que les programmes, par défaut : son dossier, aucune clé dans l'environnement, aucun site ni dossier tant que vous ne l'avez pas donné ; chaque site joint est noté et affiché ; ni le dossier personnel, ni un disque entier, ni les données d'OpenLab ne peuvent être donnés ; sortir de la boîte vaut pour cette commande exacte et se redemande si elle change | `security/mcp-box.test.mjs` (vraies boîtes) | ✅ un conteneur Docker ne peut pas tourner dans la boîte : il faut l'en sortir, avec votre accord |
| X7 | Skill modifié après la revue | Commit figé, fichier de verrouillage avec l'empreinte de chaque fichier, revérifié avant chaque script ; un fichier ajouté suffit à le bloquer ; aucune mise à jour sans voir les différences, et elle efface les accords durables | `packages › a file changed on the disk…`, `criterion d…` | ✅ |
| X8 | Skill qui s'attribue des outils, ou se répand | Il n'obtient aucun outil ; donné agent par agent, absent des autres et des discussions ordinaires ; ce qu'il demande est signalé, jamais accordé | `packages › gives no tool…`, `is not used anywhere else…` | ✅ |
| X9 | Script qui lit les clés d'OpenLab ou l'environnement | Environnement neuf : chemin des programmes et seules clés déclarées par ce skill, chiffrées dans le coffre ; `HOME` pointe vers son dossier de travail ; pas d'interpréteur de commandes ; variables qui détournent un programme refusées | `packages › receives only the keys it declared…` | ✅ |
| X10 | Instructions piégées dans `SKILL.md` | Présentées au modèle comme écrites par quelqu'un d'autre, sans effet sur les règles ni les accords ; formules connues signalées à l'aperçu | `packages › criterion b…` | 🟡 un modèle peut encore les suivre (C1) ; les actions restent soumises à accord |
| X3 | Extension d'interface malveillante | API v1 **déclarative uniquement** : jetons validés (liste blanche de caractères, pas d'`url()`/`expression`), CSS assaini (`@import` et `url()` distantes retirés), modèles de messages limités ; aucun code chargé depuis le disque ; fichier CSS confiné au dossier de l'extension (`realpath`) ; `apiVersion` vérifiée ; chaque contribution rendue dans sa propre ErrorBoundary ; `--safe-mode` ignore toutes les couches ; écriture réservée à l'app de bureau | `tests/security/customization.test.mjs` (C1–C4), e2e `themes, customization layers…` | ✅ pour l'API v1. Une future API avec code devra passer par un bac à sable (iframe isolée comme les artéfacts) |
| X3b | Personnalisation qui rend l'interface inutilisable (CSS `display:none`, contraste nul) | Point de restauration avant chaque écriture (20 gardés), mode sans échec, bouton « Thème par défaut » | `every write is restorable`, `safe mode refuses writes` | ✅ |
| X3c | Proposition de l'IA (« Personnaliser avec l'IA ») contenant des valeurs dangereuses | Même validation que `theme.json` ; rien n'est écrit sans clic « Appliquer » après aperçu et diff | `parses an AI proposal and filters unsafe values` | ✅ |
| X4 | Profil importé (`.olprofile`) malveillant | Le profil est un JSON (pas d'archive, donc pas de zip slip), 512 Ko max, `format`/`version` vérifiés, contenu revalidé comme les fichiers ; point de restauration avant import | `rejects foreign profile files` | ✅ |
| P1 | Plugin qui lit les conversations, les clés ou les fichiers | Le code d'un plugin tourne dans une iframe `sandbox="allow-scripts"` (origine opaque) de la fenêtre de bureau, jamais dans Node ni dans la page d'OpenLab ; seul canal : `postMessage`, filtré par `src/plugins/host.tsx` (source de chaque message vérifiée) | e2e `plugins: … sandbox blocks the network and the parent` (parent, localStorage, API refusés) | ✅ |
| P2 | Plugin qui exfiltre vers un site non déclaré ou le réseau local | CSP de la page du plugin : `connect-src` = uniquement les hôtes https déclarés (noms publics, sans joker, `localhost`/`.local` refusés) ; garde C5 pour la navigation des cadres | `frame CSP only allows declared hosts`, e2e (le serveur local n'est jamais atteint) | ✅ |
| P3 | Outil de plugin exécuté sans accord | Outils `plugin__<id>__<outil>` soumis à la politique d'exécution ; « lecture seule » n'est accepté que si le plugin n'a **aucun accès réseau** (sinon il pourrait envoyer les arguments) ; résultat encadré comme donnée non fiable (C1) | `tests/security/plugins.test.mjs`, e2e (appel d'outil par le modèle) | ✅ |
| P4 | Code modifié après revue (dépôt GitHub qui change, fichier altéré sur le disque) | Installation figée sur un **commit SHA** ; SHA-256 de chaque fichier enregistré et revérifié avant d'être servi ; une mise à jour qui demande plus de droits revient **désactivée** ; tout plugin installé démarre désactivé | `previews a GitHub plugin pinned to one commit`, `stops serving a file changed on disk`, `an update asking for more permissions comes back disabled` | ✅ |
| P5 | Gestion des plugins depuis un appareil appairé ou une page tierce | `/api/plugins` réservé à l'app (lecture comprise) ; pages `/plugin-frame` servies seulement sous l'hôte de l'app (DNS rebinding) ; mode sans échec : aucun plugin | `paired devices cannot see or manage plugins`, `refuses a frame requested through another host name`, `safe mode refuses installs` | ✅ |
| P6 | Plugin qui insère du texte ou inonde l'écran | Insertion dans la zone de saisie seulement dans les 10 s après un clic sur **son** bouton, ou depuis son panneau ouvert par l'utilisateur (permission `composer`) ; jamais d'envoi ; notifications limitées (1 par 1,5 s, 300 caractères) | e2e (bouton → texte inséré) | ✅ |
| X5 | Outil MCP qui se déclare en lecture seule à tort | `readOnlyHint` respecté (c'est une indication du serveur) ; permissions par outil modifiables | `classifies tools…` | 🟡 un serveur MCP malveillant peut mentir sur `readOnlyHint` : c'est la confiance accordée au serveur installé. Permissions par outil dans l'UI ⏳ étape 7 |

### 5.5 Intégrité des données

| ID | Menace | Protection | Test | Statut |
|---|---|---|---|---|
| D1 | Migration interrompue qui laisse une base à moitié migrée | Sauvegarde `VACUUM INTO` avant toute migration ; chaque migration dans une transaction ; `user_version` dans la même transaction ; un `ROLLBACK` qui échoue ne masque plus l'erreur d'origine | `integrity › backs up before migrating and rolls back an interrupted migration`, `migrates a pre-migration database…` | ✅ |
| D2 | Clés API perdues ou en clair | AES-256-GCM, clé protégée par `safeStorage` ; clé illisible mise de côté, jamais écrasée | `Crypto helpers` | ✅ |
| D3 | Kill brutal, disque plein, base verrouillée, base corrompue | WAL + `synchronous=NORMAL` ; `busy_timeout` ; écritures multi-tables en transaction ; `quick_check` au démarrage ; base corrompue mise de côté (jamais supprimée) et dernière sauvegarde valide restaurée ; sauvegardes quotidiennes avec rotation ; restauration depuis Paramètres ; écritures de fichiers atomiques | `integrity › crash safety` (8 SIGKILL pendant l'écriture), `full disk` (simulé par `max_page_count`), `locked database`, `corruption recovery` (×2), `restore from a backup` (×2), `atomic file writes`, `daily backups` | ✅ — les fichiers de configuration d'interface (`theme.json`, `layout.json`) et leur validation par schéma arriveront à l'étape 5 |
| D4 | Mise à jour ratée ou compromise | `electron-updater` limité aux GitHub Releases du dépôt (`app-update.yml` généré au build) ; empreinte SHA-512 de `latest.yml` vérifiée sur HTTPS ; installation à la fermeture ; désactivable ; sans configuration, état « indisponible » sans requête | `e2e › … updates honestly unavailable` | 🟡 pas encore de dépôt ni de Release : flux réel non testé ; signature de code non configurée (étape 9) |
| D5 | Travail effacé en silence avec une discussion ou un projet | Supprimer une discussion garde ses artéfacts ; supprimer un projet garde ses discussions, artéfacts, agents et tâches, et l'écran dit avant ce qui sera effacé ; la migration recompte les artéfacts et leurs versions, et s'annule s'il en manque | `projects › artifacts outlive their chat`, `a database of version 20…` | ✅ |
| D6 | Fichier de projet piégé, ou export qui emporte un secret | Import depuis l'ordinateur seulement, après un aperçu qui montre les consignes ; chaque champ revérifié, nouveaux identifiants, tout ou rien. Export sans clé connue, sans chemin, sans résultat d'outil | `projects › a project in one file` | 🟡 un secret écrit dans une forme inconnue n'est pas repéré : l'écran demande de relire le fichier avant de le partager |
| D7 | Travail perdu avec le retrait des anciennes études (1.3) | Aucune ligne n'est effacée ; chaque étude sans rapport reçoit une page dans la Bibliothèque, une seule fois (`server/storage/old-studies.mjs`) ; un ancien fichier de projet garde ses études en pages à lire | `old-studies.test.mjs`, `projects.test.mjs` | ✅ |
| D11 | Abonnement détourné, jeton volé, facture surprise (1.3) | Programme officiel non modifié, empreinte SHA-512 vérifiée ; connexion chez l'éditeur ; aucune clé dans son environnement ; jamais remplacé par une API payante ; jamais pour un agent, une tâche ou un autre appareil ; ses demandes passent par les règles de la discussion. Voir `docs/ABONNEMENTS.md` | `subscriptions.test.mjs` | 🟡 essayé avec de faux programmes, et avec le vrai Codex jusqu'à la connexion ; à refaire avec de vrais comptes |
| D10 | Clé GitHub volée, clé poussée par erreur, fusion faite par un modèle (1.3) | Clé chiffrée, envoyée à `github.com` seulement, jamais dans le dossier, une adresse ou une ligne de commande ; aucun programme du dépôt ne tourne pendant l'envoi ; les commits sont relus avant de partir (fichiers de clés, clés du dossier, formes connues) ; jamais de force ; branche principale : second clic ; fusion : clic de l'utilisateur sur le numéro et le dernier commit qu'il a vus, aucun outil ne fusionne. `git push` tapé par le modèle passe par le shell : la relecture des commits ne s'y fait pas | `github.test.mjs` | 🟡 essayé sur un GitHub simulé, à refaire sur un vrai dépôt |
| D8 | Archive d'export piégée (ChatGPT, Claude) | Depuis l'ordinateur seulement. Lue sur place, jamais envoyée, effacée après l'import, l'abandon, une heure ou le prochain démarrage. Aucun nom de l'archive ne sert de chemin ; taille après décompression limitée, somme de contrôle vérifiée ; images reconnues à leur contenu ; rien n'est écrit avant l'aperçu ; souvenirs en attente d'accord | `imports` | ✅ (le texte importé reste une donnée que les modèles liront si la discussion continue) |
| D9 | Micro ouvert à l'insu de l'utilisateur, ou voix envoyée ailleurs | Le micro s'ouvre sur un geste ; le mode mains libres et le raccourci du système sont désactivés au départ ; l'état « Micro ouvert » reste affiché. Transcription par le moteur local seulement, aucun service de voix en ligne n'existe dans OpenLab. Le son n'est gardé que pour une note vocale enregistrée par l'utilisateur, et s'efface avec elle | `channels › understands a voice message…`, `projects › a voice note…`, `e2e/voice` | 🟡 un message vocal Telegram passe par Telegram avant d'arriver ici ; pas encore essayé avec le vrai modèle de dictée sur cette version |

### 5.6 Chaîne d'approvisionnement

| ID | Menace | Protection | Test | Statut |
|---|---|---|---|---|
| S1 | Dépendance vulnérable | lockfile commité, `npm ci` en CI | `npm audit` en CI (seuil `high`) | 🟡 6 vulnérabilités « moderate » dans l'outillage de build (non embarqué) — analyse ⏳ étape 8 |
| S2 | Ressource embarquée modifiée (`vendor/`) | `vendor.lock.json` : versions exactes + SHA-256 ; `scripts/vendor.mjs` refuse tout fichier dont le hash diffère ; tarballs via `npm pack` (intégrité du registre) | `vendor-and-frame › vendor/<fichier> matches its SHA-256` (6 fichiers) | ✅ |
| S3 | Secret commité | `.gitignore` | — | ⏳ étape 8 (gitleaks sur tout l'historique, CodeQL ou Semgrep, Dependabot) |

---

### 5.7 Verrouillage par compte local (option A)

| ID | Menace | Protection | Test | Statut |
|---|---|---|---|---|
| L1 | Quelqu'un utilise OpenLab sur la session ouverte de l'utilisateur | Compte local facultatif (proposé au premier lancement) ; sans session, **toute** l'API répond 423, fenêtre et WebSocket compris ; verrouillage manuel (Ctrl+L) et automatique après inactivité | `account-lock › locks the whole API…`, `"lock now" invalidates every session…`, `auto-lock › expires idle sessions`, `e2e/packaged › app lock…` | ✅ |
| L2 | Lecture des clés API depuis une copie du disque | Clés chiffrées (enc:v2) par une clé de coffre aléatoire, enveloppée par scrypt(mot de passe) et scrypt(code de secours), elles-mêmes chiffrées par la clé du système. Aucun mot de passe stocké | `API keys sealed by the password` (redémarrage : clés illisibles avant connexion) | ✅ |
| L3 | Mot de passe deviné par force brute | scrypt N=2^16 (environ 64 Mio par essai) ; après 5 échecs, délai exponentiel (30 s doublé à chaque échec, plafond 15 min), même pour le bon mot de passe | `throttling` | ✅ (un attaquant qui a copié le disque peut tenter hors ligne, mais doit aussi obtenir la clé du trousseau système) |
| L4 | Téléphone appairé volé | Le téléphone doit aussi se connecter ; il ne peut ni désactiver le compte, ni le réinitialiser, ni utiliser le code de secours | `paired devices` | ✅ |
| L5 | Mot de passe oublié | Code de secours (environ 117 bits, à usage unique, régénéré à chaque usage) ; en dernier recours, réinitialisation explicite qui supprime **uniquement** les clés scellées | `recovery…`, `reset after losing everything…` | ✅ |
| L6 | Conversations lues depuis le disque | — | — | ❌ **limite assumée de l'option A** : seules les clés API sont chiffrées. Chiffrement complet de la base = option B (SQLCipher), non retenue |
| L7 | Clé du coffre en mémoire pendant que l'app tourne (après la première connexion) | Choix délibéré, pour que les tâches planifiées continuent quand l'interface est verrouillée | — | 🟡 un logiciel malveillant qui lit la mémoire du processus pourrait l'extraire (hors périmètre) |

### 5.8 Agent proactif

Conception : [docs/proactive-agent.md](docs/proactive-agent.md). Tests : `tests/proactive/`. Contrôle de mutation fait le 2026-12-16 sur 26 protections : 23 retraits font échouer un test ; les 3 autres (accord utilisé une fois, bouton Telegram utilisé une fois, pause) sont doublés par une seconde vérification indépendante.

| ID | Menace | Protection | Test | Statut |
|---|---|---|---|---|
| A1 | Action à effet de bord sans utilisateur présent | Demande persistante ; l'exécution dort jusqu'à la réponse ; refus après 24 h | `approvals › waits for the consent…` | ✅ |
| A2 | Accord rejoué, ou utilisé pour une autre action | Accord lié à l'empreinte exacte des arguments et consommé avant l'exécution | `approvals › a consent covers the call that was shown, once` | ✅ |
| A3 | Action exécutée deux fois après un crash | État enregistré après chaque outil ; une action commencée et non confirmée bloque la reprise | `queue › a crash during an action is never replayed`, `e2e/proactive` | ✅ |
| A4 | Autorisation durable trop large | Portée (tâche, projet, partout), arguments, durée, nombre ; préfixe de commande refusé dès qu'un caractère permet d'enchaîner ; limite inconnue = refus | `approvals › limits of a permission` | ✅ |
| A5 | Texte dangereux caché derrière un masque de secret | Hors de l'ordinateur, une action masquée ou trop longue ne peut pas être acceptée | `approvals › a request that holds a secret…` | ✅ |
| A6 | Données emportées par une lecture (adresse GET, MCP distant) | Une exécution qui connaît les données de l'utilisateur demande avant de lire un site hors liste | `approvals › asks before reading a site…` | 🟡 la recherche web, dont le moteur est choisi par l'utilisateur, n'est pas concernée ; le chat non plus |
| A7 | Prise de contrôle par Telegram | Une conversation privée, reliée depuis l'ordinateur ; boutons aléatoires, à usage unique, expirables ; inconnus ignorés ; jeton chiffré | `notifications › Telegram` | 🟡 testé contre une fausse API ; Telegram lit les messages |
| A8 | Contenu piégé d'une source surveillée | Données encadrées ; toute action attend un accord ; même garde réseau que le connecteur HTTP, y compris après redirection | `events › a trap in a feed…` | ✅ |
| A9 | Le modèle décide seul pendant la vérification périodique | Aucun outil ; objet vérifié champ par champ ; mode observation par défaut | `heartbeat` | ✅ |
| A10 | Mémoire empoisonnée, ou donnée sensible envoyée en ligne | Rien n'est retenu sans accord ; mémoires présentées comme des données ; mémoires sensibles réservées aux modèles locaux | `memory` | 🟡 le repérage des sujets sensibles se fait par mots |
| A11 | Secrets MCP lisibles (base, export, téléphone) | Chiffrés ; masqués dans l'API, les journaux et l'export ; un appareil ne voit pas la commande | `foundation › MCP servers` | ✅ (une sauvegarde faite avant la version 8 de la base peut les contenir en clair) |
| A12 | Mode local uniquement contourné | Vérifié à l'appel pour les modèles, la recherche, HTTP, MCP distant, les sources et Telegram | `foundation`, `events`, `notifications` | 🟡 un serveur MCP local ou une commande approuvée garde l'accès au réseau |
| A13 | Dépense incontrôlée | Coût réservé avant le départ ; plafonds par exécution, par jour et par mois | `routing › budget` | ✅ (un fournisseur dont le prix est inconnu compte pour l'estimation, pas pour le réel) |

### 5.9 Agents, fichiers de mémoire et messageries

Revue faite le 2026-12-16 sur le code des phases 10 à 18. Les messageries sont testées contre de faux services.

| ID | Menace | Protection | Test | Statut |
|---|---|---|---|---|
| G1 | Un texte (mission, AGENT.md, message) donne des droits à un agent | Les droits sont dans la base. Outils, dossiers, lieu du modèle et budget sont vérifiés par le moteur à chaque appel | `agents` | ✅ |
| G2 | Un agent lit la mémoire d'un autre | Chaque souvenir a une portée ; seul le profil approuvé est partagé | `agents`, `workspace` | ✅ |
| G3 | Un secret finit dans un fichier Markdown | Refusé à l'écriture. Écrit à la main, il n'est ni indexé ni envoyé | `workspace` | 🟡 repérage par motifs ; le fichier reste en clair sur le disque |
| G4 | Une archive importée écrit hors du dossier | Chemins vérifiés, types limités, tailles plafonnées | `workspace` | ✅ |
| G5 | Un inconnu parle à un agent, ou devine le code | Code de huit caractères à usage unique, cinq essais, dix minutes ; un seul propriétaire ; inconnus ignorés sans réponse | `channels`, `messaging` | ✅ |
| G6 | Un groupe soutire des données privées | Groupe autorisé sur l'ordinateur, mention obligatoire, outils et contexte privés absents côté moteur | `channels › groups`, `messaging` | ✅ |
| G7 | Un accord donné deux fois, ou par un autre | Bouton aléatoire, à usage unique, lié au propriétaire et à l'action exacte. Accord depuis WhatsApp désactivé par défaut | `channels › consent`, `messaging` | ✅ |
| G8 | Faux webhook WhatsApp | Signature HMAC sur les octets reçus, comparaison à temps constant, taille limitée, fermé tant que rien n'est configuré | `messaging › WhatsApp` | ✅ |
| G9 | Faux message Teams ou Google Chat | Jeton RS256 vérifié sur chaque message : clé publiée par Microsoft ou Google, émetteur, destinataire (ID du bot, numéro du projet) et dates ; pour Teams, l'adresse de réponse doit être celle du jeton et d'un domaine Microsoft | `channels-more › Teams`, `channels-more › Google Chat` | ✅ |
| G10 | E-mail falsifié au nom du propriétaire | Lu seulement si le serveur de réception atteste l'expéditeur (DKIM, SPF ou DMARC « pass » pour son domaine) ; sinon laissé non lu, jamais répondu ; accord depuis l'e-mail désactivé par défaut ; ports chiffrés seulement | `channels-more › e-mail` | ✅ |
| G11 | Bot d'un agent qui parle pour un autre | Un bot lié à un agent répond toujours comme cet agent, refuse /use et /agents, a sa propre clé au coffre | `channels › one bot per agent` | ✅ |
| G12 | Service Signal détourné | Seule une adresse de cet ordinateur (localhost) est acceptée pour signal-cli-rest-api | `channels-more › Signal` | ✅ |
| G9 | Un message mentionne tout un serveur | Mentions neutralisées sur Discord et Slack | `messaging` | ✅ |
| G10 | Un appareil appairé élargit ses droits | Réglages d'agents, de mémoire, de canaux et de proactivité réservés à l'ordinateur | `agents`, `channels`, `workspace` | ✅ |
| G11 | Un agent écrit trop, ou sans raison | Seuil de confiance, délai par sujet, nombre par jour, plafond de coût, raison affichée, journal des silences | `agent-proactivity` | ✅ |
| G12 | Journaux trop bavards ou gardés trop longtemps | Le journal des canaux ne contient pas les messages ; 300 lignes par canal ; historique effacé après 90 jours, réglable | `channels` | ✅ |
| G13 | Un agent, un spécialiste ou une étude « libre » dépasse ce que vous vouliez | Liberté choisie par vous seul, jamais par un texte, un modèle ou un fichier importé (toujours ramené à « demander ») ; limites vérifiées par le moteur à chaque appel : argent, durée, dossiers, sites, canaux, destinataires ; journal de chaque action faite seule, sans clé ; retrait en un clic, effectif dès l'action suivante | `agents/freedom.test.mjs` | ✅ dans ces limites, l'agent peut se tromper sans vous demander : c'est le sens de ce choix |

### 5.10 Vidéos jointes gardées sur l'ordinateur

| ID | Menace | Protection | Test | Statut |
|---|---|---|---|---|
| V1 | Un identifiant piégé lit ou écrit hors du dossier | Seul un UUID est accepté comme nom de fichier | `attachments › original videos` | ✅ |
| V2 | Une vidéo piégée s'ouvre comme une page de l'application | Servie en octets bruts, en pièce jointe, `nosniff` ; lue par un lecteur vidéo depuis une adresse `blob:` | `attachments › original videos` | ✅ |
| V3 | Un fichier reste après la suppression de sa conversation | Effacé avec elle, sauf s'il sert ailleurs ; les restes sans message partent après 30 jours | `attachments › original videos`, `e2e/packaged` | ✅ |
| V4 | Le disque se remplit | 500 Mo par vidéo, rien de partiel n'est gardé | `attachments › original videos` | 🟡 pas de limite totale ; un appareil appairé peut aussi en envoyer |

Une conversation temporaire n'écrit rien. Les vidéos ne sont ni chiffrées, ni comprises dans les sauvegardes automatiques.

### 5.11 Recherche sur le web

| ID | Menace | Protection | Test | Statut |
|---|---|---|---|---|
| R1 | Un modèle relance la même recherche en boucle | Règles appliquées par le moteur avant l'envoi, déduites des appels enregistrés (elles tiennent après un redémarrage) : requête identique ou presque, deux recherches vides de suite, clé refusée, plafond par réponse | `guard` | ✅ |
| R2 | Une réponse inventée passe pour une recherche | Sources construites par le moteur à partir des résultats reçus ; recherche vide, en échec ou bloquée signalée sous la réponse et dans les messageries | `guard › sources come from the tools`, `trust` | 🟡 le texte du modèle peut rester faux : il est affiché avec ce signal |
| R3 | L'adresse SearXNG sert à atteindre autre chose (SSRF) | En mode local uniquement : cet ordinateur, ou une adresse privée confirmée par l'utilisateur, à reconfirmer si elle change ; une adresse enregistrée par une version précédente n'est pas tenue pour confirmée ; adresse résolue vérifiée à la connexion ; redirections jamais suivies | `trust › local-only mode` | ✅ |
| R4 | Clé envoyée à un autre service, ou écrite dans un journal | Une clé par moteur, chiffrée, masquée partout | `rag-scheduler-search`, `guard › criterion d…` | ✅ |
| R5 | Historique des recherches indiscret | Local, effaçable, effacé après 90 jours ; rien n'est gardé d'une conversation temporaire ; un appareil appairé peut le lire mais pas l'effacer | `trust › the journal can be erased…` | 🟡 en clair dans la base, comme les conversations |
| R6 | Le navigateur d'OpenLab sert à atteindre l'application, l'ordinateur ou le réseau local, ou mélange ses cookies avec ceux de l'utilisateur | Profil séparé (`persist:openlab-browser`) ; aucune requête vers cet ordinateur ni une adresse privée ; ni permission (caméra, micro, position, notifications), ni téléchargement ; contenu lu dans un monde isolé, adresses des résultats décodées et filtrées par le code (http et https seulement, ni publicité ni moteur) ; un site qui demande une vérification arrête la recherche, jamais contournée ; bloqué en mode local uniquement ; pas sur un serveur | `browser › what the browser reads`, `browser › in the app`, `e2e/search-skills` | ✅ un nom public qui se résout vers cet ordinateur ou le réseau local (DNS) est refusé aussi ; la réponse DNS est gardée une minute, un changement plus rapide n'est pas vu |

La requête écrite par le modèle quitte l'ordinateur, sauf vers une instance SearXNG locale. Elle peut contenir une information de la conversation.

### 5.12 Navigateur d'OpenLab (agents aux commandes)

Le navigateur est le Chromium de l'application, dans un profil à part (`persist:openlab-browser`). Code : `electron/browser.cjs` (fenêtre, onglets, pilotage), `server/browser/` (règles, journal, identifiants).

| ID | Menace | Protection | Test | Statut |
|---|---|---|---|---|
| B1 | Une page dicte ses consignes à l'agent (injection) | Le contenu des pages est encadré comme donnée non fiable ; un texte qui s'adresse à un agent est signalé au modèle et noté au journal ; les actes restent soumis à l'accord | `browser-tools › reads a page…` | 🟡 un modèle peut encore se laisser influencer : seuls les actes sont bloqués |
| B2 | L'agent envoie, réserve, s'inscrit, publie ou supprime sans vous (hors liberté totale choisie par vous, voir G13) | L'élément visé est lu par le navigateur avant l'accord (`risk.mjs`) ; ces actes demandent votre accord à chaque fois, même si l'outil est « toujours autorisé » ; ce que le modèle écrit dans `_risk` est jeté | `browser-tools › a link is free…`, `browser-tools › what needs consent` | ✅ (les mots des boutons sont reconnus en français et en anglais ; un bouton sans mot clair passe pour une lecture, sauf un formulaire POST) |
| B3 | L'agent paie sans vous, ou tape un mot de passe | Payer demande votre accord avec le montant et le destinataire exacts. Un agent laissé libre paie seul uniquement sous le plafond que vous avez fixé et chez les destinataires que vous avez nommés ; montant ou destinataire incertain : accord demandé ; au-dessus : refusé. Aucun accord durable sans plafond ; un mot de passe, une carte ou un code ne passent jamais par le modèle : vous les saisissez vous-même, et la validation forte de la banque reste à vous | `browser-tools › what needs consent`, `browser-tools › a link is free…`, `agents/freedom › money` | ✅ |
| B4 | Un site sensible est visité par un agent | Sites interdits à tous les agents (et leurs sous-domaines), y compris par un lien suivi ; un agent n'a le navigateur que si ses outils le permettent | `browser-tools › a site forbidden…` | ✅ |
| B5 | L'agent boucle sans fin | Plafond d'actions par réponse et par travail (30 par défaut, réglable) | `browser-tools › browsing on and on…` | ✅ |
| B6 | Un site impose une vérification (CAPTCHA, anti-robot) | L'onglet vous est montré, l'agent attend que vous la fassiez puis reprend seul la recherche ; sans réponse en 5 minutes, il le dit ; il ne change jamais de moteur de lui-même et OpenLab ne résout pas la vérification à votre place | essai réel (Google), `browser › stops at a check…` | ✅ |
| B7 | Fichier téléchargé et lancé à votre insu | Aucun téléchargement sans votre accord dans OpenLab ; dossier dédié ; rien n'est jamais ouvert ; un programme est signalé | `browser-tools › a download waits…` | ✅ |
| B8 | Identifiants enregistrés qui fuient | Chiffrés comme les clés ; jamais envoyés à un client, un modèle, un journal ou une capture ; remplis par le processus principal sur votre clic, sur le site exact seulement | `browser-tools › a saved login…` | ✅ (la page elle-même voit ce qui est rempli : c'est le but) |
| B9 | Sessions connectées détournées | Profil séparé du navigateur personnel ; effaçable en un geste ; un agent agit avec vos sessions dans ce profil, d'où les accords des actes | `e2e/browser` | 🟡 un agent connecté à un site peut lire ce que vous y voyez |
| B10 | Ce que l'agent a fait est invisible | Journal de chaque page et action, avec la capture des actes acceptés ; rejouable étape par étape, exportable, effaçable ; fenêtre visible en un clic, « Prendre la main » met l'agent en attente | `e2e/browser` | ✅ |
| B11 | Le modèle dit avoir fait ce qu'il n'a pas fait | Sous chaque réponse, OpenLab écrit à partir des outils ce qui a été fait avec accord, refusé ou jamais fait ; un élément illisible avant l'accord est traité comme une action à demander | `browser-tools › what the browser really did…`, `browser-tools › an element OpenLab could not read…`, essai réel 3 | ✅ |

Ce que le navigateur ne garantit pas : qu'un site est honnête, qu'un résultat de recherche est juste, ni qu'un modèle comprend une page. Il garantit que les actes importants passent par vous.

### 5.13 Fichiers produits et aperçus

| ID | Menace | Protection | Test | Statut |
|---|---|---|---|---|
| F1 | Un document piégé agit quand on l'ouvre | Lu par le code d'OpenLab sans rien exécuter : ni macro, ni script, ni lien suivi ; Word dans un cadre `sandbox=""` ; HTML montré comme texte ; PDF dessiné en images | `files/made.test.mjs`, `e2e/files.test.mjs` | ✅ |
| F2 | Une archive ou un classeur gonflé remplit la mémoire | Taille décompressée vérifiée avant lecture, lignes et colonnes plafonnées, dit à l'écran | `files/made.test.mjs` | ✅ |
| F3 | Une formule écrite par un modèle joint un site ou lance une commande à l'ouverture dans Excel | Dans un fichier fabriqué par OpenLab : liste fermée de fonctions de calcul, toute autre formule est refusée. Un fichier écrit par un programme du modèle n'est pas filtré | `files/write.test.mjs` | 🟡 |
| F4 | Le modèle annonce un fichier, un lien ou un chiffre qui n'existe pas | Comparé à ce qu'OpenLab a gardé, lu et calculé ; dit sous la réponse | `files/made.test.mjs` | 🟡 repérage par motifs : l'absence d'avertissement n'est pas une preuve |

## 6. Risques ouverts à ce jour

1. **D4** : mises à jour branchées mais jamais testées sur une vraie Release ; binaires non signés (certificats payants nécessaires).
2. **CI** : macOS et Linux non vérifiés à la main.
3. **L6** : avec le verrouillage (option A), les conversations restent lisibles sur le disque ; seules les clés API sont scellées par le mot de passe (limite assumée).
4. **C5 (navigateur appairé)** : après le clic « Exécuter l'aperçu », un artéfact peut naviguer sa propre iframe ; l'utilisateur est prévenu avant.
5. **C1** : un modèle peut encore suivre une instruction cachée dans une donnée ; seules les actions à effet de bord sont bloquées par l'approbation.
6. **Terminal du mode Code** : il exécute ce que **vous** tapez, avec vos droits, dans le dossier de travail. Le modèle n'y a pas accès et les appareils appairés sont refusés.

7. **Contrôle à distance sans Tailscale** : sur le réseau local, la connexion est en HTTP **non chiffré** ; une personne sur le même Wi-Fi peut lire les échanges et intercepter le jeton du téléphone. Option désactivée par défaut, avertissement à confirmer. Avec Tailscale, la connexion est chiffrée ; Tailscale (le service de coordination) distribue les clés publiques et doit donc être digne de confiance. Intégration testée avec une CLI simulée ; à vérifier avec un vrai Tailscale.
8. **Plugins** : un plugin qui a déclaré un hôte réseau peut y envoyer ce que le modèle passe à ses outils ; c'est pourquoi ces outils demandent toujours l'approbation et que la liste des hôtes est montrée avant l'installation. Le code d'un plugin n'est pas audité par OpenLab : la revue (commit, fichiers, empreintes) est faite par l'utilisateur.
9. **Messageries** : Telegram, Discord, Slack et Meta peuvent lire ce qui passe par eux. Aucune n'a été essayée avec un vrai compte sur cette version.
10. **Fichiers de mémoire** : ils ne sont pas chiffrés, et un autre programme de l'ordinateur peut les modifier. Un texte glissé dans `USER.md` est lu par les agents, mais ne donne aucun droit.
11. **Boîtes fermées (bac à sable)** : AppContainer et objet de tâche sur Windows, bubblewrap et seccomp sur Linux, seatbelt sur macOS. OpenLab essaie la boîte pour de vrai avant de s'y fier (lire un fichier dehors, écrire dehors, joindre un port local) et dit quand elle ne tient pas : un programme demande alors un accord à chaque fois, avec « SANS bac à sable », et rien n'est lancé sur un serveur. Ce que la boîte ne fait pas : c'est une isolation du système et non une machine virtuelle, une faille du noyau la traverserait ; sur macOS, `sandbox-exec` est déclaré obsolète par Apple et la mémoire est surveillée quatre fois par seconde, non bornée par le système, comme sur un Linux sans systemd ; un site accepté reçoit ce que le programme lui envoie ; les serveurs MCP lancés sur l'ordinateur ne sont pas dans une boîte et gardent vos droits, après votre accord.
12. **Mode serveur** : préparé, pas ouvert en ligne. L'hébergeur a la main sur la machine : il peut lire la base, qui n'est pas chiffrée, mais pas les clés sans la phrase secrète. Donnée par un secret Docker pour redémarrer seul, la phrase devient lisible par l'administrateur du serveur.

Corrigés en 1.0.1 : **C9** (contrôle DNS au moment de la connexion), **N13** (chemins masqués pour les appareils appairés), **E2** (vérification IPC isolée et testée), **C1** (résultats d'outils marqués comme données), **C5** sur navigateur appairé (exécution sur demande).

Corrigés en 1.0.0 : **X1** (import MCP sans démarrage, variables d'environnement dangereuses retirées), **C5** dans l'app de bureau, **C6**, et la personnalisation (désactivée pendant une approbation, une vérification d'import MCP ou un appairage ; échappements CSS et `image-set()` neutralisés ; personnalisation illisible depuis un appareil appairé).

## 7. Comment ce document est tenu à jour

- Toute nouvelle surface (route, outil, IPC, format importé) ajoute une ligne ici **et** un test dans `tests/security/`.
- Une protection ne passe en ✅ que si son test échoue quand on la retire. Contrôle de mutation fait à l'étape 2 : la vérification d'`Origin` et le confinement de fichiers retirés font échouer 3 tests.
- Le rapport final reprend la section 6 telle quelle.

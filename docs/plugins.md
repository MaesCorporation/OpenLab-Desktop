# Plugins OpenLab (API v2)

*English below.*

Un plugin ajoute à OpenLab des **outils pour le modèle**, des **boutons dans la zone de saisie** et un **panneau latéral**.
Il est écrit en JavaScript, installé depuis **GitHub** ou un **dossier local**, et il ne reçoit **aucune confiance par défaut**.

## Ce qu'un plugin peut et ne peut pas faire

| Un plugin peut… | Un plugin ne peut pas… |
| --- | --- |
| Joindre les sites qu'il **déclare** dans `permissions.network` (https uniquement) | Joindre un autre site, votre réseau local ou l'API d'OpenLab |
| Répondre quand le modèle appelle **ses** outils (avec approbation, comme les autres) | Lire vos conversations, vos clés, vos fichiers ou vos réglages |
| Insérer du texte dans la zone de saisie **après un clic** sur son bouton, ou depuis son panneau | Écrire dans la zone de saisie de lui-même, envoyer un message |
| Garder ses propres données (256 Ko) si `storage` est déclaré | Lire les données d'un autre plugin |
| Afficher une courte notification | Modifier l'interface d'OpenLab, lancer un programme, accéder au disque |

Comment c'est garanti :

- Le code tourne dans une **iframe isolée** (`sandbox="allow-scripts"`, origine opaque) de la fenêtre de bureau, jamais dans Node ni dans la page d'OpenLab.
- La page du plugin a une **CSP** dont `connect-src` ne contient que les hôtes déclarés : c'est Chromium qui bloque le reste.
- Le seul canal est `postMessage`, filtré par OpenLab (`src/plugins/host.tsx`).
- Les outils sont nommés `plugin__<id>__<outil>` et passent par la **politique d'exécution** (Paramètres → Permissions des outils). Un outil « lecture seule » n'évite l'approbation que si le plugin n'a **aucun accès réseau**.
- Installation depuis GitHub : le **commit est figé** (SHA) et le **SHA-256 de chaque fichier** est enregistré ; un fichier modifié sur le disque n'est plus servi.
- Un plugin installé **démarre désactivé**. Une mise à jour qui demande **plus de droits** revient désactivée.
- Mode sans échec (`--safe-mode`) : aucun plugin n'est chargé.
- Les appareils appairés (navigateur, téléphone) ne voient pas les plugins et ne peuvent pas les gérer.

## Installer

Plug-ins → onglet **Plugins** :

- **GitHub** : `propriétaire/dépôt`, `propriétaire/dépôt/sous/dossier@branche` ou l'URL `https://github.com/…/tree/…`. Dépôts publics uniquement.
- **Dossier** : un dossier qui contient `manifest.json`.

OpenLab affiche alors ce que le plugin pourra faire, sa provenance (commit) et la liste des fichiers avec leur empreinte. Rien n'est installé avant votre clic, et rien n'est activé avant un second clic.

## Écrire un plugin

Le plus simple : Plug-ins → **Plugins** → **Créer un plugin**. OpenLab écrit un premier plugin qui marche (un bouton) dans un dossier à vous ; vous le modifiez, puis vous l'installez depuis ce dossier.

Exemple complet : [`examples/plugins/word-tools`](../examples/plugins/word-tools).

`manifest.json` :

```json
{
  "id": "word-tools",
  "name": "Outils de texte",
  "version": "1.0.0",
  "apiVersion": 2,
  "description": "…",
  "main": "plugin.js",
  "files": ["plugin.js"],
  "permissions": { "network": ["api.example.com"], "storage": true, "ui": ["composer", "panel"] },
  "tools": [{ "name": "count_words", "description": "…", "readOnly": true, "inputSchema": { "type": "object", "properties": { "text": { "type": "string" } } } }],
  "commands": [{ "id": "insert_date", "title": "Date du jour" }],
  "panel": { "title": "Bloc-notes" }
}
```

Règles : `id` en minuscules/chiffres/tirets ; 20 fichiers, 1 Mo par fichier et 5 Mo au total au plus ; extensions `.js .css .json .png .svg .md` ; hôtes réseau = noms de domaine publics, sans schéma ni joker ; `commands` exige `ui: composer`, `panel` exige `ui: panel`.

`plugin.js` reçoit l'objet `openlab` :

```js
openlab.registerTool('count_words', async (args) => ({ words: 3 })); // valeur ou texte renvoyé au modèle
openlab.onCommand('insert_date', () => openlab.insertText('…'));    // bouton de la zone de saisie
openlab.notify('Terminé');                                           // notification courte
await openlab.storage.get(); await openlab.storage.set({ … });       // si "storage"
openlab.view;                                                        // "headless" (outils, boutons) ou "panel"
await fetch('https://api.example.com/…');                            // seulement les hôtes déclarés
```

Le même fichier est chargé deux fois : une fois invisible (`view === 'headless'`, qui répond aux outils et aux boutons) et une fois dans le panneau quand l'utilisateur l'ouvre (`view === 'panel'`).

## Et les plugins Open WebUI ?

Les « Tools » et « Functions » d'Open WebUI sont du **Python exécuté par le serveur, avec tous les droits**. OpenLab ne les exécute pas tels quels : ce serait donner à n'importe quel code l'accès à votre machine. Deux chemins :

1. **Le porter en plugin OpenLab** : la plupart des Tools sont un appel HTTP vers une API ; en JavaScript, avec cet hôte déclaré, c'est souvent quelques lignes.
2. **L'exposer en serveur MCP** (onglet Serveurs MCP) : vous décidez explicitement de lui faire confiance, comme pour tout programme local.

---

# OpenLab plugins (API v2) — English

A plugin adds **tools for the model**, **composer buttons** and a **side panel**. It is JavaScript, installed from **GitHub** (pinned to a commit, every file hashed) or a **local folder**, and it is **untrusted**: it runs in a sandboxed iframe with an opaque origin, can only reach the https hosts it declares (enforced by the frame CSP), talks to OpenLab only through `postMessage`, and every tool it adds goes through the normal approval policy. A tool marked read-only skips approval only if the plugin has no network access. Plugins start disabled; an update that asks for more permissions comes back disabled; safe mode loads none; paired devices cannot see or manage them.

See the French section above for the manifest format and the `openlab` API, and [`examples/plugins/word-tools`](../examples/plugins/word-tools) for a complete example.

**Open WebUI plugins** are Python run by the server with full rights, so OpenLab does not run them as-is. Port them to an OpenLab plugin (usually an HTTP call to a declared host) or expose them as an MCP server you choose to trust.

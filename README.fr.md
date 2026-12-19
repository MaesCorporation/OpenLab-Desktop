<p align="center">
  <img src="build/icon.png" width="96" alt="Logo OpenLab">
</p>

<h1 align="center">OpenLab</h1>

<p align="center">
  Un studio de bureau, local d'abord, pour n'importe quel modèle d'IA — OpenNova, votre assistant personnel,
  des agents, des projets, un navigateur, une bibliothèque et un mode Code, avec vos données sur votre ordinateur.
</p>

<p align="center">
  <a href="https://github.com/MaesCorporation/OpenLab-Desktop/releases">Télécharger</a> ·
  <a href="docs/extensions.md">Personnaliser</a> ·
  <a href="SECURITY_MODEL.md">Modèle de sécurité</a> ·
  <a href="README.md">English</a>
</p>

![OpenLab — artéfact React affiché à côté de la conversation](docs/screenshots/03-react-artifact.png)

## Ce que fait OpenLab

- **OpenNova, votre assistant personnel.** Proposé en premier, avec son petit compagnon. Il retient un objectif,
  une préférence ou une échéance tout de suite et le dit ; vous pouvez voir, corriger ou effacer dans Mémoire.
  Il relance, prépare avant une échéance, et dit pourquoi il parle.

- **N'importe quel modèle, local ou distant.** Ollama, LM Studio, vLLM et llama.cpp sur votre machine ; OpenAI,
  Google Gemini, Groq, Mistral, DeepSeek, OpenRouter et toute API compatible OpenAI dans le cloud. Local par
  défaut : rien ne quitte votre ordinateur tant que vous n'ajoutez pas de fournisseur cloud.
- **Artéfacts.** React (TSX), HTML, SVG et Mermaid s'affichent hors ligne dans un cadre isolé (sans réseau, sans
  accès à l'application). Aperçu, code, côte à côte, comparaison de versions, plein écran, fenêtre dédiée, galerie
  avec miniatures. Le modèle peut mettre à jour un artéfact existant ; vous pouvez lui demander de corriger une
  erreur d'affichage.
- **Bibliothèque.** Tout ce que vous et vos agents avez fait — artéfacts, documents, notes et résultats de
  tâches — filtré par type, agent et projet.
- **Mode Code.** Le dossier ouvert, sa branche Git, les changements à accepter ou refuser, et un bouton qui
  lance les tests.
- **Plug-ins.** Un catalogue de skills ClawHub et le catalogue officiel du registre MCP, chacun avec un aperçu
  de sécurité avant installation.
- **Consommation et coûts réels.** Jetons (entrée, cache, sortie, raisonnement) tels que renvoyés par chaque
  fournisseur ; prix issus de vos réglages ou du catalogue OpenRouter, signalés comme estimations — jamais
  inventés. Budget mensuel avec alertes.
- **Projets.** Discussions, agents, artéfacts, documents (PDF, DOCX, texte, notes) et tâches d'un même sujet, sur une
  page. Les réponses montrent les extraits reçus. Les études mesurées comparent des modèles sur vos propres questions :
  les critères sont figés d'abord, et le verdict est calculé par le code, jamais par un modèle. Export et import en un
  seul fichier.
- **Emménager.** Retrouvez vos discussions, projets, documents et souvenirs à partir de l'export officiel de ChatGPT ou de
  Claude. Vous voyez tout avant, un export plus récent n'ajoute que le nouveau, et un import se retire en un geste.
- **La voix, sur votre ordinateur.** Dictez, ou tenez toute une conversation : la parole est transcrite sur place et les
  réponses sont lues par les voix de votre système. Les notes vocales se rangent dans vos projets. Rien ne part vers un
  service de voix en ligne.
- **Une API, et un serveur MCP.** Laissez un script ou Claude Code parler à vos agents avec un jeton qui ne fait que
  ce que vous avez permis. Voir [docs/api.md](docs/api.md).
- **Sur un serveur, si vous voulez (en préparation).** Vos agents disponibles quand l'ordinateur est éteint, derrière
  une phrase secrète. Pas encore prêt à être mis en ligne : voir [docs/hosting.md](docs/hosting.md).
- **Tâches planifiées.** Expressions cron ou phrases (« tous les lundis à 9h »), historique, rattrapage après une
  mise en veille.
- **Un assistant personnel, et un catalogue.** Au premier lancement, un assistant qui se souvient, prépare et vous
  relance à temps. Puis un agent par domaine de la vie (famille, travail, argent et démarches, apprendre, petite
  entreprise), chacun avec une fiche qui dit ce qu'il fait et ne fait jamais, et des outils limités à son domaine.
- **Agents.** Donnez à chacun une mission, un modèle (local d'abord), sa mémoire, ses outils, son budget et ses tâches,
  puis parlez-lui comme dans n'importe quelle conversation. Un agent peut prendre l'initiative, dit pourquoi, et attend
  votre accord avant d'envoyer, de modifier ou de supprimer. Un seul bouton met tout en pause. Guide :
  [docs/agents-guide.md](docs/agents-guide.md).
- **Une mémoire lisible.** Votre profil, vos objectifs et vos souvenirs sont des fichiers Markdown que vous pouvez
  modifier avec n'importe quel éditeur.
- **Depuis le téléphone.** Un bot par agent sur Telegram, Discord, Slack et WhatsApp ; aussi Signal, Matrix,
  Microsoft Teams, Google Chat et e-mail. Tout est désactivé au départ et testé en simulé, pas encore avec de
  vrais comptes.
- **Des outils sous contrôle.** Serveurs MCP, connecteurs fichiers et web, avec politique d'approbation
  (Auto / Demander / Plan), protection SSRF et dossiers autorisés.
- **Des skills venus d'ailleurs.** Installez-les depuis ClawHub, GitHub, un dossier ou une archive, au format ouvert
  AgentSkills. Vous voyez tout avant, vous choisissez quels agents les reçoivent, et chaque script demande votre accord.
  Voir [docs/skills.md](docs/skills.md).
- **Recherche web sans clé.** Par le Chromium intégré d'OpenLab, avec le moteur que vous choisissez. Aucun
  compte, aucune clé d'API. Un contrôle robot vous est montré, et la recherche reprend après. Les sources
  viennent des vrais résultats, pas du modèle.
- **Le navigateur des agents, sous vos yeux.** Envoyer, réserver, publier, supprimer et payer sont demandés à
  chaque fois. Un mot de passe ou un numéro de carte n'est jamais tapé par l'agent.
- **Verrou et accès à distance.** Compte local en option (mot de passe + code de secours) qui scelle aussi vos clés
  API ; appairage d'un téléphone sur votre réseau en option.
- **À votre image.** Thème sombre, clair ou système, six couleurs d'accent, taille du texte, français ou anglais.
  Jetons de couleur, `user.css`, disposition et extensions déclaratives dans votre dossier de données, rechargés à
  chaud, avec points de restauration et mode sans échec — ou décrivez l'apparence voulue et laissez le modèle
  proposer un thème que vous prévisualisez avant de l'appliquer. Voir [docs/extensions.md](docs/extensions.md).

| | |
|---|---|
| ![Thème clair, galerie d'artéfacts](docs/screenshots/11-light-theme.png) | ![Personnalisation](docs/screenshots/10-customization.png) |
| ![Diagramme Mermaid](docs/screenshots/05-mermaid-artifact.png) | ![Conversation OpenLab](docs/screenshots/03-react-artifact.png) |

## Installation

Téléchargez l'installeur de votre système sur la
[page des versions](https://github.com/MaesCorporation/OpenLab-Desktop/releases). Aucun Node.js ni autre
environnement à installer.

| Système | Fichier | Remarques |
|---|---|---|
| Windows 10/11 (x64, ARM64) | `OpenLab-Setup-<version>-<arch>.exe` | Tant que les versions ne sont pas signées, SmartScreen avertit : *Informations complémentaires → Exécuter quand même*. |
| macOS 12+ (Apple Silicon, Intel) | `OpenLab-<version>-<arch>.dmg` | Version non signée : clic droit sur l'app → *Ouvrir* la première fois. |
| Linux (x64) | `.AppImage` ou `.deb` | AppImage : `chmod +x OpenLab-*.AppImage` puis lancez-la. |

Les installeurs ne sont pas encore signés. Windows et macOS affichent donc un avertissement au premier
lancement : ce n'est pas une détection de virus, c'est l'absence de signature. Ne désactivez jamais votre
antivirus ni SmartScreen. Téléchargez uniquement depuis cette page, et vérifiez l'empreinte SHA-256 publiée
avec la version si vous le souhaitez.

Chaque version publie les sommes SHA-256. OpenLab vérifie les mises à jour sur GitHub Releases (désactivable dans
*Paramètres › Application de bureau*).

**Premiers pas :** lancez OpenLab → protégez-le par un mot de passe si vous le souhaitez → *Paramètres ›
Fournisseurs et modèles* pour activer Ollama ou LM Studio (ou ajouter une clé API) → choisissez le modèle sous la
zone de message.

Vos données sont dans `%APPDATA%\OpenLab\openlab` (Windows), `~/Library/Application Support/OpenLab/openlab`
(macOS) ou `~/.config/OpenLab/openlab` (Linux), avec une sauvegarde automatique quotidienne. La désinstallation les
conserve.

## Compiler depuis les sources

Node.js 24 et npm sont nécessaires.

```bash
git clone https://github.com/MaesCorporation/OpenLab-Desktop.git
cd OpenLab-Desktop
npm ci
npm run dev          # développement (Vite + Electron)
npm test             # tests unitaires, sécurité, intégrité
npm run dist:dir     # application non empaquetée dans release/
npm run test:e2e     # tests de bout en bout sur l'application empaquetée
npm run dist         # installeurs pour le système courant
```

Publier une version : mettez à jour `version` dans `package.json`, commitez, puis
`git tag v1.2.3 && git push --tags`. Le [workflow de publication](.github/workflows/release.yml) compile et teste
sous Windows, macOS et Linux, puis dépose les installeurs dans une version brouillon. Les secrets de signature sont
facultatifs et décrits dans ce fichier.

## Sécurité

OpenLab considère les réponses des modèles, les résultats d'outils et les artéfacts comme non fiables. L'interface
n'a pas accès à Node.js, l'API locale exige un secret propre à chaque lancement, les artéfacts tournent dans un cadre
isolé sans réseau, les « fuses » Electron sont activés, les données sont écrites de façon atomique avec
sauvegardes. Menaces, protections, tests et risques ouverts : [SECURITY_MODEL.md](SECURITY_MODEL.md). Pour signaler
une vulnérabilité : [SECURITY.md](SECURITY.md).

## État du projet

La version 1.2.0 est testée automatiquement sous Windows, macOS et Linux dans la CI : tests unitaires et de
sécurité, tests de bout en bout sur l'application empaquetée, CodeQL et scan de secrets. Avec un vrai modèle
local (Gemma 4 via Ollama) sous Windows, un agent a cherché sur le web par le Chromium local, lu des pages et
cliqué. Les catalogues ClawHub et MCP ont été interrogés en vrai.

Ce qui **n'est pas encore** vérifié :

- chaque nouveau canal avec un vrai compte et un vrai téléphone (Telegram avait été prouvé avec un vrai compte
  en 1.1.0) ;
- Teams, Google Chat et WhatsApp demandent une adresse HTTPS joignable par le service (relais ou tunnel) ;
- le mode Code sur un vrai dépôt, l'import avec un vrai export, la voix avec un vrai micro ;
- les installeurs essayés à la main sous macOS et Linux ;
- les installeurs ne sont pas signés tant que les certificats ne sont pas configurés.

Pas dans cette version : bac à sable de scripts pour les skills, serveur hébergé en ligne, réponses vocales sur
Telegram.

Retours et signalements de bugs bienvenus — voir [CONTRIBUTING.md](CONTRIBUTING.md).

## Licence

[MIT](LICENSE). Les polices incluses (Inter, Newsreader, JetBrains Mono) sont sous licence SIL Open Font License.
Les bibliothèques des artéfacts (React, Babel, Tailwind CSS, Lucide, Mermaid) gardent leurs licences et sont
épinglées avec leurs empreintes dans [vendor.lock.json](vendor.lock.json).

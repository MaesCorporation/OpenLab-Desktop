**Brouillon privé, pour essayer.** Rien n’est public, aucun tag n’est posé.

C’est « OpenLab Essai » : un autre nom, un autre dossier de données et un autre port. Votre OpenLab habituel n’est pas touché, et ses données ne sont ni lues ni copiées.

| Fichier | Pour quoi |
| :-- | :-- |
| `…-Portable-….zip` | **Windows**, sans installation : « Extraire tout », ouvrez le dossier, lancez OpenLab. Un `LISEZ-MOI` l’explique. Les données restent dedans, dans `OpenLab-Donnees`. |
| `…-Setup-….exe` | **Windows**, avec installation. `x64` pour presque tous les PC. |
| `…-Mac-….dmg`, `…-Mac-….zip` | **Mac**. `arm64` pour les puces Apple, `x64` pour Intel. |
| `….AppImage`, `….deb` | Linux. |

Ces fichiers ne sont pas signés.
- Windows affiche « Windows a protégé votre ordinateur » : *Informations complémentaires*, puis *Exécuter quand même*.
- Mac refuse à la première ouverture : *Réglages › Confidentialité et sécurité › Ouvrir quand même*.

**Nouveau : Hugging Face pour vos agents**
- Plug-ins › Serveurs MCP, ou un agent › Outils : un clic ajoute **Discover** (trouve des skills et des serveurs MCP) et **Banyan** (trouve des chiffres publics : Banque mondiale, Eurostat, SEC…). Gratuit, sans compte ni clé.
- L’agent cherche et propose. Il n’installe rien : vous ajoutez, après avoir vu ce que c’est. Ces descriptions sont écrites par des inconnus.
- Beaucoup de ces skills sont fabriqués à partir d’une petite application (un « Space »). Ils s’ouvrent dans l’aperçu habituel, avec votre accord avant l’installation. Le nombre de « j’aime » et la date sont affichés : le classement dit la ressemblance, pas la qualité.
- Si Discover est en panne, la recherche passe par ClawHub et le registre officiel MCP, et c’est dit. Le 1er janvier 2027, la recherche de Discover était en panne chez Hugging Face.
- Les mots cherchés partent sur Internet. En « Mode local uniquement », rien ne part.

**Nouveau depuis `1.3.0-essai-final-5`**
- Une question posée à un petit modèle reçoit sa réponse : certains pouvaient tourner 20 minutes sans rien dire.
- Une question ou un « Bonjour » dans Code ne modifie plus vos fichiers.
- Un « c’est fait » alors que rien n’a changé, ou après une modification refusée, est vu et vous est dit. Un fichier laissé cassé aussi.
- Un petit modèle n’efface plus et ne supprime plus un de vos fichiers à la première tentative, si vous ne l’avez pas demandé.
- Plus de petits modèles sont compris : Granite, Mistral, Gemma 3, Phi-4, Llama 3.2, SmolLM2.
- Vos clés restent cachées au modèle, même dans un sous-dossier profond.
- Une action refusée est toujours affichée, et un texte trop long est dit en clair.
- Dans Chat, un modèle qui ne sait pas se servir des outils répond sans eux.

- Claude, par Venice, retrouve ce qu’il a déjà lu : mesuré 2,5 fois moins cher sur neuf demandes.
- Dans la réflexion, les vrais logos des sites et les titres des pages lues.
- Une recherche en panne n’affiche plus de consigne destinée au modèle.
- Essayé en vrai avec 18 modèles en ligne, de DeepSeek V4.1 Flash à Claude Sonnet 5.6.

Le détail : `docs/NUIT-1-JANVIER-2027.md`.

**À essayer en premier**
1. Code › « Application » : « Gérer les réservations de salles d’une association ». L’aperçu, les changements et les tests sont à droite.
2. Chat › « Réponse vérifiée » : « Vendre un jouet en ligne : règles, prix et concurrents ».
3. Choix du modèle › « Abonnements ».
4. Code › « Cloner depuis GitHub… », avec un dépôt d’essai.

**Limites connues**
- Les très petits modèles (Phi-4 mini, Llama 3.2, SmolLM2) peuvent encore abîmer un fichier. Gardez-les pour discuter, et prenez Gemma 4 ou Qwen pour Code. Travaillez sur une copie de vos projets.
- Abonnements et GitHub : essayés avec de faux programmes et un faux GitHub, pas encore avec de vrais comptes.
- Claude : il faut votre Claude Code, déjà installé et connecté. OpenLab ne propose pas cette connexion : il dit ce qui manque, avec la commande à copier.
- Sans cage du système, un programme lancé en mode Auto peut contourner les règles sur les commandes. Ouvrez un dossier de travail, pas vos documents.

Empreintes SHA-256 :

**Brouillon privé, pour essayer.** Rien n’est public, aucun tag n’est posé.

C’est « OpenLab Essai » : un autre nom, un autre dossier de données et un autre port. Votre OpenLab habituel n’est pas touché, et ses données ne sont ni lues ni copiées.

| Fichier | Pour quoi |
| :-- | :-- |
| `…-Portable-….zip` | Windows, sans installation : décompressez, lancez. Les données restent dans `OpenLab-Donnees`, à côté. |
| `…-Setup-….exe` | Windows, avec installation. |
| `….dmg`, `….zip` (Mac) | Mac. `arm64` pour les puces Apple, `x64` pour Intel. |
| `….AppImage`, `….deb` | Linux. |

Ces fichiers ne sont pas signés.
- Windows affiche « Windows a protégé votre ordinateur » : *Informations complémentaires*, puis *Exécuter quand même*.
- Mac refuse à la première ouverture : *Réglages › Confidentialité et sécurité › Ouvrir quand même*.

**Nouveau depuis `1.3.0-essai-final-3`**
- OpenLab n’abandonne plus de lui-même : quand un petit modèle tourne en rond, il est ramené à sa tâche ou repart sur le même dossier.
- Un modèle local lent n’est plus coupé après cinq minutes. Si Ollama ou LM Studio redémarre en plein travail, OpenLab attend et continue.
- Vos fichiers sont mieux gardés : accents des vieux fichiers, fins de ligne, clés cachées au modèle.
- « Bonjour » ou une question dans Code reçoit sa réponse tout de suite.
- Une recherche ne peut plus figer l’application, et elle marche sans rien installer.
- Une page qui appelle un fichier absent n’est plus annoncée comme finie.
- Les accents sont justes dans le terminal d’un Windows en français, et gardés quand un programme les écrit.
- Une discussion renommée se retrouve par son nom.

**À essayer en premier**
1. Code › « Application » : « Gérer les réservations de salles d’une association ». L’aperçu, les changements et les tests sont à droite.
2. Chat › « Réponse vérifiée » : « Vendre un jouet en ligne : règles, prix et concurrents ».
3. Choix du modèle › « Abonnements ».
4. Code › « Cloner depuis GitHub… », avec un dépôt d’essai.

**Limites connues**
- Abonnements et GitHub : essayés avec de faux programmes et un faux GitHub, pas encore avec de vrais comptes.
- Claude : il faut votre Claude Code, déjà installé et connecté. OpenLab ne propose pas cette connexion.
- Sans cage du système, un programme lancé en mode Auto peut contourner les règles sur les commandes. Ouvrez un dossier de travail, pas vos documents.

Empreintes SHA-256 :

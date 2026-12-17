# OpenLab sur un serveur

Pour que vos agents restent disponibles quand votre ordinateur est éteint. C'est une option : OpenLab marche très bien
sans.

> **État : préparé, prouvé sur un ordinateur seulement.** Ne l'ouvrez pas sur Internet avant que les scripts des
> skills aient leur bac à sable. D'ici là, sur un serveur, OpenLab ne lance aucun programme : ni script de skill, ni
> commande, ni terminal.

## Ce qu'il faut

- Un serveur Linux avec Docker et Docker Compose.
- Un nom de domaine qui pointe vers lui (par exemple `openlab.exemple.fr`). Caddy obtient le certificat HTTPS tout seul.
- Ports 80 et 443 ouverts. OpenLab lui-même n'est jamais joignable sans passer par Caddy.

## Installer

```sh
git clone https://github.com/MaesCorporation/OpenLab-Desktop.git && cd OpenLab-Desktop
OPENLAB_HOST=openlab.exemple.fr docker compose -f deploy/compose.yml up -d --build
```

Ouvrez ensuite `https://openlab.exemple.fr`. Au premier démarrage, la page demande deux choses :

1. **La phrase secrète**, au moins 16 caractères (une phrase de cinq mots convient). Elle chiffre la clé qui protège
   vos secrets : clés d'API, jeton Telegram… Elle n'est écrite nulle part. **Si vous la perdez, ces secrets sont
   perdus** et il faudra les ressaisir.
2. **Le compte**, identifiant et mot de passe, que demandera chaque navigateur et chaque téléphone.

## Après un redémarrage

**Rien ne repart avant la phrase secrète** : ni agent, ni tâche, ni messagerie. Ouvrez la page et donnez-la. Chaque
essai faux fait attendre le suivant, deux fois plus longtemps à chaque fois, jusqu'à 15 minutes.

Pour un redémarrage sans vous, la phrase peut être donnée par un secret Docker (variable
`OPENLAB_PASSPHRASE_FILE`). Elle est alors lisible par l'administrateur du serveur : c'est un choix à faire en
connaissance de cause.

## Relier un navigateur ou un téléphone

```sh
docker compose -f deploy/compose.yml exec openlab node server/host.mjs pair
```

Le code est valable 10 minutes. On se connecte ensuite avec le compte.

## Sauvegarder, restaurer

```sh
docker compose -f deploy/compose.yml exec openlab node server/host.mjs backup
docker compose -f deploy/compose.yml exec openlab node server/host.mjs restore <nom de la sauvegarde>
docker compose -f deploy/compose.yml restart openlab
```

Les sauvegardes sont dans le volume `openlab-data`, dossier `openlab/backups`. Copiez-les aussi hors du serveur.

## Passer de l'ordinateur au serveur, et revenir

- **Vers le serveur**, avant le premier démarrage : copiez le dossier de données de l'ordinateur dans le volume, puis
  `node server/host.mjs import <dossier>`.
- **Vers l'ordinateur** : copiez une sauvegarde du serveur dans le dossier `backups` des données de l'ordinateur,
  puis restaurez-la dans OpenLab, Paramètres › Application de bureau › Sauvegardes.

Dans les deux sens, les clés ne passent pas : chaque côté les protège avec sa propre clé (le système de
l'ordinateur, la phrase secrète du serveur). Ressaisissez-les une fois.

## Ce que cela change pour vos données (RGPD)

- **Où elles sont :** sur votre serveur, chez votre hébergeur, dans le pays de son centre de données. Choisissez-le
  dans l'Union européenne si vos données concernent d'autres personnes.
- **Qui y accède :** vous, avec le compte ; l'hébergeur, qui a la main sur la machine. La base n'est pas chiffrée,
  seuls les secrets le sont.
- **Ce qui sort :** ce que vos agents envoient aux fournisseurs de modèles en ligne que vous avez choisis, comme sur
  l'ordinateur.
- **Combien de temps :** comme sur l'ordinateur. L'historique des exécutions est effacé après 90 jours par défaut,
  et les sauvegardes tournent.
- **Export et suppression :** export par projet, sauvegardes complètes. Supprimer le volume efface tout.

**AI Act :** OpenLab est un outil. Si vous l'utilisez pour décider pour d'autres personnes (recrutement, crédit,
accès à un service), ces usages ont des obligations propres : transparence, contrôle humain, traces.

## Mode local strict

Un agent « local uniquement » hébergé sur un serveur n'est plus sur votre ordinateur. Le serveur le dit, et ce mode
garde son sens seulement si les modèles tournent sur le serveur lui-même.

## Ce qui reste à faire

- Le bac à sable des scripts, avant toute ouverture sur Internet.
- Un essai sur un vrai VPS, avec un vrai nom de domaine.

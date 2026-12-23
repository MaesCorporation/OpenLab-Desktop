# Le navigateur d'OpenLab

OpenLab a son propre navigateur : le Chromium de l'application. Il sert à deux choses :
- **chercher sur le web sans clé** ;
- **laisser un agent naviguer**, sous votre contrôle.

## Un profil à part

Le navigateur ne partage rien avec votre navigateur personnel :
- ses cookies ;
- ses connexions ;
- son historique ;
- son cache.

Il ne peut joindre ni cet ordinateur ni votre réseau local.

Pour tout effacer en un geste : **Paramètres › Navigateur › Effacer tout le profil**.

## Chercher sur le web

Choisissez le moteur ouvert par le navigateur dans **Plug-ins › Connecteurs › Recherche web** :
- **DuckDuckGo**, par défaut ;
- Bing ;
- Google ;
- Startpage.

La requête part de votre ordinateur, comme si vous cherchiez vous-même.

Le navigateur lit la page de résultats. Les sources affichées sous la réponse sont construites à partir de ce que la page montrait, jamais inventées.

Si un moteur demande une vérification (« je ne suis pas un robot »), l'onglet vous est montré : faites-la, puis **Rendre la main**, et la recherche reprend toute seule. OpenLab ne résout pas la vérification à votre place, et ne change jamais de moteur sans vous.

Tavily, Brave et SearXNG restent possibles pour ceux qui les préfèrent.

**Mode local uniquement :** le navigateur n'est jamais utilisé, car il va sur Internet par nature.

## Un agent aux commandes

Un agent n'a le navigateur que si ses outils le permettent, dans ses réglages : « Naviguer avec le navigateur d'OpenLab ».

Dans le catalogue, ils l'ont :
- l'assistant personnel ;
- Famille et vie ;
- Travail et bureau ;
- Petite entreprise.

Argent et démarches ne l'a pas : il n'ouvre pas les liens d'un message douteux.

**Ce que l'agent fait sans vous demander :**
- ouvrir une page ;
- la lire ;
- suivre un lien ;
- faire défiler ;
- choisir une option ;
- écrire dans un champ sans l'envoyer.

**Ce qui vous est demandé à chaque fois :**
- envoyer un formulaire ;
- réserver ;
- s'inscrire ;
- publier ;
- supprimer ;
- télécharger ;
- accorder une permission.

Même un outil marqué « toujours autoriser » demande alors votre accord. OpenLab lit l'élément visé dans la page pour le savoir, il ne se fie pas à ce que dit le modèle.

**Payer** est possible, avec votre accord pour ce paiement précis, redemandé à chaque fois. Un agent que vous avez mis en « liberté totale » peut payer seul, uniquement sous le plafond que vous avez fixé et chez les destinataires que vous avez nommés. Vérifiez le montant et le destinataire dans la page avant d'accepter. La validation forte de votre banque reste à vous.

**Ce que l'agent ne fait jamais :** taper un mot de passe, un numéro de carte ou un code. Vous les saisissez vous-même.

**Ce qu'il lit d'une page :**
- d'abord sa structure : chaque élément avec son rôle, son nom et une référence ;
- ensuite son texte ;
- une capture, quand la page dit trop peu. Il faut alors un modèle qui voit les images.

Une page qui « donne des ordres » à l'agent est signalée, et n'est pas obéie.

**Ce que le navigateur a vraiment fait** est écrit par OpenLab sous la réponse, à partir des outils :
- ce qui a été fait avec votre accord ;
- ce que vous avez refusé, donc pas fait ;
- ce qu'un agent ne fait jamais.

Un modèle peut se tromper ou mentir sur ce qu'il a fait. Lors des essais, un modèle a écrit « j'ai cliqué » alors que l'envoi avait été refusé : l'encadré dit la vérité.

## Regarder, prendre la main

**Voir le navigateur** ouvre sa fenêtre, avec ses onglets :
- **Agent** : les pages ouvertes par un agent ;
- **Recherche** : les recherches ;
- vos onglets à vous.

**Prendre la main** met l'agent en attente. Vous naviguez, vous vous connectez, vous faites une vérification, puis **Rendre la main**.

**Remplir mon identifiant** remplit, sur le site exact, l'identifiant que vous avez enregistré dans Paramètres › Navigateur :
- le mot de passe est chiffré sur cet ordinateur ;
- il n'est jamais montré à un agent ni écrit dans un journal ;
- c'est vous qui validez la connexion.

## Limites et journal

Dans **Paramètres › Navigateur** :
- **Sites interdits à tous les agents.** Un domaine par ligne ; ses sous-domaines sont interdits aussi. Un lien qui y mène ramène à la page d'avant.
- **Actions au plus par travail** : 30 par défaut. Au-delà, l'agent conclut avec ce qu'il a.
- **Journal** : chaque page et chaque action, avec une capture après chaque acte que vous avez accepté. Il se rejoue étape par étape, s'exporte et s'efface.

**Téléchargements :** rien n'est enregistré sans votre accord. Le fichier va dans le dossier `browser-downloads` des données d'OpenLab, et OpenLab ne l'ouvre jamais.

## Ce qui n'existe pas encore

- **Champs d'heure et de date :** l'agent n'arrive pas encore à les remplir (vu sur un formulaire de démonstration).
- **Téléchargement par un lien :** un lien de téléchargement demande deux accords, celui du clic puis celui du fichier.

- **Sur un serveur**, il n'y a pas de navigateur. La recherche y passe par Tavily, Brave ou SearXNG.

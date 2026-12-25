# Parcours dans la vraie application

Écrit par `parcours-md.mjs` à partir de ce qui a été joué par `parcours.mjs`. Une étape est « ok » seulement si le bouton a été pressé et que l’effet attendu a été vu par le programme. **Seule une vraie personne peut dire si c’est simple.** Les captures ne sont pas dans le dépôt.

## boulangerie : toutes les étapes passent

« Un business plan pour une boulangerie » · Modèle : un modèle local de 9B · le 25/12/2026 03:47:59

| Étape | Résultat | Durée | Clics | Détail |
| --- | --- | --: | --: | --- |
| écrire le besoin : la bonne entrée est proposée | ok | 1 s | 0 |  |
| continuer : les questions du modèle | ok | 14 s | 1 | 3 questions pour bien faire Passer Qui sera le premier à utiliser ce business plan ? Pour obtenir un prêt bancaire Pour lancer le projet en interne Pour vendre l'idée à un investisseur Pour une étude de marché académique Autre Quel est le format de livraison i |
| répondre à une question | ok | 1 s | 2 |  |
| voir qui fait le travail, puis fermer | ok | 2 s | 4 | Qui fait le travail Tout est déjà réglé. Chercheur Trouve les sources, les chiffres, les acteurs et les documents. Chercheur Automatique Rédacteur Écrit le rapport final, sourcé et lisible. Rédacteur Automatique Finance Chiffres, tableaux, budgets et prix. Fin |
| lancer | ok | 5 s | 6 | 6 clics depuis l’accueil |
| mettre en pause, puis reprendre | ok | 8 s | 6 |  |
| le travail va à sa fin | ok | 150 s | 6 | done ; ;  |
| les fichiers remis existent | ok | 0 s | 6 | business-plan.docx, business-plan.pdf, budget.xlsx |
| le bilan d’une page et le coût | ok | 1 s | 7 | Bilan Enregistrer Ce qui est fait Business plan 21 phrases sur 36 retrouvées dans leur source 10 sources lues Ce qui manque Rien. Ce qui n’est pas prouvé Supposé, faute de réponse : Quel est le format de livraison idéal pour vous ? Un document Word détaillé Su |
| fermer OpenLab, le rouvrir, et retrouver le travail | ok | 4 s | 8 | Deep Search Un business plan pour une boulangerie Chercheur, Rédacteur, Finance 0,00 € · 2 min 38 s · 25 déc. 2026, 03:47 Terminée |

## budget : toutes les étapes passent

« Suivre mes dépenses avec un budget » · Modèle : un modèle local de 9B · le 25/12/2026 08:39:00

Application : incomplète, version 2. Ce qui manque : cas réel « Dépense fixe avec un montant négatif » (à refuser) : rien sur la fiche ne le refuse ; cas réel « Dépense dont le montant dépasse le budget total mensuel restant (surcharge immédiate) » (à refuser) : rien sur la fiche ne le refuse

| Étape | Résultat | Durée | Clics | Détail |
| --- | --- | --: | --: | --- |
| écrire le besoin : la bonne entrée est proposée | ok | 1 s | 0 |  |
| continuer : les questions du modèle | ok | 14 s | 1 | 3 questions pour bien faire Passer Qui va principalement utiliser cette application ? Un seul utilisateur (vous-même) Un couple ou une petite famille Plusieurs membres de la famille avec des comptes séparés Des collaborateurs d'une entreprise Autre Quel est le |
| répondre à une question | ok | 1 s | 2 |  |
| voir qui fait le travail, puis fermer | ok | 2 s | 4 | Qui fait le travail Tout est déjà réglé. Chercheur Trouve les sources, les chiffres, les acteurs et les documents. Chercheur Automatique Rédacteur Écrit le rapport final, sourcé et lisible. Rédacteur Automatique Designer d’interface Parcours, écrans, lisibilit |
| lancer | ok | 5 s | 6 | 6 clics depuis l’accueil |
| la fiche à valider | ok | 153 s | 6 | Cas réels qui seront essayés Écrits d’après votre demande, sans voir les règles. S’il y a un écart, faites-le corriger, ou dites que c’est voulu. Dépense fixe avec un montant supérieur à la limite budgétaire : à refuser Écart : rien sur la fiche ne le refuse C |
| un écart sur la fiche : « Corriger » | ok | 81 s | 7 |  « Dépense fixe avec un montant supérieur à la limite budgétaire » n’a pas pu être corrigé en 3 essais : rien sur la fiche ne le refuse. La fiche n’a pas changé. |
| construire | ok | 79 s | 8 | complète : false ; cas réel « Dépense fixe avec un montant supérieur à la limite budgétaire » (à refuser) : rien sur la fiche ne le refuse ; cas réel « Dépense fixe avec un montant négatif » (à refuser) : rien sur la fiche ne le refuse |
| un écart après la construction : « Corriger » | ok | 43 s | 9 | Le dernier changement n’a pas tenu : la version d’avant est gardée. rien sur la fiche ne le refuse |
| « C’est voulu » | ok | 2 s | 10 |  |
| ouvrir l’application, puis l’arrêter | ok | 3 s | 12 |  |
| demander un changement en une phrase | ok | 85 s | 14 | Ce qui change Ajouté : champ « Numéro de téléphone » (depenses) → version 2, nouvelle |
| le bilan d’une page et le coût | ok | 1 s | 15 | Bilan Enregistrer Ce qui est fait Application « Suivi de budget fixe », version 2 3 cas réels sur 6 se passent comme prévu 16 tests automatiques réussis Ce qui manque Devrait refuser : Dépense fixe avec un montant négatif Devrait refuser : Dépense dont le mont |
| fermer OpenLab, le rouvrir, et retrouver le travail | ok | 4 s | 16 | L’Atelier Suivre mes dépenses avec un budget Chercheur, Rédacteur, Designer d’interface, Développeur 0,00 € · 7 min 11 s · 25 déc. 2026, 08:38 Incomplète |

## jouet : toutes les étapes passent

« Que dois-je respecter pour vendre un jouet en ligne ? » · Modèle : un modèle local de 9B · le 25/12/2026 03:33:46

| Étape | Résultat | Durée | Clics | Détail |
| --- | --- | --: | --: | --- |
| écrire le besoin : la bonne entrée est proposée | ok | 1 s | 0 |  |
| continuer : les questions du modèle | ok | 16 s | 1 | 3 questions pour bien faire Passer Qui va utiliser ce document pour vérifier sa conformité ? Un vendeur individuel (particulier) Une petite entreprise (moins de 10 employés) Une grande entreprise ou distributeur Un importateur depuis l'étranger Autre Quel est  |
| répondre à une question | ok | 1 s | 2 |  |
| voir qui fait le travail, puis fermer | ok | 2 s | 4 | Qui fait le travail Tout est déjà réglé. Chercheur Trouve les sources, les chiffres, les acteurs et les documents. Chercheur Automatique Rédacteur Écrit le rapport final, sourcé et lisible. Rédacteur Automatique Vérificateur Contrôle chaque affirmation importa |
| lancer | ok | 3 s | 6 | 6 clics depuis l’accueil |
| mettre en pause, puis reprendre | ok | 8 s | 6 |  |
| le travail va à sa fin | ok | 47 s | 6 | done ; ;  |
| les fichiers remis existent | ok | 0 s | 6 | rapport.docx, rapport.pdf |
| le bilan d’une page et le coût | ok | 1 s | 7 | Bilan Enregistrer Ce qui est fait Rapport complet 9 phrases sur 9 retrouvées dans leur source 4 sources lues Ce qui manque Rien. Ce qui n’est pas prouvé Supposé, faute de réponse : Quel est l'objectif principal de cette vérification ? Se lancer rapidement sur  |
| fermer OpenLab, le rouvrir, et retrouver le travail | ok | 4 s | 8 | Deep Search Que dois-je respecter pour vendre un jouet en ligne Chercheur, Rédacteur 0,00 € · 55 s · 25 déc. 2026, 03:33 Terminée |

## limites : toutes les étapes passent

Modèle : un modèle local de 9B · le 25/12/2026 08:39:23

| Étape | Résultat | Durée | Clics | Détail |
| --- | --- | --: | --: | --- |
| sans modèle : on propose d’en ajouter un | ok | 2 s | 1 | Il faut un modèle pour travailler, et aucun n’est installé. Ajoutez-en un, puis revenez ici : votre texte est gardé. Ajouter un modèle |
| limite gratuite atteinte : dit simplement, sans perdre le travail | ok | 19 s | 1 | done ; ; Chercheur : Le fournisseur demande d’attendre : trop de demandes en peu de temps. Nouvel essai, avec une consigne plus courte. / Chercheur : Le fournisseur demande d’attendre : trop de demandes en peu de temps. Sa partie est marquée « Non traité », et |

## salles : toutes les étapes passent

« Gérer les réservations de salles d’une association » · Modèle : un modèle local de 9B · le 25/12/2026 08:31:02

Application : complète, version 3.

| Étape | Résultat | Durée | Clics | Détail |
| --- | --- | --: | --: | --- |
| écrire le besoin : la bonne entrée est proposée | ok | 1 s | 0 |  |
| continuer : les questions du modèle | ok | 18 s | 1 | 3 questions pour bien faire Passer Comment l'association gère-t-elle actuellement les réservations ? Sur un cahier papier ou Excel. Par téléphone et e-mail. Aucune gestion formelle (oral uniquement). Déjà sur un logiciel externe. Autre Quelles sont les trois s |
| répondre à une question | ok | 1 s | 2 |  |
| voir qui fait le travail, puis fermer | ok | 2 s | 4 | Qui fait le travail Tout est déjà réglé. Chercheur Trouve les sources, les chiffres, les acteurs et les documents. Chercheur Automatique Rédacteur Écrit le rapport final, sourcé et lisible. Rédacteur Automatique Designer d’interface Parcours, écrans, lisibilit |
| lancer | ok | 5 s | 6 | 6 clics depuis l’accueil |
| la fiche à valider | ok | 197 s | 6 | Cas réels qui seront essayés Écrits d’après votre demande, sans voir les règles. S’il y a un écart, faites-le corriger, ou dites que c’est voulu. reservation : « Heure de fin » avant « Heure de début » : à refuser Écart : rien sur la fiche ne le refuse Corrige |
| un écart sur la fiche : « Corriger » | ok | 2 s | 7 | Ce qui change Ajouté : « La fin vient après le début » : « date de fin » et « heure de fin » doit être après « date de début » et « heure de début » ; égal, c’est refusé  |
| construire | ok | 71 s | 8 | complète : false ; cas réel « Salle en maintenance tentée pour une réservation » (à refuser) : rien sur la fiche ne le refuse |
| un écart après la construction : « Corriger » | ok | 50 s | 9 | Dernier changement fait, et tout a été réessayé. Ajouté : « Salle en maintenance » : refusé si « statut » de « salle » est « En maintenance » ; Ajouté : « Pas de chevauchement » : refusé si une autre ligne avec le même « salle » se croise, de « date de début » |
| ouvrir l’application, puis l’arrêter | ok | 3 s | 11 |  |
| demander un changement en une phrase | ok | 89 s | 13 | Ce qui change Ajouté : champ « Numéro de téléphone » (reservations) → version 3, nouvelle |
| le bilan d’une page et le coût | ok | 1 s | 14 | Bilan Enregistrer Ce qui est fait Application « Réservations de salles », version 3 10 cas réels sur 10 se passent comme prévu 24 tests automatiques réussis Ce qui manque Rien. Ce qui n’est pas prouvé Aucune vraie personne ne s’en est encore servie, à part vou |
| fermer OpenLab, le rouvrir, et retrouver le travail | ok | 4 s | 15 | L’Atelier Gérer les réservations de salles d’une association Chercheur, Rédacteur, Designer d’interface, Développeur 0,00 € · 6 min 40 s · 25 déc. 2026, 08:30 Terminée |

## sante : toutes les étapes passent

« Une appli pour suivre sa santé : étude, business plan, présentation, puis maquette » · Modèle : un modèle local de 9B · le 25/12/2026 03:54:17

| Étape | Résultat | Durée | Clics | Détail |
| --- | --- | --: | --: | --- |
| écrire le besoin : la bonne entrée est proposée | ok | 1 s | 0 |  |
| continuer : les questions du modèle | ok | 16 s | 1 | 3 questions pour bien faire Passer Qui va utiliser cette application ? Des personnes âgées Des sportifs de haut niveau Des enfants et adolescents Des personnes en recherche de prévention générale Autre Quel est le format de la présentation finale ? Un document |
| répondre à une question | ok | 1 s | 2 |  |
| voir qui fait le travail, puis fermer | ok | 2 s | 4 | Qui fait le travail Tout est déjà réglé. Chercheur Trouve les sources, les chiffres, les acteurs et les documents. Chercheur Automatique Rédacteur Écrit le rapport final, sourcé et lisible. Rédacteur Automatique Vérificateur Contrôle chaque affirmation importa |
| lancer | ok | 5 s | 6 | 6 clics depuis l’accueil |
| l’étude | ok | 67 s | 6 |  |
| Étape suivante : Business plan | ok | 36 s | 7 | Étude : done, Business plan : done, Présentation : waiting, Prototype d’application ou de site : waiting ;  |
| Étape suivante : Présentation | ok | 13 s | 8 | Étude : done, Business plan : done, Présentation : done, Prototype d’application ou de site : waiting ;  |
| Étape suivante : Prototype d’application ou de site | ok | 43 s | 10 | Étude : done, Business plan : done, Présentation : done, Prototype d’application ou de site : done ;  |
| corriger un chiffre : les étapes qui le disent sont signalées | ok | 1 s | 10 | 1 → Business plan, Présentation |
| le bilan d’une page et le coût | ok | 1 s | 11 | Bilan Enregistrer Ce qui est fait 4 sources lues Ce qui manque Rien. Ce qui n’est pas prouvé Supposé, faute de réponse : Quel est le format de la présentation finale ? Un document écrit détaillé (Word/PDF) Supposé, faute de réponse : Quel est le budget alloué  |
| fermer OpenLab, le rouvrir, et retrouver le travail | ok | 4 s | 12 | Le Projet Une appli pour suivre sa santé : étude, business plan, présentation, puis maquette Chercheur, Rédacteur À mettre à jour Une appli pour suivre sa santé : étude, business plan,… · 0,00 € · 1 min 06 s · 25 déc. 2026, 03:54 Terminée Deep Search Présentat |

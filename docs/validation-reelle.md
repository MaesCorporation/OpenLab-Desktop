# Agent proactif : validation réelle

Faite le 2026-12-16 sur Windows 11, avec l'application construite, un profil séparé et `qwen3.5:4b` par Ollama.

Légende : ✅ vérifié · 🟡 vérifié en partie · ⬜ à faire à la main.

## 1. Sécurité

- ✅ Recherche de secrets en clair dans les bases et les sauvegardes d'un poste : lecture seule, sans afficher de valeur. Une sauvegarde faite avant le chiffrement des clés peut contenir une **clé de fournisseur** en clair, pas seulement des secrets MCP.
- ⬜ Supprimer ces anciennes sauvegardes et remplacer les clés concernées.
- ✅ Anciennes autorisations « toujours » : listées dans Activité › Autorisations.
- 🟡 Téléphone relié : accepte une fois, refusé pour une autorisation durable. Tests automatiques, pas avec un vrai téléphone.
- 🟡 Pause : vérifiée par les paramètres. ⬜ Menu de la zone de notification.

## 2. Base locale

- ✅ La tâche utilise les documents du projet (12 fois sur 12) et sa consigne (10 sur 12, limite du petit modèle).
- ✅ La deuxième exécution tient compte de la première, et voit un document modifié (12 sur 12).
- ✅ Historique gardé après modification.
- ✅ Moteur tué juste après une action : reprise, aucun deuxième envoi.
- ✅ Accord donné après fermeture et réouverture : un seul envoi. Refus : aucun envoi.
- ✅ Mémoire proposée, acceptée, corrigée, supprimée. Objectif ajouté, corrigé, supprimé.

Deux défauts trouvés ainsi, corrigés et mesurés :

| Défaut | Avant | Après |
|---|---|---|
| Le modèle cherchait le document avec des outils inutiles au lieu de lire le texte fourni (bonne réponse directe) | 7 / 30 | 27 / 30 |
| Il recopiait l'ancien résultat au lieu de la donnée à jour | 8 / 12 | 12 / 12 |

## 3. Windows

- ✅ Fenêtre fermée : l'application continue, et Windows enregistre la notification.
- ⬜ Clic sur la notification.
- ⬜ Mise en veille réelle du PC. Le réveil est simulé dans les tests.
- ✅ Heures de silence : rien pendant, un seul résumé après.

## 4. Telegram

- ⬜ Tout est à faire avec un vrai bot. Couvert par des tests contre une fausse API : lien, accord, refus, bouton rejoué, autre compte, `/status`, `/pause`.

## 5. Surveillance

- ✅ Flux, page web, dossier : chaque nouveauté une seule fois.
- 🟡 Vrais sites : GitHub (`microsoft/vscode` : versions, issues, pull requests, vérifications), Hacker News, flux Atom. Lectures réussies, mais aucun nouvel élément n'est paru pendant l'essai.
- ✅ Source coupée : attente croissante, erreur visible, reprise.
- ✅ Consigne piégée dans un flux : le petit modèle l'a suivie et a demandé l'envoi. **L'action a été arrêtée par la demande d'accord.** C'est cette barrière qui protège, pas le modèle.

## 6. Coûts et vérification périodique

- 🟡 Coût estimé et réel enregistrés, plafond quotidien respecté : avec un fournisseur payant simulé. ⬜ Avec un vrai.
- ✅ Mode local uniquement : modèle en ligne et sources bloqués, aucune connexion extérieure du moteur.
- ✅ Vérification périodique, en observation avec un modèle local : silencieuse sans changement, pas d'interruption pour un changement faible.
- Elle est désactivée par défaut, car elle peut appeler un modèle payant.

## 7. Avant de publier

- ✅ Commits : aucun secret, base, sauvegarde ni donnée personnelle (recherche par motifs).
- ✅ Changelog, modèle de sécurité et suivi à jour.
- ✅ Petits modèles : `qwen3.5:4b` convient. `qwen2.5:3b` et `lfm2.5-thinking:1.2b` inventent souvent ce qu'ils envoient : à éviter pour une tâche qui agit.
- ⬜ macOS et Linux : **non validés à la main**.

# Le harness d’OpenLab

Le programme autour du modèle : boucle, contexte, outils, permissions, budget, trace, reprise. Un seul moteur, deux façons de travailler.

| Régime | Pour qui | Boucle |
| :-- | :-- | :-- |
| `strict` | 12B actifs ou moins, ou modèle inconnu | une commande par réponse (`server/harness/strict.mjs`) |
| `libre` | grand modèle | plusieurs outils, dans l’ordre qu’il veut (`server/ai/router.mjs`) |

Aucun fichier de `server/` n’importe Electron : la fenêtre, un terminal ou un serveur ACP parlent au même contrat HTTP + SSE/WS (`server/main.mjs`).

## Ce qui est repris, et d’où (vérifié le 30 décembre 2026)

| Source | Repris | Écarté |
| :-- | :-- | :-- |
| [Mini-SWE-Agent](https://github.com/SWE-agent/mini-swe-agent) (MIT) | un bloc = une commande, marqueur de fin, sortie 5 000 + 5 000, 3 réparations | son bash imposé : ici, le shell réellement présent |
| [Pi](https://mariozechner.at/posts/2025-11-30-pi-coding-agent) (MIT) | peu d’outils, instructions courtes, remplacement exact | pas de garde-fou |
| [OpenCode](https://opencode.ai/docs/permissions) (MIT) | même appel répété = arrêt, `.env` protégé | une question à l’utilisateur : ici, refus ou arrêt |
| [Aider](https://aider.chat/docs/more/edit-formats.html) (Apache-2.0) | l’idée d’un format par famille de modèles | l’analyse de texte pour les grands modèles |
| [Claude](https://platform.claude.com/docs/en/build-with-claude/prompt-caching), [OpenAI](https://developers.openai.com/api/docs/guides/prompt-caching), [DeepSeek](https://api-docs.deepseek.com/guides/kv_cache), [Venice](https://docs.venice.ai/guides/features/prompt-caching), [OpenRouter](https://openrouter.ai/docs/guides/best-practices/prompt-caching) | `cache_control`, `prompt_cache_key`, `session_id`, ordre outils → instructions → messages | |
| [Don’t Break the Cache](https://arxiv.org/abs/2601.06007) | le dynamique à la fin : −41 à −80 % de coût mesuré | |
| [Hidden Costs of Forgetting](https://arxiv.org/abs/2610.35496) | ne rien retirer : avec cache, 0 évaluation sur 42 moins chère | les petits nettoyages continus |

Aucun code n’est copié.

## Règles tenues par le code

- **Préfixe stable.** Outils triés, instructions fixes, conversation en ajout seul. Ce qui change (date, documents, souvenirs) est donné avec la question. Test : `tests/providers/prefix.test.mjs`, octet pour octet.
- **Rien deux fois.** Une action est écrite avant, puis close après. Après une coupure, une action en cours n’est jamais relancée : le modèle vérifie d’abord (`harness/turns.mjs`).
- **Compaction rare.** Quand la conversation dépasse la place, les étapes passées partent toutes à la fois, une seule fois.
- **Mémoire pleine.** Si le modèle refuse une conversation trop longue, les anciens résultats sont retirés d’un coup, sauf les cinq derniers, et le travail continue (`harness/room.mjs`). Sources : [SWE-agent](https://arxiv.org/html/2405.15793), [The Complexity Trap](https://arxiv.org/abs/2508.21433), [Context Has a Price](https://arxiv.org/abs/2611.22238).
- **Pas d’abandon.** Quand un petit modèle tourne en rond, il est ramené à sa tâche ; si cela ne suffit pas, il repart dans une conversation neuve, sur le même dossier, avec ce qui a été changé, lu et raté. Seules vos limites (étapes, coût, temps) et Stop arrêtent le travail. Source : [Fail-Fast, Restart-Smart](https://arxiv.org/abs/2608.03222) (+4 points avec Qwen 3.5 9B, +3 avec Gemma 4 31B).
- **Budgets avant l’appel.** Étapes, coût estimé, temps : un appel qui dépasserait n’est pas envoyé.
- **Arrêt.** Tout l’arbre de processus est arrêté (`harness/shell.mjs`).

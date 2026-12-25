# À essayer sur votre PC

Dans PowerShell, depuis ce dossier. La première ligne garde vos vraies données à l'écart (profil d'essai vide : ajoutez-y un modèle) :

```powershell
$env:OPENLAB_USER_DATA_DIR = "$HOME\OpenLab-essai"; npm start
```

Sans elle, vos données sont mises à jour (une copie est faite avant) et l'OpenLab installé ne pourra plus les ouvrir.

1. **Une recherche avec 3 agents.** Études › « Que dois-je respecter pour vendre un jouet en ligne ? » › Voir › « Choisir un autre agent », trois fois › Lancer.
   Vous devez voir : le plan du chef avant le départ, une note par agent dans le fil, puis un seul rapport, sans partie par agent.
2. **La même avec un seul.** La même question, sans rien ajouter.
   Vous devez voir : un rapport plus rapide. Comparez les deux.
3. **Une petite application.** Études › « Gérer les réservations de salles d'une association » › Lancer, puis validez la fiche.
   Vous devez voir : les essais réussis ou ratés, et « incomplète » s'il manque quelque chose.
4. **Un Projet jusqu'au business plan.** Études › Le Projet › votre idée › Lancer › « Business plan ».
   Vous devez voir : Word, PDF et Excel, avec les chiffres de l'étude.
5. **Mon agent complet dans Études.** Donnez à un de vos agents un skill et un sous-agent. Dans Voir, ligne Rédacteur, « Choisir un autre agent » › Depuis mes agents.
   Vous devez voir : son nom dans l'équipe, en orange ce qui lui manque, et les mêmes demandes d'accord que chez lui.

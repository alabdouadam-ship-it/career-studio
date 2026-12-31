# Troisième revue UX candidat — 14 octobre 2026

Revue ciblée du code après les six corrections précédentes. Aucun parcours connecté ni rendu mobile inspecté pendant cette revue : les constats portent sur la logique des interactions, pas sur une certification visuelle. Aucun code produit modifié dans ce tour.

## Conclusion

Quatre ajustements concrets subsistent. Priorité à la protection des saisies et à la fiabilité des retours utilisateur ; aucune nouvelle refonte graphique proposée.

## 1. La récupération vocale contourne encore la protection de sortie — haute

Source : `components/career-workspace.tsx`, `resumeVoice` (vers 920), `resumeRecovered`.

Le bouton de récupération est global, donc accessible depuis une vitrine modifiée. `resumeVoice` retire immédiatement la récupération de la liste visible, puis modifie le dossier et l’étape avant `setView("create")`. Si la sortie est refusée, ces changements ont déjà été demandés. Pour une expérience, la fenêtre vocale s’ouvre même après un refus de changement de vue. Le correctif précédent de `startOfferAnalysis` ne couvre pas ce chemin.

Correction proposée : préparer les données sans muter l’interface, puis appliquer récupération, changement de dossier et navigation dans la même opération acceptée. Ne retirer la récupération visible qu’une fois cette transition acceptée. Réexaminer également `openHistoryApplication`, qui conserve l’ordre mutation puis contrôle de navigation.

Vérification : modifier la vitrine, reprendre une dictée interrompue, refuser la sortie ; vitrine, dossier, étape et élément de récupération doivent rester identiques.

## 2. Retour navigateur : une sortie refusée peut déclencher une seconde confirmation — moyenne

Source : `hooks/use-workspace-navigation.ts`, gestionnaire `restore`.

Après refus du signal `workspace-before-navigate`, le code appelle `history.go` pour revenir à l’URL acceptée. Ce déplacement produit un nouveau `popstate`, traité par le même gestionnaire sans indicateur de compensation. La protection de sortie est donc sollicitée une seconde fois alors qu’il s’agit simplement de restaurer la page que l’utilisateur a choisi de conserver.

Le message `navigationBlocked` de `career-workspace.tsx` demande aussi de fermer une fenêtre même lorsque le refus vient de la préparation de vitrine, sans fenêtre ouverte.

Correction proposée : reconnaître le retour compensatoire, ne pas redemander de confirmation et afficher une raison adaptée (modifications conservées ou fenêtre à fermer).

Vérification : sur une vitrine modifiée, Retour puis refus ; une seule confirmation, URL initiale rétablie et aucune consigne de fermer une fenêtre inexistante. Vérifier aussi Retour/Avance rapide et fenêtre ouverte.

## 3. Renommage : formulaire fermé même si l’enregistrement échoue — moyenne

Sources : `components/career-workspace.tsx`, `renameFromHistory` (vers 1305) ; `components/document-library.tsx`, soumission de `library-rename`.

En cas de résultat serveur négatif, `renameFromHistory` affiche une note globale puis retourne normalement. Le composant appelant exécute ensuite `setEditing(null)` sans connaître le résultat : le champ et le nouveau nom saisi disparaissent. Le texte global « Votre travail est conservé » devient trompeur pour cette saisie.

Correction proposée : retourner explicitement un résultat de succès/échec ; garder le champ ouvert avec sa valeur et afficher l’erreur à proximité. Fermer uniquement après succès. Capturer aussi les exceptions réseau. Pendant un enregistrement, empêcher un second renommage concurrent.

Vérification : simuler un échec serveur sur un dossier autre que le dossier courant ; conserver le nom saisi, montrer l’erreur dans la ligne et permettre Réessayer sans ressaisie.

## 4. Messages non lus : liste et compteur ne suivent pas complètement la lecture — moyenne

Source : `components/profile-messages-inbox.tsx`, `act("seen", id)`.

L’ouverture d’un message met à jour son `read_at` et le compteur global `unread`, mais ni les éléments de la liste filtrée ni son `total`. Avec « Non lus uniquement », le message devenu lu reste listé et le nombre de résultats reste inchangé. La pagination peut donc devenir incohérente jusqu’à l’actualisation.

Correction proposée : laisser le message ouvert le temps de le lire, puis resynchroniser la liste à sa fermeture ; maintenir le compteur de résultats et ramener la pagination à une page valide si nécessaire. Ne pas faire disparaître le texte pendant sa lecture.

Vérification : ouvrir le dernier message non lu de la dernière page, le fermer ; liste et compteurs cohérents, sans page vide artificielle ni disparition brusque pendant la lecture.

## Suite recommandée

Traiter les points 1 et 2 ensemble (navigation), puis le renommage et les messages. Les améliorations graphiques ne doivent pas être multipliées sans observation des écrans réels. La validation des fenêtres longues à 200 % et sur mobile reste à réaliser, comme signalé dans la revue précédente.


## Corrections appliquées — 14 octobre 2026

- [x] Récupération vocale : lecture préalable puis transition acceptée avant changement du dossier, de l’étape ou de la liste de récupération. Même protection pour l’ouverture des dossiers depuis les listes.
- [x] Retour navigateur : événement de compensation reconnu sans nouvelle confirmation ; raison distincte pour une fenêtre ouverte et pour une sortie refusée afin de conserver les modifications.
- [x] Renommage : résultat explicite, saisie conservée après erreur serveur ou réseau, message dans le formulaire, commandes de renommage désactivées pendant la sauvegarde. Corrigé dans Mes documents et Candidatures.
- [x] Messages : compteur ajusté après lecture, message ouvert conservé lors d’une actualisation, resynchronisation à la fermeture avec retour sur une page valide.

Validation automatisée : 21 tests ciblés réussis, dont 5 cas ajoutés pour le refus/acceptation de récupération, le renommage en échec, le Retour compensatoire et les messages non lus. Tests ajoutés à la commande de test du projet. Validation visuelle en session connectée non réalisée ; aucun déploiement ni migration.

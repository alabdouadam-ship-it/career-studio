# Interactions candidat / recruteur

## Parcours et suivi
- [x] Postuler depuis une offre publiée, avec aperçu du CV choisi et lettre facultative.
- [x] Inviter depuis un CV partagé ; acceptation/refus par le candidat.
- [x] Statuts explicitement partagés, séparés des décisions et notes privées.
- [x] Demandes de précisions et réponses liées au dossier.
- [x] Invitation calendrier depuis le dossier ; réservation automatiquement associée.
- [x] Proposer une nouvelle version du CV ; import explicite par le recruteur, ancienne version conservée.
- [x] Blocage/retrait, contrôle des droits, exports et suppression.
- [x] Tests métier, SQL, build ; documentation migration.

## Choix de cette livraison
- Pas de messagerie libre ni d’envoi d’e-mail : les échanges sont consultés dans le site.
- Documents issus de liens Career Studio actifs, aperçu puis consentement avant envoi ; aucun appel IA automatique.
- Une candidature par personne et offre ; invitations répétées sur le même dossier interdites.
- Entretiens : invitation privée personnelle, réglages initiaux 1 réservation et préavis 4 heures, modifiables dans le calendrier.
- Les copies transmises restent indépendantes des liens publiés. Aucun score ou note privée exposé au candidat.


## Livraison et limites
- Migration : `20261028090000_recruitment_interactions.sql` à appliquer avec `npm run db:push`.
- Entrées : « Postuler » sur une offre publique, « Inviter à postuler » sur un CV public, « Mes échanges » dans les deux espaces et raccourci depuis un dossier recruteur.
- Le candidat sélectionne un CV déjà publié ; pour joindre une lettre, sélectionner une publication CV + lettre puis cocher l’envoi de la lettre. Aucun fichier supplémentaire demandé par défaut.
- La réservation créée via l’invitation de l’échange est automatiquement associée au dossier existant. La personne peut annuler/déplacer dans les limites de l’invitation.
- Un blocage ou retrait ferme les nouvelles réservations, sans annuler automatiquement les rendez-vous déjà confirmés. Le retrait reste autorisé même après blocage par l’autre partie.
- Effacement de l’espace candidat : échanges supprimés et invitations liées désactivées ; les copies déjà transmises au recruteur restent dans ses dossiers, comme annoncé avant envoi. Suppression du compte : cascades sur les échanges et désactivation des invitations associées.
- Réponses/étapes consultables dans « Mes échanges » ; actualisation manuelle, pas de notification e-mail ni push.
- Pas de liaison automatique aux anciennes candidatures importées manuellement ; le raccourci l’explique.
- Si non connecté, se connecter puis revenir sur le lien partagé. Pas de changement de type de compte.
- Vérifications : parcours complet SQL transactionnel avec comptes fictifs, 27 tests unitaires ciblés, six suites SQL, lint ciblé et build. Aucun message envoyé à des utilisateurs réels et aucune opération IA payante.
- Validation visuelle avec deux sessions réelles et activation Supabase restent à effectuer après migration.

### Intégration à la navigation
Mes échanges est une rubrique des espaces candidat et recruteur, avec leur menu latéral et leur barre supérieure. Les anciens liens /exchanges redirigent vers le bon espace en conservant la candidature, le CV ou l’offre visée. Une saisie non envoyée demande confirmation avant de quitter la rubrique.

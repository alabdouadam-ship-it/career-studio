# Suivi des compléments candidat–recruteur

- [x] Notifications internes et lecture des nouveautés.
- [x] Recherche et filtres globaux dans les échanges.
- [x] Archivage personnel et clôture explicitement partagée.
- [x] Préférences professionnelles partageables volontairement.
- [x] Critères indispensables / souhaités des offres.
- [x] Compte rendu privé : texte, micro ou import audio, rédaction et régénération IA avec prix annoncé, révision et partage volontaire.
- [x] Fermeture publique des candidatures sans interrompre les échanges.
- [x] Signalement vers l’assistance, distinct du blocage.

Aucun envoi automatique d’e-mail. Les comptes rendus ne constituent pas une décision automatisée. Pas d’enregistrement silencieux d’entretien : audio fourni volontairement par l’utilisateur pour décrire ses propres notes.

## Fonctionnement livré

- Le compteur supérieur indique les échanges actifs non lus. Actualisation toutes les 60 secondes et au retour sur la fenêtre ; aucun e-mail automatique.
- Recherche globale par poste, entreprise ou candidat, filtres par statut, non-lus et archives personnelles. Archiver ne change pas la liste de l’autre personne.
- Compte rendu accessible dans le détail d’un échange, pour les deux rôles. Notes sources saisies au clavier, dictées ou issues d’un fichier audio ; texte final modifiable et téléchargeable. Enregistrement privé explicite et protection contre les modifications concurrentes.
- Rédaction et régénération IA : 5 points par opération par défaut, configurable dans les tarifs. La transcription conserve son tarif propre, affiché séparément et confirmé par le mécanisme de points existant. Les sauvegardes et corrections manuelles sont gratuites.
- Le partage du compte rendu ou des préférences transmet une copie seulement après accord explicite. Les notes sources ne sont jamais transmises à l’interlocuteur. Elles sont envoyées au fournisseur IA uniquement lors d’une rédaction demandée.
- Les préférences sont enregistrées par échange. Les critères indispensables/souhaités complètent le texte de l’offre sans rejet automatique des candidats.
- Une offre fermée reste consultable mais ne propose plus de candidature. Les échanges existants restent accessibles.
- Le signalement ouvre un formulaire d’assistance prérempli avec la référence de l’échange ; l’utilisateur doit l’envoyer.

## Mise en service

Appliquer `npm run db:push`, notamment la migration `20261031090000_exchange_followup.sql`, puis reconstruire et redémarrer le site. Vérifier le routage IA si sa configuration limite explicitement les tâches autorisées : la nouvelle tâche est `interview_report`.

Les enregistrements audio du compte rendu ne sont pas sauvegardés en base. Le téléchargement de l’audio et du texte reste disponible ; conserver ces fichiers avant de quitter si nécessaire.

## Vérifications

41 tests unitaires ciblés réussis. Les scénarios SQL d’interaction et de suivi ont été exécutés sur PostgreSQL local avec des données de test annulées après exécution : droits, notes privées, révisions concurrentes, partage volontaire, export personnel, non-lus, archivage et offre fermée.

Pas d’appel facturé à un fournisseur IA et pas de validation visuelle avec des comptes connectés dans cette passe.

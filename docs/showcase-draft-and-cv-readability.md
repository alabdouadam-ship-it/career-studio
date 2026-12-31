# Vitrine : sauvegarde privée et lisibilité du CV

- Bouton Enregistrer ma préparation en haut et en bas de la vitrine.
- Sauvegarde dans le compte, séparée du lien public : corps du profil, ordre et visibilité des sections et éléments.
- Au retour, restauration de la préparation privée ; les visiteurs continuent à voir la version partagée jusqu’à une mise à jour explicite.
- Contrôle de révision : un autre onglet ne peut pas écraser silencieusement un brouillon plus récent. En cas d’erreur, la saisie reste affichée.
- Les données privées sont incluses dans l’export personnel et dans la suppression de l’espace, et supprimées avec le compte.
- CV standard : titres de poste et diplômes en H3, entreprise/institution en gras, lieu distinct, dates accentuées, bandeau discret par expérience. Les H2 restent les rubriques et H1 le nom. Le modèle ATS reste monochrome et sans bandeau.
- Word : H3 exportés au niveau de sous-titre, séparément des rubriques H2.

À appliquer : supabase/migrations/20261115110000_showcase_drafts.sql, puis redéployer. La migration n’a pas été appliquée à distance par cette intervention.
Validation : 9 tests ciblés réussis (brouillons, projection des informations visibles, ATS et export Word). Validation visuelle connectée et impression PDF restent à effectuer.


## Expériences de la vitrine
- La préparation utilise toutes les expériences du profil actuel ; celles exclues du CV restent disponibles dans le brouillon, décochées par défaut.
- Le bouton « Ajouter une expérience à ma vitrine » crée une fiche indépendante (poste, entreprise, lieu, dates, description, compétences).
- Enregistrer la préparation conserve ces fiches privées. Mettre à jour le partage rend visibles seulement les éléments cochés.
- Repréparer reste une reconstruction complète, annoncée par confirmation : les ajouts propres à la vitrine sont remplacés par le profil source.
- Tests : préparation après ajout au profil, visibilité privée, ajout indépendant et aller-retour du schéma de sauvegarde.


## Synchronisation du lien actif
Le bouton « Enregistrer et mettre à jour le lien » sauvegarde d’abord le brouillon complet, puis actualise la publication active avec les seuls éléments visibles dans leur ordre courant. Le jeton du lien reste identique. Un lien désactivé n’est pas réactivé. En cas d’échec de publication, un message distingue le brouillon sauvegardé du lien non confirmé ; le contrôle de révision empêche d’écraser une modification concurrente. Le profil source reste indépendant de la préparation.

# Fermeture de compte et purge — phase simulation

## Décisions de l’éditeur (3 octobre 2026)

- Demande volontaire : délai minimal de 7 jours, annulable jusqu’à exécution.
- Fermeture : profil, imports, documents, versions, candidatures, calendrier, invitations, liens et identité de connexion à effacer ; points restants perdus.
- Historique minimal après fermeture : cible de 3 mois, sans CV/audio ni contenu d’assistance. Ce n’est pas une durée légale universelle ; les éventuelles factures et litiges nécessitent un traitement distinct.
- Inactivité : 12 mois et préavis de 30 jours. Sans e-mail opérationnel, aucune purge pour inactivité.
- Données des comptes actifs conservées jusqu’à suppression par leur propriétaire.
- Supabase gratuit actuellement ; sauvegardes prévues au lancement, politique effective non définie.

## Implémenté

Migration `20261019090000_deletion_simulation.sql` puis `npm run db:push`.

`/privacy/rights` permet de demander/annuler la fermeture, et d’exporter les données. Un contrôle de révision protège les onglets concurrents ; une répétition de demande ne repousse pas les sept jours. Les administrateurs sont protégés contre la fermeture en libre-service : transfert du rôle nécessaire avant traitement séparé.

Pendant la demande : blocage applicatif, RLS, contrôle Data API même pour une session existante, liens CV et invitations bloqués. Les exports, demandes RGPD, assistance et annulation restent accessibles. Les suspensions administratives restent indépendantes. Les appels IA déjà envoyés et copies déjà téléchargées ne peuvent pas être rappelés.

`/admin/purge` : aperçu paginé, réservé aux administrateurs, aucune suppression. Affiche les demandes en délai ou éligibles et les comptes inactifs bloqués faute de préavis. Le suivi d’activité tient compte des appels authentifiés avec sessions renouvelées, à la journée, et du dernier login ; il ne dépend pas du seul dernier login initial. Les lectures de liens publics anonymes ne maintiennent pas un compte actif.

## Moteur développé, non activé

Migration `20261020090000_deletion_engine.sql`. Deux verrous : `ACCOUNT_PURGE_ENABLED=false` par défaut et `purge_policy.enabled=false` en base. Appliquer la migration ne les active pas. Ne les activer qu’après accord explicite, validation de la politique de sauvegarde et essai Auth sur un projet de préproduction.

- Exécution manuelle ciblée dans `/admin/purge`, réservée à l’administrateur, avec confirmation finale. Aucun balayage destructif automatique des comptes inactifs.
- Le serveur recontrôle autorisation et origine. La base recontrôle demande non annulée, délai, absence de rôle admin. Prise en charge atomique avec bail de 10 minutes ; les tâches interrompues sont reprises après expiration. L’annulation est verrouillée dès cette prise en charge, même après une erreur, pour empêcher un appel Auth retardé de supprimer un compte réactivé.
- Suppression via `auth.admin.deleteUser(id, false)`. Un trigger sur Auth revalide l’éligibilité et archive la trace minimale dans la même transaction que les cascades d’effacement. En cas de rollback, archive et statut terminé sont annulés aussi. Une réponse Auth perdue est rapprochée du statut enregistré.
- Trace conservée : UUID du compte, dates, statut, nombre de tentatives, code d’erreur contrôlé et mouvements de points (type contrôlé, montant, date). Ni nom, e-mail, description libre, résultat IA, audio, notes ou contenu d’assistance. L’UUID reste une donnée pseudonymisée ; la trace entière expire 3 mois calendaires après suppression effective.
- Un JWT non expiré d’un compte supprimé est rejeté par le contrôle Data API ; les RLS vérifient également l’existence du compte.
- Erreurs et états visibles dans l’administration (50 derniers traitements). Une erreur ne débloque pas le compte ; l’administrateur peut relancer la demande éligible.

## Expiration et exploitation à configurer avant activation

Planifier chaque jour un POST vers `/api/internal/purge-archives`, avec `Authorization: Bearer <PURGE_SCHEDULER_SECRET>` (secret aléatoire d’au moins 32 caractères). Cette route efface seulement les traces terminées dont les 3 mois sont écoulés. Elle respecte les deux verrous. Les exécutions manuelles du moteur effectuent aussi ce nettoyage. Sans ordonnanceur, l’expiration est définie mais son exécution quotidienne n’est pas garantie ; aucun ordonnanceur externe n’a été configuré.

1. Valider l’appel Auth réel sur un projet de préproduction. Tests locaux : SQL et cascades testés dans une transaction annulée ; Auth distant jamais appelé. En cas de futurs objets Supabase Storage, Auth peut refuser la suppression : ajouter un traitement Storage avec l’API prévue avant d’activer ces uploads ; ne pas supprimer les métadonnées Storage en SQL.
2. Vérifier sauvegardes, rétention et restauration : ne jamais restaurer en production sans réappliquer les suppressions postérieures à la sauvegarde. Les traces de purge ne remplacent pas un plan de reprise externe. Une sauvegarde ancienne peut contenir les données effacées ; leur durée effective doit être précisée.
3. Configurer les préavis d’inactivité et leur preuve avant de rendre ces comptes éligibles. Le moteur actuel accepte uniquement les demandes volontaires après 7 jours.
4. Examiner l’aperçu puis obtenir l’accord d’activation. Les sessions locales, fichiers téléchargés, copies des destinataires et rétention des fournisseurs externes ne sont pas effacés par l’API Auth.

Références : [API Supabase de suppression](https://supabase.com/docs/reference/javascript/auth-admin-deleteuser), [CNIL — durées de conservation](https://www.cnil.fr/fr/passer-laction/les-durees-de-conservation-des-donnees).

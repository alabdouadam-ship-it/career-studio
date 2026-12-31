# Administration — plan de suivi

Même site, espace `/admin`, rôle `app_metadata.role = admin` attribué uniquement par un opérateur de confiance. Contrôle serveur sur chaque requête. Aucune lecture des CV ou audios pour le support courant.

1. **Annuaire et fiche utilisateur** — premier lot : recherche nom/e-mail/identifiant, pagination, date d'inscription, dernière connexion (pas présence en ligne), suspension Auth, rôle, portefeuille et dernières opérations. Lecture seule, sans créer de portefeuille ni créditer de points par la consultation.
2. **Actions sur les points** — réunir l'attribution existante, expiration configurable, motif obligatoire, confirmation et historique de l'administrateur. Remboursement d'une opération idempotent ; ne pas modifier directement son ancien débit.
3. **Suspension et réactivation** — séparer blocage IA et compte ; contrôle des sessions déjà ouvertes ; décider explicitement du maintien des liens et réservations ; empêcher les blocages administrateurs accidentels.
4. **Assistance et droits RGPD** — file de demandes, échéances, attribution et réponse, statut motivé. Effacement via procédure vérifiée, distinct d'une suspension.
5. **Pilotage courant** — regrouper les tarifs et le routage existants, erreurs sans contenus personnels, alertes de capacité et dépenses. Historique des actions sensibles.

Hors interface : attribution du rôle administrateur, migrations et réparations exceptionnelles de données. Pas de second site ni de rôle modifiable par l'utilisateur.

## Suivi du premier lot
- Développé : `/admin`, API réservée aux administrateurs et RPC exclusivement service_role.
- Migration : `20261014090000_admin_directory.sql` à appliquer avec `npm run db:push`.
- Dépendance : `SUPABASE_SERVICE_ROLE_KEY` côté serveur. L'annuaire ne dépend pas de l'activation des points et inclut les comptes sans portefeuille.
- L'annuaire distingue désormais suspension Auth, suspension d'accès à l'application et suspension IA (lot 3).
- Les actions de points sont développées au lot 2 ci-dessous. La suspension reste prévue au lot 3.
- Vérifié : TypeScript, lint ciblé, tests PostgreSQL sur base locale isolée (recherche, pagination, refus anon/authenticated, données minimales, consultation sans attribution). Contrôle visuel avec un compte administrateur réel et migration distante restent à effectuer.

## Lot 2 — développé
- Attribution depuis la fiche : montant entier, motif obligatoire visible par l'utilisateur, validité de 1 à 3650 jours (politique actuelle préremplie), confirmation du destinataire.
- Remboursement intégral en points des opérations réussies et payantes parmi les 25 dernières affichées. Nouveau lot avec sa propre expiration ; débit original et résultat conservés. Aucun remboursement monétaire.
- Une seule compensation par opération, verrouillage transactionnel avec les opérations du portefeuille, référence persistée en session navigateur en cas de réponse incertaine. Réessayer avec les mêmes valeurs ; changer la demande constitue une nouvelle action.
- Audit des 50 dernières actions avec administrateur, date, montant, validité et motif. Les nouvelles attributions de l'ancien outil passent aussi par ce journal ; pas de reconstruction rétroactive.
- Un premier crédit initialise le portefeuille et attribue le cadeau de bienvenue prévu par la politique ; l'écran l'indique.
- Migration `20261015090000_admin_points.sql` à appliquer. Tests PostgreSQL `tests/admin-points.integration.sql` : répétition idempotente, changement de paramètres refusé, remboursement unique, propriétaire correct, réservation non remboursable et contrôle d'accès. TypeScript, lint ciblé et 202 tests unitaires réussis. Contrôle visuel réel restant.

## Lot 3 — développé
- Fiche utilisateur : accès actif, IA seule suspendue, accès au compte suspendu. Motif obligatoire, confirmation, historique des 25 changements, réessais idempotents et conflit de révision détecté. Comptes administrateurs protégés.
- Suspension d'application enregistrée en base, distincte d'un bannissement Supabase Auth : se connecter reste possible pour afficher l'avis et exercer ses droits. Les JWT existants ne permettent plus de lire/écrire les données de l'espace après suspension.
- Contrôle PostgREST avant chaque requête, y compris RPC security definer, plus politiques RLS restrictives sur les tables utilisateur existantes. Les nouvelles tables devront ajouter la même politique. Le hook n'est pas un contrôle Storage/Realtime ; l'application ne les utilise pas pour ces données et leur activation future nécessitera une revue.
- Exceptions limitées pour lire son état, exporter ses données et déposer/consulter ses demandes RGPD. Export et droits restent accessibles sur `/privacy/rights`.
- Blocage optionnel et temporaire des documents partagés et invitations, y compris consultation et annulation. Les réservations et les paramètres initiaux des liens restent conservés. Lever ce blocage rétablit les liens selon leurs paramètres habituels ; aucune notification externe n'est envoyée.
- Une requête déjà envoyée à un fournisseur peut se terminer. Les nouvelles opérations IA sont contrôlées avant facturation et avant les tentatives texte.
- Migration `20261016090000_account_access.sql` à appliquer **avant le déploiement du code**. Elle configure `authenticator.pgrst.db_pre_request` et demande le rechargement PostgREST. Elle refuse d'écraser un hook différent existant : l'intégrer manuellement dans ce cas. Vérifier sur Supabase que le hook s'exécute réellement avec une ancienne session de test.
- Tests PostgreSQL `tests/account-access.integration.sql` réussis : refus IA, RLS, garde RPC avec identité de session existante, droits RGPD, anciennes fonctions non accessibles, liens rétablis, anti-auto-suspension, concurrence par révision. Ces tests invoquent le hook directement ; validation HTTP sur Supabase et contrôle visuel restent à faire.
- Référence du mécanisme : https://supabase.com/docs/guides/api/securing-your-api

## Lot 4 — développé : assistance et RGPD
- `/admin/requests` : file paginée de 25 demandes, recherche e-mail/sujet/référence, filtres type et statut, ordre d'échéance, attribution à soi/libération/conservation du responsable, réponses publiques et journal administratif (50 dernières actions).
- `/support` : création d'une demande d'aide, suivi des 100 dernières demandes, conversation (1 000 derniers messages), lien depuis les demandes RGPD et le pied de page. Aucun CV, audio, mot de passe ou clé joint automatiquement. Comptes suspendus autorisés à demander de l'aide.
- Cinq demandes d'assistance ouvertes maximum ; 20 réponses utilisateur par heure. Une demande traitée est fermée : l'utilisateur peut en créer une nouvelle. Ces limites ne plafonnent pas les catégories de droits RGPD.
- Références de création et réponse utilisateur conservées en session pour les réessais. Mise à jour administrative protégée par révision : après une réponse réseau incertaine, actualiser avant de renvoyer, le même état périmé ne peut pas publier deux fois.
- Une réponse visible est obligatoire pour clôturer. La clôture ne déclenche ni effacement, ni remboursement, ni message externe. L'opérateur doit effectuer et vérifier les actions requises avant de clôturer. L'effacement réel du compte supprime aussi les tickets liés : envoyer au préalable la confirmation par le canal convenu si nécessaire.
- Échéance RGPD indicative : un mois calendaire depuis la réception, sans reporter automatiquement le délai lors des échanges. Les règles de jours non ouvrables et prolongations restent à apprécier par l'opérateur. Une prolongation motivée doit être communiquée dans le premier mois ; l'alerte initiale n'est pas masquée. Assistance : objectif interne de sept jours, sans engagement contractuel affiché.
- Les réponses sont disponibles dans le site ; **aucun e-mail ni notification externe n'est envoyé**. Consulter la file régulièrement. Les personnes sans compte utilisent le contact de confidentialité configuré.
- Migration `20261017090000_support_requests.sql` à appliquer. Les messages utilisateur sont inclus dans l'export personnel. Les notes du journal administratif ne sont pas exposées par l'API utilisateur.
- Tests locaux : PostgreSQL (isolation, double envoi, clôture sans réponse refusée, conflit de révision, compte suspendu, quotas) et tests de calcul des fins de mois, TypeScript et lint ciblé. Contrôle visuel avec comptes réels restant.
- Source : https://www.cnil.fr/fr/repondre-une-demande-de-droit-dacces

## Lot 5 — développé : pilotage courant
- `/admin/operations` regroupe l'accès aux tarifs/packs et aux fournisseurs/clés/modèles existants. Les secrets restent côté serveur ; seule leur présence est exposée.
- Mesures agrégées en base sans limite de 200 lignes : tentatives du routage sur 15 minutes (réussies, échouées, annulées, en cours, interrompues), capacité par groupe (RPM/TPM sur une minute, RPD sur 24 heures glissantes, simultanéité), pauses de clés/fournisseurs et 50 dernières erreurs sur 24 h. Aucun CV ni audio dans les traces.
- Alertes : taux d'échec (20 % par défaut, minimum cinq tentatives terminées hors annulations), capacité (80 % par défaut), clés absentes, absence de modèle utilisable, droits RGPD et assistance en retard, réservations de points expirées à régulariser. Seuils configurables et horodatage du relevé. Pas de notification externe ni de surveillance en arrière-plan : actualiser ou rouvrir le tableau.
- Les appels historiques à clé unique ne sont pas couverts par la télémétrie du routage : une mention l'indique explicitement. Les compteurs techniques ne sont pas des utilisateurs uniques ni des factures. Coûts USD réels et plafonds financiers automatiques restent indisponibles ; consulter les fournisseurs.
- Pause générale manuelle de toutes les nouvelles opérations IA, y compris en mode clé unique. Vérification avant facturation des nouvelles demandes et avant les tentatives texte ; les requêtes déjà transmises peuvent terminer. Fonctions manuelles, documents, partage et export restent disponibles. Réactivation explicite dans le même écran.
- Journal des 50 derniers changements : administrateur, date, anciens/nouveaux tarifs/packs/politique, résumé des modifications de routage et réinitialisation des pauses. Écriture atomique avec le changement. Pas de rétroactivité pour les réglages antérieurs. Les réglages opérationnels et le routage sont protégés contre une modification concurrente.
- Migration `20261018090000_admin_operations.sql` à appliquer avant ce code (la vérification de pause échoue fermée si la migration manque). Tests PostgreSQL `tests/admin-operations.integration.sql` et tests unitaires des alertes. Contrôle visuel et test HTTP avec un vrai compte admin restent à effectuer.

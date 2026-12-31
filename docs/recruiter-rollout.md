# Suivi de l’espace recruteur

Demande : adapter les fonctions utiles de l’espace chercheur d’emploi, avec la même présentation et des comptes strictement séparés.

Statuts : à faire / en cours / implémenté / vérifié. Une case cochée signifie implémenté ; la validation est indiquée séparément. Aucun statut ne signifie une validation juridique.

## 1. Navigation et identité — implémenté
- [x] Menu latéral, navigation mobile, vue d’ensemble.
- [x] Langue, thèmes, points, assistance et confidentialité aux emplacements cohérents.
- [x] Identité personnelle du recruteur et identité entreprise persistées.
- [x] Réutilisation de l’entreprise lors de la création d’offre.

## 2. Calendrier et invitations — implémenté
- [x] Disponibilités, catégories, vues liste/semaine/mois et filtres.
- [x] Invitations aux candidats : expiration, quotas, validation facultative, annulation/déplacement, même lien réactivable.
- [x] Coordonnées adaptées : entreprise organisatrice, pas d’entreprise obligatoire pour le candidat.
- [x] Liaison offre/dossier, export ICS, protection contre conflits et accès croisés.

## 3. Offres et publication — implémenté
- [x] Aperçu d’offre, contrôle avant publication, impression/PDF.
- [x] Version publiée indépendante du brouillon, partage par lien.
- [x] Liste des liens, copie confirmée, expiration, désactivation/réactivation et mise à jour explicite.
- [x] Historique de versions et restauration.

## 4. Suivi des candidats — implémenté
- [x] Vue globale, recherche et filtres par offre/statut.
- [x] Prochaines actions et rappels.
- [x] Préparation d’entretien à partir de l’offre et du CV, sans décision automatique.
- [x] Revue des informations importées et doublons avant modification.

## 5. Assistance à la rédaction et fiabilité — implémenté
- [x] Dictée/import audio du besoin, transcription, contextualisation et récupération.
- [x] Suggestions de compétences/critères et revue de l’offre.
- [x] Récupération des brouillons sans mélange entre comptes.
- [x] Tarifs visibles pour chaque nouvelle action IA et réutilisation des garde-fous existants.

## Validation
- [x] TypeScript, lint et compilation.
- [x] Tests des permissions, versions, publication et calendrier.
- [ ] Vérification visuelle desktop/mobile, français/anglais avec une session recruteur après migration.
- [ ] Migrations distantes 20261026090000 et 20261027090000 appliquées ; parcours complet à vérifier ensuite.

## Existant conservé
Offres et dossiers privés, rédaction IA et comparaison CV/offre (10 points par défaut), notes, statuts et historique, entretiens manuels par offre, export ICS, import PDF/DOCX local, alertes d’analyse obsolète, protection contre sauvegardes concurrentes. Aucun accès automatique aux profils privés des chercheurs d’emploi ; aucun classement ou rejet automatique.

## État au 3 octobre 2026
- Compilation de production réussie ; lint ciblé sans erreur ; 31 tests ciblés réussis.
- Migrations 26 et 27 appliquées sur PostgreSQL local. Tests SQL transactionnels réussis : isolation de profils, accès calendrier, réservation par un candidat, entreprise imposée côté serveur, quota existant, liens privés offre/dossier, conflits de révision, publication désactivée/expirée/bloquée, export personnel.
- La tentative `npm run db:push:dry` distante échoue avec Supabase 403 (droits du compte CLI). Aucune migration distante nouvelle n’a donc été appliquée pendant cette reprise. À exécuter avec le compte autorisé : `npm run db:push:dry`, puis `npm run db:push`.
- Aucun appel IA payant ni e-mail envoyé pour ces vérifications.

## Périmètre précis et limites à connaître
- La page Candidats recherche et filtre désormais tous les dossiers côté serveur, par pages de 50. Les rappels de la vue d’ensemble et les alertes de doublons dans un dossier restent limités aux dossiers chargés. Aucun classement automatique ni fusion silencieuse.
- La préparation d’entretien reprend les questions de la comparaison CV/offre déjà facturée ; elle ne déclenche pas une seconde analyse payante.
- La revue d’offre réutilise « Rédiger ou revoir avec l’IA » et ses informations à confirmer. Ce n’est pas une nouvelle note de qualité.
- Le PDF utilise la fenêtre d’impression du navigateur. Le rendu multipage reste à contrôler visuellement.
- La liaison calendrier/offre/dossier est volontaire et privée, dans le détail du rendez-vous. Les anciens horaires saisis directement dans un dossier restent indépendants : ils ne créent pas automatiquement une disponibilité ou une réservation.
- Les brouillons d’offre/dossier sont récupérables dans le même navigateur ; les enregistrements utilisent la récupération audio existante. Les modifications du profil entreprise ont une alerte avant fermeture, sans sauvegarde locale automatique.
- Les liens publics ne contiennent ni CV ni notes internes. L’identité de l’entreprise préremplit les nouvelles offres et invitations.

## Reprise UX, page par page — 4 octobre 2026
- [x] Candidats : action principale « Ajouter un candidat », choix d’une offre avec recherche/pagination, accès à la création d’offre si nécessaire, ouverture directe de l’import/analyse dans un dossier centré sur le candidat, messages près de l’analyse, lien vers la liste. Aucun changement de base nécessaire.
- [x] Offres : audit du code et corrections des préconditions IA, messages, progression, emplacement vocal, états de sauvegarde et publication. Validation de l’appel réel avec session utilisateur encore à faire.
- [x] Liens partagés : création depuis la page, choix/aperçu avant publication, état vide, cartes et gestion des liens.
- [x] Paramètres et aide : cartes de préférences, identité, points, assistance, export, droits, informations légales et fermeture de compte ; raccourcis administrateur conditionnels.
- [ ] Validation visuelle avec session recruteur connectée.

## Audit de la page Offres — 4 octobre 2026
Corrections :
- L’IA accepte un poste + des critères même sans description ; seules les informations utiles de l’offre sont envoyées (pas son identifiant/révision/statut).
- Progression, validation et erreurs près du bouton ; retour automatique vers le message après l’opération ; délai client de trois minutes avec instruction de récupération par la même demande.
- Saisie vocale en début de carte, disponibilité expliquée, tarif visible, texte existant conservé.
- État non enregistré, actions de sauvegarde accessibles, filtres de statut, compte réel des offres chargées et état vide.
- Proposition séparée en description/critères/confirmations ; contrôle avant remplacement si le texte a changé ; avertissement avant de quitter avec une proposition non appliquée.
- URL mise à jour après sauvegarde pour éviter de rouvrir un nouveau brouillon au rechargement.
- Publication : description ET critères exigés aussi côté serveur ; taille du corps limitée ; erreurs JSON invalides traitées.
Validation : lint ciblé sans erreur, 7 tests recruteur réussis (réponses fournisseur simulées). Aucun navigateur connecté disponible dans les outils ; ne pas considérer l’appel IA réel et le rendu mobile/PDF comme validés.

## Second audit Candidats — 4 octobre 2026
- Recherche globale sur le nom/référence, filtres offre/statut appliqués côté serveur, pagination 50, remise à zéro de page après filtrage et abandon des réponses obsolètes.
- Liste dédiée avec poste/entreprise/statut/prochaine action/rappel. Chargement, erreur, absence de candidat et absence de résultat distingués. La requête de liste ne transporte pas le texte complet des CV ni leurs analyses.
- Confirmation de sauvegarde indépendante de l’actualisation secondaire : une erreur d’historique ne transforme plus une sauvegarde réussie en faux échec.
- Analyse bloquée tant que le nouvel import est en attente ou que l’offre a été modifiée sans sauvegarde ; sauvegarde du dossier bloquée tant que l’import n’est pas validé/annulé.
- Import vide ou illisible refusé sans toucher au texte courant ; délai d’analyse borné ; états/messages visibles près des actions.
- Historique chargé lors de l’ouverture depuis la liste ; état local nettoyé après suppression ; annulation du brouillon et rechargement explicite après conflit.
- Vérifications : lint ciblé, TypeScript, 8 tests recruteur ; requête Supabase validée HTTP 200 en lecture seule, filtre sur utilisateur fictif et limite zéro (aucun dossier réel lu). Aucun appel IA payant.
- Aucune migration. Validation visuelle et parcours authentifié complet non réalisés dans cette session ; ne pas les considérer comme validés.

## Mes liens partagés — 4 octobre 2026
- Action « Partager une offre » : choix paginé d’une offre enregistrée, aperçu, validation description/critères, expiration facultative, publication explicite et accès au lien créé.
- Cartes : titre/entreprise, date de publication, état actif/expiré/désactivé ; réactivation sous le statut, copie animée accessible avec adresse sélectionnable en secours.
- Version publiée consultable même après désactivation ; lien public proposé uniquement si actif et non expiré. Modifications des brouillons signalées et aperçu de la nouvelle version avant republication au même lien.
- Contrôle de révision de l’offre côté serveur pour les nouveaux aperçus. En cas de réponse de création incertaine, nouvelle soumission bloquée jusqu’à vérification de la liste, pour limiter les doublons.
- Expiration validée côté interface ; un lien expiré et désactivé propose explicitement la réactivation sans expiration.
- Validation : TypeScript/lint ciblés, 9 tests recruteur. Aucune migration, aucun lien réel publié pour ces vérifications. Vérification visuelle connectée encore à effectuer.

## Paramètres et aide — 4 octobre 2026
- Cartes responsives distinctes, boutons explicites et aide rapide sur les CV, l’IA, les liens publiés, les invitations et la récupération des brouillons.
- Adresse de connexion issue de la session serveur, séparée de l’e-mail professionnel éditable. Accès au formulaire d’entreprise existant.
- Export JSON depuis l’API personnelle existante, avec état de chargement/erreur et protection contre les doubles clics. Aucune nouvelle collecte.
- Accès aux points/tarifs/historique, centre d’assistance, droits RGPD, confidentialité et conditions.
- Fermeture du compte : simple navigation vers la section dédiée, sans suppression déclenchée dans les paramètres. Anciennes confirmations conservées.
- Administration visible uniquement avec le rôle app_metadata vérifié côté serveur ; les pages cibles vérifient leurs autorisations indépendamment.
- Liens sortant de l’espace utilisent une navigation complète pour conserver l’avertissement navigateur en présence de brouillons non enregistrés.
- TypeScript et lint ciblé validés. Aucune migration ni demande/suppression réelle exécutée. Parcours connecté et contrôle visuel restent à vérifier.


## Audit calendrier et invitations — 4 octobre 2026
- [x] Deux parcours explicites : publier/partager une offre depuis les liens partagés, ou créer une invitation personnelle aux disponibilités. Les deux liens peuvent être envoyés ensemble ; le calendrier privé et les autres dossiers ne sont pas publiés.
- [x] Invitation expirée signalée correctement, réactivation d’un lien désactivé expiré passant par la modification de sa date. Restrictions vides signalées au lieu d’une invitation sans créneau involontaire ; avertissement sans disponibilité future.
- [x] Compteurs alignés sur SQL : les demandes non approuvées dont le début est passé ne consomment plus les quotas affichés.
- [x] Vocabulaire adapté recruteur/candidat, notamment déplacement, annulation, coordonnées et détails partagés de la page publique.
- [x] Accès aux liaisons depuis les réservations d’une invitation ; choix de dossier sans charger les CV complets, protection contre les doubles soumissions et avertissement de fermeture avec liaison modifiée.
- [x] Correction d’un refus réel de permissions : calendar_bookings ne permet pas SELECT au service_role. Lecture par calendar_owner authentifié et limité au propriétaire, sans GRANT supplémentaire. Les liaisons privées restent filtrées par propriétaire.
- [x] Dossier candidat : rendez-vous liés, statuts à jour à la lecture/actualisation, pagination et ouverture directe du rendez-vous dans le calendrier. Les anciens horaires saisis à la main sont conservés dans une section explicitement indépendante ; ils ne deviennent pas automatiquement des réservations.
- Validation : 28 tests TypeScript calendrier/recruteur réussis ; cinq suites SQL locales avec rollback réussies (calendrier, cycle pending, anciens contacts, identité hôte, outils recruteur). Lint ciblé et build production validés. Requête de liaisons Supabase vérifiée HTTP 200, limite zéro avec utilisateur fictif, aucune donnée personnelle lue.
- Aucune migration supplémentaire. Aucun navigateur connecté disponible pour la validation visuelle ; parcours connecté complet encore à vérifier. L’association calendrier/dossier reste explicite, sans rapprochement automatique sur le nom ou l’e-mail.


## Audit vue d’ensemble recruteur — 4 octobre 2026
- [x] Actions directes : créer une offre, ajouter un candidat (sélecteur d’offre existant), partager une offre ou les disponibilités.
- [x] Compteurs globaux serveur : dossiers, nouveaux candidats, offres ouvertes et brouillons ; plus de calcul sur les 100 premiers dossiers. La requête dédiée ne transporte ni CV ni analyse.
- [x] Rappels échus non terminés, triés par échéance avec pagination de 8 et ouverture du dossier. Compte global exact, distinct des rappels futurs.
- [x] Demandes d’entretien en attente (y compris celles à déplacer/refuser car passées), entretiens confirmés en cours/à venir ; exclusion des rendez-vous annulés. Cinq éléments par liste et accès au calendrier complet.
- [x] Rafraîchissement au retour à la fenêtre, toutes les 60 secondes si visible et sur demande. Erreurs signalées, dernières données conservées ; chargement distinct de zéro. Calendrier actualisé aussi sur la vue d’ensemble.
- [x] Cartes responsives ; filtres de statut initialisés dans les listes cibles. La liste d’offres conserve son fonctionnement par lots chargés : utiliser « Charger plus d’offres » pour les suivantes.
- Vérifications : 10 tests recruteur, lint ciblé et build production réussis. Requête PostgREST de rappels vérifiée HTTP 200 avec utilisateur fictif/limite zéro. Aucun CV réel lu, aucune opération IA ou migration nécessaire.
- Contrôle visuel et parcours authentifié dans le navigateur non réalisés ; restent à vérifier.


## Import par liens partagés — 4 octobre 2026
- [x] Dans le dossier candidat : aperçu d’un lien CV Career Studio, confirmation puis texte dans le brouillon importé existant. Nom/e-mail publiés préremplis seulement si les champs sont vides ; autorisation de traitement et sauvegarde existantes conservées.
- [x] Dans Traiter une offre : aperçu du lien d’offre Career Studio, confirmation puis poste/entreprise/texte remplis. Analyse IA séparée au tarif existant ; lecture/import sans points.
- [x] Lecture des seuls snapshots publics via les RPC anonymes existantes ; aucune requête HTTP à l’URL fournie, aucune lecture du profil privé. Même origine que SITE_URL, chemins/token validés, rôles contrôlés. Une lettre seule ne peut pas devenir un CV.
- [x] Nouvelle lecture avant import : lien inaccessible refusé, publication changée soumise à un nouvel aperçu. Requêtes annulées si le composant disparaît ; pas d’application différée dans un autre dossier.
- [x] Provenance Career Studio et dates d’import/publication insérées dans le texte ; aucun jeton de partage ajouté au texte envoyé à l’IA. Copie indépendante, sans mises à jour automatiques. Document trop long refusé, jamais tronqué silencieusement.
- [x] Information des auteurs sur la persistance des copies déjà importées après désactivation du lien.
- Vérifications : 14 tests de partage réussis ; RPC publiques vérifiées HTTP 200 avec token fictif, résultats nuls. Aucun document réel importé et aucun appel IA effectué.
- Aucune migration. Les raccourcis directement sur les pages publiques restent une étape suivante ; cette livraison permet de coller les liens dans les deux formulaires existants. Validation visuelle connectée encore à faire.

- Validation finale de cette livraison : lint ciblé et compilation de production réussis.


## Interactions entre comptes — 4 octobre 2026
Implémentation suivie dans `docs/recruitment-interactions.md` : candidature directe, invitation à postuler, avancement partagé, précisions/réponses, entretien lié automatiquement, nouvelle version du CV avec choix d’import, blocage/retrait et export. Migration `20261028090000_recruitment_interactions.sql` nécessaire. Tables et fonctions protégées ; aucune publication des notes ou analyses privées au candidat. Vérification visuelle connectée à effectuer après activation.

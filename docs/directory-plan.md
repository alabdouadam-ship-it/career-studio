## État actuel — partage externe, recherche suspendue

La recherche des offres et des profils est masquée et son API bloquée par `lib/discovery.ts`. Son code reste conservé. Les dossiers candidats du recruteur, l’analyse, les offres privées et les liens CV/offres existants restent disponibles.

Migration requise : `20261102090000_external_publications.sql`. Les anciennes publications conservent leur contenu mais ne sont pas accessibles anonymement. Une nouvelle prévisualisation suivie du consentement explicite active un lien aléatoire `/p/[token]`. Même lien lors des modifications ou republications ; dépublication, fermeture de l’offre, suppression ou compte non actif empêchent sa lecture. Aucun référencement ni cache partagé. Le jeton n’est fourni qu’au propriétaire, jamais dans les anciens résultats de recherche.

La préparation des offres préremplit des rubriques indépendantes : missions, compétences indispensables/souhaitées, expérience, formation, contrat, organisation du travail et avantages/processus. Elles restent modifiables, réorganisables et masquables. Rémunération/prétentions facultatives : rien, montant fixe ou fourchette, devise, période, brut/net. Ces champs concernent la version préparée pour partage ; les anciens liens CV/offres restent des versions indépendantes. Les informations masquées ne sont pas publiées. Prévisualisation, texte exporté et PDF reprennent la rémunération visible.

Vérification : compilation de production, TypeScript, lint ciblé, 7 tests unitaires, migration et scénarios PostgreSQL sur base locale (transaction annulée), dont consentement historique, retrait et protection des jetons. Migration distante non appliquée par l’agent. Contrôle visuel authentifié encore à effectuer. Les brouillons de préparation ne sont pas sauvegardés avant publication.

---
Historique des étapes précédentes (les mentions de recherche et visibilité membre ci-dessous sont remplacées par l’état actuel).

# Annuaires à publication volontaire

- [x] Stockage séparé des versions publiées, contrôle des rôles et retrait immédiat.
- [x] Éditeur de visibilité : sélection des rubriques, coordonnées facultatives, aperçu et confirmation.
- [x] Annuaires intégrés aux deux espaces : recherche, localisation, détail.
- [x] Accueil et navigation cohérents avec la découverte d’offres et de profils.
- [x] Export/suppression, tests de confidentialité et compilation.

Première version : consultation réservée aux comptes connectés du rôle opposé. Aucun index public Google, aucune publication automatique d’un profil ou d’un lien existant. Les versions publiées restent indépendantes du profil privé ; republier exige une action explicite. Retirer de l’annuaire ne rappelle pas les copies déjà consultées ou téléchargées.

## Mise en service

Appliquer `npm run db:push` (migration `20261101090000_member_directory.sql`), puis reconstruire et redémarrer l’application. L’entrée « Découvrir et publier » est intégrée aux deux menus ; les accueils et la page de connexion présentent le nouveau parcours.

## Portée et contrôle

- Aucune publication existante n’est inscrite automatiquement. Chaque publication exige un aperçu et une confirmation.
- Un profil par chercheur ; une publication par offre. Les versions restent modifiables, retirables et republiables après vérification.
- Les suggestions excluent notes privées, texte importé, identifiants de certification et expériences/loisirs désactivés. Chaque rubrique doit être ajoutée explicitement, et tous ses détails restent modifiables.
- Coordonnées et document joint facultatifs, vides par défaut. Nom affiché ou pseudonyme au choix. Les liens joints conservent leurs règles et leur portée propres.
- Recherche par mots-clés et localisation ; pagination. L’annuaire respecte les blocages entre comptes et les suspensions.
- Fermer une offre la retire ; la rouvrir ne la republie pas automatiquement. Supprimer l’offre supprime sa publication. Vider l’espace candidat supprime son profil publié. Les publications figurent dans l’export personnel.
- Pour postuler ou inviter via les échanges existants, l’auteur doit joindre volontairement son lien d’offre ou de CV. Sans ce lien, seules les coordonnées éventuellement publiées permettent le contact. Analyse possible en copiant le texte dans l’espace d’analyse, sans déclenchement automatique.
- Pas de sauvegarde automatique de brouillon de publication : téléchargement du texte et avertissement avant abandon disponibles.

## Vérifications

Compilation de production réussie ; tests unitaires de sélection des données et de validation réussis. Tests PostgreSQL locaux réussis : rôles, consentement, propriété, conflits de révision, filtres, blocage, retrait, fermeture/réouverture d’offre, rejet des liens étrangers, masquage des liens désactivés, export et suppression. Aucun changement appliqué au projet Supabase distant.

La vérification visuelle avec deux comptes connectés reste à effectuer après application de la migration.

## Préparation préremplie

La création d’un profil visible reprend maintenant le nom, le titre, la localisation et la présentation. Les expériences actives, formations et certifications sont préchargées ; compétences et loisirs autorisés sont regroupés en rubriques modifiables. Chaque rubrique peut être décochée, déplacée ou réécrite. Les coordonnées restent vides par défaut. Une nouvelle prévisualisation et un accord restent obligatoires après modification. Les rubriques décochées ne sont pas envoyées dans la version publiée ; les originaux privés restent disponibles pour les réajouter.

## Audit UX : préparation structurée

Corrections : séparation explicite recherche/préparation ; présentation préremplie ; sections Expériences, Formations, Compétences, Certifications, Loisirs ; cartes avec édition dépliable ; visibilité de chaque section et élément ; ordre des sections et de leurs éléments ; aperçu commun avec le lecteur ; export du seul contenu visible via l’impression PDF du navigateur. Les 107 compétences ne sont plus fusionnées dans un seul texte. Correction du chargement bloqué après clic sur l’onglet déjà actif.

Compatibilité : les anciennes publications plates restent lisibles et modifiables. Pour utiliser les sections structurées, choisir Repréparer depuis mon profil (confirmation avant remplacement). Aucun changement de base nécessaire. L’export ne contient ni document joint, ni contrôles, ni éléments décochés. Choisir Enregistrer au format PDF dans le dialogue d’impression.

Limite de vérification : l’audit est fondé sur le code et les tests ; le parcours visuel connecté et la boîte d’impression native restent à vérifier dans le navigateur de l’utilisateur.

## Navigation chercheur séparée

Deux pages intégrées au menu : `?view=directory` pour rechercher des offres et `?view=publication` pour préparer, prévisualiser et gérer son profil publié. Aucun onglet de recherche dans la préparation. L’accueil propose deux actions distinctes.

## Audit recherche d’offres

Référence consultée : https://fr.indeed.com/ (organisation mots-clés/localisation). Corrections : champs regroupés et agrandis, recherche clavier, réinitialisation des filtres, critères actifs visibles, nombre de résultats et ordre explicite, titres cliquables, entreprise/localisation/extrait hiérarchisés, carte sélectionnée identifiée, détail à côté de la liste sur ordinateur, disposition verticale sur mobile, pagination explicite. Aucun filtre salaire/contrat/rayon géographique ajouté sans données structurées fiables.

La recherche actuelle reste une recherche textuelle sur les publications du site, pas une recherche Indeed ni une recherche géographique par distance. Les annonces ne sont pas importées d’Indeed. Contrôle visuel connecté restant à réaliser.

## Aperçu en fenêtre — ergonomie

La prévisualisation du profil et de l’offre utilise une fenêtre modale de 90 % du viewport (96 % de largeur sur mobile). Le document défile séparément du titre et des actions. Fermeture par croix, bouton ou Échap, retour du focus au bouton d’origine ; la publication reste soumise au consentement. Aucun défilement automatique vers le bas de la page.

## Gestion du lien de vitrine

« Partager mon profil » ouvre désormais les options du lien général, séparément de l’aperçu : copie avec confirmation, consultation, e-mail, activation et désactivation. La section Vitrine professionnelle de Mes liens de partage gère le même lien, indépendamment des documents CV/lettres et des invitations calendrier. Réactivation de la dernière version conservée avec consentement, sans changement de jeton. Une préparation modifiée peut mettre à jour la version partagée explicitement ; désactiver conserve les modifications locales. Aucune migration supplémentaire.

## Contact et rendez-vous sur le profil partagé

Migration : `20261103090000_profile_contact.sql`. Dans Mes liens de partage → Vitrine professionnelle, autoriser les messages et choisir une invitation calendrier active comme modèle de disponibilités. Les options sont désactivées initialement pour préserver le contrôle du propriétaire. Les boutons apparaissent à côté de l’export PDF sur le lien public après activation.

Messages : nom, e-mail et texte obligatoires, entreprise facultative. Lecture et suppression dans cette même section ; réponse via la messagerie du propriétaire. Pas d’envoi ni de notification e-mail automatique ; adresse expéditeur non vérifiée. Accès propriétaire uniquement, suppression en cascade avec le profil, inclusion dans l’export personnel. Les messages restent conservés jusqu’à suppression par le propriétaire ou suppression du profil/compte.

Réservations : entreprise obligatoire comme dans le calendrier. Le visiteur reçoit un nouveau jeton distinct, jamais celui de l’invitation modèle, limité à un entretien et au plus 7 jours pour réserver. Créneaux et préavis copiés du modèle ; confirmation automatique des nouvelles réservations ; il ne peut pas lire les réservations des autres visiteurs. Les invitations déjà délivrées restent administrables dans Calendrier : changer le modèle ou désactiver le profil ne les révoque pas rétroactivement. Aucun rendez-vous n’est confirmé par le simple accès aux disponibilités.

Limites : 3 demandes par adresse/jour et 50 par profil/jour, sérialisées en base. La suppression des messages ne réinitialise pas les limites. Contrôle d’origine, longueur, consentement, champ piège et validation serveur. Ces limites ne remplacent pas une protection anti-bot avancée ; les adresses ne sont pas vérifiées.

Présentation : liens rapides pour toutes les rubriques visibles, navigation clavier, formations sur fond bleu léger et loisirs sur fond mauve léger, compatibilité thèmes. Vérifications : TypeScript, lint, 10 tests unitaires et scénarios PostgreSQL locaux validés. Vérification visuelle connectée et application Supabase distante restant à effectuer.

### Visibilité des actions et retour en haut
Chaque rubrique de l’aperçu dispose d’un bouton Revenir en haut, compatible avec la fenêtre d’aperçu et la page publique. Les actions de contact restent visibles sur le lien public : désactivées avec une explication tant que le propriétaire ne les a pas activées. Dans l’aperçu interne, elles ouvrent les options de partage, avec une indication explicite de ce comportement.

## Confirmation automatique des rendez-vous de vitrine
Migration `20261104090000_showcase_booking_confirmation.sql` : les invitations issues de la vitrine imposent `approval=false`, y compris celles déjà distribuées, sans modifier les règles des invitations ordinaires. Les futurs créneaux réservés sont confirmés immédiatement. Les rendez-vous déjà en attente ne sont pas modifiés rétroactivement. La sélection d’un créneau et sa disponibilité restent obligatoires : une visite du calendrier seule ne constitue pas une réservation.
Les options sont regroupées en deux cartes : Messagerie (grand interrupteur avec libellé) et Réservation (confirmation automatique). Le bouton Enregistrer mes options et l’indication des modifications non enregistrées rendent explicite la validation des réglages.

## Disponibilités par catégorie, sans invitation intermédiaire
Migration `20261105090000_availability_groups.sql`. Les disponibilités possèdent un libellé facultatif de catégorie de rendez-vous, créé directement dans le formulaire (suggestions issues des catégories déjà utilisées). La vitrine permet de choisir aucune réservation, toutes les disponibilités d’entretien ou une catégorie, avec un préavis réglable. Les anciens réglages par invitation restent conservés tant que l’utilisateur ne les remplace pas. Apprentissage et autres activités ne sont jamais exposés.
Les invitations individuelles déjà émises pour une catégorie suivent les nouvelles disponibilités et les reclassements de cette catégorie. Une catégorie devenue vide ne s’élargit jamais à toutes les disponibilités. Les anciennes invitations ordinaires restent inchangées.
Les formulaires de disponibilité, activité et déplacement manuel décalent la fin avec le début en préservant la durée valide. Tests unitaires de déplacement entre mois/années et tests PostgreSQL de périmètre, création de catégorie et confirmation immédiate validés localement.

## Messages de vitrine dans Mes échanges
Migration `20261106090000_profile_messages_inbox.sql` : les messages existants sont conservés et initialement non lus. La page Mes échanges présente une section Messages de ma vitrine, paginée, avec filtre non-lus, lecture explicite, réponse via messagerie et suppression. Le compteur supérieur additionne les échanges internes et les messages de vitrine non lus. Les réglages de partage ne contiennent plus une deuxième boîte de réception : ils dirigent vers Mes échanges. Les accès aux disponibilités y sont distingués des messages et ne sont pas présentés comme une réservation confirmée.

### Organisation des messages de la vitrine
- Mes liens de partage conserve uniquement les réglages de contact, sans bloc de réception ni compteur.
- Mes échanges sépare Candidatures et invitations / Messages de ma vitrine en deux onglets accessibles au clavier. Les saisies de candidature restent montées lors du changement d’onglet.
- Accès direct : ?view=exchanges&tab=profile ; ancien #profile-messages conservé. Aucune migration supplémentaire pour cette présentation.

### Gestion du partage dans la vitrine
- Commandes du lien regroupées dans l’en-tête de Ma vitrine professionnelle : copier, ouvrir, e-mail, activation/désactivation et mise à jour de la version préparée avec consentement.
- Messagerie et réservation regroupées dans une fenêtre Paramètres de contact, avec protection des options non enregistrées.
- Mes liens de partage conserve un raccourci compact vers la vitrine ; les réglages détaillés ne sont plus affichés sur cette page.

### Coordonnées de la vitrine
- Le profil candidat se partage sans CV joint ; les partages de CV indépendants restent disponibles.
- E-mail, téléphone, LinkedIn et site web sont facultatifs et publics seulement après confirmation du partage. Aucun contact privé prérempli.
- Bouton pour déplacer volontairement un ancien lien LinkedIn du champ Site web. Coordonnées incluses dans la prévisualisation et le PDF.
- Migration à appliquer : 20261107090000_showcase_contact_fields.sql. Aucun changement de coordonnées des profils déjà publiés.

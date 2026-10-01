# Audit UI/UX — 30 septembre 2026

## Suivi des corrections

Les points 1 à 5 sont implémentés. Vérifications : 174 tests unitaires réussis, TypeScript et lint, contrôles visuels du parcours sans offre, du formulaire de profil et de l'identité d'invitation. La migration `20261010090000_invitation_host_identity.sql` a été exécutée et testée dans une base PostgreSQL temporaire, avec les tests de droits, confidentialité, conservation du lien, retrait du contact et de non-régression du cycle des réservations.

La migration reste à appliquer sur Supabase avec `npm run db:push`. Ensuite, ouvrir Modifier l'invitation et enregistrer le nom public, ainsi que l'e-mail facultatif choisi. Aucune coordonnée privée n'est publiée automatiquement sur les invitations existantes. Les constats ci-dessous décrivent l'état observé lors de l'audit initial ; les corrections des points 1 à 25 sont maintenant implémentées (détails de validation ci-dessous).

### Priorités moyennes — points 6 à 20 (1er octobre 2026)

Implémentées sans nouvelle migration :

| Points | Résultat |
| --- | --- |
| 6–7 | Recherche sur le nom affiché ; message spécifique sans résultat et remise à zéro. |
| 8 | Dates abrégées avec point sans espace reconnues, sans inventer un jour. |
| 9–10 | Expériences récentes et actuelles en tête, cartes compactes à déplier. |
| 11 | Section et étape dans l’URL ; retour, avance et rechargement ; retour interne suspendu tant qu’un dialogue reste ouvert. |
| 12 | Mes liens ouvre les partages existants ; création et remplacement dans un panneau distinct. |
| 13–14 | Identité actuelle des offres analysées ; types CV/lettre, brouillon et date dans la bibliothèque. |
| 15–16 | Libellés des étapes visibles sur mobile, présentation repliable, actions de génération accessibles en bas d’écran. |
| 17–18 | Rappels sans action regroupés après le contenu ; navigation organisée par parcours. |
| 19 | Accès aux compétences sans catégorie et suggestions des catégories existantes dans la saisie. |
| 20 | Sélection de compétences en tête de l’éditeur, recherche et compteur ; édition aussi accessible au CV général ; contrôle pré-export explicite ; véritables listes pour les missions du studio. Le rendu des snapshots publiés reste inchangé. |

Contrôles : tests de recherche, métadonnées, identité des offres, URL, dates et conservation du texte ; 179 tests réussis, TypeScript et lint sans erreur. Vérifications dans le navigateur connecté : bibliothèque, retour et rechargement, tri des expériences, liens existants, recherche dans l’éditeur, classement des compétences, protection d’un formulaire ouvert, studio à 390 × 844. Aucune génération IA, publication ou sauvegarde de formulaire métier effectuée. Impression PDF réelle et validation exhaustive des thèmes non exécutées.

La navigation restaure la section et l’étape, pas l’identité d’un ancien dossier lors d’une nouvelle session ; les dossiers restent accessibles dans la bibliothèque.

### Ajustements secondaires — points 21 à 25 (1er octobre 2026)

- **21 :** erreurs de lecture, saisie et enregistrement du calendrier distinctes, traduites en français. Les codes techniques restent dans les journaux serveur, sans données de formulaire ni jetons d’invitation.
- **22 :** la fermeture et le rechargement d’un formulaire de calendrier ne demandent confirmation qu’en présence de valeurs modifiées. Rétablir les valeurs initiales supprime cette confirmation ; la comparaison inclut les champs de date/durée sans nom et les cases à cocher.
- **23 :** la dictée distingue ajout au profil, brouillon local pendant sept jours au maximum, suppression à la fermeture volontaire et téléchargement pour conserver l’audio.
- **24 :** écran neutre « Ouverture du dossier… » pendant le changement de dossier. En cas d’échec, retour à la bibliothèque avec le message existant, sans afficher l’ancien dossier comme s’il venait d’être ouvert.
- **25 :** aides utiles à la décision à 13 px et descriptions des dialogues à 14 px ; conservation de la typographie propre aux documents exportés.

Validation : 180 tests réussis, TypeScript et lint sans erreur. Dans le navigateur : fermeture d’un formulaire intact et après modification puis rétablissement d’une durée ; observation de l’écran neutre puis du bon dossier ; textes de dictée et tailles de police contrôlés. Aucun audio enregistré, aucune génération IA, aucune réservation ni sauvegarde métier effectuée. Les pannes réseau et de base n’ont pas été provoquées en conditions réelles ; leur correspondance vers les messages est testée unitairement. Aucune nouvelle migration.

## Périmètre et méthode

Audit en lecture seule de l'application locale avec une session connectée : vue d'ensemble, profil, expériences, formation, compétences, loisirs, bibliothèque, studio de documents, candidatures et suivi, calendrier et invitation existante, réservation côté recruteur, partage, CV public, historique, paramètres et fenêtre de saisie vocale. Contrôle à 390 × 844 du studio, du formulaire d'expérience et de la réservation. Lecture ciblée des composants pour vérifier les comportements.

Aucun enregistrement métier, appel de génération IA, import, réservation, restauration, suppression ou publication n'a été déclenché. Aucun code applicatif modifié. Les tailles de navigateur ont été rétablies. Le serveur local a été démarré pour permettre l'audit.

Ce rapport ne certifie pas les scénarios non exécutés : connexion Google complète, transcription, génération IA, impression PDF réelle, conflits entre utilisateurs, thèmes et traduction anglaise exhaustifs, navigation avec un lecteur d'écran. Il distingue les observations des risques déduits du code. Les priorités hautes ci-dessous sont des priorités produit/UX, pas toutes des incidents de sécurité ou de perte de données.

## Priorité haute

### 1. Le calendrier affiche une heure de mise à jour même après un échec

**Preuve : écran et code.** Un message « Le calendrier est indisponible ou la saisie est invalide… » est apparu pendant la consultation des invitations. Les données précédentes restaient affichées et l'heure « Mis à jour » avançait. `components/use-calendar-feed.ts` affecte `loadedAt` dans `finally`, même si la lecture échoue. La cause de l'échec serveur n'a pas été établie.

**Impact :** l'utilisateur peut croire que les disponibilités et réservations affichées viennent d'être vérifiées.

**Correction :** conserver l'heure de la dernière lecture réussie ; après un échec, afficher « Actualisation impossible — dernières données reçues à … » avec Réessayer. Ne pas effacer les données utiles déjà chargées.

### 2. Entrée dans le suivi peut enregistrer une étape involontaire

**Preuve : code ; soumission volontairement non exécutée.** Dans `components/application-tracker.tsx:59`, le formulaire entier appelle `persist(true)`. Il contient aussi la prochaine action et sa date, dont le bouton spécifique appelle `persist(false)`.

**Impact :** une soumission implicite depuis un champ de rappel peut enregistrer une étape avec le statut présélectionné, alors que l'utilisateur voulait uniquement sauvegarder son rappel.

**Correction :** séparer les deux soumissions : notes/rappel et nouvelle étape. Une étape doit être créée par une action explicite dans son propre bloc.

### 3. Le parcours sans offre parle encore de candidature et de CV seul

**Preuve : écran.** Un dossier contenant une lettre apparaît sous « CV général ». Sans offre, la carte lettre dit « Rédigée pour ce poste et cette entreprise », le bouton « Retour à l'offre » reste visible et l'aperçu comporte une note « CV général » lorsque la lettre est sélectionnée.

**Impact :** l'utilisateur ne sait plus s'il prépare une lettre générale, un CV, ou une candidature à une offre existante.

**Correction :** employer « Documents sans offre » au niveau du dossier ; adapter les textes au document réellement affiché ; supprimer le retour vers une offre inexistante. Conserver « Ajouter une offre » comme option secondaire.

### 4. La sauvegarde est annoncée avant l'enregistrement du formulaire

**Preuve : écran.** Le formulaire vierge « Ajouter : expérience » annonce « Enregistré dans votre profil professionnel, dans votre compte », alors qu'il comporte encore un bouton « Enregistrer dans le profil ». L'en-tête général affiche également « Toutes les modifications sont enregistrées ».

**Impact :** confusion entre les champs sauvegardés automatiquement et les brouillons de dialogue nécessitant une validation.

**Correction :** écrire « Cette expérience sera ajoutée à votre profil après enregistrement ». Donner au dialogue son propre état ; éviter que le statut global laisse croire que son brouillon est sauvegardé.

### 5. Le recruteur ne voit pas clairement qui il va rencontrer

**Preuve : écran de réservation.** L'en-tête présente le nom de l'invitation/recruteur et son entreprise. Il ne présente pas le candidat. Pour un rendez-vous passé, le texte indique « Contactez la personne », sans identifier un moyen de contact sur cette page.

**Impact :** ambiguïté après ouverture d'un lien transféré ou conservé longtemps ; impasse lorsque la modification en ligne est bloquée.

**Correction :** afficher « Entretien avec [nom du candidat] ». Lorsque le délai est dépassé, désigner clairement le contact ; n'afficher des coordonnées que si leur partage a été autorisé par le propriétaire.

## Priorité moyenne

### 6. Recherche vide confondue avec bibliothèque vide

**Preuve : reproduit.** Dans Mes documents, une recherche sans correspondance affiche « Aucun document pour le moment. Créez un CV… », alors que trois dossiers existent.

**Correction :** distinguer « Aucun résultat pour votre recherche » de « Vous n'avez pas encore de documents », avec Effacer la recherche. Source : `components/document-library.tsx:15`.

### 7. La recherche n'utilise pas le nom de remplacement visible

**Preuve : code.** La recherche porte sur `applicationLabel(a)`, alors que l'affichage peut remplacer une valeur vide par « CV général » (`components/document-library.tsx:10`).

**Correction :** rechercher aussi dans le libellé réellement présenté à l'utilisateur. Un dossier visible comme « CV général » doit être retrouvable avec « CV ».

### 8. Le nettoyage rejette des dates compréhensibles issues du profil

**Preuve : écran et code.** Quatre suggestions « date de début non reconnue » correspondent notamment à des formats `Jan.2019`, `Jan.2017`, `Mai.2016`, `Jan.2014`. `lib/career/cleanup.ts` exige un espace entre le mois écrit et l'année.

**Correction :** accepter et normaliser ces variantes usuelles avant de demander une intervention. Garder les années seules et les vraies incertitudes sans inventer de jour précis.

### 9. L'expérience actuelle est à la fin de la liste

**Preuve : écran.** Le poste commencé en juillet 2025, toujours en cours, apparaît après le poste de 2010–2012 dans la page Expérience.

**Correction :** utiliser un ordre récent vers ancien pour la gestion du profil, avec les postes actuels en tête. Distinguer cet ordre de l'ordre par pertinence du CV adapté.

### 10. Dix expériences intégralement dépliées rendent la page très longue

**Preuve : écran.** Chaque expérience affiche missions complètes, compétences et parfois notes.

**Correction :** présentation compacte par défaut : poste, employeur, dates, début de description ; déplier le détail de l'expérience choisie. Conserver Modifier et Revoir avec l'IA accessibles.

### 11. La navigation interne n'est pas représentée dans l'URL

**Preuve : navigation observée et code.** Les vues restent à `/`. `components/career-workspace.tsx:588` initialise la vue à `overview` ; les changements sont des `setView`, sans historique de navigation associé.

**Impact :** retour navigateur, actualisation et accès direct à une section ne correspondent pas au modèle attendu d'un site à plusieurs pages.

**Correction :** synchroniser la section et l'étape avec une URL ou un état d'historique, sans placer de données privées dans l'URL. Préserver les protections contre l'abandon d'un brouillon.

### 12. « Mes liens de partage » ouvre d'abord la création d'un partage

**Preuve : écran.** Ce bouton du menu ouvre « Partager les documents » avec tous les réglages de publication ; les liens existants sont en dessous.

**Correction :** depuis « Mes liens », montrer d'abord les liens déjà créés et leurs actions. Réserver le formulaire de création à « Nouveau partage » ou au bouton Partager du studio. Réorganisation du module existant.

### 13. Une offre déjà analysée perd son identité dans le sélecteur

**Preuve : écran et code.** La liste des candidatures identifie un dossier « Tech Lead Data – SII Ouest », mais le sélecteur d'offres déjà évaluées présente son analyse comme « Offre », sans entreprise. Il utilise les champs du résultat historique plutôt que le libellé actuel du dossier.

**Correction :** compléter les intitulés absents à partir du dossier lié ; afficher la même identité dans bibliothèque, historique et sélecteur. Ne pas réécrire rétroactivement le contenu de l'analyse.

### 14. Les cartes de documents ne disent pas ce qu'elles contiennent

**Preuve : écran.** « Documents pour une offre » ou « CV général » ne permettent pas de distinguer un CV, une lettre ou les deux. La liste des candidatures possède déjà des indications plus précises.

**Correction :** afficher les types réellement présents, le statut brouillon si nécessaire et une date cohérente. Réutiliser les métadonnées existantes.

### 15. Sur mobile, les étapes suivantes sont réduites à un numéro

**Preuve : capture à 390 px et CSS.** Dans le studio, « Relire et exporter » devient simplement « 2 ». `app/globals.css:3966` masque les libellés non actifs.

**Correction :** conserver un intitulé court, par exemple « Documents » puis « Aperçu », ou une indication « Étape 1/2 — ensuite : aperçu ».

### 16. L'action Générer arrive tard sur téléphone

**Preuve : écran à 390 px.** Le dossier, les cartes CV/lettre et tous les réglages précèdent le bouton Générer, hors du premier écran.

**Correction :** replier les réglages de présentation secondaires ou rendre l'action principale accessible en bas d'écran. Garder visibles le choix des documents et la portée d'une régénération.

### 17. Les rappels vides passent avant le contenu principal

**Preuve : écran.** Sur la vue d'ensemble et les candidatures, le panneau vide des rappels apparaît avant le titre principal et les actions métier.

**Correction :** remonter ce panneau uniquement lorsqu'il contient une action pertinente ; sinon le réduire à une indication compacte après les actions principales.

### 18. Le menu principal ne reflète pas le parcours utilisateur

**Preuve : écran.** Quatorze entrées sont au même niveau ; Calendrier précède Vue d'ensemble ; plusieurs sections du profil et plusieurs outils techniques occupent le même espace que les actions centrales.

**Correction :** regrouper visuellement sans retirer de fonctions : Vue d'ensemble ; Mon profil ; Documents et candidatures ; Calendrier ; Outils et paramètres. Les outils moins fréquents peuvent être repliés, particulièrement sur mobile.

### 19. Les compétences ajoutées restent nombreuses sans catégorie

**Preuve : écran.** 50 des 108 compétences sont dans « Sans catégorie », alors que les filtres de catégorie existent et fonctionnent.

**Correction :** mieux exposer le choix d'une catégorie dans la saisie existante et le traitement des éléments non classés. Réutiliser les catégories déjà présentes ; ne pas imposer une nomenclature métier universelle ni fusionner automatiquement les versions d'un outil.

### 20. Le CV public reste très dense avec le profil actuel

**Preuve : CV public existant.** La colonne latérale contient une longue accumulation de technologies, dont des variantes ; les expériences comportent de longs paragraphes ou des tirets saisis comme texte.

**Correction :** mieux mettre en évidence la sélection des compétences et le contrôle de longueur déjà disponibles ; harmoniser espaces et listes de missions dans le rendu. Ne pas supprimer silencieusement du contenu ni modifier une version déjà publiée.

## Ajustements secondaires

### 21. Les erreurs demandent à l'utilisateur de vérifier une migration

**Preuve : erreur réelle du calendrier.** Le même texte mélange indisponibilité, saisie invalide, connexion et migration, y compris pendant une simple lecture.

**Correction :** différencier les erreurs de lecture, validation et enregistrement. Proposer une action précise ; garder les informations de migration dans le diagnostic technique.

### 22. Le calendrier demande une confirmation de fermeture même sans modification

**Preuve : code.** `components/career-calendar.tsx:103` appelle la confirmation d'abandon à chaque fermeture de l'éditeur, sans vérifier si un champ a changé.

**Correction :** demander confirmation uniquement pour un brouillon effectivement modifié, comme dans le suivi de candidature.

### 23. Le texte de la dictée mélange plusieurs sens d'« enregistré »

**Preuve : écran.** « Rien n'est enregistré » coexiste avec une explication de conservation locale pendant sept jours et de suppression lors de la fermeture.

**Correction :** distinguer clairement « Rien n'est ajouté à votre profil avant validation », « Brouillon conservé dans ce navigateur » et « Fermer supprime ce brouillon local ». Préserver la possibilité de téléchargement existante.

### 24. Ouvrir un autre dossier montre brièvement le dossier précédent

**Preuve : observé.** Après ouverture du dossier général depuis la bibliothèque, le studio a d'abord affiché le titre, l'offre et le CV du dossier précédemment actif, avant de présenter la lettre demandée. Plusieurs actions étaient désactivées, mais le contenu ancien restait visible.

**Correction :** afficher un état « Ouverture du dossier… » explicite et neutre jusqu'au chargement du bon dossier ; éviter le flash de contenu appartenant à un autre dossier.

### 25. Les textes d'aide sont souvent trop petits pour une lecture confortable

**Preuve : captures et CSS.** De nombreuses aides et métadonnées sont définies en 10–11 px. Elles sont particulièrement discrètes dans le studio, les préférences et les explications de conservation.

**Correction :** augmenter la taille des explications utiles à la décision, réserver les petites tailles aux métadonnées secondaires, limiter les paragraphes de consignes répétés. Aucun verdict de conformité de contraste n'est établi dans cet audit.

## Ce qui fonctionne déjà et doit être conservé

- Actions distinctes Créer des documents / Analyser une offre sur l'accueil.
- Recherche, catégories et tri des compétences déjà présents.
- Suggestions de complétion actionnables, certificats et loisirs explicitement facultatifs.
- Formulaire d'expérience mobile avec Annuler/Enregistrer accessibles en pied de dialogue.
- Liste calendrier par défaut ; nom et entreprise requis et préremplis côté recruteur, autres champs facultatifs.
- Possibilité de relire avant enregistrement vocal ; explication du prestataire et récupération du brouillon.
- Version publiée distincte du brouillon, explication des limites de restauration et des PDF déjà téléchargés.

## Ordre de traitement conseillé

1. Confiance et actions involontaires : 1, 2, 4, 21, 24.
2. Cohérence du parcours documents : 3, 6, 7, 13, 14.
3. Navigation et hiérarchie : 11, 12, 17, 18, 22.
4. Lisibilité du profil et des documents : 8, 9, 10, 19, 20.
5. Recruteur et mobile : 5, 15, 16, 23, 25.

Ces paquets sont des propositions de correction des fonctions existantes. Leur ordre peut être adapté ; aucun n'a été implémenté pendant l'audit.

# Audit UX/UI — espace chercheur d’emploi

Date : 13 octobre 2026. Audit et suivi de réalisation. Le premier lot d’interface est désormais implémenté localement ; voir le suivi ci-dessous.

## Périmètre et limites

Revue du code local : navigation, accueil, profil, expériences et autres rubriques, création et bibliothèque de documents, candidatures, échanges, calendrier, vitrine, partage, points et aide. Les captures de la conversation servent de contexte historique, pas de preuve du rendu actuel.

La vérification visuelle interactive reste à compléter : localhost:3000 a refusé la connexion ; le navigateur d’audit a rencontré ERR_SSL_VERSION_OR_CIPHER_MISMATCH sur career-studio.botsify.app. Cela ne permet pas de conclure à une panne générale du domaine. Aucune session candidat n’a été ouverte et aucun contraste, débordement ou parcours mobile n’a été certifié. Les observations ci-dessous distinguent faits de code et propositions ergonomiques.

## Diagnostic

Le produit couvre déjà le parcours essentiel. La priorité est de mieux relier les fonctionnalités : mon parcours → une offre → mon CV et/ou ma lettre → mon suivi → mes échanges. Ajouter des écrans augmenterait la charge de compréhension.

À conserver : guide de démarrage par objectif, possibilité de commencer sans profil complet, distinction CV/lettre, tarifs discrets, sauvegarde du profil, contrôle des informations partagées, prévisualisation, sections de compétences compactes, séparation des messages de vitrine et des échanges de candidature, disponibilités récurrentes.

## Constats et propositions par page

| Priorité | Zone | Constat / fondement | Proposition et résultat attendu |
|---|---|---|---|
| P1 | Navigation | `career-workspace.tsx` expose profil, vitrine, création, documents, candidatures, calendrier, échanges et partage ; les actions sont distribuées entre ces entrées. | Trois groupes visuels : **Mon parcours**, **Mes candidatures**, **Mes échanges et disponibilités**. Garder la vitrine et les liens distincts mais expliquer leur relation. Une action principale constante « Préparer une candidature ». |
| P1 | Accueil | `OverviewView` combine guide, statistiques de rubriques, suggestions de profil, import et plusieurs accès à l’analyse. L’activité est déjà remontée pour les utilisateurs établis. | Accentuer cette adaptation : débutant = importer ou saisir son parcours ; utilisateur régulier = reprendre son dernier dossier, relances et entretiens proches. Replier les compteurs et les conseils secondaires. |
| P1 | Création CV / lettre | Étapes offre, documents, révision présentes ; plusieurs portes d’entrée (analyse, création, reprise). | Afficher en permanence le poste et l’entreprise, l’étape et l’action suivante. Parcours explicite « Offre → CV et/ou lettre → Vérifier et exporter ». Conserver un parcours sans offre. Séparer visuellement génération et mise en page. |
| P1 | Mes documents | `document-library.tsx` affiche des cartes de dossiers ; un dossier peut contenir plusieurs documents et les dossiers ciblés sans documents sont filtrés. | Présenter clairement « Dossier — poste / entreprise », puis deux accès directs CV et lettre, avec état brouillon/prêt. Les compteurs doivent préciser s’ils comptent les dossiers ou les fichiers. Faire de Mes documents une vue des documents, pas un second suivi de candidature. |
| P1 | Suivi | `application-tracker.tsx` enregistre séparément notes/rappel et changement de statut ; un texte l’explique. | Un seul bouton « Enregistrer les modifications », avec persistance cohérente des champs, ou deux blocs très nettement séparés si la logique actuelle est conservée. Montrer statut, prochaine action et échéance dans la liste, avec accès direct au dossier. |
| P1 | Chargement / erreurs | `app/page.tsx` attend plusieurs lectures dans `Promise.all` avant le rendu. Une lecture qui lève une exception entraîne une erreur de page. | Isoler les données secondaires : conserver navigation et profil utilisables si l’historique est indisponible. Ajouter un message et une relance propres au bloc défaillant. Ne jamais remplacer silencieusement un chargement raté par des données vides enregistrables. |
| P1 | Mobile | `.mini-icon-button` mesure 31 px et descend à 28 px dans une règle responsive ; la variante de titre d’historique est à 26 px. | Viser des zones tactiles de 44 px, en gardant des icônes compactes. Éviter de rapprocher Modifier et Supprimer. Vérifier barres fixes, clavier ouvert, modales et export sur écran étroit. |
| P2 | Profil et expériences | Coordonnées, résumé et rubriques structurées existent ; activation des expériences et sélection de vitrine constituent deux décisions différentes. | Expliquer à côté du contrôle sa portée : « Utiliser pour mes documents » et « Montrer sur ma vitrine ». Cartes homogènes : poste, entreprise, dates/lieu, description, compétences, actions. Aucune ambiguïté entre masquer et supprimer. |
| P2 | Vitrine professionnelle | Préparation, prévisualisation et version accessible par lien sont des états distincts dans `member-directory.tsx`. | Deux états toujours compréhensibles : « Modifications enregistrées » et « Version partagée à jour / à mettre à jour ». Un bouton « Mettre à jour le profil partagé » lorsque nécessaire, sans réintroduire le vocabulaire de publication dans un annuaire. |
| P2 | Calendrier | Disponibilités, activités, invitations et réservations coexistent ; création récurrente déjà disponible. | Entrée « Ajouter » proposant d’abord Disponibilité ou Rendez-vous. Distinguer libre/réservé/activité par texte et couleur. Afficher le fuseau et un accès à l’aperçu des créneaux visibles depuis la vitrine. Ne pas ajouter un second mécanisme de récurrence. |
| P2 | Échanges | Deux onglets existent avec filtres et états de lecture ; les échanges liés à une candidature sont distincts des messages visiteurs. | Conserver les deux onglets, afficher les non-lus et résumer personne, sujet, date, extrait. Depuis un message, montrer explicitement les actions possibles et la destination d’une réponse. Relier un entretien au calendrier et au dossier concerné. |
| P2 | Partage | Plusieurs objets possèdent leurs propres liens : vitrine, CV/lettre, disponibilités. | Dans Mes liens, groupes explicites avec objet, état, accès et actions Copier/Ouvrir/Désactiver. Un même style d’actions partout ; rappeler ce que désactiver un lien affecte réellement. |
| P2 | IA et voix | `VoiceTextarea` fournit dictée et coût, mais des champs de texte comme les notes du suivi utilisent encore un textarea simple. | Étendre le même contrôle aux textes longs utiles (notes, résumé, précisions), sans encombrer e-mail, dates et téléphone. Coût près de l’action ; états Enregistrement, Transcription, Proposition prête ; conserver la saisie en cas d’échec. |
| P2 | Aide / points | Aide et confidentialité existent dans SettingsView ; compte et paramètres sont placés en bas de navigation. | Donner accès à l’aide contextuelle depuis les parcours difficiles et au détail du solde depuis les coûts. Expliquer expirations et opérations échouées sans dialogue de confirmation bloquant. |

## Direction visuelle proposée

- Conserver l’identité verte et les fonds clairs ; l’harmoniser plutôt que changer de marque.
- Une couleur principale pour l’action suivante ; boutons secondaires sobres. Rouge réservé aux erreurs et suppressions, jamais au simple coût d’une action.
- En-tête compact : titre, phrase d’aide courte, action principale. Placer les réglages secondaires derrière un bouton identifié.
- Échelle cohérente : titres de page 28–32 px, titres de section 18–20 px, texte courant 15–16 px ; métadonnées plus discrètes, sans rendre les informations importantes minuscules.
- Espacement commun de 8/16/24/32 px ; réduire les empilements de cartes dans des cartes. Ne pas étirer les formulaires courts sur toute la largeur d’un grand écran.
- Bordures des champs visibles au repos, labels permanents, focus distinct. Mesurer les contrastes dans les thèmes réellement disponibles avant validation.
- Badges réservés aux états et informations courtes ; descriptions en texte lisible. Les tableaux/grilles de compétences restent compacts dans les exports.
- États uniformes : chargement, vide, erreur avec reprise, succès discret et modification non enregistrée. Ne pas afficher une page vide sans proposer l’action qui permet de commencer.

## Ordre de réalisation proposé

1. **Navigation et accueil** : nomenclature, groupements, action principale, reprise du dossier ; préserver URLs et données.
2. **Dossier de candidature** : continuité offre/CV/lettre/suivi ; accès directs depuis Mes documents et Candidatures ; clarifier l’enregistrement du suivi.
3. **Composants communs** : en-têtes, champs, boutons, coûts, messages, zones tactiles et modales. Appliquer aux pages existantes.
4. **Vitrine, partage et calendrier** : clarifier version privée/partagée et rendre les disponibilités visibles compréhensibles.
5. **Résilience et finitions** : chargements indépendants, erreurs locales, aide contextuelle, dictée des textes longs, cohérence français/anglais.

## Critères d’acceptation

- Depuis l’accueil, l’utilisateur identifie sans explication comment démarrer ou reprendre une candidature.
- Depuis un dossier, il retrouve CV, lettre, statut, prochaine action et documents exportables sans chercher dans plusieurs menus.
- Une action désactivée a une raison compréhensible ; une panne IA conserve le travail et permet une reprise.
- Avant partage, l’utilisateur voit exactement ce qui sera partagé ; il sait si ses dernières modifications sont visibles.
- Sur mobile, les actions principales et la fermeture des modales restent accessibles ; aucune barre ne masque un champ.
- Clavier : focus visible, ordre logique, navigation des onglets, fermeture et retour du focus des modales. Ne pas considérer ces points comme validés sans essai interactif.
- Vérification visuelle finale sur accueil débutant, accueil actif, dossier avec CV/lettre, longue expérience, liste vide, erreur, vitrine et calendrier, en français/anglais et thèmes disponibles.

## Suivi

- [x] Revue structurelle et ergonomique du code local.
- [x] Proposition de direction visuelle et priorités.
- [ ] Validation visuelle dans une session candidat accessible.
- [x] Premier lot : navigation, accueil et clarification des libellés, réalisé localement.
- [ ] Vérification des parcours et du rendu après modifications.

### Lot 1 — réalisé

- Menu regroupé : Mon parcours, Candidatures et documents, Échanges et disponibilités.
- Action principale « Préparer une candidature » dans le menu et sur l’accueil ; « Dossier en cours » conserve l’accès au travail actuel. Les destinations et les protections de sauvegarde existantes sont conservées.
- Accès distinct « Créer un CV sans offre » sur l’accueil.
- Le guide de démarrage et les détails du profil sont repliés par défaut pour un utilisateur avec des dossiers ou un profil déjà renseigné. Ils restent accessibles ; le guide conserve sa préférence locale de fermeture.
- Activité et prochain entretien restent visibles pour ces utilisateurs. Les rappels existants sont conservés.
- Suppression du bandeau redondant d’analyse en bas de l’accueil ; compteurs et suggestions réunis dans un panneau dépliable.
- Étape de préparation renommée « CV et lettre de motivation ».
- Bibliothèque : compteur de dossiers et explication du regroupement des documents par candidature.
- Zones tactiles des boutons à icône portées à au moins 44 px sur mobile et appareils tactiles ; espace entre les actions des fiches.
- Libellés français/anglais. Pas de migration ni déploiement pour ce lot.

### Suite à réaliser

1. Validation visuelle du lot Documents et candidatures ci-dessous.
2. Validation visuelle de l’harmonisation des formulaires, messages et modales (lot 3).
3. Validation visuelle de la vitrine et des disponibilités partagées (lot 4).
4. Validation du lot 5 ci-dessous, puis revue visuelle des cinq lots avant déploiement.

Validation du lot 1 : contrôle TypeScript et lint ciblé ; le rendu dans une session candidat connectée reste à vérifier. Les cases de validation visuelle restent donc ouvertes.

### Lot 2 — Documents et candidatures, réalisé localement

- Accès « Ouvrir le CV » et « Ouvrir la lettre » sur les dossiers disposant du document. Le chargement réussi ouvre l’étape de vérification et sélectionne le bon document ; un échec de chargement ne déclenche pas ce changement.
- Accès au suivi depuis les dossiers liés à une offre ; bouton de reprise pour les brouillons.
- Suivi présenté en deux blocs distincts avec légendes et indication des modifications non enregistrées : notes/prochaine action et étape de candidature.
- Choix de l’alternative prévue dans l’audit : garder deux sauvegardes clairement séparées. Aucun faux bouton d’enregistrement global reposant sur deux opérations partiellement réussies.
- Après une sauvegarde, indication si l’autre bloc contient encore des changements ; fermeture commune conservant la protection contre la perte de saisie.
- Libellés FR/EN et dispositions adaptées aux petits écrans. Le statut, la prochaine action et l’accès au dossier déjà présents dans Candidatures sont conservés.

Validation : TypeScript, lint ciblé et 25 tests existants (dossiers/suivi). Vérification interactive dans une session connectée encore à faire. Aucune migration, aucun déploiement.

### Lot 3 — composants communs, réalisé localement

- Socle de styles pour les champs du candidat et les formulaires des fenêtres : bordures renforcées, fond lié au thème, labels 14 px, saisie 15 px (16 px sur petit écran), champs et boutons d’au moins 44 px.
- Focus clavier explicite sur champs, boutons et panneaux dépliables ; champs désactivés différenciés.
- Messages d’erreur unifiés par un fond léger, une bordure et une taille de texte commune ; aucun nouveau dialogue bloquant.
- Titres de page et descriptions de fiches harmonisés ; aides à la saisie plus lisibles ; espacement des grilles et retour à la ligne des actions sur petit écran.
- Fermeture des fenêtres communes agrandie à 44 px ; espace réservé dans leur en-tête. Le composant étant partagé, recruteurs et administration bénéficient également de cette amélioration.
- Hauteur des fenêtres de saisie liée à la hauteur disponible et limitation du défilement transmis à l’arrière-plan ; réduction des animations selon la préférence système.
- Les règles ne ciblent pas les classes typographiques des CV/PDF ni des lettres.

Validation technique : TypeScript, lint du composant de fenêtre et analyse syntaxique de la feuille CSS. La revue du contraste réel dans chaque thème, du clavier mobile, des longs formulaires et des rendus connectés reste à effectuer. Aucune migration ni mise en ligne.

### Lot 4 — vitrine, partage et calendrier, réalisé localement

- État explicite dans l’en-tête de préparation : lien inactif, version partagée à jour ou modifications à partager. Comparaison avec le contenu enregistré, y compris les sections masquées.
- La saisie locale non enregistrée est signalée sans prétendre qu’un brouillon est sauvegardé. L’action de partage devient « Mettre à jour le partage » si la version accessible doit changer.
- La fenêtre précise que « Ouvrir le lien » montre la version accessible aux visiteurs ; désactiver le lien ne supprime ni les autres liens ni les rendez-vous.
- Guide du calendrier candidat : disponibilités ponctuelles/récurrentes, catégories, invitation personnelle ou réservation depuis la vitrine. Accès à la vitrine et légende textuelle disponibilité/confirmé/activité.
- Paramètres de contact : chargement visible, erreur orientée utilisateur, possibilité de relancer un chargement raté sans effacer une saisie existante, explication du préavis et des réservations existantes.
- Comportement de réservation inchangé : confirmation automatique depuis la vitrine, règles propres aux invitations conservées.

Validation : TypeScript, lint ciblé et 28 tests existants de vitrine/calendrier. La vérification interactive connectée reste ouverte. Aucune migration ni mise en ligne. Le lot 5 est décrit ci-dessous.

### Lot 5 — résilience et accompagnement, réalisé localement

- Historique et imports : distinction explicite entre une liste vide et une erreur, au lieu de masquer celle-ci. Leurs échecs n’empêchent plus l’ouverture du reste de l’espace, y compris en cas d’exception réseau.
- Rechargement ciblé sans navigation ni réinitialisation de l’éditeur. Les entrées ajoutées localement sont conservées lors de la fusion de la liste restaurée. La gestion des anciens imports reste inaccessible tant que sa liste n’est pas chargée.
- Échec initial du suivi traité localement ; bouton de rechargement sans quitter la page.
- Le profil principal et les dossiers restent des données indispensables : aucun remplacement par un profil ou un dossier vide en cas de panne. Le premier rendu attend encore les lectures ; ce lot n’introduit pas de chargement progressif/streaming.
- Aide dépliable dans la création, la bibliothèque et les candidatures, en français et anglais ; explications du modèle ATS, des documents, du suivi, des rappels et des liens.
- Dictée avec transcription relue dans les notes de candidature et d’étape ; coût affiché par le contrôle vocal existant. Aucun envoi automatique ni génération supplémentaire.

Validation : 23 tests (dont trois nouveaux tests d’authentification et de distinction erreur/liste vide), TypeScript et lint ciblé. Aucun appel IA payant, aucune migration ni mise en ligne. La revue interactive, les scénarios réseau dans le navigateur, la dictée réelle et la vérification visuelle restent à effectuer.

# Audit des saisies et de la dictée — 14 octobre 2026

## Périmètre et méthode

Scan du code des formulaires : parcours candidat, vitrine, documents, calendrier, échanges, puis écrans recruteur et administration. Lecture des champs et de leurs actions voisines : une textarea seule ne signifie pas nécessairement que le microphone manque. Pas de parcours visuel connecté ni d’essai audio dans ce tour. Aucun changement fonctionnel appliqué : ce document propose les choix avant leur réalisation.

## Règle de choix

- Texte narratif : conserver le clavier et proposer la dictée, suivie de contextualisation et relecture.
- Choix unique parmi peu de possibilités : boutons radio ou boutons segmentés ; un interrupteur sert à un état oui/non.
- Plusieurs choix possibles : cases ou boutons à sélection multiple avec état visible.
- Valeur quantitative : nombre avec limites, unité et pas adaptés ; quelques valeurs fréquentes peuvent être proposées.
- Liste extensible : suggestions avec saisie personnelle, plutôt qu’une liste fermée.
- Nom, entreprise, intitulé précis, URL, téléphone, identifiant : conserver la saisie adaptée. Un téléphone ou un identifiant n’est pas un nombre à incrémenter.

## Textes longs : où ajouter ou compléter le microphone

| Zone | Constat actuel | Proposition | Priorité |
|---|---|---|---|
| Mon profil : présentation professionnelle | Textarea sans dictée dédiée | Bouton Dicter, texte relu ajouté au résumé | Haute |
| Expérience : description et notes du formulaire manuel | Champs longs libres ; autre parcours vocal existant | Ajouter la dictée directement dans les champs, sans imposer de quitter l’édition | Haute |
| Formation : détails et notes | Textareas classiques | Dictée facultative | Haute |
| Loisirs : détails ; compétences/certifications : notes | Textareas classiques | Dictée des explications, pas des noms courts | Haute |
| Vitrine : introduction et descriptions des éléments/sections | Champs éditables sans dictée dédiée | Même interaction vocale, limitée à la version préparée ; ne pas modifier le profil source | Haute |
| CV modifiable : résumé et descriptions d’expériences | Textareas classiques | Ajouter des précisions dictées après relecture ; aucune substitution silencieuse du texte existant | Moyenne |
| Lettre de motivation modifiable | Textarea classique | Dicter un ajout ; conserver la génération/régénération comme action distincte | Moyenne |
| Calendrier : notes privées, série récurrente, détails du rendez-vous | Textareas classiques | Micro facultatif ; indiquer clairement privé ou partagé | Haute |
| Préparation d’entretien | Grand champ de préparation sans dictée dédiée | Dicter ses réponses ou ses notes | Moyenne |
| Compte rendu : consignes, rapport modifiable | Dictée déjà présente pour les notes sources, pas pour tous les champs | Compléter les consignes et ajouts au rapport ; ne pas dupliquer le bouton existant des notes sources | Moyenne |
| Échanges : demande de précision et réponse | Textareas classiques | Micro pour rédiger ; envoyer reste une action explicite distincte | Moyenne |
| Recruteur : notes privées sur un candidat | Textarea classique | Dictée facultative | Après parcours candidat |
| Assistance : description et réponse | Textareas classiques | Option ultérieure ; préserver l’accès à l’assistance même si le service IA/points échoue | Basse |

### Déjà couverts : conserver et harmoniser

- `experience-review.tsx` : proposition modifiable et précisions utilisent déjà `VoiceTextarea`.
- `application-tracker.tsx` : notes de candidature et notes d’événement utilisent déjà `VoiceTextarea`.
- `career-workspace.tsx` : consignes du CV et de la lettre disposent déjà du bouton Dicter ou importer un audio.
- `exchange-notes.tsx` : notes sources du compte rendu disposent déjà d’un parcours vocal.
- `recruiter-workspace.tsx` : description du besoin dispose déjà d’une action audio dédiée.

### Exceptions utiles

- Texte d’une offre reçue ou d’un CV importé : privilégier collage/import/lien, pour conserver la source exacte. Une dictée éventuelle doit être nommée « Décrire de mémoire », sans être présentée comme une transcription fidèle du document.
- Aperçu de texte partagé en lecture seule : aucun microphone.
- Texte de transcription en cours de relecture : conserver la saisie et l’enregistrement supplémentaire existants, sans ouvrir un deuxième parcours vocal imbriqué.
- JSON de configuration administrateur : pas de dictée. Un éditeur structuré serait un chantier séparé.
- Motifs administratifs : ne pas transmettre automatiquement ces textes au fournisseur IA ; des catégories fréquentes peuvent aider, mais la justification exacte reste manuelle.
- Message d’un visiteur public : conserver le texte au lancement. Ne pas ajouter un point d’entrée IA anonyme sans politique de coût et d’accès.

## Champs courts : décisions proposées

| Champ | Choix recommandé | Pourquoi / compatibilité |
|---|---|---|
| Expérience : début et fin | Mois + année, avec option Année seule ; interrupteur En poste actuellement | Plus fiable que « janv. 2022 ». Ne pas inventer un mois pour une ancienne date imprécise ; garder une restitution éditable des valeurs non reconnues |
| Formation : début et fin | Année seule par défaut, mois facultatif ; En cours | Éviter la fausse précision ; conserver les données existantes |
| Certification : délivrance et expiration | Sélecteur de date avec précision adaptée, option Sans expiration | Une date absente ne doit pas automatiquement signifier sans expiration |
| Certification : type | Liste Certificat / Licence ou habilitation / Adhésion / Autre | Remplace le champ libre actuel ; Autre conserve les valeurs historiques personnalisées |
| Compétence : catégorie | Suggestions préremplies + catégories existantes + saisie personnelle | Le datalist actuel ne propose que les catégories déjà saisies, donc aide peu au premier usage |
| Nom de compétence ou loisir | Conserver les suggestions et la saisie | Ne pas enfermer les utilisateurs dans un catalogue |
| Rendez-vous : catégorie | Suggestions existantes + quelques exemples, saisie personnelle | Harmoniser créneau simple et série récurrente : la série n’a actuellement pas la liste existante |
| Durée d’entretien | Boutons 15 / 30 / 45 / 60 min + Autre avec champ numérique | Le champ numérique existe déjà ; amélioration de confort, pas correction obligatoire |
| Prochaine action candidat/recruteur | Suggestions Relancer / Préparer l’entretien / Envoyer un document / Autre | Préserver une formulation personnelle et les anciennes valeurs |
| Préférences à communiquer | Choix multiples de contrats et modes de travail, disponibilité guidée, complément libre | Le champ actuel regroupe télétravail, mobilité et contrat dans un texte ; ne pas forcer une classification des anciennes réponses |
| Ville ou lieu | Saisie avec suggestions locales/récentes ; travail à distance séparé si le modèle le prévoit | Pas de liste fermée de villes ; éviter un service externe uniquement pour ce confort |
| Nom, entreprise, école, diplôme, intitulé du poste | Conserver le texte ; autocomplétion de valeurs existantes possible | Trop de variations pour une liste fermée fiable |
| E-mail, téléphone, LinkedIn, URL | Conserver les champs spécialisés | Clavier approprié, pas de sélecteur numérique ni micro par défaut |
| Référence de certification | Texte libre | Peut contenir lettres, tirets et zéros initiaux |
| Recherche et nom de dossier | Texte court | La saisie directe reste plus rapide |

### Déjà bien structurés

Permis de conduire, type de loisir, visibilité des expériences, langues/thèmes, statuts des candidatures/offres, jours récurrents, horaires, préavis, quotas de réservation et rémunération : garder les contrôles existants. Les montants et durées utilisent déjà des nombres ; devises/périodes des listes ; visibilité et autorisations des choix booléens. Ne pas remplacer une case de consentement par un interrupteur ambigu.

## Contextualisation : point technique à compléter

`VoiceTextarea` réutilise `VoiceExperienceDialog`, avec relecture et ajout au texte existant. Le flux `/api/transcribe` possède une contextualisation, mais son appel actuel transmet essentiellement la transcription ; l’intitulé du champ n’est pas un contexte métier explicite transmis au traitement.

Avant généralisation :

1. Définir des contextes limités : résumé professionnel, expérience, formation, loisir, note privée, rendez-vous, message, consigne de document.
2. Transmettre seulement le contexte nécessaire. Ne pas envoyer automatiquement tout le profil ou tout l’échange.
3. Corriger la langue et les termes, sans inventer de compétence, de diplôme, de résultat ou d’engagement. Conserver la version brute si la contextualisation échoue.
4. Afficher le coût courant à côté du micro, sans confirmation modale de facturation. Ouvrir le micro ne déclenche pas de débit.
5. Relire puis appliquer explicitement. Ajouter est le comportement par défaut ; remplacer une sélection demanderait une action distincte et explicite.
6. Préserver limites de caractères, annulation, texte déjà saisi, récupération après interruption et distinction privé/partagé.
7. Ne pas envoyer de message, publier un profil ou enregistrer un rendez-vous à la fin de la transcription.

Les formulaires manuels utilisent parfois `FormData` et des champs non contrôlés. La conversion doit conserver `name`, la valeur soumise et la détection des modifications ; remplacer uniquement la balise par un composant visuel ne suffit pas.

## Ordre d’implémentation conseillé

- [ ] Lot 1 : contextes de dictée communs, résumé du profil, formulaires expérience/formation/loisirs et vitrine.
- [ ] Lot 2 : dates du parcours, type de certification et suggestions de catégories ; préserver les formats historiques.
- [ ] Lot 3 : calendrier, CV/lettre modifiables, préparation d’entretien et échanges.
- [ ] Lot 4 : compléments recruteur et préférences guidées, sans réactiver les accès recruteur masqués.

Pas de transformation systématique : chaque remplacement doit réduire l’effort sans supprimer une possibilité utile de saisie.

# Revue globale UI/UX — 14 octobre 2026

## Conclusion et limites

Des améliorations utiles subsistent, surtout dans la conservation des saisies et les retours après action. Aucune nouvelle refonte graphique générale n’est justifiée par cette revue.

Audit statique transversal des principales pages et composants : accueil/connexion, espace candidat, documents/candidatures, vitrine et contact public, calendrier, échanges, assistance, points, administration et navigation recruteur. Lecture des rapports précédents pour ne pas présenter comme nouveaux les problèmes déjà corrigés. Revue de la logique React et des styles responsive ; pas une inspection exhaustive de chaque branche d’exécution.

Tentative d’ouverture de http://localhost:3000 : ERR_CONNECTION_REFUSED. Aucun navigateur connecté disponible dans les surfaces accessibles. Aucun parcours authentifié, rendu mobile, contraste mesuré, export visuel ou essai de dictée validé pendant cette revue. Les scénarios ci-dessous sont déduits du code et restent à reproduire dans le navigateur. Aucun code fonctionnel, donnée, réglage ou migration modifié.

## Améliorations prioritaires

### 1. Conserver les saisies lors du changement de mode du calendrier — priorité haute

Sources : `components/calendar-forms.tsx`, `EntryForm` ; `components/calendar-recurring-form.tsx`.

Le passage « Répéter sur plusieurs jours » remplace le formulaire simple par `CalendarRecurringForm`, auquel seule la date de début est transmise. La durée repart à 60 minutes, la catégorie n’est pas préremplie et les notes non contrôlées du formulaire simple disparaissent avec son démontage. Au retour, les paramètres propres à la série sont également perdus.

Proposition : un brouillon commun aux deux modes pour date/heure, durée, catégorie et notes ; conserver séparément les jours/exclusions de la série. Changer de mode doit être une exploration réversible. En cas d’incompatibilité, expliquer les champs non repris plutôt que les effacer silencieusement.

Validation : saisir des notes et une catégorie, définir 45 minutes, passer en série puis revenir ; aucune saisie perdue. Vérifier aussi la fermeture volontaire du brouillon et la création effective de la série.

### 2. Protéger le message d’un visiteur sur un profil partagé — priorité haute

Source : `components/profile-contact-actions.tsx`.

Le formulaire utilise des champs non contrôlés et disparaît lorsque `mode` devient null. Fermer par la croix, Échap ou le bouton Fermer efface le message et les coordonnées. La fermeture est bloquée pendant l’envoi, mais pas lorsque le visiteur a commencé à rédiger.

Proposition : conserver le brouillon en mémoire lors d’une fermeture/réouverture ; proposer de l’abandonner explicitement si nécessaire. Ne pas enregistrer automatiquement les coordonnées d’un visiteur dans le stockage persistant. Un succès peut vider le brouillon, un échec doit le garder.

Validation : écrire un long message, fermer par chacun des moyens disponibles puis rouvrir ; retrouver le texte. Ne pas envoyer ni réserver automatiquement lors de la réouverture.

### 3. Expliquer la limite IA réellement atteinte — priorité haute

Sources : `lib/ai/controller.ts`, `components/admin-ai-allowance.tsx`, `components/points-wallet.tsx`, traduction de `user_budget`.

La nouvelle administration permet bien de régler les plafonds. Le message candidat distingue désormais la limite interne du solde fournisseur, mais le refus reste générique : il ne précise ni tentatives/tokens, ni consommation courante, ni prochaine disponibilité estimée. Un utilisateur avec des points disponibles peut encore penser que son solde est défectueux.

Proposition : en cas de blocage, un encart près de l’action indiquant « Limite de tentatives atteinte » ou « Limite de tokens réservés atteinte », les valeurs utilisées/autorisées et une reprise estimée si elle est calculable. Lien vers l’assistance et maintien des actions manuelles/export. Aucun pop-up de confirmation de coût. Les détails techniques peuvent rester repliés.

Cela nécessite des données serveur supplémentaires : ne pas déduire le compteur du portefeuille de points. Calculer la reprise pour le volume demandé sur la fenêtre glissante, sans annoncer arbitrairement minuit ni garantir un horaire si d’autres opérations peuvent consommer le quota.

Validation : épuisement de chaque plafond séparément, points encore disponibles, texte spécifique et absence d’heure inventée.

## Ajustements utiles ensuite

### 4. Retenter le chargement du lien de vitrine sur place — priorité moyenne

Source : `components/profile-share-panel.tsx`, chargement initial et `save`.

Après échec du chargement initial, le message dit « Réessayez », sans bouton de rechargement dédié. Le composant peut aussi afficher « Aucun lien activé » parce que `row` est null alors que son état est simplement inconnu. Après une action non confirmée, il demande de fermer puis actualiser, ce qui ajoute des manipulations et peut inquiéter sur les modifications préparées.

Proposition : état distinct « État du lien indisponible », bouton Réessayer local, conservation du brouillon. Après une réponse réseau ambiguë, proposer « Vérifier l’état du lien » avant de répéter la mutation ; réconcilier la révision serveur sans écraser la préparation.

Validation : échec réseau initial puis reprise ; un lien existant ne doit jamais être présenté comme inexistant uniquement à cause d’un problème de chargement.

### 5. Rendre visible immédiatement le résultat retrouvé dans Mes points — priorité moyenne

Source : `components/points-wallet.tsx`, `recover`, section « Résultat conservé ».

« Voir le résultat » insère le contenu après tout l’historique, sans déplacement du focus ni défilement. Sur une longue liste, le clic peut sembler sans effet. Le bouton n’a pas d’état de chargement propre ; plusieurs clics peuvent lancer plusieurs lectures et afficher la réponse arrivée en dernier.

Proposition : ouvrir le résultat dans une fenêtre accessible, ou le montrer juste sous l’opération choisie. Afficher « Chargement… » sur cette opération, annoncer l’échec à proximité et ignorer les réponses dépassées. Conserver le téléchargement et restituer le focus à la fermeture. Présenter un résumé lisible pour les résultats structurés, avec le contenu brut en option plutôt qu’un JSON imposé.

Validation : historique long, réseau lent, deux résultats sélectionnés successivement ; résultat clairement rattaché à la bonne opération et accessible au clavier.

### 6. Garder les repères de navigation dans l’assistance — priorité moyenne

Sources : `app/support/page.tsx`, `components/request-center.tsx`, `app/layout.tsx` ; comparaison avec les redirections de `app/points/page.tsx` et `app/exchanges/page.tsx`.

L’assistance affiche directement `RequestCenter`, sans le menu de l’espace candidat/recruteur. Elle propose un lien Career Studio, mais le passage donne encore l’impression de quitter son espace. Les pages Points et Échanges ont déjà été intégrées au cadre de travail.

Proposition : intégrer les demandes d’assistance dans le même cadre selon le type de compte. Préserver les liens directs vers une demande, les paramètres de demande de points/signalement et la protection des réponses non envoyées. L’assistance doit rester accessible lorsque les fonctions IA échouent.

Validation : ouvrir une réponse depuis sa notification, retrouver le menu, la bonne demande et le bon espace ; navigation avec un message non envoyé protégée.

## Petites corrections de cohérence, sans nouveau chantier

- `components/login-content.tsx` : le bouton supérieur dit « S’inscrire » même en mode privé, alors que le bouton principal dit « Demander une invitation ». Harmoniser le libellé selon l’ouverture du site.
- `components/document-library.tsx`, `EvaluatedOfferPicker` : séparateur visible encodé `Â·` devant le score. Remplacer par le caractère correct.
- `components/career-workspace.tsx`, `nameOpenApplication` / `nameFromHistory` : erreurs de nommage encore affichées avec `window.alert`. Préférer un message près du nom et une action Réessayer. Garder les confirmations nécessaires aux suppressions/pertes de saisie.
- `components/request-center.tsx` : le message d’échec destiné à un utilisateur mentionne une migration. Réserver ce diagnostic à l’administration ; proposer au candidat une explication et Réessayer.
- Administration des points : `PointsAdmin` dans `components/points-wallet.tsx` demande encore un identifiant Supabase alors que `AdminUsers` permet déjà de rechercher un compte. Orienter les opérations courantes vers la fiche existante ; ne pas créer un troisième outil d’attribution.

## Éléments à conserver

Les corrections des revues précédentes sont présentes : récupération vocale protégée avant navigation, compensation du Retour navigateur, saisie conservée après échec de renommage, synchronisation des messages non lus. Pas de raison de refaire ces chantiers.

Conserver également : accueil pédagogique avec exemples fictifs, guide de démarrage par objectif, accès directs au CV et à la lettre, distinction entre préparation et version partagée, aperçus avant transmission, fuseau horaire explicite dans le calendrier, aperçu des séries et exclusions, confirmations des actions administratives sensibles, bordures/focus et règles responsive déjà ajoutées.

Le rapport `audit-saisies-et-dictee-2026-10-14.md` reste un backlog distinct : dictée contextualisée des textes longs et dates mieux guidées. Ces propositions ne sont pas des découvertes de cette revue et ne nécessitent pas de transformer chaque champ en contrôle complexe.

## Ordre conseillé

1. Préserver les brouillons du calendrier et du contact public.
2. Clarifier les refus IA et permettre la reprise locale du chargement du lien.
3. Rendre les résultats de points immédiatement visibles ; intégrer l’assistance.
4. Appliquer les petites corrections de vocabulaire/encodage dans les mêmes zones.

Avant toute nouvelle refonte graphique, observer les parcours réels en session connectée : desktop, petit écran, zoom 200 %, navigation clavier et thèmes clair/sombre. Le code responsive ne constitue pas à lui seul une validation visuelle. Aucun besoin démontré d’ajouter des couleurs, des tableaux de bord ou des fonctionnalités supplémentaires uniquement pour enrichir l’interface.

## Mise en œuvre — 14 octobre 2026

- Calendrier : les deux formulaires restent montés ; durée, catégorie, notes et début sont partagés, jours et exclusions sont conservés entre les modes.
- Contact public : le brouillon reste en mémoire à la fermeture, sans stockage persistant des coordonnées.
- IA : migration `20261115100000_ai_allowance_feedback.sql` préparée pour distinguer les plafonds et calculer une reprise estimée pour la réservation demandée. Message de repli si la migration n’est pas encore appliquée.
- Vitrine : état inconnu distinct du lien désactivé, vérification locale et réconciliation de la révision sans écraser la préparation.
- Points : résultat dans une fenêtre avec chargement, erreur, résumé lorsqu’il est disponible, texte complet, téléchargement et retour du focus. Les réponses dépassées sont ignorées.
- Assistance : intégration au cadre candidat/recruteur, conservation des liens directs et protection de la saisie avant navigation interne.
- Libellé d’invitation, séparateur de score, erreurs de nommage non modales et orientation vers la gestion des points par compte corrigés.

Validation : 15 tests ciblés réussis (quotas, navigation, récurrence et récupération). Pas de migration distante appliquée, pas de déploiement, pas de validation visuelle connectée dans cette intervention.

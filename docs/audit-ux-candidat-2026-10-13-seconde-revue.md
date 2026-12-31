# Seconde revue UX — après les cinq lots

13 octobre 2026. Audit du code local actuel, sans modification fonctionnelle. Pas de session candidat parcourue ni de validation visuelle lors de cette revue : les points de rendu ci-dessous sont à confirmer dans le navigateur. Les défauts de logique sont fondés sur les chemins de code indiqués, sans prétendre qu’ils ont été reproduits en production.

## Conclusion

Une nouvelle refonte graphique n’est pas justifiée. Les gains les plus utiles concernent la préservation du travail, la stabilité de la navigation et la transparence des actions. Certaines améliorations récentes nécessitent encore des ajustements ; le fait d’avoir terminé les cinq lots ne constitue pas une validation complète du parcours.

## Corrections prioritaires

### 1. Préserver la préparation de vitrine lors d’un changement de langue — priorité haute

Preuve : dans `components/member-directory.tsx`, l’effet de chargement dépend de `fr` et `data`, puis réinitialise `editing`, les sections masquées et la prévisualisation avec la version serveur. Cette réinitialisation ne passe pas par la confirmation de sortie du brouillon.

Conséquence : une actualisation de ces dépendances peut remplacer les modifications en cours, alors que l’utilisateur n’a pas choisi de les abandonner.

Proposition : séparer chargement des données et langue d’affichage. Initialiser l’éditeur à l’ouverture explicite, après partage confirmé ou après abandon accepté. Ne jamais remplacer un éditeur modifié lors d’une actualisation silencieuse. Un brouillon privé sauvegardable serait utile dans un second temps, avec une politique de conservation explicite.

Acceptation : modifier titre et sections, changer FR/EN ; aucune saisie ni sélection ne doit changer.

### 2. Vérifier la sortie avant de modifier le dossier courant — priorité haute

Preuve : `startOfferAnalysis` appelle `startNewApplication()` avant `setView("create")` dans `components/career-workspace.tsx`. Or la confirmation `workspace-before-navigate` se produit dans `setView`, dans `hooks/use-workspace-navigation.ts`. Le bouton du menu ferme également le menu mobile après cet appel, même si la navigation est refusée.

Conséquence : après « Rester sur cette page », le dossier courant peut déjà avoir été remplacé en mémoire et le menu fermé. Ce constat ne prouve pas une suppression du dossier enregistré, mais l’état de navigation devient surprenant.

Proposition : une seule opération de navigation, qui vérifie d’abord les saisies, puis change le dossier, l’étape et la vue seulement si la sortie est acceptée.

Acceptation : depuis une vitrine modifiée, cliquer « Préparer une candidature », refuser la sortie ; dossier, route, préparation et menu doivent rester inchangés.

### 3. Conserver le document consulté et le contexte des listes — priorité moyenne

Preuve : `lib/career/navigation.ts` conserve vue, étape et dossier, mais pas `outputTab`. Le choix CV/lettre est une variable d’état ; `showApplication` choisit son onglet selon les documents présents. Les filtres de `DocumentLibrary` sont également locaux au composant.

Conséquence : actualiser une lettre peut afficher le CV ; revenir à Mes documents peut perdre recherche et filtre.

Proposition : conserver CV/lettre dans la route ; conserver recherche, type et tri lors des allers-retours. L’URL peut porter ces paramètres sans inclure le contenu des documents.

Acceptation : ouvrir une lettre, actualiser, puis revenir à la recherche d’origine ; retrouver l’onglet et la liste attendus.

### 4. Distinguer prix inconnu et fonctionnalité gratuite — priorité moyenne

Preuve : `PointCost` dans `components/points-wallet.tsx` ne rend rien tant que les tarifs ne sont pas chargés, ou si la lecture échoue. Les boutons de génération n’attendent pas nécessairement ce chargement.

Conséquence : une action facturée peut apparaître sans coût, contrairement à la promesse d’information préalable. Le contrôle serveur des points n’est pas remis en cause par ce constat.

Proposition : état discret « Tarif en cours de chargement », puis « Tarif indisponible — Réessayer ». Pour les actions payantes, attendre un tarif connu avant lancement, sans confirmation modale. Distinguer explicitement le mode points désactivé d’un tarif non chargé.

Acceptation : simuler un échec de `/api/points` ; l’utilisateur ne doit pas confondre absence d’information et gratuité.

## Ajustements utiles mais secondaires

### 5. Rechargements et erreurs plus cohérents

Preuves : `ProfileContactSettings` ne remet pas son erreur à zéro au début d’une nouvelle tentative et n’a pas d’état de rechargement dédié. `ProfileMessagesInbox` conserve une consigne de vérification de migration dans son message utilisateur. Plusieurs `window.alert` restent dans l’ouverture des dossiers et les imports.

Proposition : retour immédiat « Rechargement… », bouton temporairement désactivé, erreurs locales avec action de reprise. Retirer les consignes techniques de l’espace candidat. Garder les confirmations utiles pour supprimer définitivement ou abandonner une saisie.

### 6. Alléger les aides récurrentes et garder la fermeture accessible

Preuves : le nouveau guide du calendrier est toujours déployé. La croix de `DialogContent` est positionnée en absolu dans des fenêtres dont certaines font défiler tout le contenu (`calendar-dialog`, `profile-share-dialog`). Son agrandissement à 44 px ne garantit pas qu’elle reste visible pendant le défilement.

Proposition : guide du calendrier repliable après découverte ; bandeau de fermeture fixe dans la fenêtre, corps seul défilant, pied d’actions distinct. Vérifier le résultat à 200 % de zoom et avec clavier mobile ouvert avant de modifier toutes les fenêtres.

## Ce qu’il est préférable de conserver

- Menu organisé en groupes et distinction nouveau dossier/dossier courant.
- Accès directs au CV et à la lettre ; modèle ATS simple.
- Coûts discrets, sans pop-up d’achat systématique.
- Sections de suivi explicitement séparées tant qu’un enregistrement global atomique n’existe pas.
- Contrôle des informations partagées et messages reçus dans Mes échanges.
- Couleurs actuelles : pas d’ajout de couleurs ou de badges sans signification.

## Vérifications visuelles encore nécessaires

Comparer les écrans réels en français/anglais, thèmes disponibles, mobile et zoom 200 %. Vérifier contraste, débordements, focus après navigation, fenêtres longues et textes de boutons. Le code seul ne suffit pas à certifier ces points. Les recommandations ne doivent pas servir à déclarer une conformité d’accessibilité.

## Ordre recommandé

1. Préservation du brouillon de vitrine et navigation atomique.
2. Retour exact au document et à la liste ; disponibilité du tarif.
3. États de reprise et fenêtres longues, après vérification visuelle.

Aucun nouveau grand chantier fonctionnel proposé. Aucun code produit modifié lors de cette revue.


## Mise en œuvre — 14 octobre 2026

Les six points ont reçu des corrections locales :

- [x] Vitrine : le chargement ne dépend plus de la langue ni des données du profil ; une réponse reçue ne remplace pas une préparation déjà ouverte.
- [x] Navigation : confirmation avant création du dossier ; refus sans changement de dossier ni fermeture du menu mobile.
- [x] Documents : onglet CV/lettre dans l’URL, restauré avec le dossier. Recherche, filtre et tri conservés en mémoire dans l’espace pendant les allers-retours (pas après fermeture/rechargement complet).
- [x] Tarifs : états de chargement, indisponibilité et points désactivés distincts ; reprise depuis une note discrète. Le contrôle de tarif avant appel IA est conservé et rejette également les prix négatifs.
- [x] Reprise : chargement explicite des messages et des paramètres de contact, commandes désactivées pendant la requête, consigne technique retirée. Erreurs d’ouverture et de suppression affichées dans l’espace sans alerte native.
- [x] Fenêtres : guide du calendrier repliable ; défilement interne dans les dialogues calendrier/partage/contact. En-tête et croix restent hors du corps défilant ; pied « Fermer » séparé pour le partage et le contact. Autres fenêtres inchangées.

Vérifications : 23 tests ciblés applications/points réussis, avec nouveaux cas de reprise de lettre et d’indisponibilité du tarif. Vérifications TypeScript, ESLint ciblé et syntaxe CSS réussies. La validation visuelle en session connectée, notamment à 200 % de zoom et avec clavier mobile, reste à faire ; elle n’est pas présentée comme réalisée. Aucun déploiement ni migration requis par ces changements.

# Pilotage du budget IA

## Mise en service

Appliquer `20261021090000_ai_budget_controls.sql` (`npm run db:push:dry`, puis `npm run db:push`). Les nouveaux appels IA nécessitent cette migration. Aucun appel payant ni changement de clé n'est effectué par son application.

Ouvrir **Administration → Pilotage du service → Budget et accès IA** (`/admin/budget`). Valeurs initiales : **manuel**, enveloppe offerte **200 USD/mois**, alerte **100 USD consommés**, aucune pause et aucun tarif modèle prérempli. Aucun plafond fixe de 500 USD n'est appliqué aux achats.

Renseigner les tarifs réels des modèles utilisés. Les lignes sans tarif sont signalées ; leur coût n'est pas inventé. Le mode manuel autorise ces appels et les comptabilise comme non chiffrés. Il n'est donc pas possible de considérer le total affiché comme complet tant que des tarifs manquent. Le mode automatique refuse les nouvelles opérations financées même partiellement par des points offerts sans tarif, sauf exception Autoriser.

## Commandes et priorités

- Manuel : les seuils financiers ne bloquent jamais automatiquement. Les boutons suspendent les futurs appels pour les points offerts ou tous les utilisateurs sauf exceptions. Le motif est obligatoire.
- Automatique : admission sous verrou commun à tous les serveurs ; si la prochaine estimation ferait dépasser l'enveloppe offerte, le périmètre choisi est mis en pause et l'action journalisée. Le seuil concerne les points offerts, même si l'administrateur choisit de suspendre toute l'IA.
- Revenir au mode manuel conserve la pause existante. « Lever la pause budgétaire » est une décision distincte. En automatique, le prochain appel peut redéclencher la pause si le budget reste insuffisant.
- Règle individuelle : Autoriser contourne les seules restrictions budgétaires, Suspendre refuse l'IA pour ce compte, Revenir à la règle générale retire l'exception. Ces règles ne contournent ni la maintenance d'urgence existante, ni les comptes suspendus/supprimés, ni les quotas techniques.
- Les commandes rapides utilisent la politique enregistrée, pas les modifications non enregistrées du formulaire. Toute modification concurrente invalide la version et doit être revue après actualisation.
- Une pause reste en place au changement de mois jusqu'à une décision explicite. Le compteur du nouveau mois repart à zéro. Mois civil UTC.

Les alertes apparaissent à l'ouverture/actualisation de cette page, sans e-mail, push ni ordonnanceur. Ce n'est pas une surveillance en arrière-plan.

## Origine des points

`points_lots.funding` vaut `offered` par défaut : bienvenue, gestes commerciaux et lots existants. Lors de la future intégration de paiement, seul le traitement serveur d'un paiement vérifié devra créer un lot `purchased`. Il n'existe pas de commande pour transformer artificiellement un compte en payant.

Avant chaque tentative, SQL lit les allocations réelles de l'opération réservée, vérifie son propriétaire et répartit l'estimation au prorata des points offerts/achetés. Aucune déclaration du navigateur n'est utilisée. Une opération sans points (facturation désactivée ou nommage automatique) relève des offerts. Les appels de contextualisation inclus dans la transcription héritent de la même allocation.

Une pause des offerts refuse aussi une opération mixte. Le système ne change pas silencieusement l'ordre d'utilisation des lots. Une exception individuelle peut autoriser le compte. Une opération entièrement financée par un lot acheté n'est pas bloquée par une pause des seuls offerts.

## Ce que mesure le suivi

Il s'agit d'**estimations prévisionnelles cumulées**, pas d'une facture, d'un solde fournisseur, de revenus ni d'une mesure de marge.

- Texte : octets UTF-8 des prompts utilisés comme estimation prudente du nombre de tokens d'entrée, plus le plafond de sortie ; tarifs configurés par million de tokens. Ce n'est pas le décompte réel retourné par le fournisseur.
- Audio : durée mesurée × estimation de prix par minute configurée. Pour un fournisseur facturant l'audio en tokens, convertir prudemment et vérifier sur les factures ; ce taux peut sous-estimer la dépense.
- Modèles compatibles : identifiant du fournisseur = origine HTTPS de l'API (exemple fictif `https://api.example.test`), afin de séparer leurs tarifs.
- Chaque nouvelle tentative/fallback est enregistrée avant envoi, y compris les chemins à clé unique. Les échecs restent comptés : le fournisseur peut les facturer. Un abandon entre admission et envoi peut surévaluer légèrement l'estimation.
- Les tarifs modifiés affectent seulement les futurs appels. Les coûts passés sans tarif ne sont pas reconstitués. Aucun historique antérieur à cette migration n'est importé.
- Une opération refusée avant envoi ne consomme pas de points ; la réservation est restituée par le mécanisme existant. Un texte déjà transcrit peut rester facturé même si sa contextualisation ultérieure échoue, conformément au parcours vocal existant.
- Les points et les estimations fournisseur sont des comptes distincts. Le plafond automatique porte sur cette estimation, sans garantie absolue sur la facture réelle du fournisseur.

## Données et sécurité

Les tables sont privées avec RLS, sans accès direct aux comptes ordinaires. Les mutations passent par le serveur et une vérification administrateur en base. Les totaux mensuels et compteurs de modèles sans tarif ne contiennent pas d'identifiant utilisateur, de texte, d'audio ou de clé. Les règles individuelles sont supprimées avec le compte ; les décisions sont intégrées au journal administratif existant. Les agrégats mensuels restent disponibles après effacement des comptes ; l'interface affiche les 12 derniers mois enregistrés.

## Vérifications

`tests/ai-budget-controls.test.ts` : valeurs initiales, validation, isolation des requêtes concurrentes, modèle de fallback réellement contrôlé, transcription interrompue avant envoi.

`tests/ai-budget-controls.integration.sql` : base locale isolée avec comptes fictifs et rollback, dépassement manuel, pause automatique persistante, exceptions, suspensions prioritaires, distinction offert/acheté/mixte, restitution des points, éditions concurrentes refusées, accès directs interdits.

À faire avant un usage financier réel : renseigner et valider les tarifs, comparer les estimations aux tableaux de bord fournisseurs. L'intégration des paiements et le rapprochement avec les factures restent séparés.

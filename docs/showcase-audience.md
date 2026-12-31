# Statistiques privées de la vitrine

## Activation
1. Appliquer `supabase/migrations/20261115120000_showcase_audience.sql`. Cette migration nécessite Supabase Cron (`pg_cron`) et programme la purge toutes les 15 minutes. Vérifier que le job `showcase-audience-retention` est actif et ses exécutions réussies.
2. Revoir la notice `/privacy#showcase-audience` et documenter la base légale, la proportionnalité et les possibilités d’opposition. Ne pas revendiquer une certification CNIL : le partage de statistiques avec les propriétaires mérite une évaluation spécifique de l’exemption applicable.
3. Mettre `SHOWCASE_ANALYTICS_ENABLED: "true"` dans la configuration Cloud Run, puis reconstruire et redéployer. Sans activation, aucun événement n’est collecté. Aucun rattrapage historique.
4. Dans Ma vitrine professionnelle, ouvrir « Statistiques de ma vitrine ». Le panneau est réservé à l’espace authentifié. GET ignore tout identifiant de propriétaire fourni par le navigateur et utilise exclusivement l’identité de session. Aucun accès direct aux tables pour anon/authenticated.

## Géographie facultative
Installer une base City MMDB compatible (par exemple GeoLite2 City, sous licence du fournisseur) dans un volume serveur privé en lecture seule, hors `public/`. Définir `SHOWCASE_GEOIP_PATH` sur son chemin absolu. La base n’est pas incluse ni téléchargée automatiquement et doit être tenue à jour conformément à sa licence.
Configurer `SHOWCASE_GEOIP_HEADER` et `SHOWCASE_GEOIP_INDEX` (index zéro dans la chaîne séparée par virgules) seulement après vérification de la chaîne de proxy : la valeur sélectionnée doit être fournie par le proxy, pas choisie par le visiteur. Ne pas prendre aveuglément la première IP de X-Forwarded-For. Un changement de proxy nécessite de revalider ce réglage. Sans chemin, en-tête et index valides, aucune localisation. Sans fichier lisible ou adresse reconnue, compteur conservé, zone inconnue. Cloud Run ne fournit pas automatiquement une ville fiable.
Le lecteur maxmind fonctionne localement, ne transmet aucune IP à un tiers, et ne conserve ni IP ni coordonnées GPS dans les tables. Les en-têtes client de pays/ville ne sont jamais utilisés. Les lieux comptant moins de 5 consultations sur la période sont regroupés avant la réponse API (seuil de consultations, pas de personnes uniques).

## Isolation et limites
- Ajout de composants et endpoints distincts ; aucune modification des données de profil, de partage, messages ou réservations. Les clics sont observés sans empêcher leurs actions.
- Une consultation par chargement visible, un clic de chaque type par chargement. Les visites répétées comptent : aucune estimation de personnes uniques, cookie de mesure, stockage local, empreinte ou suivi entre pages.
- Les propres visites sont exclues si la session propriétaire est reconnue ; déconnecté, impossible de le reconnaître. Les robots connus, DNT et GPC sont exclus ; ce n’est pas un filtre anti-fraude exhaustif.
- Tickets signés de 15 minutes ; reçus à usage unique empêchant les doublons réseau. Les compteurs sont agrégés atomiquement en SQL. Les reçus ne contiennent que nonce aléatoire, référence du profil et expiration ; purge à expiration plus délai du job (15 minutes max).
- Compteurs journaliers (Europe/Paris), conservés 90 jours. Cascade à la suppression du profil partagé. Pas d’heure de visite individuelle, IP, compte visiteur, navigateur ou référent conservé. Les logs techniques d’hébergement suivent leur politique distincte.
- Les boutons mesurent des clics et non des téléchargements terminés, messages envoyés ou rendez-vous confirmés. Une erreur de collecte est silencieuse pour le visiteur.
- Désactiver `SHOWCASE_ANALYTICS_ENABLED` arrête la collecte sans toucher aux fonctionnalités de base.

## Vérification
Tests unitaires : `node --experimental-strip-types --test tests/showcase-analytics.test.ts`.
Tests SQL à exécuter sur une base de test après les migrations : `tests/showcase-audience.integration.sql` (transaction annulée).
Tester une vitrine active dans une session visiteur et comparer le panneau propriétaire ; vérifier propriétaire connecté exclu, lien désactivé non compté, refus de GET sans session, DNT/GPC, clics, panne réseau indépendante et purge cron. Les statistiques sont des indicateurs approximatifs, pas une preuve d’identité ni un relevé de tous les visiteurs.


## Correction du graphique avec des consultations
Le champ API `days` contient exclusivement la série quotidienne ; `periodDays` contient la période sélectionnée (7/30/90). L’ancienne réponse écrasait la série avec un nombre et provoquait une exception `days.map` lorsque les consultations étaient non nulles. Le serveur construit et valide désormais la réponse via un schéma partagé, le client la valide avant affichage, et une frontière d’erreur locale empêche un échec de rendu du panneau de remplacer la vitrine. Les tests couvrent les périodes, les données non vides et les réponses invalides. Aucune migration SQL pour cette correction.


## Diagnostic IP temporaire distinct (optionnel)
Les garanties « sans IP enregistrée » ci-dessus concernent les compteurs agrégés. Le diagnostic séparé enregistre des données personnelles : IP et date de consultation. Ne pas le présenter comme anonyme ni comme automatiquement exempté de consentement. Documenter sa nécessité, proportionnalité et base légale, informer les visiteurs et respecter leurs droits avant activation. Une IP n’est ni l’identité d’une personne ni une localisation fiable.

- Appliquer `20261115130000_showcase_temporary_ip.sql`, puis `20261115140000_showcase_ip_manual_retention.sql`. La seconde migration désactive le cron IP et retire les expirations, sans supprimer les lignes restantes. Les lignes déjà purgées ne sont pas récupérables.
- La source `SHOWCASE_GEOIP_HEADER` / `SHOWCASE_GEOIP_INDEX` doit être vérifiée dans la chaîne réelle de proxy. Pas de valeur par défaut ni d’inférence automatique de l’adresse d’origine. La base MMDB n’est pas nécessaire pour le diagnostic IP.
- Configurer `SHOWCASE_IP_CAPTURE_ENABLED: "true"`. La collecte générale `SHOWCASE_ANALYTICS_ENABLED` doit également être active. `SHOWCASE_IP_CAPTURE_UNTIL` est facultatif : absent/vide, aucun arrêt programmé ; renseigné, utiliser une date future ISO 8601 avec fuseau. Une date invalide ou passée arrête la collecte.
- Un seul enregistrement par consultation signée ; clics PDF/message/réservation non enregistrés dans cette table. Exclusion propriétaire connecté, bots reconnaissables, DNT/GPC identique aux compteurs.
- Visibilité : propriétaire authentifié uniquement ; GET utilise sa session, jamais un profil fourni par le navigateur. Tableau limité aux 100 consultations les plus récentes, sans export. Effacement immédiat disponible, protégé par vérification d’origine et session.
- Suppression manuelle : aucune purge automatique des IP. Le propriétaire doit définir et respecter une durée de conservation adaptée ; le fonctionnement technique ne justifie pas une conservation illimitée. Le bouton efface toutes ses IP, y compris celles au-delà des 100 affichées. La suppression de la vitrine les supprime également. Les sauvegardes et logs ont leur propre politique.
- Désactiver `SHOWCASE_IP_CAPTURE_ENABLED` arrête les nouveaux enregistrements. Utiliser le bouton d’effacement pour supprimer immédiatement l’existant, les données restent sinon conservées. L’arrêt de collecte ne supprime aucune IP existante.
- Les statistiques générales continuent de fonctionner si la migration IP manque ; seul le diagnostic échoue localement. Le site public ne reçoit jamais la liste d’IP.
- Vérification SQL dédiée : `tests/showcase-temporary-ip.integration.sql`, sur base de test, transaction annulée.

## Diagnostic d’une collecte vide
Le compteur général peut fonctionner sans collecte IP. Le panneau indique séparément les flags/date, la présence du réglage de proxy et si ce réglage fournit une IP valide sur la requête du propriétaire. Ce dernier contrôle ne garantit pas à lui seul que la source est fiable : vérifier la chaîne d’ingress avant de configurer son index. Ne pas choisir arbitrairement la première adresse X-Forwarded-For.

La configuration locale de déploiement active désormais le flag IP, mais ne renseigne volontairement pas de proxy non vérifié. Après configuration de la source, appliquer les migrations et redéployer. Tester depuis une session déconnectée du propriétaire, sans DNT/GPC. Le même PC est utilisable ; une session propriétaire reconnue est exclue. Les erreurs RPC IP sont journalisées sans IP ni contenu du visiteur, avec un code de base de données uniquement.

# Présence dans l’administration

Appliquer `supabase/migrations/20261110090000_account_presence.sql`, puis déployer.
Pour les indicateurs individuels dans Comptes et points et Inscriptions et
invitations, appliquer aussi `20261111090000_admin_presence_members.sql`.
Le solde à côté de chaque badge nécessite `20261112090000_admin_presence_points.sql`.
Il correspond aux points disponibles (restes des lots non expirés), comme dans
le portefeuille. La lecture n’initialise pas le portefeuille et n’attribue aucun
point de bienvenue. Une invitation sans compte n’affiche pas de portefeuille.
Après une action sur les points, la liste recharge son solde immédiatement ;
sinon l’actualisation reste automatique chaque minute.
Vert = présence récente, rouge = aucune présence depuis cinq minutes ; gris =
mesure indisponible ou invitation sans inscription. Chaque liste visible effectue
une seule requête groupée par minute, sans recharger les formulaires d’administration.

Le compteur apparaît sur toutes les pages du cadre Administration. Il mesure les
comptes connectés dont l’espace candidat, recruteur ou administrateur a envoyé
une présence depuis moins de cinq minutes. Une page visible envoie une présence
chaque minute ; les onglets masqués s’arrêtent. Une page visible laissée ouverte
est donc incluse : ce n’est pas une mesure d’interactions ni de requêtes IA.
Après fermeture ou déconnexion, un compte peut rester compté cinq minutes.
Les visiteurs anonymes ne sont pas inclus. Plusieurs appareils ou onglets du
même compte ne multiplient pas le compteur.

Une seule date serveur est écrasée par compte, sans IP, URL visitée ni journal
de navigation. La colonne appartient à account_activity et disparaît avec le
compte (clé étrangère existante ON DELETE CASCADE). L’activité quotidienne utilisée
pour la conservation reste distincte. Le comptage est partagé entre les instances
Cloud Run, protégé par le contrôle administrateur et une fonction service_role.
Si la mesure échoue, « — » apparaît plutôt qu’un zéro trompeur.

Vérification manuelle après migration : ouvrir deux comptes différents, attendre
l’actualisation ; ouvrir un second onglet du même compte (pas de double compte) ;
masquer/fermer toutes ses pages et vérifier sa disparition après cinq minutes.

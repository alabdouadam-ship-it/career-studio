# Assistance et notifications internes

Appliquer la migration `20261022090000_support_notifications.sql`. Aucun fournisseur d'e-mail n'est requis et aucun e-mail n'est envoyé.

- Dans l'espace de travail et sur la page des demandes, le bouton Assistance indique le nombre de demandes contenant une réponse administrateur non lue (y compris les demandes clôturées).
- L'administrateur dispose également du compteur des demandes ouvertes sans réponse ou dont le dernier message provient de l'utilisateur. Il ne s'agit pas de toutes les demandes ouvertes : une demande en traitement peut attendre une précision de l'utilisateur.
- Les compteurs se rafraîchissent toutes les 60 secondes uniquement lorsque la page est visible, au retour sur la page et après une action locale. Ce ne sont pas des notifications push en arrière-plan. Une erreur de chargement affiche un point d'interrogation, pas un faux zéro.
- Lire une demande ne change rien automatiquement. Le bouton « Marquer les réponses affichées comme lues » mémorise la dernière réponse affichée. Une nouvelle réponse arrivée pendant cette lecture reste non lue. Les anciennes réponses deviennent initialement non lues lors de la migration.
- Les comptes suspendus gardent accès aux demandes et à leurs réponses. Les API de notification contrôlent l'identité avec Supabase Auth et transmettent uniquement cet identifiant aux fonctions privées du serveur.
- Les formulaires préviennent avant la fermeture d'une page contenant un texte non envoyé. Ils ne conservent pas les messages dans un stockage persistant du navigateur.
- Une demande clôturée indique de créer une nouvelle demande en citant sa référence si le problème persiste.

Les marqueurs de lecture vivent dans les demandes existantes et disparaissent avec elles. Aucun contenu de demande n'est retourné par le compteur. Les règles RLS et la vérification de propriété restent en place ; la lecture ne modifie pas la révision administrative du dossier.

Vérifications : `tests/support-notifications.integration.sql` (lecture concurrente, cloisonnement entre comptes, compteur administrateur, clôture) et régression `tests/support.integration.sql`, sur une base locale fictive avec rollback.

À faire ultérieurement : intégration Resend si souhaitée, domaine d'envoi et configuration des envois. Les avertissements d'inactivité de 30 jours restent un parcours distinct ; cette migration n'active aucune purge.

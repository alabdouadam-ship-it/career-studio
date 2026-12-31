# Accès privé sur invitation

Les boutons publics renvoient vers le message d’accès privé. Les comptes déjà présents dans `account_kinds` conservent leur connexion. Un nouveau compte doit figurer dans `private_signup_invitations` avec la même adresse Google vérifiée et le bon type de compte.

## Activation

Appliquer `20261108090000_private_signup.sql` avec `npm run db:push`, puis compiler et redémarrer le site. Le contrôle serveur refuse les nouveaux comptes si la liste des invitations est indisponible. La migration ajoute la protection contre les inscriptions effectuées directement par RPC.

## Inviter une personne

Après accord manuel, exécuter dans l’éditeur SQL Supabase, en remplaçant l’adresse :

```sql
insert into public.private_signup_invitations(email, kind)
values ('adresse-google-de-la-personne@example.com', 'candidate')
on conflict (email) do nothing;
```

La personne peut ensuite utiliser « Se connecter » avec ce compte Google. Aucun e-mail automatique n’est envoyé. La liste des invitations n’est pas accessible aux visiteurs ni aux utilisateurs ordinaires.

Supprimer une adresse de cette liste empêche son premier accès si elle ne s’est pas encore inscrite. Cela ne suspend pas un compte déjà créé : utiliser alors les commandes d’administration existantes.

## À savoir

OAuth peut créer une identité technique dans Supabase Auth avant le refus du nouvel utilisateur. Aucun espace Career Studio n’est créé pour cette identité non invitée. Pour bloquer aussi la création d’identités Auth, il faut configurer la politique d’inscription Supabase ; ce réglage externe n’a pas été modifié.

La réouverture publique nécessite de modifier le contrôle du callback, la présentation et la protection SQL ensemble. Les fonctionnalités recruteur restent conservées mais masquées sur l’accueil.


## Administration des inscriptions

Appliquer `20261109090000_registration_access.sql`, puis déployer la nouvelle image.
Ouvrir **Administration → Inscriptions et invitations**.
- Le mode initial reste privé. Les membres existants sont reconnus par leur espace, pas par une simple identité OAuth refusée.
- Ajouter une adresse autorise ce compte Google à créer un espace chercheur d’emploi. Aucun e-mail n’est envoyé : communiquer manuellement le lien du site.
- Retirer une invitation bloque seulement une future inscription privée. Suspendre un compte existant depuis Comptes et points.
- Le bouton Inscriptions publiques ouvre les nouvelles inscriptions, sans modifier les suspensions, la limite 18 ans, ni la séparation des types de comptes.
- Les liens partagés restent accessibles dans les deux modes.
- L’inscription Google doit rester autorisée dans Supabase Auth : la restriction privée est appliquée au niveau du site et de la base. Une désactivation globale des inscriptions dans Supabase bloquerait aussi les invités.
- La page de connexion lit le mode à chaque chargement. Les pages déjà ouvertes doivent être actualisées.

Validation SQL isolée : `tests/registration-access.integration.sql` (transaction annulée à la fin).

# Espace recruteur — plan d’implémentation

1. Identité : une adresse vérifiée, un seul type de compte immuable (chercheur d'emploi ou recruteur). Reprise des comptes existants en chercheurs d'emploi ; séparation côté serveur et base, sans modification des droits administrateur.
2. Offres : créer, modifier, archiver et supprimer ses propres offres ; statut, entreprise, lieu, description et critères explicites. Aucun accès aux profils des chercheurs d'emploi.
3. Dossiers candidats : importer localement le texte PDF/DOCX ou coller un CV, confirmer l'autorisation de traitement, notes et statut manuel, suppression. Aucun fichier original conservé, aucune collecte automatique.
4. IA : rédiger une offre à partir de faits fournis, comparer un CV aux critères professionnels de cette offre. Résultats relus par le recruteur, éléments manquants distingués des écarts, aucune décision/rejet automatique. Réutiliser les points, quotas, tarifs configurables, budget et fournisseurs existants.
5. Suivi : liste et filtres des dossiers, entretien daté, agenda des entretiens et export ICS, historique de statuts ; compte, confidentialité et assistance accessibles.
6. Vérification : séparation des comptes/adresses, propriété des offres et dossiers, sauvegardes concurrentes, schémas IA, points, conservation/export/suppression.

Un seul compte par adresse, sans bouton de conversion ni bascule. Le rôle administrateur est indépendant et ne donne pas un second espace métier. Pour un autre parcours, une autre adresse est nécessaire. Le compte Supabase conserve le type en base privée ; ni un cookie ni user_metadata ne constituent une autorisation.

Avant ouverture publique aux recruteurs : revoir les informations destinées aux candidats dont les CV sont importés, la durée de conservation et les obligations applicables au traitement de candidatures avec IA. L'implémentation ne constitue pas une validation juridique. Aucun envoi aux candidats, aucune publication automatique d'offre et aucun rejet automatique.

## Connexion par session, sans clé privilégiée

La migration `20261024090000_session_account_enrollment.sql` ajoute `enroll_my_account_kind(p_kind)`. La connexion utilise la session Google et la clé publique Supabase ; `SUPABASE_SERVICE_ROLE_KEY` n’est plus requise pour le login. La fonction déduit l’identité de `auth.uid()`, vérifie que l’e-mail est confirmé et réutilise le verrouillage et l’attribution immuable existants. Les sessions anonymes, non vérifiées ou bannies sont refusées. Le contrôle préalable autorise seulement cette route supplémentaire aux comptes sans type.

La clé serveur reste utilisée par les autres opérations privilégiées existantes, notamment les écritures recruteur, les points et l’administration. Cette adaptation concerne exclusivement la connexion. Appliquer la nouvelle migration avant de lancer la nouvelle version de l’application.


## État de cette livraison

Les six étapes ci-dessus sont implémentées. La migration `20261023090000_recruiter_workspace.sql` est prête, mais n’a pas été appliquée à la base distante par Codex. Exécuter `npm run db:push:dry`, puis `npm run db:push` pour appliquer les migrations en attente.

- Les comptes existants deviennent chercheurs d’emploi. Utiliser une autre adresse pour créer un compte recruteur. Un choix incompatible à la connexion est refusé.
- Offres et dossiers sont privés, avec contrôle serveur et politiques de base. Les écritures concurrentes sont refusées ; le texte local reste affiché et le rechargement demande confirmation avant de l’abandonner.
- Les listes se chargent par lots de 100 ; recherche et filtres portent sur les éléments chargés. L’historique se charge pour chaque candidat, également par lots de 100.
- Rédaction d’offre et comparaison CV/offre coûtent initialement 10 points chacune, configurables dans l’administration. Chaque nouvelle génération est une opération distincte utilisant le circuit existant de points, quotas et budget.
- L’agenda est propre à chaque offre, avec rendez-vous manuels et téléchargement ICS. Aucun e-mail, invitation automatique ou publication d’offre n’est envoyé.
- L’import PDF/DOCX extrait le texte localement. Aucun original n’est conservé ; les documents scannés nécessitent un texte fourni par le recruteur.

Validation : contrôles SQL sur PostgreSQL local isolé (séparation, propriété, concurrence, export et suppression), tests des schémas et des preuves IA, lint ciblé et TypeScript. Connexion affichée dans le navigateur, y compris sur une largeur mobile. La connexion Google d’un nouveau recruteur et les appels aux fournisseurs IA devront être vérifiés après application de la migration ; aucun appel IA facturable n’a été effectué pour cette validation.

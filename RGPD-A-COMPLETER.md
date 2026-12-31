# RGPD — à revoir avant ouverture publique

- [x] Finaliser les conditions d’utilisation dans `app/terms/page.tsx` : CGU complètes en FR/EN intégrées (mentions légales, 18+, IA, points, propriété intellectuelle, RGPD, droit français). Ajouter les CGV dédiées lors de l’activation de Stripe.

Les valeurs de départ sont dans **lib/privacy-defaults.ts**. Ce sont des propositions de fonctionnement, pas des durées légales universelles. La page `/privacy` les présente comme provisoires. **Aucune nouvelle purge n'est activée.**

- [x] Identité et contact confirmés : Adam AL ABDOU, personne physique en France ; adam.alabdou@outlook.com. Valeurs intégrées aux pages.
- [x] Modalités de publication des coordonnées et statut d’activité (`Entrepreneur Individuel — Auto Entrepreneur, Tours 37000`) intégrés dans `lib/privacy-defaults.ts` (surcharge possible via `PRIVACY_*`).
- [x] Région de la base principale Supabase confirmée : West EU (Ireland), `eu-west-1`.
- [x] Google Cloud Run confirmé : région `europe-west1` (Saint-Ghislain, Belgique, UE — Google Ireland Limited) documentée dans `lib/privacy-defaults.ts`, `/terms` et `/privacy`.
- [ ] Domaine prévu : careerstudio.boostify.app ; configurer domaine et redirections lors du déploiement.
- [x] Lancement réservé aux 18 ans et plus. Déclaration obligatoire dans le formulaire Google, vérifiée côté serveur avant OAuth. Ce mécanisme est déclaratif, sans vérification d’identité ni preuve durable ; les sessions déjà ouvertes ne sont pas requalifiées par ce changement.
- [ ] Avant ouverture : compléter si nécessaire la gestion des comptes déjà existants et l’application de la restriction d’âge aux autres parcours publics.
- [x] Facturation Gemini API (Google AI Studio — formule payante) confirmée active par l’éditeur (conditions API payante : les contenus ne sont pas utilisés pour l’entraînement des modèles).
- [ ] Fournisseurs envisagés : Gemini, OpenAI, Claude et DeepSeek. Valider les conditions, destinations et garanties de chaque fournisseur AVANT de l’activer, y compris en secours. Une modification du routage ne valide pas ses garanties juridiques.
- [ ] Vérifier chaque fournisseur IA, y compris les secours : contrat/DPA, entraînement, rétention, formule gratuite ou payante, sous-traitants et transferts hors EEE. Les critères proposés n'ont aucun effet sur leurs contrats.
- [ ] Ajuster les durées ci-dessous selon les finalités, puis développer/tester la purge. Les documents de travail restent conservés tant que le compte est actif, sauf suppression demandée.

| Proposition | Valeur de départ |
|---|---|
| Inactivité du compte avant suppression | 24 mois après la dernière activité, avec avertissement 30 jours avant |
| Candidatures clôturées | 24 mois après clôture |
| Rendez-vous passés | 12 mois après leur date |
| Résultats IA récupérables, hors documents enregistrés | 30 jours après génération |
| Journaux techniques / de sécurité | 30 / 90 jours après création |
| Sauvegardes | Cible 30 jours ; à vérifier chez l'hébergeur |
| Demandes de droits traitées | 3 mois après clôture, preuve minimale à justifier |
| Historique des points après fermeture | 3 mois, à justifier et séparer de l'identité ; factures à traiter séparément avant paiement réel |
| Purge proposée | Chaque jour à 03:00 UTC (05:00 été / 04:00 hiver à Paris), désactivée |

- [ ] Tester la purge en simulation, les avertissements, les exceptions de conservation, les sauvegardes et les copies partagées. Modifier les valeurs n'active pas ces traitements.
- [ ] Conserver les comportements existants : brouillons locaux 7 jours au prochain accès, préférences 1 an, points valables 90 jours par lot. Ne pas confondre validité des points et historique.
- [ ] Relire `/privacy` en FR/EN, traiter les demandes de droits et mettre à jour le registre dans `docs/rgpd-plan.md`.

Référence : https://www.cnil.fr/fr/passer-laction/les-durees-de-conservation-des-donnees

## Fermeture — phase simulation

Voir `docs/account-deletion-plan.md`. Demande avec délai minimal de 7 jours et annulation ; liens et nouvelles opérations bloqués immédiatement. Aperçu `/admin/purge`. Aucune suppression réelle ni archive exécutée. Inactivité : 12 mois + préavis de 30 jours ; historique minimal après fermeture : 3 mois. Préavis et politique de sauvegarde à finaliser avant activation.

## Moteur d’effacement développé — activation en attente

Migration `20261020090000_deletion_engine.sql`, deux verrous désactivés. Voir `docs/account-deletion-plan.md`. Configurer le POST quotidien d’expiration des archives, valider Auth en préproduction et la politique des sauvegardes AVANT activation. Aucun compte réel supprimé ; purge pour inactivité toujours bloquée.

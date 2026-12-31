# Mise en conformité RGPD — plan et registre initial

État : chantier en cours, pas une certification. Référence : 2 octobre 2026.

Lot 1 développé et vérifié : TypeScript, ESLint ciblé, 202 tests existants et tests PostgreSQL `tests/privacy.integration.sql` (isolation, export sans secret, droits d'écriture, demandes en double, accès anonyme). Migration `20261013090000_privacy_rights.sql` non appliquée à Supabase par l'agent. Exécuter `npm run db:push` après revue. Pas de données utilisateur réelles supprimées. Contrôle visuel du déploiement et lots suivants encore à effectuer.

## Lot 1 — information et exercice des droits
- Page publique bilingue /privacy, liens avant connexion et sur pages publiques.
- Informations éditeur configurables côté serveur, lacunes affichées explicitement.
- Export authentifié de toutes les tables utilisateur connues, hors secrets techniques.
- Demandes authentifiées d'accès, rectification, effacement, limitation et opposition : accusé et suivi. Traitement humain requis ; aucune suppression prétendument automatique.
- Correction de la promesse « visible uniquement par vous ».

## Lot 2 — conservation (à réaliser après validation des durées)
- Inventorier durées des comptes inactifs, candidatures, rendez-vous, résultats IA, journaux, demandes de droits, sauvegardes et prestataires.
- Définir notification avant suppression, exceptions légales et purge planifiée avec simulation/tests.
- Ne pas appliquer automatiquement une durée RH de deux ans à cet espace personnel.
- Les brouillons locaux expirent après sept jours lors de leur prochaine lecture ; ce n'est pas une purge en arrière-plan d'un navigateur fermé.

## Lot 3 — sécurité et prestataires (à vérifier avant ouverture publique)
- Confirmer hébergeur, région Supabase, DPA, sous-traitants ultérieurs et garanties des transferts hors EEE.
- Examiner CHAQUE fournisseur IA et chaque formule de clé, notamment gratuite ; documenter réutilisation, conservation, localisation et routage de secours.
- Réduire les coordonnées transmises aux tâches IA lorsque non nécessaires ; vérifier les journaux et erreurs.
- Auditer RLS, liens publics, sauvegardes/restauration et révocation des sessions lors d'effacement complet.
- Tester cookies et réseau sur le déploiement final. Aucun bandeau artificiel d'acceptation pour les seuls traceurs nécessaires.

## Lot 4 — organisation
- Renseigner PRIVACY_CONTROLLER_NAME, PRIVACY_CONTACT_EMAIL, PRIVACY_CONTROLLER_ADDRESS, PRIVACY_HOSTING_DETAILS et PRIVACY_TRANSFER_DETAILS dans l'environnement serveur.
- Examiner les demandes au moins chaque semaine dans Supabase `privacy_requests`. Répondre en principe dans le mois ; une prolongation motivée doit être communiquée dans ce délai. Ne jamais considérer l'enregistrement comme une résolution.
- Pour un effacement : vérifier l'identité proportionnellement, données partagées et éventuelles obligations de conservation ; supprimer le compte via Supabase Auth après traitement des exceptions. Documenter sauvegardes et destinataires. Ne pas tester avec de vrais comptes.
- Prévoir une procédure incident (évaluation, notification CNIL sous 72 h si risque), responsables, registre des incidents et demandes ; évaluer nécessité d'une AIPD pour le profilage.
- Avant paiement réel : définir conservation des justificatifs comptables distincte de l'historique des points.

## Registre initial à compléter par l'éditeur
| Traitement | Finalité / base envisagée à valider | Données / destinataires | Conservation actuelle |
|---|---|---|---|
| Compte et espace carrière | Fournir le service / contrat | Identité Google, profil, CV, candidatures / Google Auth, Supabase, hébergeur | Jusqu'à effacement ; politique d'inactivité à fixer |
| Assistance IA | Répondre à la demande / contrat | Données nécessaires à la tâche, audio ou texte / fournisseur choisi et secours | Résultats sauvegardés ; durées fournisseur à vérifier |
| Rendez-vous et partages | Organiser les entretiens / bases à préciser pour chaque partie | Nom, entreprise, contacts facultatifs, documents / destinataires des liens | Jusqu'à effacement ; durée à fixer |
| Sécurité et quotas | Protection du service / intérêt légitime à documenter | Identifiant, compteurs et horodatages / opérateur | Durées à fixer ; routage sans contenu nettoyé après sept jours à l'admission |
| Points | Suivre les droits d'utilisation / contrat | Solde et historique / opérateur, Supabase | Conservés lors de remise à zéro ; durée à fixer |
| Droits RGPD | Répondre aux droits / obligation légale | Compte, type, dates, statut / opérateur | Jusqu'à suppression du compte ; durée probatoire à fixer |

Sources : https://www.cnil.fr/fr/informer-les-personnes ; https://www.cnil.fr/fr/passer-laction/les-durees-de-conservation-des-donnees ; https://www.cnil.fr/fr/RGPD-le-registre-des-activites-de-traitement

## Valeurs provisoires
Les valeurs proposées sont centralisées dans `lib/privacy-defaults.ts` et affichées comme provisoires sur `/privacy`. Voir le rappel court `RGPD-A-COMPLETER.md` à la racine. Elles ne modifient pas les conservations actuelles ni les contrats externes ; aucune nouvelle purge n’est activée.

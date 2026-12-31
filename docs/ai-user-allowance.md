# Limites internes IA par utilisateur

Nouveaux plafonds demandés : 200 tentatives et 1 000 000 de tokens de sortie réservés sur 24 heures glissantes, par utilisateur (administrateurs compris).

Appliquer `supabase/migrations/20261115090000_admin_ai_allowance.sql` : cette migration fixe les valeurs de la politique existante aux nouveaux plafonds, sans supprimer les usages. L’ancienne migration reste inchangée.

Après déploiement de l’interface, ouvrir Administration → Budget et accès IA → Limites internes IA. Renseigner les deux nombres et un motif. Les modifications sont journalisées avec avant/après ; une révision empêche d’écraser silencieusement une modification concurrente. Seul un administrateur peut lire/configurer via l’API ; l’écriture SQL est réservée au service serveur avec contrôle supplémentaire du rôle administrateur.

Ces limites sont bloquantes et indépendantes des points, du solde du fournisseur et du budget mensuel manuel/automatique. Les tentatives automatiques et les échecs après réservation restent comptés. Aucun compteur n’est remis à zéro lors d’un changement. L’abaissement d’un plafond peut donc bloquer immédiatement un utilisateur déjà au-dessus. Aucun changement de quota Google n’est effectué.

Bornes de configuration : 1–10 000 tentatives ; 32 768–100 000 000 tokens. Le minimum de tokens permet d’accueillir une tentative à la taille maximale autorisée par le moteur.

Validation : test du schéma exécutable avec Node ; scénario SQL transactionnel `tests/ai-allowance.integration.sql` pour autorisations, conflits et application des deux plafonds. La migration et le scénario SQL ne sont pas appliqués/exécutés automatiquement sur la base distante.

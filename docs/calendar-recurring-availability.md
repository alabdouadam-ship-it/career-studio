# Disponibilités récurrentes

Appliquer `20261113090000_calendar_recurring_slots.sql`, puis reconstruire et déployer.

Dans Calendrier → Ajouter un créneau → Répéter sur plusieurs jours, choisir :
- première et dernière date incluses ;
- jours de la semaine ;
- heure locale et durée ;
- catégorie facultative pour les liens de réservation de la vitrine ;
- dates exclues, avec aperçu de toutes les occurrences.

Disponible pour candidats et recruteurs. Cette option crée des disponibilités à
heure fixe, pas des rendez-vous déjà réservés. Limite : 180 occurrences sur un an.
Les créneaux sont indépendants après création (modification/suppression unitaire).
La même heure locale est conservée lors des changements d’heure ; une heure
inexistante au passage à l’heure d’été est refusée, avec un message explicite.

La transaction SQL verrouille le calendrier comme les réservations existantes.
Les doublons identiques sont ignorés, un chevauchement annule toute la création.
Les créneaux ne sont jamais modifiés ni supprimés par cette opération. Les liens
de réservation couvrant toutes les disponibilités ou leur catégorie les incluent
automatiquement ; les invitations avec une sélection manuelle restent inchangées.

Tests : `node --experimental-strip-types --test tests/calendar-recurrence.test.ts tests/calendar.test.ts`.
Le test SQL `tests/calendar-recurrence.integration.sql` doit être lancé uniquement
dans une base de test migrée ; il couvre doublons, annulation atomique et accès anonyme.

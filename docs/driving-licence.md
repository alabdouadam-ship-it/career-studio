# Permis de conduire

Appliquer `20261114090000_driving_licence.sql` avant de déployer le code.

Dans Profil personnel, activer « J’ai le permis de conduire », puis sélectionner
les cinq choix proposés : B, B automatique, A (moto), C (poids lourds), D (bus). Plusieurs choix sont possibles. B et B boîte automatique
sont exclusifs. Aucun texte libre, numéro ou justificatif n’est demandé.
Une ancienne valeur reste visible et retirable, sans suppression automatique.
Quand il est renseigné, il apparaît dans l’en-tête des CV généraux/personnalisés.
Il est inclus dans les exports du document affiché (PDF/Word).

La préparation de la vitrine copie ce champ dans un brouillon révisable. On peut
sélectionner les catégories ou désactiver « Afficher mon permis de conduire » indépendamment
du profil personnel. Aucun lien existant n’est mis à jour automatiquement.
Les CV partagés ont une case dédiée, décochée par défaut ; les anciennes options
de partage restent lisibles, avec le permis masqué. Les lettres ne le contiennent pas.

La migration adapte l’enregistrement, la validation des publications, l’historique
des versions et l’effacement des données. Les anciennes lignes ont une valeur vide.

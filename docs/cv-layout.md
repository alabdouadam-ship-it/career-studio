# Mise en page du CV

Réglages disponibles dans Créer des documents → Présentation du document, puis dans Aperçu → Apparence : police, corps 9–13 pt, taille du nom, interligne, espacement, marges internes, fond et alignement. Les thèmes et structures existants restent disponibles.

Les réglages sont propres à chaque dossier, enregistrés automatiquement avec son contenu, repris dans les copies et conservés dans les versions et publications. Ils ne déclenchent aucune opération IA. Les anciens CV conservent leur rendu tant que ces réglages ne sont pas utilisés. Réinitialiser rétablit ce rendu historique.

Appliquer `npm run db:push` pour ajouter `applications.cv_layout`. Sans cette migration, la lecture reste possible mais les enregistrements utilisant la nouvelle colonne échouent explicitement.

L’aperçu, le CV publié et l’impression utilisent le même composant. Les fonds teintés nécessitent l’option d’impression « graphiques d’arrière-plan ». La pagination finale dépend également des marges et réglages du navigateur : vérifier l’aperçu PDF avant export.

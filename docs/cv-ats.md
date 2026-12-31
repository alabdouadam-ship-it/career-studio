# Modèle Simple — compatible ATS

Dans la préparation des documents, sélectionner **Modèle de CV → Simple — compatible ATS**. Le même choix est disponible dans **Apparence** sur l’aperçu du CV. Changer de modèle est gratuit et ne régénère pas le contenu IA.

Le modèle utilise une colonne, Arial, du texte noir sur fond blanc et des titres classiques. Ordre réel du document : coordonnées, présentation, expériences, formation, compétences, certifications et loisirs sélectionnés. Les compétences sont regroupées en paragraphes avec des points-virgules, sans tableau. Les icônes et le QR code sont retirés ; les coordonnées et liens restent du texte.

Les tailles, marges et espacements restent ajustables. Couleur, colonnes, fond et QR ne peuvent pas contredire le modèle ATS. Le contenu, les exclusions et la sélection IA du CV restent ceux du dossier.

Le mode est conservé dans `cv_layout.mode`, également repris dans les instantanés partagés. Aucune nouvelle migration nécessaire si la colonne `cv_layout` existante est déjà installée. Les anciens documents sans mode gardent leur rendu.

PDF : rendu imprimable du même composant en texte. Word : export des paragraphes du document, sans tableau de compétences pour ce modèle. Le Word conserve sa typographie d’export standard ; il n’est pas une copie graphique exacte de l’aperçu.

Il s’agit d’une présentation destinée à faciliter l’extraction, pas d’une certification par tous les logiciels ATS ni d’une garantie de sélection. Les consignes de format du recruteur restent prioritaires.

Validation automatisée : rendu React FR/EN, absence d’icônes/QR/tableau, ordre des rubriques, conservation des expériences masquées, sauvegarde du dossier, partage, rétrocompatibilité et génération DOCX. Une validation visuelle et une extraction du PDF final restent à faire dans le navigateur connecté ; aucun moteur ATS tiers n’a été testé.

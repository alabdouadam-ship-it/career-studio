# Inclusion des expériences

Chaque expérience est incluse par défaut. La case « Incluse dans le CV » permet de la retirer sans supprimer les données ni les compétences du profil.

Les expériences exclues sont filtrées dans le rendu CV, les nouvelles publications et le contexte IA (CV, lettre, matching, préparation entretien). Une revue explicite de cette expérience reste possible. Les documents générés précédemment sont signalés comme obsolètes : leur résumé ou lettre peut encore évoquer cette expérience et doit être revu. Les liens déjà publiés et copies transmises ne sont pas modifiés.

L’annexe du texte importé est omise dans le CV lorsqu’une expérience est exclue, pour éviter de la réintroduire par le texte brut. Les compétences restent indépendantes.

Migration requise : 20261030090000_experience_visibility.sql. Appliquer npm run db:push avant utilisation. Les anciennes écritures qui omettent la visibilité conservent la valeur existante.

Validation : tests des faits IA, du partage et des conversions de données. Exécution SQL locale non effectuée : contrôle automatique d’autorisation indisponible (limite d’utilisation).

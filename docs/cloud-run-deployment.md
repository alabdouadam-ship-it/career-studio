# Cloud Run — Career Studio

Projet : **mycareer-studio**. Service : **career-studio**. Région proposée : **europe-west1 (Belgique)**. Domaine final : **careerstudio.botsify.app**.

## Ce qui est préparé

- Image Node 24 / pnpm 11.25.0, compilation Next.js standalone, exécution sans root sur le port 8080.
- Cloud Build construit et publie une image avec un tag unique (BUILD_ID), sans déployer.
- Envoi limité au code et aux ressources publiques : aucun `.env`, historique Git, pièce jointe, migration ou dossier de vérification.
- Déploiement séparé, en simulation par défaut : 1 CPU, 1 Gio RAM, minimum 0 / maximum 5 instances, concurrence 40, délai 300 secondes. Ce sont des valeurs initiales à mesurer, pas une garantie de capacité ni un plafond de facturation.
- Les clés privées sont injectées via Secret Manager uniquement à l’exécution. Les deux variables NEXT_PUBLIC_SUPABASE sont publiques et figées pendant la compilation : leur modification exige une nouvelle image.

a&é²
## 1. Préparer Google Cloud (une fois)

Depuis PowerShell, à la racine du projet :

```powershell
gcloud auth login
gcloud config set project mycareer-studio
gcloud services enable run.googleapis.com cloudbuild.googleapis.com artifactregistry.googleapis.com secretmanager.googleapis.com
gcloud artifacts repositories create career-studio --repository-format=docker --location=europe-west1 --project=mycareer-studio
gcloud iam service-accounts create career-studio-runtime --display-name="Career Studio runtime" --project=mycareer-studio
```

Si le dépôt ou le compte existe déjà, ne pas le recréer. Utiliser un compte de construction disposant des droits Cloud Build et Artifact Registry appropriés ; ne pas attribuer Owner au compte d’exécution. La création de ressources et les constructions peuvent engendrer des frais.

## 2. Secrets

Dans Secret Manager, créer au minimum :

- `career-supabase-service-role` : **nouvelle clé serveur Supabase**.
- `career-gemini-api-key` : clé Gemini (si ce fournisseur est utilisé).

Donner au compte `career-studio-runtime@mycareer-studio.iam.gserviceaccount.com` le rôle **Secret Manager Secret Accessor** sur chacun de ces secrets, pas sur tout le projet. Noter les numéros de version. Ne pas placer les valeurs dans Git, les arguments de construction ou les captures d’écran.

Une valeur de clé privilégiée était présente dans `.env.example` ; elle a été retirée. Si elle est réelle, la remplacer avant déploiement. Le nettoyage du fichier ne révoque pas une clé ni ne nettoie l’historique Git.

Pour le routage multi-clés : ajouter chaque secret `AI_KEY_*` réellement référencé dans la configuration de la base, puis activer `AI_ROUTING_ENABLED`. Ne pas activer ce mode sans importer ces secrets.

## 3. Construire l’image

Les valeurs publiques se trouvent dans Supabase > paramètres API. Utiliser la clé publishable ou l’ancienne clé anon, **jamais service_role**. Le Dockerfile refuse une clé privilégiée à cet endroit.

```powershell
$publicUrl = 'https://qkdefxsbthsqqoqkwoln.supabase.co'
$publicKey = 'REMPLACER_PAR_LA_CLE_PUBLIQUE'
gcloud builds submit --project=mycareer-studio --region=europe-west1 --config=cloudbuild.yaml --substitutions="_SUPABASE_URL=$publicUrl,_SUPABASE_PUBLIC_KEY=$publicKey" .
```

L’image publiée porte un tag unique :
`europe-west1-docker.pkg.dev/mycareer-studio/career-studio/web:BUILD_ID`

Conserver l’image précédente pour un retour arrière. Aucun secret serveur n’est nécessaire à la compilation.

## 4. Préparer et déployer le service

```powershell
Copy-Item deploy/cloud-run.env.example.yaml deploy/cloud-run.env.yaml
```

Compléter ce fichier (ignoré par Git) :
- `SITE_URL` : provisoirement `https://careerstudio.botsify.app`, puis remplacer par l’URL run.app obtenue après le premier déploiement, avant tout test OAuth.
- Fournisseur et identifiants exacts des modèles texte/audio : reprendre la configuration validée du projet, pas des noms de modèle supposés.
- Points : activer seulement après application des migrations.
- Purge : laisser désactivée.

Aperçu sans exécution :

```powershell
./scripts/deploy-cloud-run.ps1 -Image 'europe-west1-docker.pkg.dev/mycareer-studio/career-studio/web:BUILD_ID' -Secrets 'SUPABASE_SERVICE_ROLE_KEY=career-supabase-service-role:1,GEMINI_API_KEY=career-gemini-api-key:1'
```

Ajouter `-Execute` pour déployer. Le service autorise les requêtes HTTP publiques pour afficher l’accueil et les liens partagés. L’accès aux espaces reste protégé par Supabase et les invitations de l’application ; ce n’est pas un service privé au sens IAM de Google.

Obtenir ensuite son adresse :

```powershell
gcloud run services describe career-studio --project=mycareer-studio --region=europe-west1 --format="value(status.url)"
```

Remplacer `SITE_URL` dans le fichier local par cette adresse HTTPS sans slash final et relancer le script avec la même image et les mêmes références de secrets. Ne pas tester de connexion tant que les URL ne correspondent pas.

## 5. Authentification et accès privé

- Dans Supabase Authentication > URL Configuration, autoriser exactement `https://ADRESSE_RUN_APP/auth/callback` et définir la Site URL adaptée.
- Le callback du fournisseur Google reste celui de **Supabase** (indiqué par Supabase), pas le callback Next.js.
- Appliquer la migration `20261108090000_private_signup.sql` avant toute exposition du site : elle bloque aussi l’inscription directe par RPC.
- Tester un compte existant, une invitation et un compte non invité. Ne pas désactiver globalement les inscriptions Supabase sans prévoir comment inviter les nouveaux comptes autorisés.

## 6. Domaine final et contrôles

Après validation de run.app, choisir le raccordement DNS/HTTPS pour `careerstudio.botsify.app`. Ne pas créer un CNAME vers une URL complète. Les domain mappings Cloud Run ont des limitations ; un load balancer ajoute des coûts. Choisir explicitement la méthode avant de modifier le DNS.

Une fois HTTPS opérationnel : mettre à jour SITE_URL, les URL Supabase et tester à nouveau la connexion. Vérifier les liens déjà créés, les téléchargements PDF/Word, les appels IA, l’audio (8 Mio maximum actuel), les points, le calendrier, les journaux et le refus des inscriptions non invitées.

Le disque Cloud Run est éphémère : aucune donnée utilisateur ne doit dépendre d’un fichier local persistant. La base reste dans Supabase en Irlande. Les alertes budgétaires ne coupent pas automatiquement les dépenses. Configurer une politique de conservation des images Artifact Registry après avoir conservé les versions nécessaires au retour arrière.

## Références

- https://docs.cloud.google.com/run/docs/quickstarts/frameworks/deploy-nextjs-service
- https://docs.cloud.google.com/run/docs/configuring/services/secrets
- https://docs.cloud.google.com/run/docs/mapping-custom-domains

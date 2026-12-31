param(
 [Parameter(Mandatory=$true)][string]$Image,
 [Parameter(Mandatory=$true)][string]$Secrets,
 [string]$EnvFile = 'deploy/cloud-run.env.yaml',
 [switch]$Execute
)
$ErrorActionPreference='Stop'
$projectId='mycareer-studio'
if ($Image -notmatch '^europe-west1-docker\.pkg\.dev/mycareer-studio/career-studio/web:[a-zA-Z0-9._-]+$') { throw 'Use the immutable build-ID image tag produced by Cloud Build.' }
if (!(Test-Path -LiteralPath $EnvFile)) { throw 'Copy and complete deploy/cloud-run.env.example.yaml first.' }
if ((Get-Content -Raw -LiteralPath $EnvFile) -match 'REPLACE_WITH_') { throw 'Complete all environment placeholders first.' }
if ($Secrets -notmatch '^SUPABASE_SERVICE_ROLE_KEY=[a-zA-Z0-9_-]+:[0-9]+(,[A-Z0-9_]+=[a-zA-Z0-9_-]+:[0-9]+)*$') { throw 'Use secret references with numbered versions, beginning with SUPABASE_SERVICE_ROLE_KEY=secret-name:1. Never pass secret values.' }
$arguments=@('run','deploy','career-studio',"--project=$projectId",'--region=europe-west1',"--image=$Image",'--port=8080','--cpu=1','--memory=1Gi','--min=0','--max-instances=5','--concurrency=40','--timeout=300','--cpu-throttling',"--service-account=career-studio-runtime@$projectId.iam.gserviceaccount.com","--env-vars-file=$EnvFile","--set-secrets=$Secrets",'--allow-unauthenticated')
if (!$Execute) { Write-Output 'Preview only. Add -Execute to deploy and expose the landing page (application access remains invitation-only).'; Write-Output ('gcloud '+($arguments -join ' ')); return }
& gcloud @arguments
if ($LASTEXITCODE -ne 0) { throw 'Cloud Run deployment failed.' }

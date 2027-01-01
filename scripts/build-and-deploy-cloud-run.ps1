param(
 [string]$PublicUrl = 'https://qkdefxsbthsqqoqkwoln.supabase.co',
 [string]$PublicKey = 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6InFrZGVmeHNidGhzcXFvcWt3b2xuIiwicm9sZSI6ImFub24iLCJpYXQiOjE3OTA1MDQ3NTQsImV4cCI6MjEwNjA4MDc1NH0.DZnv9ZcKqDsIoPBYQEPaiIH42fe0tIponBxryVQ12Yc',
 [string]$Secrets = 'SUPABASE_SERVICE_ROLE_KEY=career-supabase-service-role:1,GEMINI_API_KEY=career-studio-gemini-api-key:1,MISTRAL_API_KEY=career-studio-mistral-api-key:1',
 [switch]$ValidateOnly
)
$ErrorActionPreference = 'Stop'
Set-StrictMode -Version Latest
$projectId = 'mycareer-studio'
$region = 'europe-west1'
$repository = 'europe-west1-docker.pkg.dev/mycareer-studio/career-studio/web'
$root = Split-Path -Parent $PSScriptRoot
Push-Location -LiteralPath $root
$previousUrl = $env:NEXT_PUBLIC_SUPABASE_URL
$previousKey = $env:NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY
try {
 foreach ($command in @('node','gcloud')) {
  if (!(Get-Command $command -ErrorAction SilentlyContinue)) { throw "Commande introuvable : $command. Installez-la puis rouvrez le terminal." }
 }
 foreach ($file in @('cloudbuild.yaml','scripts/validate-public-build.mjs','scripts/deploy-cloud-run.ps1','deploy/cloud-run.env.yaml')) {
  if (!(Test-Path -LiteralPath $file -PathType Leaf)) { throw "Fichier manquant : $file" }
 }
 # Validate the public key without printing it. Server secrets stay in Secret Manager.
 $env:NEXT_PUBLIC_SUPABASE_URL = $PublicUrl
 $env:NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY = $PublicKey
 & node scripts/validate-public-build.mjs
 if ($LASTEXITCODE -ne 0) { throw 'Configuration publique invalide : compilation annulee.' }
 # Reuse deployment validation before starting a billable build; this is preview only.
 & ./scripts/deploy-cloud-run.ps1 -Image "${repository}:preflight" -Secrets $Secrets | Out-Null
 if ($ValidateOnly) {
  Write-Host 'Verification locale terminee. Aucune compilation ni aucun deploiement lance.' -ForegroundColor Green
  return
 }
 Write-Host 'Compilation Cloud Build en cours. Les details seront disponibles dans la console Cloud Build.' -ForegroundColor Cyan
 $buildJson = & gcloud builds submit "--project=$projectId" "--region=$region" --config=cloudbuild.yaml "--substitutions=_SUPABASE_URL=$PublicUrl,_SUPABASE_PUBLIC_KEY=$PublicKey" --suppress-logs --format=json .
 if ($LASTEXITCODE -ne 0) { throw 'Cloud Build a echoue. Aucun deploiement effectue.' }
 $build = ($buildJson -join "`n") | ConvertFrom-Json
 if ($build.status -ne 'SUCCESS' -or $build.id -notmatch '^[0-9a-fA-F-]{36}$') { throw 'La compilation courante ne confirme pas une image reussie. Aucun deploiement effectue.' }
 $image = "${repository}:$($build.id)"
 if (!$build.results -or !($build.results.images | Where-Object { $_.name -eq $image })) { throw 'Image absente des resultats de cette compilation. Aucun deploiement effectue.' }
 Write-Host "Compilation reussie : $($build.id)" -ForegroundColor Green
 & ./scripts/deploy-cloud-run.ps1 -Image $image -Secrets $Secrets -Execute
 Write-Host 'Deploiement termine.' -ForegroundColor Green
} finally {
 $env:NEXT_PUBLIC_SUPABASE_URL = $previousUrl
 $env:NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY = $previousKey
 Pop-Location
}

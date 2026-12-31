# Local regression test: gcloud is mocked; no Cloud calls or deployment occur.
$ErrorActionPreference = 'Stop'
$scriptUnderTest = Join-Path (Split-Path -Parent $PSScriptRoot) 'scripts/build-and-deploy-cloud-run.ps1'
$global:testCloudCalls = @()
$global:testCloudMode = 'success'
function global:gcloud {
 $global:testCloudCalls += ,@($args)
 $global:LASTEXITCODE = 0
 if ($args[0] -eq 'builds' -and $args[1] -eq 'submit') {
  if ($global:testCloudMode -eq 'failed-build') { $global:LASTEXITCODE = 1; return }
  $name = 'europe-west1-docker.pkg.dev/mycareer-studio/career-studio/web:11111111-1111-4111-8111-111111111111'
  if ($global:testCloudMode -eq 'wrong-image') { $name = 'old-image' }
  return @{ id='11111111-1111-4111-8111-111111111111'; status='SUCCESS'; results=@{images=@(@{name=$name})} } | ConvertTo-Json -Depth 5 -Compress
 }
 if ($args[0] -eq 'run' -and $args[1] -eq 'deploy') {
  if ($global:testCloudMode -eq 'failed-deploy') { $global:LASTEXITCODE = 1 }
  return
 }
 throw 'Unexpected cloud command'
}
try {
 & $scriptUnderTest -ValidateOnly
 if ($global:testCloudCalls.Count -ne 0) { throw 'ValidateOnly contacted Cloud' }
 foreach ($mode in @('success','failed-build','wrong-image','failed-deploy')) {
  $global:testCloudMode=$mode; $global:testCloudCalls=@(); $failed=$false
  try { & $scriptUnderTest } catch { $failed=$true }
  if (($mode -eq 'success') -eq $failed) { throw "Unexpected result: $mode" }
  $deploys=@($global:testCloudCalls | Where-Object { $_[0] -eq 'run' })
  if ($mode -in @('failed-build','wrong-image') -and $deploys.Count -ne 0) { throw 'Build error triggered deployment' }
  if ($mode -eq 'success' -and ($deploys.Count -ne 1 -or $deploys[0] -notcontains '--image=europe-west1-docker.pkg.dev/mycareer-studio/career-studio/web:11111111-1111-4111-8111-111111111111')) { throw 'Wrong build deployed' }
  Write-Host "PASS $mode"
 }
} finally { Remove-Item Function:\gcloud }

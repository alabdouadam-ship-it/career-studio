# Runs the 5 security & privacy SQL integration tests against a completely
# disposable local PostgreSQL 17 cluster in $env:TEMP (never touches production).
# Collects exit codes for all 5 files and fails if any file fails.
$ErrorActionPreference = "Stop"

$pgBin = "C:\Program Files\PostgreSQL\17\bin"
$initdb = Join-Path $pgBin "initdb.exe"
$postgres = Join-Path $pgBin "postgres.exe"
$pgIsReady = Join-Path $pgBin "pg_isready.exe"
$pgCtl = Join-Path $pgBin "pg_ctl.exe"
$psql = Join-Path $pgBin "psql.exe"

if (-not (Test-Path $psql)) {
  Write-Error "PostgreSQL 17 binaries not found at $pgBin"
  exit 1
}

$dataDir = Join-Path $env:TEMP ("cs-pg17-sec-" + [Guid]::NewGuid().ToString("N").Substring(0, 8))
$port = 55432
$env:PGPASSWORD = ""
$pgProc = $null

function Cleanup {
  if ($pgProc -and -not $pgProc.HasExited) {
    if (Test-Path (Join-Path $dataDir "postmaster.pid")) {
      Start-Process -FilePath $pgCtl -ArgumentList @("-D", "`"$dataDir`"", "-m", "fast", "stop") -Wait -WindowStyle Hidden | Out-Null
    }
    if (-not $pgProc.HasExited) {
      Stop-Process -Id $pgProc.Id -Force -ErrorAction SilentlyContinue
    }
    Start-Sleep -Milliseconds 300
  }
  if (Test-Path $dataDir) {
    Remove-Item -Recurse -Force $dataDir -ErrorAction SilentlyContinue
  }
}

try {
  Write-Output "Initializing disposable local PostgreSQL 17 cluster at $dataDir (port $port)..."
  $initProc = Start-Process -FilePath $initdb -ArgumentList @("-D", "`"$dataDir`"", "-U", "postgres", "-A", "trust", "--encoding=UTF8", "--no-locale") -Wait -PassThru -WindowStyle Hidden
  if ($initProc.ExitCode -ne 0) { throw "initdb failed with $($initProc.ExitCode)" }

  Add-Content -Path (Join-Path $dataDir "postgresql.conf") -Value "`nport = $port`nlisten_addresses = '127.0.0.1'`nlogging_collector = off`n"

  $pgProc = Start-Process -FilePath $postgres -ArgumentList @("-D", "`"$dataDir`"") -WindowStyle Hidden -PassThru

  $ready = $false
  for ($i = 0; $i -lt 25; $i++) {
    & $pgIsReady -h 127.0.0.1 -p "$port" -U postgres 2>$null | Out-Null
    if ($LASTEXITCODE -eq 0) { $ready = $true; break }
    if ($pgProc.HasExited) { throw "postgres.exe exited prematurely with code $($pgProc.ExitCode)" }
    Start-Sleep -Milliseconds 400
  }
  if (-not $ready) { throw "PostgreSQL 17 did not become ready on port $port within 10s" }

  $repoRoot = Resolve-Path (Join-Path $PSScriptRoot "..")
  $psqlBase = @("-h", "127.0.0.1", "-p", "$port", "-U", "postgres", "-d", "postgres", "-v", "ON_ERROR_STOP=1", "-q")

  Write-Output "Applying tests/version-db-bootstrap.sql..."
  & $psql @psqlBase -f (Join-Path $repoRoot "tests\version-db-bootstrap.sql")
  if ($LASTEXITCODE -ne 0) { throw "Bootstrap failed" }

  $migrations = Get-ChildItem (Join-Path $repoRoot "supabase\migrations\*.sql") | Sort-Object Name
  Write-Output ("Applying " + $migrations.Count + " migrations in lexical order...")
  foreach ($m in $migrations) {
    $sqlText = Get-Content -Path $m.FullName -Raw -Encoding UTF8
    if ($sqlText -match 'create\s+extension\s+if\s+not\s+exists\s+pg_cron') {
      # Local Windows PG17 does not bundle pg_cron; tests/version-db-bootstrap.sql stubs cron.schedule().
      $sqlText = [regex]::Replace($sqlText, 'create\s+extension\s+if\s+not\s+exists\s+pg_cron[^;]*;', '-- [local pg_cron stub]', [System.Text.RegularExpressions.RegexOptions]::IgnoreCase)
      $tmpFile = Join-Path $dataDir ("mig-" + $m.Name)
      [System.IO.File]::WriteAllText($tmpFile, $sqlText, [System.Text.UTF8Encoding]::new($false))
      & $psql @psqlBase -f $tmpFile
    } else {
      & $psql @psqlBase -f $m.FullName
    }
    if ($LASTEXITCODE -ne 0) { throw "Migration failed: $($m.Name)" }
  }

  $sqlTests = @(
    "tests\privacy.integration.sql",
    "tests\purge-engine.integration.sql",
    "tests\deletion.integration.sql",
    "tests\deletion-alert-outbox.integration.sql",
    "tests\account-access.integration.sql",
    "tests\version-history.integration.sql",
    "tests\voice-free-cap.integration.sql",
    "tests\partage-vitrine-v1.integration.sql",
    "tests\interviews-redesign-v1.integration.sql"
  )

  $failures = 0
  foreach ($t in $sqlTests) {
    Write-Output ("Running " + $t + "...")
    & $psql @psqlBase -f (Join-Path $repoRoot $t)
    if ($LASTEXITCODE -ne 0) {
      Write-Output ("FAIL: " + $t + " (exit " + $LASTEXITCODE + ")")
      $failures += 1
    } else {
      Write-Output ("PASS: " + $t)
    }
  }

  if ($failures -gt 0) {
    Write-Error "$failures SQL integration test(s) failed."
    exit 1
  }
  Write-Output ("ALL " + $sqlTests.Count + " SQL integration tests PASSED cleanly from empty DB (with local pg_cron stub).")
} finally {
  Cleanup
}

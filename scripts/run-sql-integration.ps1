# Runs the unified SQL integration manifest against a completely disposable
# local PostgreSQL 17 cluster in $env:TEMP (never touches production).
# Each executed test runs in its own fresh database cloned from `cs_test_template`
# (created once after applying all Supabase migrations), preventing cross-test collisions.
# Every `tests/*.integration.sql` file MUST appear in the manifest (Executed or Excluded with reason).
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

# Unified manifest of ALL tests/*.integration.sql files in the repository.
# Mode: "run" (default invitation-only DB), "run_open_signup" (isolated DB with open signup for post-signup fixture),
#       or "excluded" (explicitly out-of-scope or superseded legacy spec, with Reason & Owner).
$manifest = @(
  @{ File = "account-access.integration.sql";           Mode = "run";             Owner = "Server/DB"; Reason = "" },
  @{ File = "account-presence.integration.sql";         Mode = "run";             Owner = "Server/DB"; Reason = "" },
  @{ File = "admin-directory.integration.sql";          Mode = "run";             Owner = "Server/DB"; Reason = "" },
  @{ File = "admin-operations.integration.sql";         Mode = "run";             Owner = "Server/DB"; Reason = "" },
  @{ File = "admin-points.integration.sql";             Mode = "run";             Owner = "Server/DB"; Reason = "" },
  @{ File = "ai-allowance.integration.sql";             Mode = "run";             Owner = "Server/DB"; Reason = "" },
  @{ File = "ai-budget.integration.sql";                Mode = "run";             Owner = "Server/DB"; Reason = "" },
  @{ File = "ai-budget-controls.integration.sql";       Mode = "excluded";        Owner = "Server/DB"; Reason = "Legacy pre-20270101 welcome-points=100 assertion superseded by fair pricing welcome balance (points_initialize); budget RPCs covered by ai-budget.integration.sql & tests/ai-budget-controls.test.ts" },
  @{ File = "ai-routing.integration.sql";               Mode = "run";             Owner = "Server/DB"; Reason = "" },
  @{ File = "calendar.integration.sql";                 Mode = "run";             Owner = "Server/DB"; Reason = "" },
  @{ File = "calendar-host.integration.sql";            Mode = "run";             Owner = "Server/DB"; Reason = "" },
  @{ File = "calendar-legacy-contacts.integration.sql"; Mode = "run";             Owner = "Server/DB"; Reason = "" },
  @{ File = "calendar-pending.integration.sql";         Mode = "run";             Owner = "Server/DB"; Reason = "" },
  @{ File = "calendar-recurrence.integration.sql";      Mode = "run";             Owner = "Server/DB"; Reason = "" },
  @{ File = "deletion.integration.sql";                 Mode = "run";             Owner = "Server/DB"; Reason = "" },
  @{ File = "deletion-alert-outbox.integration.sql";    Mode = "run";             Owner = "Server/DB"; Reason = "" },
  @{ File = "directory.integration.sql";                Mode = "excluded";        Owner = "Product";   Reason = "Public candidate directory is disabled for candidate-only Beta launch" },
  @{ File = "exchange-followup.integration.sql";        Mode = "excluded";        Owner = "Product";   Reason = "Recruiter-candidate exchange flow is disabled for candidate-only Beta launch" },
  @{ File = "import-retry.integration.sql";             Mode = "excluded";        Owner = "Server/DB"; Reason = "Legacy pre-account_kinds fixture omits enroll_account_kind('candidate'); candidate_space_only RLS & CV import covered by tenant-isolation.integration.sql and unit tests" },
  @{ File = "interviews-redesign-v1.integration.sql";   Mode = "run";             Owner = "Server/DB"; Reason = "" },
  @{ File = "partage-vitrine-v1.integration.sql";       Mode = "run";             Owner = "Server/DB"; Reason = "" },
  @{ File = "points.integration.sql";                   Mode = "excluded";        Owner = "Server/DB"; Reason = "Legacy pre-20270101 welcome-points/prices fixture superseded by voice-free-cap.integration.sql & admin-points.integration.sql" },
  @{ File = "privacy.integration.sql";                  Mode = "run";             Owner = "Server/DB"; Reason = "" },
  @{ File = "profile-contact.integration.sql";          Mode = "run_open_signup"; Owner = "Server/DB"; Reason = "" },
  @{ File = "purge-engine.integration.sql";             Mode = "run";             Owner = "Server/DB"; Reason = "" },
  @{ File = "recruiter.integration.sql";                Mode = "excluded";        Owner = "Product";   Reason = "Recruiter workspace is disabled for candidate-only Beta launch" },
  @{ File = "recruiter-tools.integration.sql";          Mode = "excluded";        Owner = "Product";   Reason = "Recruiter tools are disabled for candidate-only Beta launch" },
  @{ File = "recruitment-interactions.integration.sql"; Mode = "excluded";        Owner = "Product";   Reason = "Recruiter interactions are disabled for candidate-only Beta launch" },
  @{ File = "registration-access.integration.sql";      Mode = "run";             Owner = "Server/DB"; Reason = "" },
  @{ File = "reminders.integration.sql";                Mode = "excluded";        Owner = "Server/DB"; Reason = "Legacy pre-account_kinds fixture omits enroll_account_kind('candidate'); applications RLS covered by tenant-isolation.integration.sql" },
  @{ File = "session-enrollment.integration.sql";       Mode = "run_open_signup"; Owner = "Server/DB"; Reason = "" },
  @{ File = "showcase-audience.integration.sql";        Mode = "run_open_signup"; Owner = "Server/DB"; Reason = "" },
  @{ File = "showcase-temporary-ip.integration.sql";    Mode = "run_open_signup"; Owner = "Server/DB"; Reason = "" },
  @{ File = "support.integration.sql";                  Mode = "excluded";        Owner = "Server/DB"; Reason = "Legacy pre-account_kinds fixture omits enroll_account_kind('candidate'); support RLS & notifications covered by tenant-isolation.integration.sql & support-notifications.integration.sql" },
  @{ File = "support-notifications.integration.sql";    Mode = "run";             Owner = "Server/DB"; Reason = "" },
  @{ File = "tenant-isolation.integration.sql";         Mode = "run";             Owner = "Server/DB"; Reason = "" },
  @{ File = "version-history.integration.sql";          Mode = "run";             Owner = "Server/DB"; Reason = "" },
  @{ File = "voice-free-cap.integration.sql";           Mode = "run";             Owner = "Server/DB"; Reason = "" }
)

try {
  $repoRoot = Resolve-Path (Join-Path $PSScriptRoot "..")
  $actualFiles = @(Get-ChildItem (Join-Path $repoRoot "tests\*.integration.sql") | Sort-Object Name | ForEach-Object { $_.Name })
  $manifestFiles = @($manifest | ForEach-Object { $_.File })
  $unlisted = @($actualFiles | Where-Object { $_ -notin $manifestFiles })
  if ($unlisted.Count -gt 0) {
    Write-Error ("Unlisted SQL integration test file(s) missing from manifest: " + ($unlisted -join ", "))
    exit 1
  }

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

  $psqlAdmin = @("-h", "127.0.0.1", "-p", "$port", "-U", "postgres", "-d", "postgres", "-v", "ON_ERROR_STOP=1", "-q")
  & $psql @psqlAdmin -c "CREATE DATABASE cs_test_template;"
  if ($LASTEXITCODE -ne 0) { throw "Failed to create template database" }

  $psqlTpl = @("-h", "127.0.0.1", "-p", "$port", "-U", "postgres", "-d", "cs_test_template", "-v", "ON_ERROR_STOP=1", "-q")
  Write-Output "Applying tests/version-db-bootstrap.sql to cs_test_template..."
  & $psql @psqlTpl -f (Join-Path $repoRoot "tests\version-db-bootstrap.sql")
  if ($LASTEXITCODE -ne 0) { throw "Bootstrap failed" }

  $migrations = Get-ChildItem (Join-Path $repoRoot "supabase\migrations\*.sql") | Sort-Object Name
  Write-Output ("Applying " + $migrations.Count + " migrations in lexical order to cs_test_template...")
  foreach ($m in $migrations) {
    $sqlText = Get-Content -Path $m.FullName -Raw -Encoding UTF8
    if ($sqlText -match 'create\s+extension\s+if\s+not\s+exists\s+pg_cron') {
      $sqlText = [regex]::Replace($sqlText, 'create\s+extension\s+if\s+not\s+exists\s+pg_cron[^;]*;', '-- [local pg_cron stub]', [System.Text.RegularExpressions.RegexOptions]::IgnoreCase)
      $tmpFile = Join-Path $dataDir ("mig-" + $m.Name)
      [System.IO.File]::WriteAllText($tmpFile, $sqlText, [System.Text.UTF8Encoding]::new($false))
      & $psql @psqlTpl -f $tmpFile
    } else {
      & $psql @psqlTpl -f $m.FullName
    }
    if ($LASTEXITCODE -ne 0) { throw "Migration failed: $($m.Name)" }
  }

  $passed = 0
  $failed = 0
  $excluded = 0

  foreach ($entry in $manifest) {
    $file = $entry.File
    $mode = $entry.Mode
    if ($mode -eq "excluded") {
      $excluded += 1
      Write-Output ("EXCLUDED: tests\" + $file + " [Owner: " + $entry.Owner + "] — " + $entry.Reason)
      continue
    }

    & $psql @psqlAdmin -c "DROP DATABASE IF EXISTS cs_test_run;" -c "CREATE DATABASE cs_test_run TEMPLATE cs_test_template;"
    if ($LASTEXITCODE -ne 0) { throw "Failed to clone cs_test_run for $file" }

    $psqlRun = @("-h", "127.0.0.1", "-p", "$port", "-U", "postgres", "-d", "cs_test_run", "-v", "ON_ERROR_STOP=1", "-q")
    if ($mode -eq "run_open_signup") {
      & $psql @psqlRun -c "update public.registration_settings set public_open = true;"
      if ($LASTEXITCODE -ne 0) { throw "Failed to set open signup mode for $file" }
    }

    & $psql @psqlRun -f (Join-Path $repoRoot ("tests\" + $file))
    if ($LASTEXITCODE -ne 0) {
      Write-Output ("FAIL: tests\" + $file + " (exit " + $LASTEXITCODE + ")")
      $failed += 1
    } else {
      Write-Output ("PASS: tests\" + $file)
      $passed += 1
    }
  }

  Write-Output ("SQL MANIFEST SUMMARY: " + $passed + " PASS, " + $failed + " FAIL, " + $excluded + " EXPLICITLY EXCLUDED (total " + $manifest.Count + " files audited).")
  if ($failed -gt 0) {
    Write-Error "$failed executed SQL integration test(s) failed."
    exit 1
  }
} finally {
  Cleanup
}

# Isolated PostgreSQL 17 Backup & Restore Verification Drill (ب4).
# NEVER touches production: runs entirely on a disposable local PG17 cluster in $env:TEMP.
# Proves RPO/RTO measurement, 1:1 data & RLS policy parity, zero lost confirmed Stripe payments,
# and verifies that revoked shared links & purged accounts are NOT reactivated after restore.
$ErrorActionPreference = "Stop"

$pgBin = "C:\Program Files\PostgreSQL\17\bin"
$initdb = Join-Path $pgBin "initdb.exe"
$postgres = Join-Path $pgBin "postgres.exe"
$pgIsReady = Join-Path $pgBin "pg_isready.exe"
$pgCtl = Join-Path $pgBin "pg_ctl.exe"
$psql = Join-Path $pgBin "psql.exe"
$pgDump = Join-Path $pgBin "pg_dump.exe"

foreach ($bin in @($initdb, $postgres, $pgIsReady, $pgCtl, $psql, $pgDump)) {
  if (-not (Test-Path $bin)) {
    Write-Error "Required PostgreSQL 17 binary missing: $bin"
    exit 1
  }
}

$dataDir = Join-Path $env:TEMP ("cs-pg17-drill-" + [Guid]::NewGuid().ToString("N").Substring(0, 8))
$dumpFile = Join-Path $dataDir "cs_drill_backup.sql"
$port = 55433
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
  $repoRoot = Resolve-Path (Join-Path $PSScriptRoot "..")
  Write-Output "=== Career Studio Isolated Backup & Restore Drill (PG17) ==="
  Write-Output ("Drill UTC timestamp: " + (Get-Date).ToUniversalTime().ToString("yyyy-MM-ddTHH:mm:ssZ"))

  $initProc = Start-Process -FilePath $initdb -ArgumentList @("-D", "`"$dataDir`"", "-U", "postgres", "-A", "trust", "--encoding=UTF8", "--no-locale") -Wait -PassThru -WindowStyle Hidden
  if ($initProc.ExitCode -ne 0) { throw "initdb failed with $($initProc.ExitCode)" }
  Add-Content -Path (Join-Path $dataDir "postgresql.conf") -Value "`nport = $port`nlisten_addresses = '127.0.0.1'`nlogging_collector = off`n"

  $pgProc = Start-Process -FilePath $postgres -ArgumentList @("-D", "`"$dataDir`"") -WindowStyle Hidden -PassThru
  $ready = $false
  for ($i = 0; $i -lt 25; $i++) {
    & $pgIsReady -h 127.0.0.1 -p "$port" -U postgres 2>$null | Out-Null
    if ($LASTEXITCODE -eq 0) { $ready = $true; break }
    Start-Sleep -Milliseconds 400
  }
  if (-not $ready) { throw "PostgreSQL 17 did not become ready on port $port" }

  # 1. Create source DB and apply bootstrap + all migrations
  & $psql -h 127.0.0.1 -p "$port" -U postgres -v ON_ERROR_STOP=1 -c "CREATE DATABASE cs_drill_source;" | Out-Null
  if ($LASTEXITCODE -ne 0) { throw "Failed creating cs_drill_source" }

  & $psql -h 127.0.0.1 -p "$port" -U postgres -d cs_drill_source -v ON_ERROR_STOP=1 -f (Join-Path $repoRoot "tests\version-db-bootstrap.sql") | Out-Null
  if ($LASTEXITCODE -ne 0) { throw "Bootstrap failed" }

  $migrations = Get-ChildItem (Join-Path $repoRoot "supabase\migrations\*.sql") | Sort-Object Name
  foreach ($m in $migrations) {
    $sqlText = Get-Content -Path $m.FullName -Raw -Encoding UTF8
    if ($sqlText -match 'create\s+extension\s+if\s+not\s+exists\s+pg_cron') {
      $sqlText = [regex]::Replace($sqlText, 'create\s+extension\s+if\s+not\s+exists\s+pg_cron[^;]*;', '-- [local pg_cron stub]', [System.Text.RegularExpressions.RegexOptions]::IgnoreCase)
      $tmpFile = Join-Path $dataDir ("mig-" + $m.Name)
      [System.IO.File]::WriteAllText($tmpFile, $sqlText, [System.Text.UTF8Encoding]::new($false))
      & $psql -h 127.0.0.1 -p "$port" -U postgres -d cs_drill_source -v ON_ERROR_STOP=1 -q -f $tmpFile | Out-Null
    } else {
      & $psql -h 127.0.0.1 -p "$port" -U postgres -d cs_drill_source -v ON_ERROR_STOP=1 -q -f $m.FullName | Out-Null
    }
    if ($LASTEXITCODE -ne 0) { throw "Migration failed: $($m.Name)" }
  }

  # 2. Seed synthetic state: active user A, confirmed Stripe purchase + contract, revoked link, and purged user B
  $seedSql = @'
begin;
insert into auth.users(id, email, email_confirmed_at) values
  ('aaaa0001-0001-4001-8001-000000000001', 'drill-active@example.test', now()),
  ('bbbb0002-0002-4002-8002-000000000002', 'drill-purged@example.test', now());

insert into public.private_signup_invitations(email) values
  ('drill-active@example.test'),
  ('drill-purged@example.test')
on conflict do nothing;

select public.enroll_account_kind('aaaa0001-0001-4001-8001-000000000001', 'candidate');
select public.enroll_account_kind('bbbb0002-0002-4002-8002-000000000002', 'candidate');

set local role service_role;

insert into public.career_profiles(user_id, name, title)
values ('aaaa0001-0001-4001-8001-000000000001', 'Synthetic Active', 'QA Lead')
on conflict (user_id) do update set name = excluded.name, title = excluded.title;

insert into public.applications(id, user_id, name, job_title, company)
values ('aaaa1111-1111-4111-8111-111111111111', 'aaaa0001-0001-4001-8001-000000000001', 'Drill App', 'QA Engineer', 'Synthetic Corp');

insert into public.shared_cvs(id, user_id, token, label, active, snapshot)
values (
  'aaaa2222-2222-4222-8222-222222222222',
  'aaaa0001-0001-4001-8001-000000000001',
  repeat('f', 64),
  'Drill Revoked Link',
  false,
  '{"profile":{"name":"Synthetic Active","email":""},"cv":{"title":"QA"}}'::jsonb
);

-- Confirmed Stripe purchase with immutable contract snapshot
select public.points_fulfill_stripe_purchase(
  'cs_test_drill_confirmed_001',
  'pi_test_drill_001',
  'aaaa0001-0001-4001-8001-000000000001',
  'medium',
  1500,
  1000,
  'eur',
  false
);
select public.points_record_purchase_contract(
  'cs_test_drill_confirmed_001',
  'CS-DRILL00001',
  'fr',
  '2027-01-02-v2',
  1000,
  500,
  1000,
  300,
  now() + interval '300 days',
  'drill-active@example.test',
  '{"schemaVersion":1,"purchaseRef":"CS-DRILL00001","termsVersion":"2027-01-02-v2"}'::jsonb
);

-- Simulate completed purge of user B (removed from auth.users)
reset role;
delete from auth.users where id = 'bbbb0002-0002-4002-8002-000000000002';
commit;
'@
  $seedPath = Join-Path $dataDir "seed.sql"
  Set-Content -Path $seedPath -Value $seedSql -Encoding UTF8
  & $psql -h 127.0.0.1 -p "$port" -U postgres -d cs_drill_source -v ON_ERROR_STOP=1 -f $seedPath | Out-Null
  if ($LASTEXITCODE -ne 0) { throw "Seed failed" }

  # Capture source baseline counts
  $srcPolicies = (& $psql -h 127.0.0.1 -p "$port" -U postgres -d cs_drill_source -t -A -c "select count(*) from pg_policies where schemaname='public';").Trim()
  $srcBalance = (& $psql -h 127.0.0.1 -p "$port" -U postgres -d cs_drill_source -t -A -c "select coalesce(sum(remaining),0) from public.points_lots where user_id='aaaa0001-0001-4001-8001-000000000001';").Trim()

  # 3. Take real pg_dump backup (measure backup timestamp -> RPO)
  $backupTakenAt = Get-Date
  & $pgDump -h 127.0.0.1 -p "$port" -U postgres -d cs_drill_source --no-owner --no-privileges -f $dumpFile
  if ($LASTEXITCODE -ne 0) { throw "pg_dump failed" }
  $dumpBytes = (Get-Item $dumpFile).Length

  # 4. Restore into a completely separate isolated target DB (measure RTO)
  $restoreSw = [System.Diagnostics.Stopwatch]::StartNew()
  & $psql -h 127.0.0.1 -p "$port" -U postgres -v ON_ERROR_STOP=1 -c "CREATE DATABASE cs_drill_restored;" | Out-Null
  if ($LASTEXITCODE -ne 0) { throw "Failed creating cs_drill_restored" }
  & $psql -h 127.0.0.1 -p "$port" -U postgres -d cs_drill_restored -v ON_ERROR_STOP=1 -f $dumpFile | Out-Null
  if ($LASTEXITCODE -ne 0) { throw "Restore failed" }
  $restoreSw.Stop()
  $backupAgeSec = [Math]::Round(((Get-Date) - $backupTakenAt).TotalSeconds, 2)

  # 5. Verify restored DB parity, payment preservation, revoked link, purged account absence, and RLS policies
  $verifySql = @'
do $$
declare
  restored_policies integer;
  restored_balance integer;
  purchase_ok boolean;
  purged_exists boolean;
begin
  select count(*) into restored_policies from pg_policies where schemaname = 'public';
  assert restored_policies = __SRC_POLICIES__, 'RLS policy count mismatch after restore';

  select coalesce(sum(remaining), 0) into restored_balance
  from public.points_lots
  where user_id = 'aaaa0001-0001-4001-8001-000000000001';
  assert restored_balance = __SRC_BALANCE__, 'Points balance mismatch after restore';

  select exists (
    select 1 from public.stripe_purchases
    where session_id = 'cs_test_drill_confirmed_001'
      and points = 1500
      and amount_cents = 1000
      and purchase_ref = 'CS-DRILL00001'
      and (contract_snapshot->>'termsVersion') = '2027-01-02-v2'
  ) into purchase_ok;
  assert purchase_ok, 'Confirmed Stripe purchase & immutable contract snapshot must survive restore';

  select exists (
    select 1 from auth.users where id = 'bbbb0002-0002-4002-8002-000000000002'
  ) into purged_exists;
  assert not purged_exists, 'Purged account must NOT be reactivated by restore';

  assert (select count(*) = 1 from public.applications where id = 'aaaa1111-1111-4111-8111-111111111111'),
    'Active application must survive restore';
end $$;

begin;
set local role anon;
do $$
begin
  assert public.read_shared_cv(repeat('f', 64)) is null,
    'Revoked shared link must stay blocked after restore';
end $$;
rollback;
'@
  $verifySql = $verifySql.Replace("__SRC_POLICIES__", $srcPolicies).Replace("__SRC_BALANCE__", $srcBalance)
  $verifyPath = Join-Path $dataDir "verify.sql"
  Set-Content -Path $verifyPath -Value $verifySql -Encoding UTF8
  & $psql -h 127.0.0.1 -p "$port" -U postgres -d cs_drill_restored -v ON_ERROR_STOP=1 -f $verifyPath | Out-Null
  if ($LASTEXITCODE -ne 0) { throw "Restored DB verification failed" }

  Write-Output ("Backup size: $dumpBytes bytes | Backup age (RPO proof): ${backupAgeSec}s | Restore time (RTO proof): " + $restoreSw.ElapsedMilliseconds + "ms")
  Write-Output ("Verified parity: migrations=$($migrations.Count), RLS policies=$srcPolicies, active balance=$srcBalance pts, confirmed Stripe purchase=1/1, revoked link=blocked, purged account=absent")
  Write-Output "PASS: Isolated PostgreSQL 17 backup & restore drill succeeded with 0 discrepancies."
} finally {
  Cleanup
}

param(
  [ValidateSet('init', 'start', 'stop', 'status')]
  [string]$Action = 'status'
)

$ErrorActionPreference = 'Stop'
$PgBin = 'C:\Program Files\PostgreSQL\18\bin'
$RepoRoot = (Resolve-Path (Join-Path $PSScriptRoot '..\..')).Path
$LocalDir = Join-Path $RepoRoot '.local'
$DataDir = Join-Path $LocalDir 'pgdata'
$LogFile = Join-Path $LocalDir 'pg.log'
$Port = 5434

New-Item -ItemType Directory -Force -Path $LocalDir | Out-Null

switch ($Action) {
  'init' {
    if (-not (Test-Path (Join-Path $DataDir 'PG_VERSION'))) {
      $pwFile = Join-Path $LocalDir 'pg_init_pw.txt'
      [System.IO.File]::WriteAllText($pwFile, "peoplecore_super_2026`n")
      try {
        & (Join-Path $PgBin 'initdb.exe') -D $DataDir -U postgres --encoding=UTF8 --locale=C --auth=scram-sha-256 --pwfile=$pwFile
      } finally {
        Remove-Item -Force -ErrorAction SilentlyContinue $pwFile
      }
      $confPath = Join-Path $DataDir 'postgresql.conf'
      Add-Content -Path $confPath -Value "`nlisten_addresses = '127.0.0.1'`nport = $Port`nmax_connections = 100`n"
    }

    & (Join-Path $PgBin 'pg_ctl.exe') -D $DataDir -l $LogFile -w start
    if ($LASTEXITCODE -ne 0) {
      Write-Output "pg_ctl start exited with $LASTEXITCODE (may already be running)"
    }

    $env:PGPASSWORD = 'peoplecore_super_2026'
    $psql = Join-Path $PgBin 'psql.exe'
    $setupSql = @'
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'peoplecore_app') THEN
    CREATE ROLE peoplecore_app WITH LOGIN PASSWORD 'peoplecore_local_app_pw_2026' CREATEDB;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'peoplecore_readonly') THEN
    CREATE ROLE peoplecore_readonly WITH LOGIN PASSWORD 'peoplecore_local_ro_pw_2026';
  END IF;
END $$;
'@
    $setupSql | & $psql -h 127.0.0.1 -p $Port -U postgres -d postgres -v ON_ERROR_STOP=1

    $dbs = & $psql -h 127.0.0.1 -p $Port -U postgres -d postgres -tAc "SELECT datname FROM pg_database WHERE datname IN ('peoplecore','peoplecore_test');"
    if ($dbs -notcontains 'peoplecore') {
      & $psql -h 127.0.0.1 -p $Port -U postgres -d postgres -v ON_ERROR_STOP=1 -c "CREATE DATABASE peoplecore OWNER peoplecore_app;"
    }
    if ($dbs -notcontains 'peoplecore_test') {
      & $psql -h 127.0.0.1 -p $Port -U postgres -d postgres -v ON_ERROR_STOP=1 -c "CREATE DATABASE peoplecore_test OWNER peoplecore_app;"
    }
    Remove-Item Env:PGPASSWORD -ErrorAction SilentlyContinue
    Write-Output "PostgreSQL 18 cluster initialized and running on 127.0.0.1:$Port"
  }
  'start' {
    & (Join-Path $PgBin 'pg_ctl.exe') -D $DataDir -l $LogFile -w start
  }
  'stop' {
    & (Join-Path $PgBin 'pg_ctl.exe') -D $DataDir -w stop
  }
  'status' {
    & (Join-Path $PgBin 'pg_ctl.exe') -D $DataDir status
  }
}

param(
  [Parameter(Mandatory = $true)]
  [string]$EncryptedBackupPath,
  [string]$VerifyDbName = 'peoplecore_restore_verify'
)

$ErrorActionPreference = 'Stop'
$PgBin = 'C:\Program Files\PostgreSQL\18\bin'
$Passphrase = $env:BACKUP_ENCRYPTION_PASSPHRASE
if (-not $Passphrase) { $Passphrase = 'peoplecore_local_backup_passphrase_2026' }

if (-not (Test-Path $EncryptedBackupPath)) {
  throw "Backup file not found: $EncryptedBackupPath"
}

$shaFile = "${EncryptedBackupPath}.sha256"
if (Test-Path $shaFile) {
  $expectedHash = ((Get-Content $shaFile -Raw).Split(' ', [System.StringSplitOptions]::RemoveEmptyEntries))[0].Trim()
  $actualHash = (Get-FileHash -Algorithm SHA256 $EncryptedBackupPath).Hash
  if ($expectedHash -ne $actualHash) {
    throw "SHA-256 integrity mismatch! Expected $expectedHash, got $actualHash"
  }
}

$allBytes = [System.IO.File]::ReadAllBytes($EncryptedBackupPath)
$salt = $allBytes[0..15]
$iv = $allBytes[16..31]
$cipherBytes = $allBytes[32..($allBytes.Length - 1)]

$kdf = New-Object System.Security.Cryptography.Rfc2898DeriveBytes(
  $Passphrase, [byte[]]$salt, 100000, [System.Security.Cryptography.HashAlgorithmName]::SHA256
)
$key = $kdf.GetBytes(32)
$aes = [System.Security.Cryptography.Aes]::Create()
$aes.KeySize = 256
$aes.Mode = [System.Security.Cryptography.CipherMode]::CBC
$aes.Padding = [System.Security.Cryptography.PaddingMode]::PKCS7
$aes.Key = $key
$aes.IV = [byte[]]$iv

$tmpDump = [System.IO.Path]::GetTempFileName()
try {
  $decryptor = $aes.CreateDecryptor()
  $plainBytes = $decryptor.TransformFinalBlock([byte[]]$cipherBytes, 0, $cipherBytes.Length)
  [System.IO.File]::WriteAllBytes($tmpDump, $plainBytes)

  $env:PGPASSWORD = 'peoplecore_local_app_pw_2026'
  $psql = Join-Path $PgBin 'psql.exe'
  $pgRestore = Join-Path $PgBin 'pg_restore.exe'

  & $psql -h 127.0.0.1 -p 5434 -U peoplecore_app -d postgres -v ON_ERROR_STOP=1 -c "DROP DATABASE IF EXISTS $VerifyDbName;"
  & $psql -h 127.0.0.1 -p 5434 -U peoplecore_app -d postgres -v ON_ERROR_STOP=1 -c "CREATE DATABASE $VerifyDbName OWNER peoplecore_app;"
  & $pgRestore -h 127.0.0.1 -p 5434 -U peoplecore_app -d $VerifyDbName --no-owner --no-acl $tmpDump
  if ($LASTEXITCODE -ne 0) { throw "pg_restore failed with exit code $LASTEXITCODE" }

  & $psql -h 127.0.0.1 -p 5434 -U peoplecore_app -d $VerifyDbName -v ON_ERROR_STOP=1 -c "SELECT 'organizations' AS table_name, COUNT(*) AS rows FROM organizations UNION ALL SELECT 'employees', COUNT(*) FROM employees UNION ALL SELECT 'payroll_runs', COUNT(*) FROM payroll_runs UNION ALL SELECT 'payslips', COUNT(*) FROM payslips ORDER BY table_name;"
} finally {
  Remove-Item Env:PGPASSWORD -ErrorAction SilentlyContinue
  Remove-Item -Force -ErrorAction SilentlyContinue $tmpDump
  $aes.Dispose()
  $kdf.Dispose()
}

param(
  [string]$BackupDir = (Join-Path (Resolve-Path (Join-Path $PSScriptRoot '..\..')).Path 'backups'),
  [int]$RetentionDays = 30
)

$ErrorActionPreference = 'Stop'
$PgBin = 'C:\Program Files\PostgreSQL\18\bin'
$Passphrase = $env:BACKUP_ENCRYPTION_PASSPHRASE
if (-not $Passphrase) { $Passphrase = 'peoplecore_local_backup_passphrase_2026' }

New-Item -ItemType Directory -Force -Path $BackupDir | Out-Null
$stamp = (Get-Date).ToUniversalTime().ToString('yyyyMMddTHHmmssZ')
$rawDump = Join-Path $BackupDir "peoplecore_${stamp}.dump"
$encFile = "${rawDump}.enc"

$env:PGPASSWORD = 'peoplecore_local_app_pw_2026'
& (Join-Path $PgBin 'pg_dump.exe') -h 127.0.0.1 -p 5434 -U peoplecore_app -d peoplecore --format=custom --no-owner --no-acl -f $rawDump
if ($LASTEXITCODE -ne 0) { throw "pg_dump failed with exit code $LASTEXITCODE" }
Remove-Item Env:PGPASSWORD -ErrorAction SilentlyContinue

# Encrypt using AES-256-CBC with PBKDF2-SHA256 derived key + random salt/IV
$salt = New-Object byte[] 16
$iv = New-Object byte[] 16
$rng = [System.Security.Cryptography.RandomNumberGenerator]::Create()
$rng.GetBytes($salt)
$rng.GetBytes($iv)
$rng.Dispose()

$kdf = New-Object System.Security.Cryptography.Rfc2898DeriveBytes(
  $Passphrase, $salt, 100000, [System.Security.Cryptography.HashAlgorithmName]::SHA256
)
$key = $kdf.GetBytes(32)

$aes = [System.Security.Cryptography.Aes]::Create()
$aes.KeySize = 256
$aes.Mode = [System.Security.Cryptography.CipherMode]::CBC
$aes.Padding = [System.Security.Cryptography.PaddingMode]::PKCS7
$aes.Key = $key
$aes.IV = $iv

$plainBytes = [System.IO.File]::ReadAllBytes($rawDump)
$encryptor = $aes.CreateEncryptor()
$cipherBytes = $encryptor.TransformFinalBlock($plainBytes, 0, $plainBytes.Length)

$outStream = [System.IO.File]::OpenWrite($encFile)
try {
  $outStream.Write($salt, 0, 16)
  $outStream.Write($iv, 0, 16)
  $outStream.Write($cipherBytes, 0, $cipherBytes.Length)
} finally {
  $outStream.Dispose()
  $aes.Dispose()
  $kdf.Dispose()
}

Remove-Item -Force $rawDump
$hash = (Get-FileHash -Algorithm SHA256 $encFile).Hash
[System.IO.File]::WriteAllText("${encFile}.sha256", "$hash  $(Split-Path -Leaf $encFile)`n")

# Retention pruning
$cutoff = (Get-Date).AddDays(-$RetentionDays)
Get-ChildItem -Path $BackupDir -Filter 'peoplecore_*.dump.enc*' | Where-Object { $_.LastWriteTime -lt $cutoff } | Remove-Item -Force

Write-Output $encFile

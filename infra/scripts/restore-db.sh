#!/usr/bin/env bash
set -euo pipefail

# PeopleCore Encrypted Backup Restore & Integrity Verification Script
ENC_FILE="${1:?Usage: restore-db.sh <path-to-dump.enc>}"
PASSPHRASE="${BACKUP_ENCRYPTION_PASSPHRASE:?BACKUP_ENCRYPTION_PASSPHRASE is required}"
ADMIN_PG_URL="${ADMIN_DATABASE_URL:?ADMIN_DATABASE_URL is required}"
VERIFY_DB="${VERIFY_DB_NAME:-peoplecore_restore_verify}"

TMP_DUMP=$(mktemp /tmp/peoplecore_restore_XXXXXX.dump)
trap 'rm -f "$TMP_DUMP"' EXIT

if [ -f "${ENC_FILE}.sha256" ]; then
  sha256sum -c "${ENC_FILE}.sha256"
fi

echo "[restore] Decrypting ${ENC_FILE}..."
openssl enc -d -aes-256-cbc -pbkdf2 -iter 100000 -in "$ENC_FILE" -out "$TMP_DUMP" -pass env:BACKUP_ENCRYPTION_PASSPHRASE

echo "[restore] Recreating isolated verification database ${VERIFY_DB}..."
psql "$ADMIN_PG_URL" -v ON_ERROR_STOP=1 -c "DROP DATABASE IF EXISTS ${VERIFY_DB};"
psql "$ADMIN_PG_URL" -v ON_ERROR_STOP=1 -c "CREATE DATABASE ${VERIFY_DB};"

VERIFY_URL="${ADMIN_PG_URL%/*}/${VERIFY_DB}"
pg_restore --no-owner --no-acl -d "$VERIFY_URL" "$TMP_DUMP"

echo "[restore] Verifying core table integrity..."
psql "$VERIFY_URL" -v ON_ERROR_STOP=1 -c "
  SELECT 'organizations' AS tbl, COUNT(*) FROM organizations
  UNION ALL SELECT 'employees', COUNT(*) FROM employees
  UNION ALL SELECT 'payroll_runs', COUNT(*) FROM payroll_runs
  UNION ALL SELECT 'payslips', COUNT(*) FROM payslips;
"
echo "[restore] Verification completed cleanly."

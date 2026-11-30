#!/usr/bin/env bash
set -euo pipefail

# PeopleCore Encrypted PostgreSQL Backup Script
BACKUP_DIR="${BACKUP_DIR:-./backups}"
RETENTION_DAYS="${BACKUP_RETENTION_DAYS:-30}"
PASSPHRASE="${BACKUP_ENCRYPTION_PASSPHRASE:?BACKUP_ENCRYPTION_PASSPHRASE is required}"
PG_URL="${DATABASE_URL:?DATABASE_URL is required}"

mkdir -p "$BACKUP_DIR"
STAMP=$(date -u +"%Y%m%dT%H%M%SZ")
RAW_DUMP="${BACKUP_DIR}/peoplecore_${STAMP}.dump"
ENC_FILE="${RAW_DUMP}.enc"

echo "[backup] Creating PostgreSQL custom dump..."
pg_dump --format=custom --no-owner --no-acl "$PG_URL" -f "$RAW_DUMP"

echo "[backup] Encrypting backup with AES-256-CBC + PBKDF2..."
openssl enc -aes-256-cbc -salt -pbkdf2 -iter 100000 -in "$RAW_DUMP" -out "$ENC_FILE" -pass env:BACKUP_ENCRYPTION_PASSPHRASE
rm -f "$RAW_DUMP"

sha256sum "$ENC_FILE" > "${ENC_FILE}.sha256"

echo "[backup] Applying retention policy (${RETENTION_DAYS} days)..."
find "$BACKUP_DIR" -name "peoplecore_*.dump.enc*" -mtime "+${RETENTION_DAYS}" -delete

echo "[backup] Completed encrypted backup: ${ENC_FILE}"

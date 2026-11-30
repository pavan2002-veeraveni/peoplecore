# PeopleCore HRMS — Deployment & Operations Guide

## 1. Prerequisites

- **Local Development**: Node.js 22+ (verified on v24.13.0), Python 3.13+, PostgreSQL 17/18 (`psql`, `pg_dump`, `pg_restore`).
- **Containerized Stack**: Docker Engine + Docker Compose v2 (optional Redis 7 for BullMQ queue mode).

## 2. Environment Configuration

Copy `.env.example` to `.env` and replace all placeholder secrets:
- `DATABASE_URL` (`peoplecore_app` least-privilege application database owner)
- `ANALYTICS_DATABASE_URL` (`peoplecore_readonly` read-only view user)
- `JWT_ACCESS_SECRET` and `JWT_REFRESH_SECRET` (minimum 32 random bytes each)
- `INTERNAL_SERVICE_SECRET` (shared HMAC secret between Express and Python FastAPI services)
- `BACKUP_ENCRYPTION_PASSPHRASE` (AES-256 backup encryption key)

## 3. Local Development Setup

```powershell
# 1. Start local PostgreSQL 18 cluster (127.0.0.1:5434)
powershell -ExecutionPolicy Bypass -File .\infra\scripts\pg-local.ps1 -Action init

# 2. Apply Prisma migrations and synthetic seed data
cd backend
npm install
npm run prisma:generate
npm run prisma:migrate
npm run prisma:seed

# 3. Start Python Payroll Engine (:8001) and Workforce Analytics (:8002)
cd ..\services\payroll-engine
.\.venv\Scripts\uvicorn app.main:app --host 127.0.0.1 --port 8001

cd ..\workforce-analytics
.\.venv\Scripts\uvicorn app.main:app --host 127.0.0.1 --port 8002

# 4. Start Express Backend (:4000) & Next.js Frontend (:3000)
cd ..\..\backend; npm run dev
cd ..\frontend; npm run dev
```

## 4. Docker Compose Production Deployment

`docker-compose.yml` isolates `postgres`, `redis`, `payroll-engine`, `workforce-analytics`, and `worker` inside `peoplecore_private` (`internal: true`), exposing only Nginx (`80`/`443`) publicly:

```bash
docker compose build
docker compose up -d
```

## 5. HTTPS / TLS Configuration

Mount TLS certificates into `/etc/nginx/certs/fullchain.pem` and `/etc/nginx/certs/privkey.pem`, uncomment the HTTPS `443` server block and HTTP->HTTPS `301` redirect in `infra/nginx/nginx.conf`, and set `COOKIE_SECURE=true` and `CORS_ORIGIN=https://your-domain`.

## 6. Encrypted Backups, Restore Verification & Retention

- **Windows**:
  - Backup: `powershell -ExecutionPolicy Bypass -File .\infra\scripts\backup-db.ps1`
  - Restore & Verify: `powershell -ExecutionPolicy Bypass -File .\infra\scripts\restore-db.ps1 -EncryptedBackupPath .\backups\<file>.dump.enc`
- **Linux**:
  - `infra/scripts/backup-db.sh` and `infra/scripts/restore-db.sh` use `pg_dump --format=custom`, `openssl enc -aes-256-cbc -pbkdf2`, SHA-256 verification, and 30-day retention pruning.

## 7. Monitoring & Health Checks

- Express readiness: `GET /api/v1/ready` (verifies PostgreSQL `SELECT 1` and Redis `PING` when enabled).
- FastAPI health: `GET /health` on `:8001` and `:8002`.
- Prometheus scrape targets and alert rules are provided in `infra/monitoring/prometheus.yml` and `infra/monitoring/alert-rules.yml`.

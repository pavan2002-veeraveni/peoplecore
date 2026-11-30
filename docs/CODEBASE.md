# PeopleCore HRMS — Codebase Guide

## 1. Repository Inspection & Initial State

An initial audit of `c:\Users\chinn\Downloads\peoplecore` confirmed that the workspace began as a greenfield repository containing only `.vscode/settings.json` (with no pre-existing frontend, backend, database schema, Python services, or tests). Note that `git` had to be initialized explicitly inside `peoplecore` so it would not resolve to a parent user-directory repository.

Host runtime capabilities verified during inspection:
- **Node.js**: `v24.13.0` (`npm 11.6.2`)
- **Python**: `3.13.15` (`pip 26.3`, `uv`)
- **PostgreSQL**: PostgreSQL 18 (`psql`, `initdb`, `pg_ctl`, `pg_dump`, `pg_restore`)
- **Redis & Docker**: Not pre-installed on the Windows host; therefore container definitions, Nginx config, and CI/CD pipelines (using Redis & PostgreSQL service containers) are authored in full, while local development supports both real Redis/BullMQ (when `REDIS_ENABLED=true`) and a PostgreSQL-backed durable job queue mode (`REDIS_ENABLED=false`) so all workers, retries, and recovery workflows can run and be tested locally without Docker.

## 2. Project Overview

**PeopleCore** is a modular, enterprise-grade Human Resource Management System (Employee Lifecycle, Attendance, Leave & Payroll Platform) designed with strict separation between:
1. **Next.js App Router Frontend (`frontend/`)**: Role-aware UI communicating exclusively with the Express REST API.
2. **Express.js + Prisma Backend (`backend/`)**: Authoritative business API, RBAC/resource authorization, database transactions, state machines, audit logging, document storage, sandbox integrations, and BullMQ job orchestration.
3. **Python Payroll Engine (`services/payroll-engine/`)**: Stateless FastAPI calculation microservice using `Decimal` arithmetic and configurable rounding/policy rules.
4. **Python Workforce Analytics Service (`services/workforce-analytics/`)**: Stateless FastAPI reporting service reading controlled PostgreSQL views / read-only contract payloads without duplicating authoritative HR data.

## 3. Folder Structure

```text
peoplecore/
├── .github/
│   ├── CODEOWNERS
│   ├── PULL_REQUEST_TEMPLATE.md
│   └── workflows/
│       ├── pr-validation.yml
│       ├── ci.yml
│       └── deploy.yml
├── backend/
│   ├── prisma/
│   │   ├── schema.prisma
│   │   ├── migrations/
│   │   └── seed.ts
│   ├── src/
│   │   ├── config/
│   │   ├── middleware/
│   │   ├── modules/
│   │   │   ├── auth/
│   │   │   ├── users/
│   │   │   ├── employees/
│   │   │   ├── departments/
│   │   │   ├── designations/
│   │   │   ├── organization/
│   │   │   ├── onboarding/
│   │   │   ├── attendance/
│   │   │   ├── shifts/
│   │   │   ├── holidays/
│   │   │   ├── leave/
│   │   │   ├── salary-components/
│   │   │   ├── payroll/
│   │   │   ├── payslips/
│   │   │   ├── performance/
│   │   │   ├── documents/
│   │   │   ├── notifications/
│   │   │   ├── integrations/
│   │   │   └── audit/
│   │   ├── jobs/
│   │   ├── queues/
│   │   ├── utils/
│   │   ├── types/
│   │   ├── app.ts
│   │   └── server.ts
│   ├── tests/
│   ├── Dockerfile
│   ├── package.json
│   └── tsconfig.json
├── frontend/
│   ├── src/
│   │   ├── app/
│   │   ├── components/
│   │   ├── lib/
│   │   └── types/
│   ├── tests/
│   ├── Dockerfile
│   ├── package.json
│   └── tsconfig.json
├── services/
│   ├── payroll-engine/
│   │   ├── app/
│   │   ├── tests/
│   │   ├── requirements.txt
│   │   └── Dockerfile
│   └── workforce-analytics/
│       ├── app/
│       ├── tests/
│       ├── requirements.txt
│       └── Dockerfile
├── infra/
│   ├── nginx/
│   ├── scripts/
│   └── monitoring/
├── docs/
├── docker-compose.yml
├── .env.example
└── README.md
```

## 4. Layer & Module Responsibilities

### Frontend Architecture (`frontend/`)
- **Framework**: Next.js App Router + React + TypeScript strict mode.
- **Styling & UI**: Tailwind CSS + Shadcn UI-aligned accessible Radix primitives + Lucide React icons + Recharts visualizations.
- **State & Forms**: TanStack Query for server state caching/invalidation, React Hook Form + Zod for client validation matching backend schemas.
- **Auth & Role Guards**: Short-lived access tokens held in memory/session with transparent refresh-token rotation via `/api/v1/auth/refresh`; UI guards hide inaccessible controls while backend RBAC remains authoritative.

### Backend Architecture (`backend/`)
Every domain module under `backend/src/modules/<module>/` follows a clean layered structure:
- `*.schemas.ts` — Zod validation schemas & inferred TypeScript DTOs.
- `*.service.ts` — Business rules, Prisma transactions, authorization scoping, state transitions, and audit recording.
- `*.controller.ts` — HTTP boundary mapping request inputs and returning unified `{ success, message, data, meta, requestId }` envelopes.
- `*.routes.ts` — Express router binding `authenticate`, `authorize(...)`, `validate(...)`, and controller handlers.

### Python Services (`services/`)
- **`payroll-engine`**: FastAPI + Pydantic v2 + Python `decimal.Decimal`. Computes gross pay, allowances, fixed/percentage deductions, overtime, unpaid leave deductions, and net pay. Protected by `X-Internal-Service-Token` + timestamped HMAC-SHA256 signature verification.
- **`workforce-analytics`**: FastAPI + Pydantic v2 + SQLAlchemy (read-only role/views against PostgreSQL) producing headcount, hiring, attrition, attendance, absenteeism, and leave utilization metrics with explicit formula metadata.

### Database Layer (`backend/prisma/`)
- **Authoritative System of Record**: PostgreSQL 18 via Prisma ORM + SQL migrations for PostgreSQL-native `CHECK` constraints, partial unique indexes, and read-only analytics views.
- **Precision & Timestamps**: `NUMERIC(14, 2)` / `NUMERIC(14, 4)` for money and rates; `TIMESTAMPTZ` in UTC everywhere, with `organizations.timezone` governing local attendance, shift, and holiday calculations.

## 5. How to Add a New Backend Module

1. Create `backend/src/modules/<name>/` with `<name>.schemas.ts`, `<name>.service.ts`, `<name>.controller.ts`, and `<name>.routes.ts`.
2. Add any new Prisma models/indexes in `backend/prisma/schema.prisma` and create a migration via `npx prisma migrate dev`.
3. Register permissions in `backend/src/config/permissions.ts` and seed mappings in `backend/prisma/seed.ts`.
4. Mount the router in `backend/src/app.ts` under `/api/v1/<name>` and add OpenAPI paths in `backend/src/config/swagger.ts`.
5. Add unit, validation, authorization/IDOR, and failure-path tests under `backend/tests/`.

## 6. Coding Conventions

- TypeScript `strict: true` in both `frontend` and `backend`; Python type hints + Pydantic strict validation in Python services.
- Never place business logic or direct database queries inside React components or Express controllers.
- Never use binary `float` for monetary arithmetic in JS/TS or Python (`Decimal` in Python, integer cents or `Prisma.Decimal` / stringified fixed-scale decimals in TypeScript).
- Wrap multi-step state mutations (leave approval + balance debit, payroll calculation + items, user creation + role assignment) in `$transaction`.
- Record audit logs for all sensitive reads (payslips, documents) and mutations without storing passwords, tokens, or raw bank secrets.

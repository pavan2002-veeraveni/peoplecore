# PeopleCore — Enterprise HRMS Platform

**Employee Lifecycle, Attendance, Leave & Payroll Platform**

PeopleCore is a full-stack enterprise HRMS built with Next.js App Router, Node.js/Express + Prisma + PostgreSQL, Redis/BullMQ, and two independent Python FastAPI microservices (`payroll-engine` using `Decimal` arithmetic and `workforce-analytics` querying read-only PostgreSQL views).

## Architecture at a Glance

- **Frontend (`frontend/`)**: Next.js 15 App Router, React 19, TypeScript strict, Tailwind CSS, Shadcn UI primitives, TanStack Query, React Hook Form + Zod, Recharts, Lucide React.
- **Backend (`backend/`)**: Express.js, TypeScript strict, Prisma ORM, PostgreSQL 18, Argon2id, JWT + Refresh Token Rotation with family reuse detection, RBAC + IDOR protection, Pino structured logging, Swagger OpenAPI (`/api/docs`), PDFKit payslips, BullMQ / durable background jobs.
- **Payroll Engine (`services/payroll-engine/`)**: Python 3.13 + FastAPI + Pydantic v2 + `Decimal` financial precision + explicit `ROUND_HALF_UP` rounding + HMAC internal service auth.
- **Workforce Analytics (`services/workforce-analytics/`)**: Python 3.13 + FastAPI + SQLAlchemy reading sanitized PostgreSQL views (`peoplecore_readonly`).

## Synthetic Demo Accounts (`Password: PeopleCore@2026`)

- `admin@peoplecore.local` — `ADMINISTRATOR`
- `hr@peoplecore.local` — `HR_OFFICER`
- `payroll@peoplecore.local` — `PAYROLL_SPECIALIST`
- `manager@peoplecore.local` — `MANAGER`
- `employee@peoplecore.local` — `EMPLOYEE`

## Quick Start (Local Development)

See [`docs/DEPLOYMENT.md`](docs/DEPLOYMENT.md) for complete setup, Docker Compose, encrypted backup/restore scripts, and CI/CD details.

# PeopleCore HRMS — Implementation Plan

## Phase 1: Repository Analysis & Planning (Current)
- Inspect existing workspace (`c:\Users\chinn\Downloads\peoplecore`), verify Node v24, Python 3.13, PostgreSQL 18, and host tooling.
- Initialize Git repository on `main` and create `.gitignore`, `.env.example`, `docs/CODEBASE.md`, `docs/SYSTEM_DESIGN.md`, `docs/DATABASE_DESIGN.md`, and `docs/IMPLEMENTATION_PLAN.md`.

## Phase 2: Database & Service Foundations
- Provision dedicated project-local PostgreSQL 18 cluster (`127.0.0.1:5434`) with least-privilege `peoplecore_app` and `peoplecore_readonly` roles.
- Scaffold `backend/` (Express + TypeScript strict + Prisma + Swagger + Pino + Helmet + Zod) and design complete Prisma schema + SQL migrations + deterministic synthetic seed data.
- Scaffold `services/payroll-engine/` and `services/workforce-analytics/` FastAPI services and `frontend/` Next.js App Router + Tailwind + Shadcn UI + TanStack Query.

## Phase 3: Authentication, RBAC & Organization
- Implement JWT access tokens, refresh token rotation with reuse detection, session revocation, password reset flow, and login rate limiting.
- Implement all 5 roles (`EMPLOYEE`, `MANAGER`, `HR_OFFICER`, `PAYROLL_SPECIALIST`, `ADMINISTRATOR`) with granular permissions and resource-level IDOR guards.
- Implement Organizations, Departments, Designations, Teams, Employees, Reporting Relationships, and Org Chart APIs.

## Phase 4: Employee Lifecycle & Documents
- Implement Onboarding templates, tasks, employee onboarding assignments, offboarding workflow, and employment history tracking.
- Implement secure private document upload/download, file-type/size validation, expiry tracking, and `document_access_logs`.

## Phase 5: Attendance, Shifts & Leave Engine
- Implement Shifts (including overnight shifts and breaks), Holidays, Clock-in/out with duplicate-event protection, organization timezone attribution, late/early/overtime calculations, and corrections.
- Implement Leave types, policies, transactional balances (`FOR UPDATE`), overlap rejection, multi-level approval chains, and cancellation.

## Phase 6: Payroll Engine & Idempotent Payroll Workflow
- Build Python Decimal payroll calculator (`calculate`, `validate`, `preview`) with configurable policies and explicit `ROUND_HALF_UP` rounding.
- Build Express payroll lifecycle (`DRAFT -> CALCULATING -> CALCULATED -> UNDER_REVIEW -> APPROVED -> FINALIZED`), idempotency protection, immutable snapshots, adjustments, PDF payslips, and mock bank-file export.

## Phase 7: Performance & Workforce Analytics
- Build Performance review cycles, goals, KPIs, self/manager assessments, and ratings.
- Build FastAPI Workforce Analytics endpoints reading PostgreSQL views with date-range & department filters and explicit formula metadata.

## Phase 8: Integrations, Queues & Audit Logs
- Implement BullMQ + durable PostgreSQL background jobs (accruals, attendance summaries, payslip PDFs, document expiry alerts, webhook retries, DLQ recovery).
- Implement sandbox Email, Calendar, Document Storage, and Bank Export adapters with HMAC webhook verification, timeouts, and exponential backoff retries.
- Implement immutable audit logging across all sensitive operations.

## Phase 9: Frontend Enterprise UI
- Build complete responsive Next.js dashboard and all 14 functional sections (`login`, `dashboard`, `employees`, `organization`, `onboarding`, `attendance`, `shifts`, `leave`, `payroll`, `payslips`, `performance`, `documents`, `analytics`, `admin`) wired to live backend APIs.

## Phase 10: DevOps, Governance & Documentation
- Author `Dockerfile`s, `docker-compose.yml`, `infra/nginx/nginx.conf`, backup/restore scripts (`.sh` and `.ps1`), Prometheus alert rules, and `.github/workflows/` CI/CD + branch governance (`CODEOWNERS`, PR template, `docs/GIT_GOVERNANCE.md`).
- Generate `docs/API_DOCUMENTATION.md`, Postman collection, `docs/SECURITY.md`, `docs/DEPLOYMENT.md`, `docs/INCIDENT_SIMULATIONS.md`, and `docs/ASSESSMENT_EVIDENCE.md`.

## Phase 11: Testing, Incident Simulation & Final Verification
- Run Vitest/Supertest backend tests (unit, RBAC/IDOR, leave concurrency, payroll idempotency, overnight shifts), pytest/HTTPX Python tests & benchmarks, frontend Vitest + Playwright E2E tests.
- Execute real PostgreSQL migrations, seeding, backup & restore verification, and reproduce + verify all 5 mandatory incident simulations.
- Record verified results in `docs/ASSESSMENT_EVIDENCE.md`.

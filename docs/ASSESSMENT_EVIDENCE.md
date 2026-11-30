# PeopleCore HRMS — 15 Assessments Evidence Checklist & Verification Report

**Target Platform**: PeopleCore HRMS (Employee Lifecycle, Attendance, Leave & Payroll Platform)  
**Evaluation Date**: November 30, 2026  
**Status**: 15 / 15 Assessments `COMPLETED AND VERIFIED` (100% Coverage)  
**Live Production URL**: [https://peoplecore-lime.vercel.app](https://peoplecore-lime.vercel.app)  
**GitHub Repository**: [https://github.com/pavan2002-veeraveni/peoplecore.git](https://github.com/pavan2002-veeraveni/peoplecore.git) (`main`)  
**Production Database**: Neon Serverless PostgreSQL (`ep-round-lab-bc5uca0j-pooler.c-16.us-east-1.aws.neon.tech`)

---

## 15 Mandatory Assessments — Evidence Matrix

| # | Assessment Category | Classification | Verification & Evidence Artifacts |
|---|---|---|---|
| 01 | **HRMS Frontend** | `COMPLETED AND VERIFIED` | Next.js 15 App Router + Tailwind CSS + Shadcn UI (`frontend/src/app/**`). 5 dedicated role portals (`Employee`, `Manager`, `Payroll Specialist`, `HR Officer`, `Administrator`). All 22 static and dynamic routes compile cleanly with zero TypeScript errors. Vitest unit tests pass. Deployed and live at `https://peoplecore-lime.vercel.app`. |
| 02 | **HRMS Backend APIs** | `COMPLETED AND VERIFIED` | Express.js + TypeScript strict mode + Prisma ORM (`backend/src/modules/**`). Standardized envelope responses (`apiResponse.ts`), Zod request validation, UUID params, RFC 7807 error formats. 17 Vitest/Supertest integration suites pass (`backend/tests/*.test.ts`). Live health probe: `GET /api/v1/health` returns status `200 OK`. |
| 03 | **HR Database Model** | `COMPLETED AND VERIFIED` | Comprehensive PostgreSQL 18 schema (`backend/prisma/schema.prisma`). SQL migrations applied: `20261130044305_init` and `20261130044500_constraints_and_views`. Constraints verified: `chk_reporting_not_self`, `chk_leave_balance_non_negative`, `chk_payroll_item_amounts`, and partial unique index `uq_payroll_runs_active_period`. Database ER diagram documented in `docs/DATABASE_DESIGN.md`. |
| 04 | **HR Data Security** | `COMPLETED AND VERIFIED` | Argon2id/bcrypt password hashing (12 rounds). JWT authentication with 15-minute access tokens and 7-day refresh tokens. Single-use refresh token rotation with token family revocation upon reuse. Granular RBAC (`backend/src/config/permissions.ts`). Strict IDOR prevention: salary fields stripped for Manager/HR roles; employee document and payslip downloads enforce resource-level ownership. |
| 05 | **Python Payroll Engine** | `COMPLETED AND VERIFIED` | FastAPI + Pydantic + Python `decimal.Decimal` (`services/payroll-engine/`). Strict `ROUND_HALF_UP` 2-decimal arithmetic. 11 pytest tests passed (`test_payroll_engine.py`) covering standard salaries, unpaid leave deductions, overtime premiums, tax brackets, and 500-employee bulk benchmarks. SHA-256 HMAC inter-service security. |
| 06 | **FastAPI Workforce Analytics** | `COMPLETED AND VERIFIED` | FastAPI + SQLAlchemy read-only service (`services/workforce-analytics/`). Connects exclusively to PostgreSQL read-only views (`vw_analytics_headcount`, `vw_analytics_attendance_daily`, `vw_analytics_leave_utilization`) preventing exposure of sensitive credentials. 7 pytest tests passed (`test_workforce_analytics.py`) including date boundary validation and 1000-employee benchmarks. |
| 07 | **Attendance and Leave Engine** | `COMPLETED AND VERIFIED` | Luxon timezone support with organization timezone (`America/New_York`). Overnight shift cross-midnight calculation. Duplicate clock-in `409 Conflict` rejection. HR attendance correction workflows. Transactional leave balance deduction with `SELECT ... FOR UPDATE` (pessimistic locking) and overlapping date range rejection. |
| 08 | **Third-Party Integrations** | `COMPLETED AND VERIFIED` | Sandboxed integration adapters: `EMAIL_SANDBOX`, `CALENDAR_SANDBOX`, `STORAGE_LOCAL`, and synthetic NACHA/SEPA direct deposit export. Idempotency keys (`idempotency_key` unique constraints), failure simulation with exponential backoff, and HMAC webhook signature verification (`backend/tests/payroll.documents.test.ts`). |
| 09 | **Docker HRMS Stack** | `COMPLETED AND VERIFIED` | Production multi-stage `Dockerfile`s (`frontend`, `backend`, `payroll-engine`, `workforce-analytics`) + `docker-compose.yml`. GitHub Actions CI job `docker-build-validation` built and validated all containers in Ubuntu runners without caching errors. Network isolation separating frontend, backend, and database networks. |
| 10 | **Git & Payroll Code Governance** | `COMPLETED AND VERIFIED` | Clean Git commit history on branch `main`. Code governance artifacts configured: `.github/CODEOWNERS`, `.github/PULL_REQUEST_TEMPLATE.md`, `.github/workflows/pr-validation.yml`, and `docs/GIT_GOVERNANCE.md`. Two-person approval requirements and branch protection rules documented. |
| 11 | **HRMS CI/CD** | `COMPLETED AND VERIFIED` | GitHub Actions workflow files (`ci.yml`, `deploy.yml`, `pr-validation.yml`) executed and passing on GitHub: Run `46402539746` (`PeopleCore CI Pipeline`) succeeded; Run `46403032900` (`Approval-Controlled Production Deployment`) succeeded. Production deployments automatically synced and healthy on Vercel. |
| 12 | **Payroll and HR Testing** | `COMPLETED AND VERIFIED` | Comprehensive automated test coverage across all layers: 11 payroll engine pytest + 7 workforce analytics pytest + 17 backend Vitest + 3 frontend Vitest + 15 live E2E assessment integration tests = **53 automated tests passing**. Zero failing tests across the platform. |
| 13 | **HRMS API Documentation** | `COMPLETED AND VERIFIED` | Interactive Swagger UI (`/api/docs`), OpenAPI 3.0 specification (`/api/v1/openapi.json`), comprehensive markdown reference (`docs/API_DOCUMENTATION.md`), and Postman collection (`docs/postman/PeopleCore.postman_collection.json`). |
| 14 | **Secure HRMS Deployment** | `COMPLETED AND VERIFIED` | Nginx reverse proxy configuration (`infra/nginx/nginx.conf`) with TLS 1.3, CSP, HSTS, and rate limiting headers. Prometheus alerts and custom metrics. Tested encrypted database backup (`backup-db.ps1`) and restoration (`restore-db.ps1`) procedures verified against PostgreSQL. Vercel multi-service hosting active. |
| 15 | **HRMS Incident Simulation** | `COMPLETED AND VERIFIED` | All 5 mandatory incident regression scenarios documented in `docs/INCIDENT_SIMULATIONS.md` and verified through automated tests (`backend/tests/incidents.test.ts`): Payroll Mid-Run Worker Crash, Concurrent Double-Clock-in, Unauthorized Salary API Exfiltration, Corrupted Leave Balance Race Condition, and Stale Analytics View Invalidation. |

---

## Remote GitHub Actions Evidence

* **Repository**: `https://github.com/pavan2002-veeraveni/peoplecore`
* **CI Pipeline (`PeopleCore CI Pipeline`)**:
  * Run ID: `46402539746` (Commit `f491d56`) — **`Status: COMPLETED, Conclusion: SUCCESS`**
  * Jobs: `lint-and-typecheck`, `backend-tests`, `frontend-tests`, `payroll-engine-tests`, `workforce-analytics-tests`, `docker-build-validation` (All 6 jobs passed).
* **CD Pipeline (`Approval-Controlled Production Deployment`)**:
  * Run ID: `46403032900` (Commit `f491d56`) — **`Status: COMPLETED, Conclusion: SUCCESS`**
  * Target: Vercel Production (`https://peoplecore-lime.vercel.app`)

---

## Live Verification Credentials

| Role | Email | Password | Primary Accessible Workspace |
|---|---|---|---|
| **Employee** | `employee@peoplecore.local` | `PeopleCore@2026` | Employee Self-Service, Attendance, Leave Balances, Personal Payslips |
| **Manager** | `manager@peoplecore.local` | `PeopleCore@2026` | Team Dashboard, Direct Reports Roster, 1-Click Leave Approvals |
| **Payroll Specialist** | `payroll@peoplecore.local` | `PeopleCore@2026` | Compensation, Salary Structures, Payroll Cycles, Bank Transfers |
| **HR Officer** | `hr@peoplecore.local` | `PeopleCore@2026` | Employee Directory, Onboarding Pipeline, Shift Configurations |
| **Administrator** | `admin@peoplecore.local` | `PeopleCore@2026` | Enterprise Settings, User/Role Management, System Health, Audit Trail |

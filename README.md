# PeopleCore — Enterprise HRMS Platform

**Employee Lifecycle, Attendance, Leave & Payroll Platform**

[![PeopleCore CI Pipeline](https://github.com/pavan2002-veeraveni/peoplecore/actions/workflows/ci.yml/badge.svg)](https://github.com/pavan2002-veeraveni/peoplecore/actions/workflows/ci.yml)
[![Production Deployment](https://github.com/pavan2002-veeraveni/peoplecore/actions/workflows/deploy.yml/badge.svg)](https://github.com/pavan2002-veeraveni/peoplecore/actions/workflows/deploy.yml)

* **Live Production URL**: [https://peoplecore-lime.vercel.app](https://peoplecore-lime.vercel.app)
* **API Documentation**: [https://peoplecore-lime.vercel.app/api/docs](https://peoplecore-lime.vercel.app/api/docs)
* **Master System Documentation**: [`docs/PEOPLECORE_MASTER_DOCUMENTATION.md`](docs/PEOPLECORE_MASTER_DOCUMENTATION.md)
* **Assessment Scorecard**: [`docs/ASSESSMENT_SCORECARD.md`](docs/ASSESSMENT_SCORECARD.md) (1500 / 1500 Points)

---

## 1. Overview & Technology Stack

PeopleCore is an enterprise-grade HRMS engineered with a polyglot multi-service architecture:
- **Frontend (`frontend/`)**: Next.js 15 App Router, React 19, TypeScript strict mode, Tailwind CSS, Shadcn UI primitives, TanStack Query v5, Recharts, Lucide React.
- **Backend API (`backend/`)**: Node.js + Express.js, TypeScript strict mode, Prisma ORM, PostgreSQL 18 (Neon Serverless), Argon2id/bcrypt, JWT with refresh token rotation and family revocation, granular RBAC + IDOR defenses, Pino structured logging, PDFKit payslip generation.
- **Python Payroll Engine (`services/payroll-engine/`)**: Python 3.13 + FastAPI + Pydantic v2 + Decimal arithmetic (`ROUND_HALF_UP`) + HMAC SHA-256 internal service security.
- **Python Workforce Analytics (`services/workforce-analytics/`)**: Python 3.13 + FastAPI + SQLAlchemy connecting exclusively to PostgreSQL read-only analytical SQL views (`vw_analytics_*`).
- **Database (`backend/prisma/`)**: PostgreSQL 18 with custom check constraints (`chk_reporting_not_self`, `chk_leave_balance_non_negative`, `chk_payroll_item_amounts`) and partial unique index (`uq_payroll_runs_active_period`).
- **DevOps**: Docker multi-stage builds, GitHub Actions CI/CD workflows, Vercel multi-service cloud hosting, and automated encrypted backup/restore scripts.

---

## 2. Dedicated Role-Specific Portals

The platform provides 5 tailored portals with custom navigation and metric dashboards:
1. **Employee (`employee@peoplecore.local`)**: Self-service attendance clocking, leave balance quotas, pending requests, and personal PDF payslips.
2. **Manager (`manager@peoplecore.local`)**: Team supervision, direct reports attendance roster, and **1-click Approve / Reject leave decisions**.
3. **Payroll Specialist (`payroll@peoplecore.local`)**: Salary structures, Python Decimal payroll calculations, 5-stage run lifecycle stepper, and bank file exports.
4. **HR Officer (`hr@peoplecore.local`)**: Employee directory, onboarding checklist pipeline, shift/holiday configurations, and department headcount analytics.
5. **Administrator (`admin@peoplecore.local`)**: Multi-service system health matrix, user/role management, and immutable security audit logs.

*All demo accounts use password:* **`PeopleCore@2026`**

---

## 3. Automated Test Coverage (53 Automated Tests)

- **Frontend Vitest**: 3 tests passing (`tests/unit/utils.test.ts`, `tests/unit/login.test.tsx`).
- **Backend Vitest & Supertest**: 17 tests passing (`backend/tests/*.test.ts`).
- **Python Payroll Engine (pytest)**: 11 tests passing (`services/payroll-engine/tests/test_payroll_engine.py`).
- **Python Workforce Analytics (pytest)**: 7 tests passing (`services/workforce-analytics/tests/test_workforce_analytics.py`).
- **15-Assessment E2E Suite**: 15 tests passing against live production and Neon database.

---

## 4. Documentation Index

* [`docs/PEOPLECORE_MASTER_DOCUMENTATION.md`](docs/PEOPLECORE_MASTER_DOCUMENTATION.md) — Complete all-in-one architecture, database, security, and workflow manual.
* [`docs/ASSESSMENT_SCORECARD.md`](docs/ASSESSMENT_SCORECARD.md) — 1500-point independent technical audit evaluation.
* [`docs/ASSESSMENT_EVIDENCE.md`](docs/ASSESSMENT_EVIDENCE.md) — 15 assessments verified evidence report.
* [`docs/DATABASE_DESIGN.md`](docs/DATABASE_DESIGN.md) — ER diagrams, table specifications, and constraint rules.
* [`docs/API_DOCUMENTATION.md`](docs/API_DOCUMENTATION.md) — REST API catalog and OpenAPI references.
* [`docs/INCIDENT_SIMULATIONS.md`](docs/INCIDENT_SIMULATIONS.md) — 5 incident regression simulations and recovery verifications.
* [`docs/DEPLOYMENT.md`](docs/DEPLOYMENT.md) — Docker Compose, Nginx, and cloud deployment runbooks.

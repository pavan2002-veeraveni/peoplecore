# PeopleCore HRMS — System Design & Architecture

## 1. System Overview

PeopleCore is a multi-service enterprise HRMS built around a single authoritative PostgreSQL database, a modular Express business API, two focused Python FastAPI microservices (`payroll-engine` and `workforce-analytics`), Redis + BullMQ background workers, and a Next.js App Router frontend.

## 2. High-Level Architecture Diagram

```mermaid
flowchart TB
    Browser["Next.js Web Client (Port 3000)"]
    Proxy["Nginx Reverse Proxy (HTTPS / TLS)"]
    API["Express.js Business API (Port 4000)"]
    Worker["Background Job Worker (BullMQ / Durable Queue)"]
    PayrollPy["Python Payroll Engine (FastAPI :8001)"]
    AnalyticsPy["Python Workforce Analytics (FastAPI :8002)"]
    PG[("PostgreSQL 18\nAuthoritative System of Record")]
    Redis[("Redis\nCache & BullMQ Broker")]
    Storage[("Private Document Storage\n.local/storage / Mock S3")]
    Sandbox["Sandbox Integrations\n(Email, Calendar, Bank Export)"]

    Browser -->|"HTTPS"| Proxy
    Proxy -->|"SSR / UI"| Browser
    Proxy -->|"/api/v1/*"| API
    API -->|"Prisma ORM (RW)"| PG
    API -->|"BullMQ / Cache"| Redis
    Worker -->|"Jobs & Retries"| Redis
    Worker -->|"Prisma ORM"| PG
    API -->|"Signed Internal HTTP\n(X-Internal-Signature)"| PayrollPy
    API -->|"Signed Internal HTTP\n(X-Internal-Signature)"| AnalyticsPy
    AnalyticsPy -->|"Read-Only Views\n(peoplecore_readonly)"| PG
    API -->|"Authorized Stream"| Storage
    Worker -->|"Retry + Backoff + Idempotency"| Sandbox
```

## 3. Service Boundaries & Ownership

| Service | Owns | Must Never Do |
|---|---|---|
| **Next.js Frontend** | UI rendering, client forms, client state, route navigation | Direct DB access, trusting client role checks for security, computing authoritative payroll |
| **Express Backend** | Auth/JWT/RBAC, employee lifecycle, attendance/leave rules, payroll workflow & persistence, audit logs, integrations, docs | Perform complex binary-float payroll math inline, skip server validation, expose internal stack traces |
| **Python Payroll Engine** | Stateless `Decimal` payroll formulas, configurable rounding, component validation, preview & run calculation | Persist payroll rows directly, approve/finalize payroll, initiate bank transfers |
| **Python Workforce Analytics** | Headcount, hiring, attrition, attendance, absenteeism, leave utilization metrics via read-only views/contracts | Maintain a duplicate employee database or mutate transactional records |
| **PostgreSQL** | Authoritative schema, constraints, transactions, immutable finalized payroll & audit logs | Be exposed publicly outside private app network |
| **Redis + BullMQ** | Job queues, scheduled triggers, retry with exponential backoff, dead-letter recovery | Act as system of record for financial or leave balances |

## 4. Core Business & Technical Flows

### 4.1 Authentication & Refresh Token Rotation Flow

```mermaid
sequenceDiagram
    participant U as User / Next.js
    participant API as Express Auth API
    participant DB as PostgreSQL

    U->>API: POST /api/v1/auth/login (email, password)
    API->>DB: Lookup user + roles + permissions
    API->>API: Verify Argon2id/bcrypt password hash
    API->>DB: Store hashed refresh token (familyId, tokenHash, expiresAt)
    API->>DB: Write LOGIN audit log
    API-->>U: accessToken (15m JWT) + refreshToken (7d, rotated)

    U->>API: POST /api/v1/auth/refresh (refreshToken)
    API->>DB: Find refreshToken record by hash
    alt Token already revoked/used (Reuse Detected!)
        API->>DB: Revoke entire token family + write SECURITY_ALERT audit
        API-->>U: 401 TOKEN_REUSE_DETECTED
    else Valid active token
        API->>DB: Transaction: revoke old token, issue child token in same family
        API-->>U: New accessToken + new refreshToken
    end
```

### 4.2 Attendance & Overnight Shift Flow

1. Employee submits `POST /api/v1/attendance/clock-in` or `clock-out` with optional idempotency / event timestamp.
2. Backend loads the employee's `Organization.timezone` and active `ShiftAssignment` (including overnight shifts where `endTimeMinutes < startTimeMinutes`, e.g., 22:00 to 06:00).
3. Duplicate event protection enforces a unique constraint on `(employeeId, eventType, eventWindowKey)` plus active-session state checks (cannot clock in twice without clocking out; cannot clock out without active clock-in).
4. Shift-date attribution maps post-midnight clock-outs on an overnight shift back to the shift's start calendar date in the organization timezone, computing late arrival minutes, early departure minutes, break deductions, and overtime minutes accurately across midnight and DST transitions.
5. Regularization/correction requests require HR Officer approval, updating the record inside a transaction and writing a before/after `AuditLog`.

### 4.3 Leave Request & Transactional Balance Flow

1. Employee requests leave (`startDate`, `endDate`, `leaveTypeId`, `reason`).
2. Inside `prisma.$transaction`:
   - Lock the employee's `LeaveBalance` row (`SELECT ... FOR UPDATE`) to serialize concurrent requests.
   - Check overlapping `PENDING` or `APPROVED` `LeaveRequest` records for the same employee (`startDate <= req.endDate AND endDate >= req.startDate`). Reject with `409 LEAVE_OVERLAP` if found.
   - Compute business days excluding organization holidays and non-working weekends.
   - Verify available balance (`allocated + carriedOver - used - pending >= requestedDays`) unless `leavePolicy.allowNegativeBalance` is enabled.
   - Reserve days in `pending` and record a `LeaveBalanceTransaction` (`PENDING_HOLD`).
3. Manager / HR Officer approves or rejects:
   - Manager authorization verifies `reportingRelationship` (`managerId === actor.employeeId`).
   - Approval moves reserved days from `pending` to `used` and writes `DEBIT` transaction; rejection/cancellation releases `pending` and writes `RELEASE` transaction.

### 4.4 Idempotent Payroll Run Workflow

```mermaid
stateDiagram-v2
    [*] --> DRAFT: Create Run (unique periodId + idempotencyKey)
    DRAFT --> CALCULATING: Trigger Calculate
    CALCULATING --> CALCULATED: Python Engine Success
    CALCULATING --> FAILED: Validation / Engine Error
    FAILED --> CALCULATING: Controlled Retry
    CALCULATED --> UNDER_REVIEW: Submit for Review
    UNDER_REVIEW --> APPROVED: Authorized Payroll Specialist / Admin Approval
    UNDER_REVIEW --> DRAFT: Return for Adjustment
    APPROVED --> FINALIZED: Finalize (Immutable Snapshot + Payslips)
    DRAFT --> CANCELLED: Cancel
    CALCULATED --> CANCELLED: Cancel
```

- **Idempotency**: `payroll_runs` enforces a unique partial index preventing multiple active (`!= CANCELLED`) runs for the same `payrollPeriodId`, plus unique `idempotencyKey` per period. Repeating the same creation or calculation request returns the existing run safely without creating duplicate items or payslips.
- **Immutability**: Once `FINALIZED`, `payroll_runs`, `payroll_run_items`, `payslips`, and `payslip_items` cannot be edited or overwritten. Any post-finalization correction uses an explicit `PayrollAdjustment` record applied to a subsequent period or reversal workflow.

### 4.5 Security & Internal Service Trust Architecture

- External clients authenticate with short-lived HS256 JWT access tokens (`15m`).
- Backend enforces RBAC permissions AND resource-level ownership / manager-subordinate scoping on every endpoint.
- Internal calls from Express to Python (`payroll-engine`, `workforce-analytics`) include `X-Internal-Service-Token`, `X-Timestamp`, and `X-Internal-Signature` (HMAC-SHA256 of `timestamp.method.path.bodySha256`) verified with constant-time comparison.
- PostgreSQL runs on private Docker network (never exposed on public internet interfaces in production), and `workforce-analytics` connects using a least-privilege `peoplecore_readonly` database user restricted to analytics views.

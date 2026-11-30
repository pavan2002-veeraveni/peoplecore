# PeopleCore HRMS — Database Design

## 1. Database Overview

PostgreSQL 18 serves as the single authoritative system of record for PeopleCore.
- **Primary Keys**: UUID (`uuid_generate_v4()` / Prisma `@default(uuid())`).
- **Money & Rates**: `NUMERIC(14, 2)` for currency amounts and `NUMERIC(8, 4)` for multipliers/hours/days.
- **Timestamps**: UTC `TIMESTAMPTZ` everywhere; organization timezone stored in `organizations.timezone` (IANA string, e.g., `America/New_York`, `Asia/Kolkata`).
- **Soft Deletion & Retention**: Employees, documents, and policies use `deletedAt` / status flags where historical references exist; financial records (`payroll_runs`, `payslips`, `payroll_adjustments`) and `audit_logs` are never cascade-deleted (`ON DELETE RESTRICT`).

## 2. Entity-Relationship Diagram

```mermaid
erDiagram
    ORGANIZATIONS ||--o{ DEPARTMENTS : contains
    ORGANIZATIONS ||--o{ EMPLOYEES : employs
    ORGANIZATIONS ||--o{ SHIFTS : defines
    ORGANIZATIONS ||--o{ HOLIDAY_CALENDARS : owns
    ORGANIZATIONS ||--o{ PAYROLL_PERIODS : schedules

    USERS ||--o{ USER_ROLES : assigned
    ROLES ||--o{ USER_ROLES : granted
    ROLES ||--o{ ROLE_PERMISSIONS : includes
    PERMISSIONS ||--o{ ROLE_PERMISSIONS : mapped
    USERS ||--o{ REFRESH_TOKENS : holds
    USERS ||--o| EMPLOYEES : links

    DEPARTMENTS ||--o{ EMPLOYEES : groups
    DESIGNATIONS ||--o{ EMPLOYEES : classifies
    TEAMS ||--o{ EMPLOYEES : organizes
    EMPLOYEES ||--o{ REPORTING_RELATIONSHIPS : "manager/subordinate"
    EMPLOYEES ||--o{ EMPLOYEE_EMPLOYMENT_HISTORY : logs
    EMPLOYEES ||--o{ EMPLOYEE_BANK_DETAILS : stores

    ONBOARDING_TEMPLATES ||--o{ ONBOARDING_TASKS : defines
    EMPLOYEES ||--o{ EMPLOYEE_ONBOARDING : undergoes
    EMPLOYEE_ONBOARDING ||--o{ ONBOARDING_TASK_ASSIGNMENTS : tracks

    EMPLOYEES ||--o{ SHIFT_ASSIGNMENTS : assigned
    SHIFTS ||--o{ SHIFT_BREAKS : has
    EMPLOYEES ||--o{ ATTENDANCE_RECORDS : logs
    ATTENDANCE_RECORDS ||--o{ ATTENDANCE_EVENTS : captures
    ATTENDANCE_RECORDS ||--o{ ATTENDANCE_CORRECTIONS : adjusts

    LEAVE_TYPES ||--o{ LEAVE_POLICIES : governed_by
    EMPLOYEES ||--o{ LEAVE_BALANCES : owns
    LEAVE_BALANCES ||--o{ LEAVE_BALANCE_TRANSACTIONS : records
    EMPLOYEES ||--o{ LEAVE_REQUESTS : submits
    LEAVE_REQUESTS ||--o{ LEAVE_APPROVALS : reviewed_by

    SALARY_STRUCTURES ||--o{ SALARY_COMPONENTS : contains
    EMPLOYEES ||--o{ EMPLOYEE_SALARY_ASSIGNMENTS : receives
    PAYROLL_PERIODS ||--o{ PAYROLL_RUNS : executes
    PAYROLL_RUNS ||--o{ PAYROLL_RUN_ITEMS : computes
    PAYROLL_RUN_ITEMS ||--o{ PAYROLL_EARNINGS : itemized
    PAYROLL_RUN_ITEMS ||--o{ PAYROLL_DEDUCTIONS : deducted
    PAYROLL_RUN_ITEMS ||--o| PAYSLIPS : generates
    PAYSLIPS ||--o{ PAYSLIP_ITEMS : lines
    PAYROLL_RUNS ||--o{ PAYROLL_ADJUSTMENTS : adjusts

    PERFORMANCE_CYCLES ||--o{ PERFORMANCE_GOALS : sets
    PERFORMANCE_CYCLES ||--o{ PERFORMANCE_REVIEWS : evaluates
    PERFORMANCE_REVIEWS ||--o{ PERFORMANCE_REVIEW_ITEMS : scores

    DOCUMENT_CATEGORIES ||--o{ DOCUMENTS : classifies
    EMPLOYEES ||--o{ DOCUMENTS : owns
    DOCUMENTS ||--o{ DOCUMENT_ACCESS_LOGS : audited_by

    USERS ||--o{ AUDIT_LOGS : triggers
    INTEGRATION_CONFIGS ||--o{ INTEGRATION_EVENTS : emits
```

## 3. Table Groups & Key Constraints

### Authentication & RBAC
- `users`: `id`, `organizationId`, `email` (unique), `passwordHash` (Argon2id/bcrypt), `isActive`, `lastLoginAt`, `failedLoginAttempts`, `lockedUntil`
- `roles`: `id`, `name` (`EMPLOYEE`, `MANAGER`, `HR_OFFICER`, `PAYROLL_SPECIALIST`, `ADMINISTRATOR`), `description`
- `permissions`: `id`, `code` (unique, e.g. `payroll:approve`, `salary:read_all`), `module`, `description`
- `user_roles`, `role_permissions`: composite unique constraints preventing duplicates
- `refresh_tokens`: `id`, `userId`, `familyId`, `tokenHash` (unique), `expiresAt`, `revokedAt`, `replacedByTokenId`
- `password_reset_tokens`: `id`, `userId`, `tokenHash` (unique), `expiresAt`, `usedAt`

### Organization & Employees
- `organizations`: `id`, `name`, `code` (unique), `timezone`, `currency`, `settings` (JSONB)
- `departments`, `designations`, `teams`: scoped by `organizationId` with unique `(organizationId, code)`
- `employees`: `id`, `organizationId`, `userId` (unique nullable), `employeeCode` (unique per org), `firstName`, `lastName`, `workEmail` (unique), `departmentId`, `designationId`, `teamId`, `hireDate`, `terminationDate`, `employmentStatus` (`ONBOARDING`, `ACTIVE`, `ON_LEAVE`, `NOTICE_PERIOD`, `TERMINATED`)
- `reporting_relationships`: `id`, `employeeId`, `managerId`, `isPrimary`, `effectiveFrom`, `effectiveTo`; CHECK (`employee_id <> manager_id`)
- `employee_addresses`, `employee_contacts`, `employee_emergency_contacts`, `employee_bank_details`, `employee_employment_history`

### Onboarding
- `onboarding_templates`, `onboarding_tasks`, `employee_onboarding`, `onboarding_task_assignments`

### Shifts, Holidays & Attendance
- `shifts`: `id`, `organizationId`, `name`, `code`, `startTime` (`HH:mm`), `endTime` (`HH:mm`), `isOvernight`, `graceMinutes`, `standardWorkMinutes`, `overtimeThresholdMinutes`
- `shift_breaks`: `id`, `shiftId`, `name`, `durationMinutes`, `isPaid`
- `shift_assignments`: `id`, `employeeId`, `shiftId`, `effectiveFrom`, `effectiveTo`
- `holiday_calendars`, `holidays`: unique `(calendarId, holidayDate)`
- `attendance_records`: `id`, `employeeId`, `attendanceDate` (DATE), `shiftId`, `clockInAt`, `clockOutAt`, `breakMinutes`, `workedMinutes`, `overtimeMinutes`, `lateMinutes`, `earlyDepartureMinutes`, `status` (`PRESENT`, `LATE`, `HALF_DAY`, `ABSENT`, `ON_LEAVE`, `HOLIDAY`, `REGULARIZED`); unique `(employeeId, attendanceDate)`
- `attendance_events`: `id`, `attendanceRecordId`, `employeeId`, `eventType` (`CLOCK_IN`, `CLOCK_OUT`, `BREAK_START`, `BREAK_END`), `occurredAt`, `idempotencyKey` (unique nullable), `source`
- `attendance_corrections`, `attendance_regularization_requests`

### Leave Management
- `leave_types`: `id`, `organizationId`, `code` (`CL`, `SL`, `EL`, `UL`), `name`, `isPaid`, `requiresDocument`
- `leave_policies`: `id`, `organizationId`, `leaveTypeId`, `annualAllocation`, `accrualFrequency`, `maxCarryForward`, `allowNegativeBalance`, `approvalLevels`
- `leave_balances`: `id`, `employeeId`, `leaveTypeId`, `year`, `allocatedDays`, `carriedOverDays`, `usedDays`, `pendingDays`; CHECK (`used_days >= 0 AND pending_days >= 0`); unique `(employeeId, leaveTypeId, year)`
- `leave_balance_transactions`: immutable ledger (`ALLOCATION`, `ACCRUAL`, `PENDING_HOLD`, `DEBIT`, `RELEASE`, `ADJUSTMENT`)
- `leave_requests`, `leave_approvals`: status enum + approval sequence

### Payroll & Payslips
- `salary_structures`, `salary_components`: `code`, `name`, `componentType` (`EARNING`, `DEDUCTION`), `calculationType` (`FIXED`, `PERCENTAGE_OF_BASIC`, `PERCENTAGE_OF_GROSS`), `defaultAmount`, `percentage`, `isTaxable`
- `employee_salary_assignments`: `id`, `employeeId`, `salaryStructureId`, `effectiveFrom`, `effectiveTo`, `baseSalary`, `customOverrides` (JSONB), `isActive`
- `payroll_periods`: `id`, `organizationId`, `code` (unique per org), `startDate`, `endDate`, `payDate`, `workingDays`, `status`; CHECK (`end_date >= start_date`)
- `payroll_runs`: `id`, `payrollPeriodId`, `idempotencyKey`, `status` (`DRAFT`, `CALCULATING`, `CALCULATED`, `UNDER_REVIEW`, `APPROVED`, `FINALIZED`, `FAILED`, `CANCELLED`), `totalGross`, `totalDeductions`, `totalNet`, `employeeCount`, `calculatedAt`, `approvedById`, `finalizedAt`, `calculationSnapshot` (JSONB); partial unique index ensuring at most one non-cancelled run per `payrollPeriodId` and unique `(payrollPeriodId, idempotencyKey)`
- `payroll_run_items`, `payroll_earnings`, `payroll_deductions`, `payslips`, `payslip_items`, `payroll_adjustments`

### Performance, Documents, Audit, Integrations & Jobs
- `performance_cycles`, `performance_goals`, `performance_reviews`, `performance_review_items`, `performance_ratings`
- `document_categories`, `documents` (with `storageKey`, `sha256`, `expiresAt`, `accessScope`), `document_access_logs`
- `audit_logs`: append-only (`actorUserId`, `actorRole`, `action`, `resourceType`, `resourceId`, `requestId`, `ipAddress`, `beforeState`, `afterState`, `outcome`, `createdAt`)
- `integration_configs`, `integration_events`, `webhook_events`, `notifications`, `background_jobs`

## 4. Transaction Boundaries & Concurrency

1. **Leave Submission & Approval**: Uses PostgreSQL row-level locking (`SELECT ... FOR UPDATE` on `leave_balances`) inside `prisma.$transaction` to prevent negative balances and overlapping approved leave under concurrent load.
2. **Payroll Execution & Finalization**: Uses database-level unique constraints (`payroll_period_id` partial unique index + `idempotency_key`), serializable/repeatable checks on `status`, and atomic creation of `payroll_run_items`, `payslips`, and `payslip_items`.
3. **Refresh Token Rotation**: Marks consumed token `revokedAt = NOW()` atomically with `updateMany({ where: { id, revokedAt: null } })`; if `count === 0`, revokes the entire `familyId` immediately.

## 5. Read-Only Analytics Views

PostgreSQL migration creates dedicated read-only views (`vw_analytics_headcount`, `vw_analytics_attendance_daily`, `vw_analytics_leave_utilization`) and grants `SELECT` exclusively to `peoplecore_readonly` so `workforce-analytics` never reads sensitive bank details or password hashes.

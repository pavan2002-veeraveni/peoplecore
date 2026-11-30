# PeopleCore HRMS — Incident Simulation Playbook & Postmortems (Assessment 15)

All 5 incident scenarios below are implemented with automated regression tests in `backend/tests/incidents.test.ts` and `services/payroll-engine/tests/test_payroll_engine.py` and executed against the PostgreSQL `peoplecore_test` database.

---

## Incident 1: Incorrect Pay Totals (Floating-Point Drift & Unpaid Leave Divisor Mismatch)

1. **Reproduce**: Submit a salary calculation with fractional components (`basic_salary = 5000.01`, `33.33%` HRA, `3.50` overtime hours @ `1.5x`, `1.00` unpaid leave day over `22` working days). Naive JS `number` arithmetic (`5000.01 * 0.3333`) produces binary floating-point representation drift (`1666.5033330000002`) and inconsistent rounding across components.
2. **Logs & DB Inspection**: Inspect `payroll_runs.calculation_snapshot` and `payroll_run_items` (`base_salary`, `total_allowances`, `overtime_pay`, `unpaid_leave_deduction`, `net_pay`).
3. **Root Cause**: Floating-point arithmetic and unconfigured rounding precision.
4. **Fix Implemented**: All financial computation delegated exclusively to Python `services/payroll-engine/app/services/calculator.py` using `decimal.Decimal` with explicit `quantize_money(..., ROUND_HALF_UP)` and SHA-256 `calculation_hash`.
5. **Regression Test**: `test_decimal_precision_and_rounding_half_up` & `Incident 1` in `backend/tests/incidents.test.ts`.
6. **Recurrence Prevention**: `.github/CODEOWNERS` enforces domain & security review on all changes to `services/payroll-engine/`.

---

## Incident 2: Duplicate Payroll Run Execution

1. **Reproduce**: Replay `POST /api/v1/payroll/runs` with the same `idempotencyKey`, or submit a concurrent second run with a different `idempotencyKey` for the same `payrollPeriodId`.
2. **Logs & DB Inspection**: Query `SELECT id, payroll_period_id, idempotency_key, status FROM payroll_runs` and `SELECT COUNT(*) FROM payslips`.
3. **Root Cause**: Without idempotency keys and database uniqueness, retries or double-clicks create duplicate liabilities and duplicate payslips.
4. **Fix Implemented**:
   - PostgreSQL partial unique index `uq_payroll_runs_active_period` on `payroll_runs (payroll_period_id) WHERE status <> 'CANCELLED'`.
   - Composite unique constraint `(payroll_period_id, idempotency_key)`.
   - Atomic `DRAFT/FAILED -> CALCULATING` status claim via `updateMany`.
   - Immutable `FINALIZED` guard returning `409 PAYROLL_IMMUTABLE`.
5. **Regression Test**: `Incident 2` in `backend/tests/incidents.test.ts`.
6. **Recurrence Prevention**: Database-level unique constraint + CI migration verification.

---

## Incident 3: Attendance Discrepancies on Overnight Shifts

1. **Reproduce**: An Operations analyst on the `22:00 - 06:00` overnight shift clocks in at `2026-11-18 22:05` local time and clocks out after midnight at `2026-11-19 06:15`.
2. **Logs & DB Inspection**: Query `attendance_records` (`attendance_date`, `clock_in_at`, `clock_out_at`, `worked_minutes`, `overtime_minutes`).
3. **Root Cause**: Naive date matching looks only at `2026-11-19` on clock-out and fails with "No active clock-in found" or miscalculates negative worked duration.
4. **Fix Implemented**: `clockOut` resolves open records across `[localToday, localYesterday]` in `organization.timezone` via Luxon, and `computeShiftAttendanceMetrics` shifts `shiftEnd` forward by 1 day when `isOvernight === true`.
5. **Regression Test**: `Incident 3` in `backend/tests/incidents.test.ts` and `attendance.leave.test.ts`.
6. **Recurrence Prevention**: Timezone-aware Luxon helpers + mandatory overnight shift CI tests.

---

## Incident 4: Unauthorized Salary & Payslip Access (IDOR)

1. **Reproduce**: A `MANAGER` or `EMPLOYEE` attempts `GET /api/v1/payslips/:otherEmployeePayslipId`, `GET /api/v1/employees/:otherId` (expecting salary fields), or `POST /api/v1/payroll/runs/:id/transition` (`APPROVED`).
2. **Logs & DB Inspection**: Query `SELECT action, resource_type, actor_role, outcome FROM audit_logs WHERE outcome = 'DENIED'`.
3. **Root Cause**: Missing resource ownership checks or leaking compensation columns on shared employee endpoints.
4. **Fix Implemented**: Strict IDOR checks in `payslips.routes.ts` and `employees.service.ts` stripping `salaryAssignments` and `bankDetails` unless `isSelf || salary:read_all`, and writing `DENIED` audit records.
5. **Regression Test**: `Incident 4` in `backend/tests/incidents.test.ts` and `auth.security.test.ts`.
6. **Recurrence Prevention**: Least-privilege permission map + mandatory authorization tests in PR checklist.

---

## Incident 5: Failed Scheduled / Background & Integration Jobs

1. **Reproduce**: Trigger `SIMULATE_FAILING_JOB` (`shouldFail: true`) or `dispatchSandboxIntegration(..., simulateFailure: true)`.
2. **Logs & DB Inspection**: Inspect `background_jobs` (`status`, `attempts`, `last_error`) and `integration_events` (`status`, `next_retry_at`).
3. **Root Cause**: Transient upstream integration timeouts without durable tracking or dead-letter recovery drop notifications/exports silently.
4. **Fix Implemented**: Durable `background_jobs` and `integration_events` ledgers with retry policies, dead-letter transitions, and operator recovery endpoints (`POST /api/v1/jobs/:id/recover` and `POST /api/v1/integrations/events/:id/retry`).
5. **Regression Test**: `Incident 5` in `backend/tests/incidents.test.ts`.
6. **Recurrence Prevention**: Prometheus alert rule `PeopleCorePayrollDeadLetter` + periodic `INTEGRATION_RETRY_SWEEP`.

-- PeopleCore PostgreSQL CHECK constraints, partial unique indexes, and read-only analytics views

ALTER TABLE reporting_relationships
  ADD CONSTRAINT chk_reporting_not_self CHECK (employee_id <> manager_id);

ALTER TABLE leave_balances
  ADD CONSTRAINT chk_leave_balance_non_negative CHECK (used_days >= 0 AND pending_days >= 0);

ALTER TABLE payroll_periods
  ADD CONSTRAINT chk_payroll_period_dates CHECK (end_date >= start_date AND working_days BETWEEN 1 AND 31);

ALTER TABLE payroll_run_items
  ADD CONSTRAINT chk_payroll_item_amounts CHECK (
    base_salary >= 0 AND gross_pay >= 0 AND total_deductions >= 0 AND net_pay >= 0
  );

ALTER TABLE payroll_adjustments
  ADD CONSTRAINT chk_payroll_adjustment_positive CHECK (amount > 0);

-- Guarantee at most one active (non-CANCELLED) payroll run per payroll period
CREATE UNIQUE INDEX uq_payroll_runs_active_period
  ON payroll_runs (payroll_period_id)
  WHERE status <> 'CANCELLED';

-- Read-only analytics views (excludes password hashes, bank accounts, and raw compensation)
CREATE OR REPLACE VIEW vw_analytics_headcount AS
SELECT
  e.id AS employee_id,
  e.organization_id,
  e.department_id,
  COALESCE(d.name, 'Unassigned') AS department_name,
  e.employment_status::text AS employment_status,
  e.employment_type::text AS employment_type,
  e.hire_date,
  e.termination_date
FROM employees e
LEFT JOIN departments d ON d.id = e.department_id
WHERE e.deleted_at IS NULL;

CREATE OR REPLACE VIEW vw_analytics_attendance_daily AS
SELECT
  ar.employee_id,
  ar.attendance_date,
  ar.status::text AS status,
  ar.worked_minutes,
  ar.overtime_minutes,
  ar.late_minutes
FROM attendance_records ar;

CREATE OR REPLACE VIEW vw_analytics_leave_utilization AS
SELECT
  lb.employee_id,
  lb.year,
  lt.code AS leave_type_code,
  lt.name AS leave_type_name,
  lb.allocated_days::float8 AS allocated_days,
  lb.carried_over_days::float8 AS carried_over_days,
  lb.used_days::float8 AS used_days
FROM leave_balances lb
JOIN leave_types lt ON lt.id = lb.leave_type_id;

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'peoplecore_readonly') THEN
    GRANT USAGE ON SCHEMA public TO peoplecore_readonly;
    GRANT SELECT ON vw_analytics_headcount, vw_analytics_attendance_daily, vw_analytics_leave_utilization TO peoplecore_readonly;
  END IF;
END $$;

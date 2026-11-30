import path from 'node:path';
import dotenv from 'dotenv';

dotenv.config({ path: path.resolve(process.cwd(), '../.env') });

// Point backend tests explicitly at the isolated peoplecore_test database
if (process.env.TEST_DATABASE_URL) {
  process.env.DATABASE_URL = process.env.TEST_DATABASE_URL;
}
process.env.NODE_ENV = 'test';
process.env.PAYROLL_ENGINE_URL = process.env.PAYROLL_ENGINE_URL || 'http://127.0.0.1:8001';
process.env.ANALYTICS_SERVICE_URL = process.env.ANALYTICS_SERVICE_URL || 'http://127.0.0.1:8002';

import request from 'supertest';
import { prisma } from '../../src/config/database.js';
import { createApp } from '../../src/app.js';
import { seedDatabase } from '../../prisma/seed.js';

export const app = createApp();

export async function resetAndSeedTestDb() {
  // Clean transactional tables in dependency-safe order
  await prisma.$executeRawUnsafe(`
    TRUNCATE TABLE
      document_access_logs,
      documents,
      document_categories,
      performance_ratings,
      performance_review_items,
      performance_reviews,
      performance_goals,
      performance_cycles,
      payslip_items,
      payslips,
      payroll_adjustments,
      payroll_deductions,
      payroll_earnings,
      payroll_run_items,
      payroll_runs,
      payroll_periods,
      employee_salary_assignments,
      salary_components,
      salary_structures,
      leave_balance_transactions,
      leave_approvals,
      leave_requests,
      leave_balances,
      leave_policies,
      leave_types,
      attendance_regularization_requests,
      attendance_corrections,
      attendance_events,
      attendance_records,
      holidays,
      holiday_calendars,
      shift_assignments,
      shift_breaks,
      shifts,
      onboarding_task_assignments,
      employee_onboarding,
      onboarding_tasks,
      onboarding_templates,
      employee_employment_history,
      employee_bank_details,
      employee_emergency_contacts,
      employee_contacts,
      employee_addresses,
      reporting_relationships,
      employees,
      teams,
      designations,
      departments,
      notifications,
      integration_events,
      integration_configs,
      webhook_events,
      background_jobs,
      audit_logs,
      password_reset_tokens,
      refresh_tokens,
      user_roles,
      role_permissions,
      users,
      roles,
      permissions,
      organizations
    RESTART IDENTITY CASCADE;
  `);

  return seedDatabase(prisma);
}

export async function loginAs(email: string, password = 'PeopleCore@2026') {
  const res = await request(app).post('/api/v1/auth/login').send({ email, password });
  if (res.status !== 200) {
    throw new Error(`Failed login for ${email}: ${res.status} ${JSON.stringify(res.body)}`);
  }
  return res.body.data as {
    accessToken: string;
    refreshToken: string;
    user: {
      id: string;
      email: string;
      organizationId: string;
      roles: string[];
      permissions: string[];
      employee: { id: string; employeeCode: string } | null;
    };
  };
}

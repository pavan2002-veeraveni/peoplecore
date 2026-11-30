import { expect, test } from '@playwright/test';

test.describe('PeopleCore Enterprise HRMS End-to-End Journeys', () => {
  test('Employee logs in, views dashboard, checks payslips, attendance, and is blocked from Payroll', async ({
    page,
  }) => {
    await page.goto('/login');
    await expect(page.getByText('Sign in to your workspace')).toBeVisible();

    await page.getByText('Aisha Patel').click();
    await page.getByRole('button', { name: 'Sign In' }).click();

    await page.waitForURL('**/dashboard');
    await expect(page.getByText(/Welcome back, Aisha/i)).toBeVisible();
    await expect(page.getByText('Total Employees')).toBeVisible();

    await page.getByRole('link', { name: 'Payslips' }).click();
    await page.waitForURL('**/payslips');
    await expect(page.getByText('PS-2026-10-EMP-1005')).toBeVisible();
    await page.getByRole('button', { name: 'View' }).first().click();
    await expect(page.getByRole('dialog').getByText('Net Pay')).toBeVisible();
    await page.getByRole('button', { name: 'Close modal' }).click();

    await page.getByRole('link', { name: 'Attendance' }).click();
    await page.waitForURL('**/attendance');
    await expect(page.getByText('Attendance & Time Tracking')).toBeVisible();

    await expect(page.getByRole('link', { name: 'Payroll' })).toHaveCount(0);

    await page.getByRole('button', { name: 'Sign out' }).click();
    await page.waitForURL('**/login');
  });

  test('Payroll Specialist accesses Payroll & Salary Structures', async ({ page }) => {
    await page.goto('/login');
    await page.getByText('Priya Nair').click();
    await page.getByRole('button', { name: 'Sign In' }).click();

    await page.waitForURL('**/dashboard');
    await page.getByRole('link', { name: 'Payroll' }).click();
    await page.waitForURL('**/payroll');
    await expect(page.getByText('November 2026 Payroll').first()).toBeVisible();
    await expect(page.getByText(/Standard Salaried Structure/i)).toBeVisible();

    await page.getByRole('button', { name: 'Sign out' }).click();
  });

  test('Administrator views Analytics (FastAPI) and Audit Logs', async ({ page }) => {
    await page.goto('/login');
    await page.getByText('Elena Vance').click();
    await page.getByRole('button', { name: 'Sign In' }).click();

    await page.waitForURL('**/dashboard');
    await page.getByRole('link', { name: 'Analytics' }).click();
    await page.waitForURL('**/analytics');
    await expect(page.getByText('Transparent Metric Definitions')).toBeVisible();

    await page.getByRole('link', { name: 'Administration' }).click();
    await page.waitForURL('**/admin');
    await expect(page.getByText('Audit Logs (Immutable Trail)')).toBeVisible();
  });
});

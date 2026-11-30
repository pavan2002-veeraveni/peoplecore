import { env } from '../../config/env.js';
import { AppError } from '../../utils/appError.js';
import { createInternalServiceHeaders } from '../../utils/crypto.js';

export interface PayrollEngineItemResult {
  employee_id: string;
  employee_code: string;
  basic_salary: string;
  total_allowances: string;
  overtime_pay: string;
  attendance_bonus: string;
  gross_pay: string;
  unpaid_leave_deduction: string;
  applicable_daily_rate: string;
  hourly_rate: string;
  attendance_deduction: string;
  total_deductions: string;
  net_pay: string;
  earnings: Array<{ code: string; name: string; component_type: 'EARNING'; amount: string }>;
  deductions: Array<{ code: string; name: string; component_type: 'DEDUCTION'; amount: string }>;
  warnings: string[];
}

export interface PayrollEngineResponse {
  payroll_period_code: string;
  idempotency_key: string;
  currency: string;
  working_days: number;
  rounding_precision: number;
  rounding_mode: string;
  employee_count: number;
  total_gross: string;
  total_deductions: string;
  total_net: string;
  calculation_hash: string;
  items: PayrollEngineItemResult[];
}

export async function callPayrollEngineCalculate(
  payload: Record<string, unknown>
): Promise<PayrollEngineResponse> {
  const path = '/api/v1/payroll/calculate';
  const url = `${env.PAYROLL_ENGINE_URL}${path}`;
  const bodyStr = JSON.stringify(payload);
  const headers = createInternalServiceHeaders('POST', path, bodyStr);

  const response = await fetch(url, {
    method: 'POST',
    headers,
    body: bodyStr,
    signal: AbortSignal.timeout(15000),
  });

  if (!response.ok) {
    const errText = await response.text().catch(() => '');
    throw new AppError(
      `Payroll engine returned ${response.status}: ${errText}`,
      502,
      'PAYROLL_ENGINE_ERROR'
    );
  }

  return (await response.json()) as PayrollEngineResponse;
}

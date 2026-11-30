import { z } from 'zod';
import { ComponentType, PayrollRunStatus } from '@prisma/client';

export const createPayrollPeriodSchema = z.object({
  code: z.string().min(3).max(40).toUpperCase().trim(),
  name: z.string().min(3).max(120).trim(),
  startDate: z.coerce.date(),
  endDate: z.coerce.date(),
  payDate: z.coerce.date(),
  workingDays: z.coerce.number().int().min(1).max(31),
});

export const createPayrollRunSchema = z.object({
  payrollPeriodId: z.string().uuid(),
  idempotencyKey: z.string().min(4).max(128).optional(),
  policyConfig: z
    .object({
      rounding_precision: z.number().int().min(0).max(4).default(2),
      rounding_mode: z
        .enum(['ROUND_HALF_UP', 'ROUND_HALF_EVEN', 'ROUND_DOWN', 'ROUND_UP'])
        .default('ROUND_HALF_UP'),
      overtime_multiplier: z.string().default('1.50'),
      standard_hours_per_day: z.string().default('8.00'),
      daily_rate_basis: z
        .enum(['BASIC_DIV_WORKING_DAYS', 'BASE_AND_ALLOWANCES_DIV_WORKING_DAYS'])
        .default('BASIC_DIV_WORKING_DAYS'),
    })
    .optional(),
});

export const transitionPayrollRunSchema = z.object({
  targetStatus: z.nativeEnum(PayrollRunStatus),
  comment: z.string().max(500).optional(),
});

export const createAdjustmentSchema = z.object({
  employeeId: z.string().uuid(),
  adjustmentType: z.nativeEnum(ComponentType),
  amount: z.coerce.number().positive(),
  reason: z.string().min(5).max(500),
});

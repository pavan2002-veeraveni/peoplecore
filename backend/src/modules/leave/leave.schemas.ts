import { z } from 'zod';
import { ApprovalStatus } from '@prisma/client';
import { paginationQuerySchema } from '../../utils/pagination.js';

export const leaveQuerySchema = paginationQuerySchema.extend({
  employeeId: z.string().uuid().optional(),
  status: z.nativeEnum(ApprovalStatus).optional(),
});

export const createLeaveTypeSchema = z.object({
  code: z.string().min(2).max(20).toUpperCase().trim(),
  name: z.string().min(2).max(80).trim(),
  isPaid: z.boolean().default(true),
  requiresDocument: z.boolean().default(false),
  annualAllocation: z.coerce.number().min(0).max(365),
  accrualFrequency: z.enum(['ANNUAL', 'MONTHLY', 'QUARTERLY']).default('ANNUAL'),
  maxCarryForward: z.coerce.number().min(0).max(365).default(0),
  allowNegativeBalance: z.boolean().default(false),
  approvalLevels: z.coerce.number().int().min(1).max(3).default(1),
});

export const applyLeaveSchema = z.object({
  leaveTypeId: z.string().uuid(),
  startDate: z.coerce.date(),
  endDate: z.coerce.date(),
  reason: z.string().min(4).max(500),
});

export const decideLeaveSchema = z.object({
  decision: z.enum([ApprovalStatus.APPROVED, ApprovalStatus.REJECTED]),
  comment: z.string().max(500).optional(),
});

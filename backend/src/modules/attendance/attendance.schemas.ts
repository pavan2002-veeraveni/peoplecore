import { z } from 'zod';
import { ApprovalStatus, AttendanceStatus } from '@prisma/client';
import { paginationQuerySchema } from '../../utils/pagination.js';

export const attendanceQuerySchema = paginationQuerySchema.extend({
  employeeId: z.string().uuid().optional(),
  startDate: z.coerce.date().optional(),
  endDate: z.coerce.date().optional(),
  status: z.nativeEnum(AttendanceStatus).optional(),
});

export const clockEventSchema = z.object({
  employeeId: z.string().uuid().optional(),
  occurredAt: z.coerce.date().optional(),
  idempotencyKey: z.string().min(4).max(128).optional(),
  source: z.string().max(40).default('WEB'),
  notes: z.string().max(500).optional(),
});

export const correctionRequestSchema = z.object({
  attendanceRecordId: z.string().uuid(),
  requestedClockIn: z.coerce.date().optional(),
  requestedClockOut: z.coerce.date().optional(),
  requestedBreakMins: z.coerce.number().int().min(0).max(240).optional(),
  reason: z.string().min(5).max(500),
});

export const reviewCorrectionSchema = z.object({
  decision: z.enum([ApprovalStatus.APPROVED, ApprovalStatus.REJECTED]),
  reviewComment: z.string().max(500).optional(),
});

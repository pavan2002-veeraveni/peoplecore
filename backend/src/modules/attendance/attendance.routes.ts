import { NextFunction, Request, Response, Router } from 'express';
import { prisma } from '../../config/database.js';
import { authenticate } from '../../middleware/auth.js';
import { requirePermission } from '../../middleware/rbac.js';
import { validateBody, validateQuery } from '../../middleware/validate.js';
import { sendSuccess } from '../../utils/apiResponse.js';
import { param } from '../../utils/request.js';
import {
  attendanceQuerySchema,
  clockEventSchema,
  correctionRequestSchema,
  reviewCorrectionSchema,
} from './attendance.schemas.js';
import * as attendanceService from './attendance.service.js';

const router = Router();
router.use(authenticate);

router.get(
  '/',
  requirePermission('attendance:read_self', 'attendance:read_team', 'attendance:read_all'),
  validateQuery(attendanceQuerySchema),
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const result = await attendanceService.listAttendance(
        req.auth!,
        req.validatedQuery as never
      );
      return sendSuccess(res, result.items, 'Attendance records retrieved', 200, result.meta);
    } catch (err) {
      next(err);
    }
  }
);

router.post(
  '/clock-in',
  requirePermission('attendance:clock'),
  validateBody(clockEventSchema),
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const rec = await attendanceService.clockIn(
        req.auth!,
        req.body,
        req.requestId ?? 'unknown'
      );
      return sendSuccess(res, rec, 'Clocked in successfully', 201);
    } catch (err) {
      next(err);
    }
  }
);

router.post(
  '/clock-out',
  requirePermission('attendance:clock'),
  validateBody(clockEventSchema),
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const rec = await attendanceService.clockOut(
        req.auth!,
        req.body,
        req.requestId ?? 'unknown'
      );
      return sendSuccess(res, rec, 'Clocked out successfully');
    } catch (err) {
      next(err);
    }
  }
);

router.post(
  '/break-start',
  requirePermission('attendance:clock'),
  validateBody(clockEventSchema),
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const rec = await attendanceService.recordBreakEvent(
        req.auth!,
        'BREAK_START',
        req.body,
        req.requestId ?? 'unknown'
      );
      return sendSuccess(res, rec, 'Break started');
    } catch (err) {
      next(err);
    }
  }
);

router.post(
  '/break-end',
  requirePermission('attendance:clock'),
  validateBody(clockEventSchema),
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const rec = await attendanceService.recordBreakEvent(
        req.auth!,
        'BREAK_END',
        req.body,
        req.requestId ?? 'unknown'
      );
      return sendSuccess(res, rec, 'Break ended');
    } catch (err) {
      next(err);
    }
  }
);

router.get(
  '/corrections',
  requirePermission('attendance:read_self', 'attendance:approve_correction'),
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const canApprove = req.auth!.permissions.includes('attendance:approve_correction');
      const items = await prisma.attendanceCorrection.findMany({
        where: {
          employee: { organizationId: req.auth!.organizationId },
          ...(!canApprove && req.auth!.employeeId
            ? { employeeId: req.auth!.employeeId }
            : {}),
        },
        include: {
          employee: { select: { id: true, employeeCode: true, firstName: true, lastName: true } },
          attendanceRecord: { select: { id: true, attendanceDate: true, clockInAt: true, clockOutAt: true } },
        },
        orderBy: { createdAt: 'desc' },
      });
      return sendSuccess(res, items, 'Attendance corrections retrieved');
    } catch (err) {
      next(err);
    }
  }
);

router.post(
  '/corrections',
  requirePermission('attendance:request_correction'),
  validateBody(correctionRequestSchema),
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const created = await attendanceService.requestCorrection(
        req.auth!,
        req.body,
        req.requestId ?? 'unknown'
      );
      return sendSuccess(res, created, 'Attendance correction submitted', 201);
    } catch (err) {
      next(err);
    }
  }
);

router.post(
  '/corrections/:id/review',
  requirePermission('attendance:approve_correction'),
  validateBody(reviewCorrectionSchema),
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const reviewed = await attendanceService.reviewCorrection(
        req.auth!,
        param(req, 'id'),
        req.body.decision,
        req.body.reviewComment,
        req.requestId ?? 'unknown'
      );
      return sendSuccess(res, reviewed, 'Attendance correction reviewed');
    } catch (err) {
      next(err);
    }
  }
);

export default router;

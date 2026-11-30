import { NextFunction, Request, Response, Router } from 'express';
import { prisma } from '../../config/database.js';
import { authenticate } from '../../middleware/auth.js';
import { requirePermission } from '../../middleware/rbac.js';
import { validateBody, validateQuery } from '../../middleware/validate.js';
import { sendSuccess } from '../../utils/apiResponse.js';
import { param } from '../../utils/request.js';
import {
  applyLeaveSchema,
  createLeaveTypeSchema,
  decideLeaveSchema,
  leaveQuerySchema,
} from './leave.schemas.js';
import * as leaveService from './leave.service.js';

const router = Router();
router.use(authenticate);

router.get(
  '/types',
  requirePermission('leave:read_self', 'leave:manage_policies'),
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const types = await prisma.leaveType.findMany({
        where: { organizationId: req.auth!.organizationId, isActive: true },
        include: { policies: true },
        orderBy: { name: 'asc' },
      });
      return sendSuccess(res, types, 'Leave types retrieved');
    } catch (err) {
      next(err);
    }
  }
);

router.post(
  '/types',
  requirePermission('leave:manage_policies'),
  validateBody(createLeaveTypeSchema),
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const {
        code,
        name,
        isPaid,
        requiresDocument,
        annualAllocation,
        accrualFrequency,
        maxCarryForward,
        allowNegativeBalance,
        approvalLevels,
      } = req.body;

      const created = await prisma.leaveType.create({
        data: {
          organizationId: req.auth!.organizationId,
          code,
          name,
          isPaid,
          requiresDocument,
          policies: {
            create: {
              organizationId: req.auth!.organizationId,
              annualAllocation,
              accrualFrequency,
              maxCarryForward,
              allowNegativeBalance,
              approvalLevels,
            },
          },
        },
        include: { policies: true },
      });
      return sendSuccess(res, created, 'Leave type & policy created', 201);
    } catch (err) {
      next(err);
    }
  }
);

router.get(
  '/balances',
  requirePermission('leave:read_self', 'leave:read_team', 'leave:read_all'),
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const year = req.query.year ? Number(req.query.year) : new Date().getUTCFullYear();
      const targetEmployeeId =
        req.query.employeeId && req.auth!.permissions.includes('leave:read_all')
          ? String(req.query.employeeId)
          : req.auth!.employeeId;

      const balances = await prisma.leaveBalance.findMany({
        where: {
          year,
          ...(targetEmployeeId ? { employeeId: targetEmployeeId } : {}),
          employee: { organizationId: req.auth!.organizationId },
        },
        include: {
          leaveType: { select: { id: true, code: true, name: true, isPaid: true } },
          transactions: { orderBy: { createdAt: 'desc' }, take: 5 },
        },
        orderBy: { leaveType: { code: 'asc' } },
      });

      const formatted = balances.map((b) => {
        const total = Number(b.allocatedDays) + Number(b.carriedOverDays);
        const available = total - Number(b.usedDays) - Number(b.pendingDays);
        return {
          ...b,
          availableDays: Number(available.toFixed(2)),
        };
      });

      return sendSuccess(res, formatted, 'Leave balances retrieved');
    } catch (err) {
      next(err);
    }
  }
);

router.get(
  '/requests',
  requirePermission('leave:read_self', 'leave:read_team', 'leave:read_all'),
  validateQuery(leaveQuerySchema),
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const result = await leaveService.listLeaveRequests(
        req.auth!,
        req.validatedQuery as never
      );
      return sendSuccess(res, result.items, 'Leave requests retrieved', 200, result.meta);
    } catch (err) {
      next(err);
    }
  }
);

router.post(
  '/requests',
  requirePermission('leave:apply'),
  validateBody(applyLeaveSchema),
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const created = await leaveService.applyForLeave(
        req.auth!,
        req.body,
        req.requestId ?? 'unknown'
      );
      return sendSuccess(res, created, 'Leave request submitted', 201);
    } catch (err) {
      next(err);
    }
  }
);

router.post(
  '/requests/:id/decide',
  requirePermission('leave:approve_team', 'leave:approve_all'),
  validateBody(decideLeaveSchema),
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const result = await leaveService.decideLeaveRequest(
        req.auth!,
        param(req, 'id'),
        req.body.decision,
        req.body.comment,
        req.requestId ?? 'unknown'
      );
      return sendSuccess(res, result, 'Leave decision recorded');
    } catch (err) {
      next(err);
    }
  }
);

router.post(
  '/requests/:id/cancel',
  requirePermission('leave:cancel_self', 'leave:approve_all'),
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const result = await leaveService.cancelLeaveRequest(
        req.auth!,
        param(req, 'id'),
        req.requestId ?? 'unknown'
      );
      return sendSuccess(res, result, 'Leave request cancelled');
    } catch (err) {
      next(err);
    }
  }
);

export default router;

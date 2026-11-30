import { NextFunction, Request, Response, Router } from 'express';
import { prisma } from '../../config/database.js';
import { authenticate } from '../../middleware/auth.js';
import { requirePermission } from '../../middleware/rbac.js';
import { validateBody } from '../../middleware/validate.js';
import { sendSuccess } from '../../utils/apiResponse.js';
import { NotFoundError } from '../../utils/appError.js';
import { param } from '../../utils/request.js';
import {
  createAdjustmentSchema,
  createPayrollPeriodSchema,
  createPayrollRunSchema,
  transitionPayrollRunSchema,
} from './payroll.schemas.js';
import * as payrollService from './payroll.service.js';

const router = Router();
router.use(authenticate);

router.get(
  '/periods',
  requirePermission('payroll:read'),
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const periods = await prisma.payrollPeriod.findMany({
        where: { organizationId: req.auth!.organizationId },
        include: {
          runs: {
            orderBy: { createdAt: 'desc' },
            take: 3,
          },
        },
        orderBy: { startDate: 'desc' },
      });
      return sendSuccess(res, periods, 'Payroll periods retrieved');
    } catch (err) {
      next(err);
    }
  }
);

router.post(
  '/periods',
  requirePermission('payroll:create'),
  validateBody(createPayrollPeriodSchema),
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const period = await payrollService.createPayrollPeriod(
        req.auth!,
        req.body,
        req.requestId ?? 'unknown'
      );
      return sendSuccess(res, period, 'Payroll period created', 201);
    } catch (err) {
      next(err);
    }
  }
);

router.get(
  '/runs',
  requirePermission('payroll:read'),
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const runs = await prisma.payrollRun.findMany({
        where: { payrollPeriod: { organizationId: req.auth!.organizationId } },
        include: {
          payrollPeriod: true,
          adjustments: true,
        },
        orderBy: { createdAt: 'desc' },
      });
      return sendSuccess(res, runs, 'Payroll runs retrieved');
    } catch (err) {
      next(err);
    }
  }
);

router.get(
  '/runs/:id',
  requirePermission('payroll:read'),
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const run = await prisma.payrollRun.findFirst({
        where: {
          id: param(req, 'id'),
          payrollPeriod: { organizationId: req.auth!.organizationId },
        },
        include: {
          payrollPeriod: true,
          items: {
            include: {
              employee: {
                select: {
                  id: true,
                  employeeCode: true,
                  firstName: true,
                  lastName: true,
                  department: { select: { name: true } },
                },
              },
              earnings: true,
              deductions: true,
            },
          },
          adjustments: {
            include: {
              employee: { select: { id: true, employeeCode: true, firstName: true, lastName: true } },
            },
          },
        },
      });
      if (!run) throw new NotFoundError('Payroll run not found');
      return sendSuccess(res, run, 'Payroll run retrieved');
    } catch (err) {
      next(err);
    }
  }
);

router.post(
  '/runs',
  requirePermission('payroll:create'),
  validateBody(createPayrollRunSchema),
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const headerKey = req.header('idempotency-key');
      const { run, idempotentHit } = await payrollService.createOrGetPayrollRun(
        req.auth!,
        {
          ...req.body,
          idempotencyKey: req.body.idempotencyKey ?? headerKey,
        },
        req.requestId ?? 'unknown'
      );
      return sendSuccess(
        res,
        { ...run, idempotentHit },
        idempotentHit ? 'Existing payroll run returned (idempotent)' : 'Payroll run created',
        idempotentHit ? 200 : 201
      );
    } catch (err) {
      next(err);
    }
  }
);

router.post(
  '/runs/:id/calculate',
  requirePermission('payroll:calculate'),
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const { run, idempotentHit } = await payrollService.calculatePayrollRun(
        req.auth!,
        param(req, 'id'),
        req.requestId ?? 'unknown'
      );
      return sendSuccess(
        res,
        { ...run, idempotentHit },
        idempotentHit ? 'Payroll already calculated (idempotent)' : 'Payroll calculated'
      );
    } catch (err) {
      next(err);
    }
  }
);

router.post(
  '/runs/:id/transition',
  requirePermission('payroll:review', 'payroll:approve', 'payroll:finalize'),
  validateBody(transitionPayrollRunSchema),
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const { targetStatus, comment } = req.body;
      if (targetStatus === 'APPROVED' && !req.auth!.permissions.includes('payroll:approve')) {
        return res.status(403).json({
          success: false,
          message: 'Missing payroll:approve permission',
          code: 'FORBIDDEN',
          errors: [],
          requestId: req.requestId ?? 'unknown',
        });
      }
      if (targetStatus === 'FINALIZED' && !req.auth!.permissions.includes('payroll:finalize')) {
        return res.status(403).json({
          success: false,
          message: 'Missing payroll:finalize permission',
          code: 'FORBIDDEN',
          errors: [],
          requestId: req.requestId ?? 'unknown',
        });
      }

      const updated = await payrollService.transitionPayrollRun(
        req.auth!,
        param(req, 'id'),
        targetStatus,
        comment,
        req.requestId ?? 'unknown'
      );
      return sendSuccess(res, updated, `Payroll run moved to ${targetStatus}`);
    } catch (err) {
      next(err);
    }
  }
);

router.post(
  '/runs/:id/adjustments',
  requirePermission('payroll:adjust'),
  validateBody(createAdjustmentSchema),
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const adj = await payrollService.createAdjustment(
        req.auth!,
        param(req, 'id'),
        req.body,
        req.requestId ?? 'unknown'
      );
      return sendSuccess(res, adj, 'Payroll adjustment recorded', 201);
    } catch (err) {
      next(err);
    }
  }
);

router.post(
  '/runs/:id/mock-bank-export',
  requirePermission('payroll:export'),
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const exported = await payrollService.exportMockBankFile(
        req.auth!,
        param(req, 'id'),
        req.requestId ?? 'unknown'
      );
      return sendSuccess(res, exported, 'Synthetic mock bank export generated');
    } catch (err) {
      next(err);
    }
  }
);

export default router;

import { NextFunction, Request, Response, Router } from 'express';
import { z } from 'zod';
import { PerformanceCycleStatus, PerformanceReviewStatus, Prisma } from '@prisma/client';
import { prisma } from '../../config/database.js';
import { authenticate } from '../../middleware/auth.js';
import { requirePermission } from '../../middleware/rbac.js';
import { validateBody } from '../../middleware/validate.js';
import { sendSuccess } from '../../utils/apiResponse.js';
import { ForbiddenError, NotFoundError } from '../../utils/appError.js';
import { param } from '../../utils/request.js';
import { recordAuditLog } from '../audit/audit.service.js';
import { getSubordinateEmployeeIds } from '../employees/employees.service.js';

const createCycleSchema = z.object({
  name: z.string().min(3).max(120),
  startDate: z.coerce.date(),
  endDate: z.coerce.date(),
  status: z.nativeEnum(PerformanceCycleStatus).default('ACTIVE'),
});

const createGoalSchema = z.object({
  cycleId: z.string().uuid(),
  employeeId: z.string().uuid().optional(),
  title: z.string().min(3).max(160),
  description: z.string().max(500).optional(),
  kpiMetric: z.string().min(2).max(160),
  targetValue: z.coerce.number().positive(),
  currentValue: z.coerce.number().min(0).default(0),
  weightage: z.coerce.number().min(1).max(100).default(100),
});

const updateGoalProgressSchema = z.object({
  currentValue: z.coerce.number().min(0),
  status: z.enum(['ACTIVE', 'COMPLETED', 'DEFERRED']).optional(),
});

const selfAssessSchema = z.object({
  cycleId: z.string().uuid(),
  selfSummary: z.string().min(10).max(2000),
  selfRating: z.coerce.number().min(1).max(5),
  items: z
    .array(
      z.object({
        competency: z.string().min(2).max(120),
        selfScore: z.coerce.number().min(1).max(5),
        comment: z.string().max(500).optional(),
      })
    )
    .optional(),
});

const managerReviewSchema = z.object({
  managerSummary: z.string().min(10).max(2000),
  managerRating: z.coerce.number().min(1).max(5),
  finalRating: z.coerce.number().min(1).max(5),
  ratingLabel: z.string().min(2).max(60).default('MEETS_EXPECTATIONS'),
});

const router = Router();
router.use(authenticate);

router.get(
  '/cycles',
  requirePermission('performance:read_self', 'performance:manage_cycles'),
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const cycles = await prisma.performanceCycle.findMany({
        where: { organizationId: req.auth!.organizationId },
        orderBy: { startDate: 'desc' },
      });
      return sendSuccess(res, cycles, 'Performance cycles retrieved');
    } catch (err) {
      next(err);
    }
  }
);

router.post(
  '/cycles',
  requirePermission('performance:manage_cycles'),
  validateBody(createCycleSchema),
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const cycle = await prisma.performanceCycle.create({
        data: {
          organizationId: req.auth!.organizationId,
          ...req.body,
        },
      });
      return sendSuccess(res, cycle, 'Performance cycle created', 201);
    } catch (err) {
      next(err);
    }
  }
);

router.get(
  '/goals',
  requirePermission('performance:read_self', 'performance:read_team', 'performance:read_all'),
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const canAll = req.auth!.permissions.includes('performance:read_all');
      const canTeam = req.auth!.permissions.includes('performance:read_team');

      let employeeFilter: Prisma.PerformanceGoalWhereInput = {};
      if (!canAll) {
        if (canTeam && req.auth!.employeeId) {
          const subs = await getSubordinateEmployeeIds(req.auth!.employeeId);
          employeeFilter = { employeeId: { in: [req.auth!.employeeId, ...subs] } };
        } else if (req.auth!.employeeId) {
          employeeFilter = { employeeId: req.auth!.employeeId };
        }
      }

      const goals = await prisma.performanceGoal.findMany({
        where: {
          cycle: { organizationId: req.auth!.organizationId },
          ...employeeFilter,
        },
        include: {
          cycle: { select: { id: true, name: true } },
          employee: { select: { id: true, employeeCode: true, firstName: true, lastName: true } },
        },
        orderBy: { createdAt: 'desc' },
      });
      return sendSuccess(res, goals, 'Performance goals retrieved');
    } catch (err) {
      next(err);
    }
  }
);

router.post(
  '/goals',
  requirePermission('performance:self_assess', 'performance:review_team', 'performance:manage_cycles'),
  validateBody(createGoalSchema),
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const targetEmpId = req.body.employeeId ?? req.auth!.employeeId;
      if (!targetEmpId) throw new NotFoundError('Employee profile missing');

      const isSelf = targetEmpId === req.auth!.employeeId;
      const canAssign =
        req.auth!.permissions.includes('performance:manage_cycles') ||
        req.auth!.permissions.includes('performance:review_team');
      if (!isSelf && !canAssign) {
        throw new ForbiddenError('Cannot create goals for another employee');
      }

      const goal = await prisma.performanceGoal.create({
        data: {
          cycleId: req.body.cycleId,
          employeeId: targetEmpId,
          title: req.body.title,
          description: req.body.description,
          kpiMetric: req.body.kpiMetric,
          targetValue: new Prisma.Decimal(req.body.targetValue.toFixed(2)),
          currentValue: new Prisma.Decimal(req.body.currentValue.toFixed(2)),
          weightage: new Prisma.Decimal(req.body.weightage.toFixed(2)),
        },
      });
      return sendSuccess(res, goal, 'Performance goal created', 201);
    } catch (err) {
      next(err);
    }
  }
);

router.patch(
  '/goals/:id',
  requirePermission('performance:self_assess', 'performance:review_team', 'performance:manage_cycles'),
  validateBody(updateGoalProgressSchema),
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const existing = await prisma.performanceGoal.findUnique({ where: { id: param(req, 'id') } });
      if (!existing) throw new NotFoundError('Goal not found');
      const isSelf = existing.employeeId === req.auth!.employeeId;
      const canManage =
        req.auth!.permissions.includes('performance:manage_cycles') ||
        req.auth!.permissions.includes('performance:review_team');
      if (!isSelf && !canManage) {
        throw new ForbiddenError('Not authorized to update this goal');
      }

      const updated = await prisma.performanceGoal.update({
        where: { id: existing.id },
        data: {
          currentValue: new Prisma.Decimal(req.body.currentValue.toFixed(2)),
          ...(req.body.status ? { status: req.body.status } : {}),
        },
      });
      return sendSuccess(res, updated, 'Goal progress updated');
    } catch (err) {
      next(err);
    }
  }
);

router.get(
  '/reviews',
  requirePermission('performance:read_self', 'performance:read_team', 'performance:read_all'),
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const canAll = req.auth!.permissions.includes('performance:read_all');
      const canTeam = req.auth!.permissions.includes('performance:read_team');
      let scope: Prisma.PerformanceReviewWhereInput = {};
      if (!canAll) {
        if (canTeam && req.auth!.employeeId) {
          const subs = await getSubordinateEmployeeIds(req.auth!.employeeId);
          scope = { employeeId: { in: [req.auth!.employeeId, ...subs] } };
        } else if (req.auth!.employeeId) {
          scope = { employeeId: req.auth!.employeeId };
        }
      }

      const reviews = await prisma.performanceReview.findMany({
        where: {
          cycle: { organizationId: req.auth!.organizationId },
          ...scope,
        },
        include: {
          cycle: { select: { id: true, name: true, status: true } },
          employee: { select: { id: true, employeeCode: true, firstName: true, lastName: true } },
          manager: { select: { id: true, employeeCode: true, firstName: true, lastName: true } },
          items: true,
          ratings: true,
        },
        orderBy: { updatedAt: 'desc' },
      });
      return sendSuccess(res, reviews, 'Performance reviews retrieved');
    } catch (err) {
      next(err);
    }
  }
);

router.post(
  '/reviews/self-assessment',
  requirePermission('performance:self_assess'),
  validateBody(selfAssessSchema),
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      if (!req.auth!.employeeId) throw new NotFoundError('Employee profile missing');
      const empId = req.auth!.employeeId;

      const mgrRel = await prisma.reportingRelationship.findFirst({
        where: { employeeId: empId, effectiveTo: null, isPrimary: true },
      });

      const review = await prisma.$transaction(async (tx) => {
        const upserted = await tx.performanceReview.upsert({
          where: {
            cycleId_employeeId: { cycleId: req.body.cycleId, employeeId: empId },
          },
          update: {
            selfSummary: req.body.selfSummary,
            selfRating: new Prisma.Decimal(req.body.selfRating.toFixed(2)),
            status: PerformanceReviewStatus.MANAGER_REVIEW,
            submittedAt: new Date(),
          },
          create: {
            cycleId: req.body.cycleId,
            employeeId: empId,
            managerId: mgrRel?.managerId ?? null,
            selfSummary: req.body.selfSummary,
            selfRating: new Prisma.Decimal(req.body.selfRating.toFixed(2)),
            status: PerformanceReviewStatus.MANAGER_REVIEW,
            submittedAt: new Date(),
          },
        });

        if (req.body.items?.length) {
          await tx.performanceReviewItem.deleteMany({ where: { reviewId: upserted.id } });
          for (const item of req.body.items) {
            await tx.performanceReviewItem.create({
              data: {
                reviewId: upserted.id,
                competency: item.competency,
                selfScore: new Prisma.Decimal(item.selfScore.toFixed(2)),
                comment: item.comment,
              },
            });
          }
        }

        await tx.performanceRating.create({
          data: {
            reviewId: upserted.id,
            ratedByRole: 'SELF',
            score: new Prisma.Decimal(req.body.selfRating.toFixed(2)),
            label: 'SELF_ASSESSMENT',
          },
        });

        return upserted;
      });

      return sendSuccess(res, review, 'Self-assessment submitted', 201);
    } catch (err) {
      next(err);
    }
  }
);

router.post(
  '/reviews/:id/manager-assessment',
  requirePermission('performance:review_team', 'performance:manage_cycles'),
  validateBody(managerReviewSchema),
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const review = await prisma.performanceReview.findUnique({
        where: { id: param(req, 'id') },
        include: { employee: true },
      });
      if (!review || review.employee.organizationId !== req.auth!.organizationId) {
        throw new NotFoundError('Performance review not found');
      }

      const canAll = req.auth!.permissions.includes('performance:manage_cycles');
      if (!canAll && req.auth!.employeeId) {
        const subs = await getSubordinateEmployeeIds(req.auth!.employeeId);
        if (!subs.includes(review.employeeId)) {
          throw new ForbiddenError('Not authorized to review an employee outside your team');
        }
      }

      const completed = await prisma.$transaction(async (tx) => {
        const updated = await tx.performanceReview.update({
          where: { id: review.id },
          data: {
            managerId: req.auth!.employeeId ?? review.managerId,
            managerSummary: req.body.managerSummary,
            managerRating: new Prisma.Decimal(req.body.managerRating.toFixed(2)),
            finalRating: new Prisma.Decimal(req.body.finalRating.toFixed(2)),
            status: PerformanceReviewStatus.COMPLETED,
            completedAt: new Date(),
          },
        });
        await tx.performanceRating.create({
          data: {
            reviewId: review.id,
            ratedByRole: req.auth!.primaryRole,
            score: new Prisma.Decimal(req.body.finalRating.toFixed(2)),
            label: req.body.ratingLabel,
          },
        });
        await recordAuditLog(
          {
            organizationId: req.auth!.organizationId,
            actorUserId: req.auth!.userId,
            actorRole: req.auth!.primaryRole,
            action: 'PERFORMANCE_REVIEW_COMPLETED',
            resourceType: 'PERFORMANCE_REVIEW',
            resourceId: review.id,
            requestId: req.requestId ?? 'unknown',
            afterState: { finalRating: req.body.finalRating, label: req.body.ratingLabel },
          },
          tx
        );
        return updated;
      });

      return sendSuccess(res, completed, 'Manager assessment completed');
    } catch (err) {
      next(err);
    }
  }
);

export default router;

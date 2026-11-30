import { NextFunction, Request, Response, Router } from 'express';
import { z } from 'zod';
import { OnboardingTaskStatus } from '@prisma/client';
import { prisma } from '../../config/database.js';
import { authenticate } from '../../middleware/auth.js';
import { requirePermission } from '../../middleware/rbac.js';
import { validateBody } from '../../middleware/validate.js';
import { sendSuccess } from '../../utils/apiResponse.js';
import { ForbiddenError, NotFoundError } from '../../utils/appError.js';
import { param } from '../../utils/request.js';
import { recordAuditLog } from '../audit/audit.service.js';

const createTemplateSchema = z.object({
  name: z.string().min(2).max(120),
  description: z.string().max(500).optional(),
  isDefault: z.boolean().default(false),
  tasks: z
    .array(
      z.object({
        title: z.string().min(2).max(160),
        description: z.string().max(500).optional(),
        category: z.string().max(60).default('GENERAL'),
        dueOffsetDays: z.coerce.number().int().min(0).max(90).default(7),
        isMandatory: z.boolean().default(true),
      })
    )
    .min(1),
});

const assignOnboardingSchema = z.object({
  employeeId: z.string().uuid(),
  templateId: z.string().uuid(),
  joiningDate: z.coerce.date(),
});

const updateTaskStatusSchema = z.object({
  status: z.nativeEnum(OnboardingTaskStatus),
  notes: z.string().max(500).optional(),
});

const router = Router();
router.use(authenticate);

router.get(
  '/templates',
  requirePermission('onboarding:manage', 'employee:read_self'),
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const templates = await prisma.onboardingTemplate.findMany({
        where: { organizationId: req.auth!.organizationId },
        include: { tasks: { orderBy: { sortOrder: 'asc' } } },
        orderBy: { createdAt: 'desc' },
      });
      return sendSuccess(res, templates, 'Onboarding templates retrieved');
    } catch (err) {
      next(err);
    }
  }
);

router.post(
  '/templates',
  requirePermission('onboarding:manage'),
  validateBody(createTemplateSchema),
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const { name, description, isDefault, tasks } = req.body as z.infer<typeof createTemplateSchema>;
      const template = await prisma.onboardingTemplate.create({
        data: {
          organizationId: req.auth!.organizationId,
          name,
          description,
          isDefault,
          tasks: {
            create: tasks.map((t, idx) => ({ ...t, sortOrder: idx + 1 })),
          },
        },
        include: { tasks: true },
      });
      return sendSuccess(res, template, 'Onboarding template created', 201);
    } catch (err) {
      next(err);
    }
  }
);

router.get(
  '/',
  requirePermission('onboarding:manage', 'employee:read_self'),
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const canManage = req.auth!.permissions.includes('onboarding:manage');
      const items = await prisma.employeeOnboarding.findMany({
        where: {
          employee: { organizationId: req.auth!.organizationId },
          ...(!canManage && req.auth!.employeeId
            ? { employeeId: req.auth!.employeeId }
            : {}),
        },
        include: {
          employee: {
            select: {
              id: true,
              employeeCode: true,
              firstName: true,
              lastName: true,
              employmentStatus: true,
            },
          },
          template: { select: { id: true, name: true } },
          taskAssignments: { orderBy: { dueDate: 'asc' } },
        },
        orderBy: { createdAt: 'desc' },
      });
      return sendSuccess(res, items, 'Onboarding records retrieved');
    } catch (err) {
      next(err);
    }
  }
);

router.post(
  '/assign',
  requirePermission('onboarding:manage'),
  validateBody(assignOnboardingSchema),
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const { employeeId, templateId, joiningDate } = req.body as z.infer<
        typeof assignOnboardingSchema
      >;
      const template = await prisma.onboardingTemplate.findFirst({
        where: { id: templateId, organizationId: req.auth!.organizationId },
        include: { tasks: { orderBy: { sortOrder: 'asc' } } },
      });
      if (!template) throw new NotFoundError('Onboarding template not found');

      const ob = await prisma.$transaction(async (tx) => {
        const created = await tx.employeeOnboarding.create({
          data: {
            employeeId,
            templateId,
            joiningDate,
            status: 'IN_PROGRESS',
            taskAssignments: {
              create: template.tasks.map((t) => {
                const due = new Date(joiningDate);
                due.setUTCDate(due.getUTCDate() + t.dueOffsetDays);
                return {
                  taskId: t.id,
                  title: t.title,
                  category: t.category,
                  dueDate: due,
                  status: 'PENDING',
                };
              }),
            },
          },
          include: { taskAssignments: true },
        });
        await recordAuditLog(
          {
            organizationId: req.auth!.organizationId,
            actorUserId: req.auth!.userId,
            actorRole: req.auth!.primaryRole,
            action: 'ONBOARDING_ASSIGNED',
            resourceType: 'EMPLOYEE_ONBOARDING',
            resourceId: created.id,
            requestId: req.requestId ?? 'unknown',
            afterState: { employeeId, templateId },
          },
          tx
        );
        return created;
      });
      return sendSuccess(res, ob, 'Onboarding assigned', 201);
    } catch (err) {
      next(err);
    }
  }
);

router.patch(
  '/tasks/:assignmentId',
  requirePermission('onboarding:manage', 'employee:read_self'),
  validateBody(updateTaskStatusSchema),
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const assignment = await prisma.onboardingTaskAssignment.findUnique({
        where: { id: param(req, 'assignmentId') },
        include: {
          employeeOnboarding: {
            include: { employee: true, taskAssignments: true },
          },
        },
      });
      if (!assignment) throw new NotFoundError('Onboarding task not found');

      const canManage = req.auth!.permissions.includes('onboarding:manage');
      const isSelf = req.auth!.employeeId === assignment.employeeOnboarding.employeeId;
      if (!canManage && !isSelf) {
        throw new ForbiddenError('Not authorized to update this onboarding task');
      }

      const updated = await prisma.$transaction(async (tx) => {
        const task = await tx.onboardingTaskAssignment.update({
          where: { id: assignment.id },
          data: {
            status: req.body.status,
            notes: req.body.notes,
            completedAt: req.body.status === 'COMPLETED' ? new Date() : null,
          },
        });

        const allTasks = await tx.onboardingTaskAssignment.findMany({
          where: { employeeOnboardingId: assignment.employeeOnboardingId },
        });
        const allDone = allTasks.every(
          (t) => t.status === 'COMPLETED' || t.status === 'SKIPPED'
        );
        if (allDone) {
          await tx.employeeOnboarding.update({
            where: { id: assignment.employeeOnboardingId },
            data: { status: 'COMPLETED', completedAt: new Date() },
          });
          if (assignment.employeeOnboarding.employee.employmentStatus === 'ONBOARDING') {
            await tx.employee.update({
              where: { id: assignment.employeeOnboarding.employeeId },
              data: { employmentStatus: 'ACTIVE' },
            });
          }
        }
        return task;
      });

      return sendSuccess(res, updated, 'Onboarding task updated');
    } catch (err) {
      next(err);
    }
  }
);

export default router;

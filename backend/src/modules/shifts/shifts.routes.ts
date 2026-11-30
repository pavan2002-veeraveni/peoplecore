import { NextFunction, Request, Response, Router } from 'express';
import { z } from 'zod';
import { prisma } from '../../config/database.js';
import { authenticate } from '../../middleware/auth.js';
import { requirePermission } from '../../middleware/rbac.js';
import { validateBody } from '../../middleware/validate.js';
import { sendSuccess } from '../../utils/apiResponse.js';

const timePattern = /^([01]\d|2[0-3]):[0-5]\d$/;

const createShiftSchema = z.object({
  code: z.string().min(2).max(40).toUpperCase().trim(),
  name: z.string().min(2).max(120).trim(),
  startTime: z.string().regex(timePattern, 'Must be HH:mm'),
  endTime: z.string().regex(timePattern, 'Must be HH:mm'),
  isOvernight: z.boolean().default(false),
  isRotational: z.boolean().default(false),
  graceMinutes: z.coerce.number().int().min(0).max(120).default(15),
  standardWorkMinutes: z.coerce.number().int().min(60).max(960).default(480),
  overtimeThresholdMinutes: z.coerce.number().int().min(60).max(960).default(480),
  breaks: z
    .array(
      z.object({
        name: z.string().min(1).max(80),
        durationMinutes: z.coerce.number().int().min(5).max(180),
        isPaid: z.boolean().default(false),
      })
    )
    .optional(),
});

const assignShiftSchema = z.object({
  employeeId: z.string().uuid(),
  shiftId: z.string().uuid(),
  effectiveFrom: z.coerce.date(),
  effectiveTo: z.coerce.date().optional(),
});

const router = Router();
router.use(authenticate);

router.get(
  '/',
  requirePermission('shift:read_self', 'shift:manage'),
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const shifts = await prisma.shift.findMany({
        where: { organizationId: req.auth!.organizationId },
        include: {
          breaks: true,
          _count: { select: { assignments: true } },
        },
        orderBy: { name: 'asc' },
      });
      return sendSuccess(res, shifts, 'Shifts retrieved');
    } catch (err) {
      next(err);
    }
  }
);

router.post(
  '/',
  requirePermission('shift:manage'),
  validateBody(createShiftSchema),
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const { breaks, ...data } = req.body as z.infer<typeof createShiftSchema>;
      const created = await prisma.shift.create({
        data: {
          organizationId: req.auth!.organizationId,
          ...data,
          ...(breaks ? { breaks: { create: breaks } } : {}),
        },
        include: { breaks: true },
      });
      return sendSuccess(res, created, 'Shift created', 201);
    } catch (err) {
      next(err);
    }
  }
);

router.get(
  '/assignments',
  requirePermission('shift:read_self', 'shift:manage'),
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const canManage = req.auth!.permissions.includes('shift:manage');
      const assignments = await prisma.shiftAssignment.findMany({
        where: {
          employee: { organizationId: req.auth!.organizationId },
          ...(!canManage && req.auth!.employeeId
            ? { employeeId: req.auth!.employeeId }
            : {}),
        },
        include: {
          employee: { select: { id: true, employeeCode: true, firstName: true, lastName: true } },
          shift: { include: { breaks: true } },
        },
        orderBy: { effectiveFrom: 'desc' },
      });
      return sendSuccess(res, assignments, 'Shift assignments retrieved');
    } catch (err) {
      next(err);
    }
  }
);

router.post(
  '/assignments',
  requirePermission('shift:manage'),
  validateBody(assignShiftSchema),
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const { employeeId, shiftId, effectiveFrom, effectiveTo } = req.body as z.infer<
        typeof assignShiftSchema
      >;
      const assignment = await prisma.$transaction(async (tx) => {
        await tx.shiftAssignment.updateMany({
          where: { employeeId, effectiveTo: null },
          data: { effectiveTo: effectiveFrom },
        });
        return tx.shiftAssignment.create({
          data: { employeeId, shiftId, effectiveFrom, effectiveTo },
          include: { shift: true },
        });
      });
      return sendSuccess(res, assignment, 'Shift assigned', 201);
    } catch (err) {
      next(err);
    }
  }
);

export default router;

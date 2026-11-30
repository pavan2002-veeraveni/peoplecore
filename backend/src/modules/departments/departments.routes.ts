import { NextFunction, Request, Response, Router } from 'express';
import { z } from 'zod';
import { prisma } from '../../config/database.js';
import { authenticate } from '../../middleware/auth.js';
import { requirePermission } from '../../middleware/rbac.js';
import { validateBody } from '../../middleware/validate.js';
import { sendSuccess } from '../../utils/apiResponse.js';
import { NotFoundError } from '../../utils/appError.js';
import { param } from '../../utils/request.js';
import { recordAuditLog } from '../audit/audit.service.js';

const departmentSchema = z.object({
  code: z.string().min(2).max(40).toUpperCase().trim(),
  name: z.string().min(2).max(120).trim(),
  description: z.string().max(500).optional(),
  parentId: z.string().uuid().nullable().optional(),
  isActive: z.boolean().default(true),
});

const router = Router();
router.use(authenticate);

router.get(
  '/',
  requirePermission('organization:read', 'organization:manage'),
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const items = await prisma.department.findMany({
        where: { organizationId: req.auth!.organizationId },
        include: {
          parent: { select: { id: true, name: true, code: true } },
          _count: { select: { employees: true, teams: true } },
        },
        orderBy: { name: 'asc' },
      });
      return sendSuccess(res, items, 'Departments retrieved');
    } catch (err) {
      next(err);
    }
  }
);

router.post(
  '/',
  requirePermission('organization:manage'),
  validateBody(departmentSchema),
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const created = await prisma.$transaction(async (tx) => {
        const dept = await tx.department.create({
          data: {
            organizationId: req.auth!.organizationId,
            ...req.body,
          },
        });
        await recordAuditLog(
          {
            organizationId: req.auth!.organizationId,
            actorUserId: req.auth!.userId,
            actorRole: req.auth!.primaryRole,
            action: 'DEPARTMENT_CREATED',
            resourceType: 'DEPARTMENT',
            resourceId: dept.id,
            requestId: req.requestId ?? 'unknown',
            afterState: dept,
          },
          tx
        );
        return dept;
      });
      return sendSuccess(res, created, 'Department created', 201);
    } catch (err) {
      next(err);
    }
  }
);

router.patch(
  '/:id',
  requirePermission('organization:manage'),
  validateBody(departmentSchema.partial()),
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const existing = await prisma.department.findFirst({
        where: { id: param(req, 'id'), organizationId: req.auth!.organizationId },
      });
      if (!existing) throw new NotFoundError('Department not found');

      const updated = await prisma.department.update({
        where: { id: existing.id },
        data: req.body,
      });
      return sendSuccess(res, updated, 'Department updated');
    } catch (err) {
      next(err);
    }
  }
);

export default router;

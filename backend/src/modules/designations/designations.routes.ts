import { NextFunction, Request, Response, Router } from 'express';
import { z } from 'zod';
import { prisma } from '../../config/database.js';
import { authenticate } from '../../middleware/auth.js';
import { requirePermission } from '../../middleware/rbac.js';
import { validateBody } from '../../middleware/validate.js';
import { sendSuccess } from '../../utils/apiResponse.js';
import { NotFoundError } from '../../utils/appError.js';
import { param } from '../../utils/request.js';

const designationSchema = z.object({
  code: z.string().min(2).max(40).toUpperCase().trim(),
  title: z.string().min(2).max(120).trim(),
  level: z.coerce.number().int().min(1).max(20).default(1),
  isActive: z.boolean().default(true),
});

const router = Router();
router.use(authenticate);

router.get(
  '/',
  requirePermission('organization:read', 'organization:manage'),
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const items = await prisma.designation.findMany({
        where: { organizationId: req.auth!.organizationId },
        include: { _count: { select: { employees: true } } },
        orderBy: [{ level: 'asc' }, { title: 'asc' }],
      });
      return sendSuccess(res, items, 'Designations retrieved');
    } catch (err) {
      next(err);
    }
  }
);

router.post(
  '/',
  requirePermission('organization:manage'),
  validateBody(designationSchema),
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const created = await prisma.designation.create({
        data: {
          organizationId: req.auth!.organizationId,
          ...req.body,
        },
      });
      return sendSuccess(res, created, 'Designation created', 201);
    } catch (err) {
      next(err);
    }
  }
);

router.patch(
  '/:id',
  requirePermission('organization:manage'),
  validateBody(designationSchema.partial()),
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const existing = await prisma.designation.findFirst({
        where: { id: param(req, 'id'), organizationId: req.auth!.organizationId },
      });
      if (!existing) throw new NotFoundError('Designation not found');
      const updated = await prisma.designation.update({
        where: { id: existing.id },
        data: req.body,
      });
      return sendSuccess(res, updated, 'Designation updated');
    } catch (err) {
      next(err);
    }
  }
);

export default router;

import { NextFunction, Request, Response, Router } from 'express';
import { z } from 'zod';
import { prisma } from '../../config/database.js';
import { authenticate } from '../../middleware/auth.js';
import { requirePermission } from '../../middleware/rbac.js';
import { validateQuery } from '../../middleware/validate.js';
import { sendSuccess } from '../../utils/apiResponse.js';
import { buildPaginationMeta, paginationQuerySchema } from '../../utils/pagination.js';

const auditQuerySchema = paginationQuerySchema.extend({
  action: z.string().optional(),
  resourceType: z.string().optional(),
  outcome: z.enum(['SUCCESS', 'FAILURE', 'DENIED']).optional(),
});

const router = Router();
router.use(authenticate);

router.get(
  '/',
  requirePermission('audit:read'),
  validateQuery(auditQuerySchema),
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const q = req.validatedQuery as z.infer<typeof auditQuerySchema>;
      const where = {
        organizationId: req.auth!.organizationId,
        ...(q.action ? { action: { contains: q.action, mode: 'insensitive' as const } } : {}),
        ...(q.resourceType ? { resourceType: q.resourceType } : {}),
        ...(q.outcome ? { outcome: q.outcome } : {}),
      };

      const [total, items] = await Promise.all([
        prisma.auditLog.count({ where }),
        prisma.auditLog.findMany({
          where,
          skip: (q.page - 1) * q.limit,
          take: q.limit,
          orderBy: { createdAt: 'desc' },
          include: {
            actorUser: { select: { id: true, email: true } },
          },
        }),
      ]);

      return sendSuccess(
        res,
        items,
        'Audit logs retrieved',
        200,
        buildPaginationMeta(q.page, q.limit, total)
      );
    } catch (err) {
      next(err);
    }
  }
);

export default router;

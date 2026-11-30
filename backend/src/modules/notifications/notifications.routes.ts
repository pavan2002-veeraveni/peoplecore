import { NextFunction, Request, Response, Router } from 'express';
import { prisma } from '../../config/database.js';
import { authenticate } from '../../middleware/auth.js';
import { requirePermission } from '../../middleware/rbac.js';
import { sendSuccess } from '../../utils/apiResponse.js';
import { param } from '../../utils/request.js';

const router = Router();
router.use(authenticate);

router.get(
  '/',
  requirePermission('notification:read_self'),
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const items = await prisma.notification.findMany({
        where: { userId: req.auth!.userId },
        orderBy: { createdAt: 'desc' },
        take: 50,
      });
      return sendSuccess(res, items, 'Notifications retrieved');
    } catch (err) {
      next(err);
    }
  }
);

router.post(
  '/:id/read',
  requirePermission('notification:read_self'),
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const id = param(req, 'id');
      await prisma.notification.updateMany({
        where: { id, userId: req.auth!.userId },
        data: { isRead: true, readAt: new Date() },
      });
      return sendSuccess(res, { id, isRead: true }, 'Notification marked read');
    } catch (err) {
      next(err);
    }
  }
);

export default router;

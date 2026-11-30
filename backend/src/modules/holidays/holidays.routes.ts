import { NextFunction, Request, Response, Router } from 'express';
import { z } from 'zod';
import { prisma } from '../../config/database.js';
import { authenticate } from '../../middleware/auth.js';
import { requirePermission } from '../../middleware/rbac.js';
import { validateBody } from '../../middleware/validate.js';
import { sendSuccess } from '../../utils/apiResponse.js';

const holidaySchema = z.object({
  year: z.coerce.number().int().min(2020).max(2100).optional(),
  holidayDate: z.coerce.date(),
  name: z.string().min(2).max(120),
  isOptional: z.boolean().default(false),
});

const router = Router();
router.use(authenticate);

router.get(
  '/',
  requirePermission('organization:read', 'holiday:manage'),
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const year = req.query.year ? Number(req.query.year) : undefined;
      const calendars = await prisma.holidayCalendar.findMany({
        where: {
          organizationId: req.auth!.organizationId,
          ...(year ? { year } : {}),
        },
        include: {
          holidays: { orderBy: { holidayDate: 'asc' } },
        },
        orderBy: { year: 'desc' },
      });
      return sendSuccess(res, calendars, 'Holidays retrieved');
    } catch (err) {
      next(err);
    }
  }
);

router.post(
  '/',
  requirePermission('holiday:manage'),
  validateBody(holidaySchema),
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const { holidayDate, name, isOptional } = req.body as z.infer<typeof holidaySchema>;
      const year = req.body.year ?? holidayDate.getUTCFullYear();

      const calendar = await prisma.holidayCalendar.upsert({
        where: {
          organizationId_year_name: {
            organizationId: req.auth!.organizationId,
            year,
            name: `${year} Organization Calendar`,
          },
        },
        update: {},
        create: {
          organizationId: req.auth!.organizationId,
          year,
          name: `${year} Organization Calendar`,
          isDefault: true,
        },
      });

      const holiday = await prisma.holiday.create({
        data: {
          calendarId: calendar.id,
          holidayDate,
          name,
          isOptional,
        },
      });
      return sendSuccess(res, holiday, 'Holiday created', 201);
    } catch (err) {
      next(err);
    }
  }
);

export default router;

import { NextFunction, Request, Response, Router } from 'express';
import { z } from 'zod';
import { prisma } from '../config/database.js';
import { authenticate } from '../middleware/auth.js';
import { requirePermission } from '../middleware/rbac.js';
import { validateBody } from '../middleware/validate.js';
import { sendSuccess } from '../utils/apiResponse.js';
import { NotFoundError } from '../utils/appError.js';
import { param } from '../utils/request.js';
import { executeBackgroundJob } from './jobRunner.service.js';
import { enqueueJob } from '../queues/queueManager.js';

const triggerJobSchema = z.object({
  jobName: z.enum([
    'LEAVE_ACCRUAL_RUN',
    'DOCUMENT_EXPIRY_SCAN',
    'INTEGRATION_RETRY_SWEEP',
    'SIMULATE_FAILING_JOB',
  ]),
  payload: z.record(z.unknown()).optional(),
  idempotencyKey: z.string().min(4).max(128).optional(),
  runImmediately: z.boolean().default(true),
});

const router = Router();
router.use(authenticate);

router.get(
  '/',
  requirePermission('job:manage'),
  async (_req: Request, res: Response, next: NextFunction) => {
    try {
      const jobs = await prisma.backgroundJob.findMany({
        orderBy: { createdAt: 'desc' },
        take: 50,
      });
      return sendSuccess(res, jobs, 'Background jobs retrieved');
    } catch (err) {
      next(err);
    }
  }
);

router.post(
  '/trigger',
  requirePermission('job:manage'),
  validateBody(triggerJobSchema),
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const result = await enqueueJob(req.body);
      return sendSuccess(
        res,
        result.job,
        result.idempotentHit ? 'Existing idempotent job returned' : 'Background job triggered',
        result.idempotentHit ? 200 : 201
      );
    } catch (err) {
      next(err);
    }
  }
);

router.post(
  '/:id/recover',
  requirePermission('job:manage'),
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const job = await prisma.backgroundJob.findUnique({ where: { id: param(req, 'id') } });
      if (!job) throw new NotFoundError('Background job not found');

      // Allow operator to override transient failure flags on recovery
      const payload = { ...((job.payload as Record<string, unknown>) ?? {}), shouldFail: false };
      await prisma.backgroundJob.update({
        where: { id: job.id },
        data: {
          payload,
          status: 'QUEUED',
          attempts: 0,
          maxAttempts: Math.max(job.maxAttempts, 3),
        },
      });

      const executed = await executeBackgroundJob(job.id);
      return sendSuccess(res, executed, 'Failed/dead-letter job recovered and executed');
    } catch (err) {
      next(err);
    }
  }
);

export default router;

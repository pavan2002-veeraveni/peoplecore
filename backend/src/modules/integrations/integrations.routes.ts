import { NextFunction, Request, Response, Router } from 'express';
import { IntegrationProvider } from '@prisma/client';
import { z } from 'zod';
import { prisma } from '../../config/database.js';
import { authenticate } from '../../middleware/auth.js';
import { requirePermission } from '../../middleware/rbac.js';
import { validateBody } from '../../middleware/validate.js';
import { sendSuccess } from '../../utils/apiResponse.js';
import { param } from '../../utils/request.js';
import {
  dispatchSandboxIntegration,
  retryIntegrationEvent,
  verifyAndProcessWebhook,
} from './integrations.service.js';

const dispatchSchema = z.object({
  provider: z.nativeEnum(IntegrationProvider),
  eventType: z.string().min(2).max(80),
  idempotencyKey: z.string().min(4).max(128),
  payload: z.record(z.unknown()),
  simulateFailure: z.boolean().default(false),
});

const router = Router();

// Public signed webhook endpoint (verified via HMAC signature, not JWT)
router.post('/webhooks/:provider', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const signature = req.header('x-webhook-signature') ?? '';
    const externalId =
      req.header('x-webhook-id') ?? String(req.body?.externalId ?? req.body?.id ?? '');
    const rawBody = JSON.stringify(req.body ?? {});
    const result = await verifyAndProcessWebhook({
      provider: param(req, 'provider'),
      externalId: externalId || `evt-${Date.now()}`,
      signature,
      rawBody,
      payload: req.body ?? {},
    });
    return sendSuccess(res, result, 'Webhook processed', result.idempotentHit ? 200 : 201);
  } catch (err) {
    next(err);
  }
});

router.use(authenticate);

router.get(
  '/configs',
  requirePermission('integration:manage'),
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const configs = await prisma.integrationConfig.findMany({
        where: { organizationId: req.auth!.organizationId },
        include: {
          events: { orderBy: { createdAt: 'desc' }, take: 10 },
        },
        orderBy: { provider: 'asc' },
      });
      return sendSuccess(res, configs, 'Integration configurations retrieved');
    } catch (err) {
      next(err);
    }
  }
);

router.get(
  '/events',
  requirePermission('integration:manage'),
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const events = await prisma.integrationEvent.findMany({
        where: { integrationConfig: { organizationId: req.auth!.organizationId } },
        include: { integrationConfig: { select: { provider: true, mode: true } } },
        orderBy: { createdAt: 'desc' },
        take: 50,
      });
      return sendSuccess(res, events, 'Integration events retrieved');
    } catch (err) {
      next(err);
    }
  }
);

router.post(
  '/dispatch',
  requirePermission('integration:manage'),
  validateBody(dispatchSchema),
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const event = await dispatchSandboxIntegration({
        organizationId: req.auth!.organizationId,
        ...req.body,
      });
      return sendSuccess(res, event, 'Sandbox integration event processed', 201);
    } catch (err) {
      next(err);
    }
  }
);

router.post(
  '/events/:id/retry',
  requirePermission('integration:manage'),
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const event = await retryIntegrationEvent(req.auth!.organizationId, param(req, 'id'));
      return sendSuccess(res, event, 'Integration event retried');
    } catch (err) {
      next(err);
    }
  }
);

export default router;

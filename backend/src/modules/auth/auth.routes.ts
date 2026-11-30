import { Router } from 'express';
import { authenticate } from '../../middleware/auth.js';
import { requirePermission } from '../../middleware/rbac.js';
import { authRateLimiter } from '../../middleware/rateLimiter.js';
import { validateBody } from '../../middleware/validate.js';
import * as ctrl from './auth.controller.js';
import {
  forgotPasswordSchema,
  loginSchema,
  refreshSchema,
  resetPasswordSchema,
} from './auth.schemas.js';

const router = Router();

router.post('/login', authRateLimiter, validateBody(loginSchema), ctrl.login);
router.post('/refresh', authRateLimiter, validateBody(refreshSchema), ctrl.refresh);
router.post('/logout', ctrl.logout);
router.post('/forgot-password', authRateLimiter, validateBody(forgotPasswordSchema), ctrl.forgotPassword);
router.post('/reset-password', authRateLimiter, validateBody(resetPasswordSchema), ctrl.resetPassword);

router.get('/me', authenticate, ctrl.me);
router.post('/revoke-sessions', authenticate, ctrl.revokeSessions);
router.post(
  '/revoke-sessions/:userId',
  authenticate,
  requirePermission('user:manage'),
  ctrl.revokeSessions
);

export default router;

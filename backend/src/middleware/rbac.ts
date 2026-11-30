import { NextFunction, Request, Response } from 'express';
import { RoleName } from '@prisma/client';
import { ForbiddenError, UnauthorizedError } from '../utils/appError.js';
import { recordAuditLog } from '../modules/audit/audit.service.js';

export function requirePermission(...requiredPermissions: string[]) {
  return async (req: Request, _res: Response, next: NextFunction): Promise<void> => {
    const auth = req.auth;
    if (!auth) {
      next(new UnauthorizedError());
      return;
    }

    const hasAny = requiredPermissions.some((perm) => auth.permissions.includes(perm));
    if (!hasAny) {
      await recordAuditLog({
        organizationId: auth.organizationId,
        actorUserId: auth.userId,
        actorRole: auth.primaryRole,
        action: 'ACCESS_DENIED',
        resourceType: 'ENDPOINT',
        resourceId: `${req.method} ${req.originalUrl}`,
        requestId: req.requestId ?? 'unknown',
        ipAddress: req.ip,
        afterState: { requiredPermissions },
        outcome: 'DENIED',
      }).catch(() => undefined);

      next(
        new ForbiddenError(
          `Missing required permission (${requiredPermissions.join(' or ')})`,
          'INSUFFICIENT_PERMISSIONS'
        )
      );
      return;
    }

    next();
  };
}

export function requireRole(...allowedRoles: RoleName[]) {
  return (req: Request, _res: Response, next: NextFunction): void => {
    const auth = req.auth;
    if (!auth) {
      next(new UnauthorizedError());
      return;
    }
    const ok = auth.roles.some((r) => allowedRoles.includes(r));
    if (!ok) {
      next(new ForbiddenError('Role not permitted for this action', 'ROLE_FORBIDDEN'));
      return;
    }
    next();
  };
}

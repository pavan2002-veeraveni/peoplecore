import { NextFunction, Request, Response, Router } from 'express';
import { RoleName } from '@prisma/client';
import { prisma } from '../../config/database.js';
import { authenticate } from '../../middleware/auth.js';
import { requirePermission } from '../../middleware/rbac.js';
import { validateBody, validateQuery } from '../../middleware/validate.js';
import { sendSuccess } from '../../utils/apiResponse.js';
import { NotFoundError } from '../../utils/appError.js';
import { hashPassword } from '../../utils/crypto.js';
import { buildPaginationMeta, paginationQuerySchema } from '../../utils/pagination.js';
import { param } from '../../utils/request.js';
import { recordAuditLog } from '../audit/audit.service.js';
import {
  createUserSchema,
  updateRolePermissionsSchema,
  updateUserRolesSchema,
  updateUserStatusSchema,
} from './users.schemas.js';

const router = Router();
router.use(authenticate);

router.get(
  '/',
  requirePermission('user:manage'),
  validateQuery(paginationQuerySchema),
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const q = req.validatedQuery as { page: number; limit: number; search?: string };
      const where = {
        organizationId: req.auth!.organizationId,
        ...(q.search
          ? { email: { contains: q.search, mode: 'insensitive' as const } }
          : {}),
      };
      const [total, users] = await Promise.all([
        prisma.user.count({ where }),
        prisma.user.findMany({
          where,
          skip: (q.page - 1) * q.limit,
          take: q.limit,
          orderBy: { createdAt: 'desc' },
          select: {
            id: true,
            email: true,
            isActive: true,
            lastLoginAt: true,
            createdAt: true,
            employee: {
              select: { id: true, employeeCode: true, firstName: true, lastName: true },
            },
            userRoles: { include: { role: true } },
          },
        }),
      ]);
      const data = users.map((u) => ({
        ...u,
        roles: u.userRoles.map((ur) => ur.role.name),
        userRoles: undefined,
      }));
      return sendSuccess(res, data, 'Users retrieved', 200, buildPaginationMeta(q.page, q.limit, total));
    } catch (err) {
      next(err);
    }
  }
);

router.post(
  '/',
  requirePermission('user:manage'),
  validateBody(createUserSchema),
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const { email, password, roles, isActive } = req.body as {
        email: string;
        password: string;
        roles: RoleName[];
        isActive: boolean;
      };
      const passwordHash = await hashPassword(password);
      const roleRecords = await prisma.role.findMany({ where: { name: { in: roles } } });

      const user = await prisma.$transaction(async (tx) => {
        const created = await tx.user.create({
          data: {
            organizationId: req.auth!.organizationId,
            email,
            passwordHash,
            isActive,
          },
        });
        for (const r of roleRecords) {
          await tx.userRole.create({
            data: { userId: created.id, roleId: r.id },
          });
        }
        await recordAuditLog(
          {
            organizationId: req.auth!.organizationId,
            actorUserId: req.auth!.userId,
            actorRole: req.auth!.primaryRole,
            action: 'USER_CREATED',
            resourceType: 'USER',
            resourceId: created.id,
            requestId: req.requestId ?? 'unknown',
            ipAddress: req.ip,
            afterState: { email, roles, isActive },
          },
          tx
        );
        return created;
      });

      return sendSuccess(
        res,
        { id: user.id, email: user.email, isActive: user.isActive, roles },
        'User created',
        201
      );
    } catch (err) {
      next(err);
    }
  }
);

router.patch(
  '/:id/roles',
  requirePermission('role:manage'),
  validateBody(updateUserRolesSchema),
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const target = await prisma.user.findFirst({
        where: { id: param(req, 'id'), organizationId: req.auth!.organizationId },
        include: { userRoles: { include: { role: true } } },
      });
      if (!target) throw new NotFoundError('User not found');

      const roles = req.body.roles as RoleName[];
      const roleRecords = await prisma.role.findMany({ where: { name: { in: roles } } });
      const prevRoles = target.userRoles.map((ur) => ur.role.name);

      await prisma.$transaction(async (tx) => {
        await tx.userRole.deleteMany({ where: { userId: target.id } });
        for (const r of roleRecords) {
          await tx.userRole.create({ data: { userId: target.id, roleId: r.id } });
        }
        await recordAuditLog(
          {
            organizationId: req.auth!.organizationId,
            actorUserId: req.auth!.userId,
            actorRole: req.auth!.primaryRole,
            action: 'USER_ROLES_UPDATED',
            resourceType: 'USER',
            resourceId: target.id,
            requestId: req.requestId ?? 'unknown',
            ipAddress: req.ip,
            beforeState: { roles: prevRoles },
            afterState: { roles },
          },
          tx
        );
      });

      return sendSuccess(res, { id: target.id, roles }, 'User roles updated');
    } catch (err) {
      next(err);
    }
  }
);

router.patch(
  '/:id/status',
  requirePermission('user:manage'),
  validateBody(updateUserStatusSchema),
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const target = await prisma.user.findFirst({
        where: { id: param(req, 'id'), organizationId: req.auth!.organizationId },
      });
      if (!target) throw new NotFoundError('User not found');

      const isActive = Boolean(req.body.isActive);
      await prisma.$transaction(async (tx) => {
        await tx.user.update({ where: { id: target.id }, data: { isActive } });
        if (!isActive) {
          await tx.refreshToken.updateMany({
            where: { userId: target.id, revokedAt: null },
            data: { revokedAt: new Date() },
          });
        }
        await recordAuditLog(
          {
            organizationId: req.auth!.organizationId,
            actorUserId: req.auth!.userId,
            actorRole: req.auth!.primaryRole,
            action: 'USER_STATUS_UPDATED',
            resourceType: 'USER',
            resourceId: target.id,
            requestId: req.requestId ?? 'unknown',
            ipAddress: req.ip,
            beforeState: { isActive: target.isActive },
            afterState: { isActive },
          },
          tx
        );
      });

      return sendSuccess(res, { id: target.id, isActive }, 'User status updated');
    } catch (err) {
      next(err);
    }
  }
);

router.get(
  '/roles',
  requirePermission('role:manage'),
  async (_req: Request, res: Response, next: NextFunction) => {
    try {
      const roles = await prisma.role.findMany({
        include: { rolePermissions: { include: { permission: true } } },
        orderBy: { name: 'asc' },
      });
      const data = roles.map((r) => ({
        id: r.id,
        name: r.name,
        description: r.description,
        permissions: r.rolePermissions.map((rp) => rp.permission.code),
      }));
      return sendSuccess(res, data, 'Roles retrieved');
    } catch (err) {
      next(err);
    }
  }
);

router.get(
  '/permissions',
  requirePermission('permission:manage'),
  async (_req: Request, res: Response, next: NextFunction) => {
    try {
      const perms = await prisma.permission.findMany({
        orderBy: [{ module: 'asc' }, { code: 'asc' }],
      });
      return sendSuccess(res, perms, 'Permissions retrieved');
    } catch (err) {
      next(err);
    }
  }
);

router.put(
  '/roles/:roleId/permissions',
  requirePermission('permission:manage'),
  validateBody(updateRolePermissionsSchema),
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const role = await prisma.role.findUnique({
        where: { id: param(req, 'roleId') },
        include: { rolePermissions: { include: { permission: true } } },
      });
      if (!role) throw new NotFoundError('Role not found');

      const codes = req.body.permissionCodes as string[];
      const perms = await prisma.permission.findMany({ where: { code: { in: codes } } });

      await prisma.$transaction(async (tx) => {
        await tx.rolePermission.deleteMany({ where: { roleId: role.id } });
        for (const p of perms) {
          await tx.rolePermission.create({
            data: { roleId: role.id, permissionId: p.id },
          });
        }
        await recordAuditLog(
          {
            organizationId: req.auth!.organizationId,
            actorUserId: req.auth!.userId,
            actorRole: req.auth!.primaryRole,
            action: 'ROLE_PERMISSIONS_UPDATED',
            resourceType: 'ROLE',
            resourceId: role.id,
            requestId: req.requestId ?? 'unknown',
            ipAddress: req.ip,
            beforeState: { permissions: role.rolePermissions.map((rp) => rp.permission.code) },
            afterState: { permissions: perms.map((p) => p.code) },
          },
          tx
        );
      });

      return sendSuccess(res, { id: role.id, permissions: perms.map((p) => p.code) }, 'Role permissions updated');
    } catch (err) {
      next(err);
    }
  }
);

export default router;

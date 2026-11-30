import { NextFunction, Request, Response, Router } from 'express';
import { z } from 'zod';
import { prisma } from '../../config/database.js';
import { authenticate } from '../../middleware/auth.js';
import { requirePermission } from '../../middleware/rbac.js';
import { validateBody } from '../../middleware/validate.js';
import { sendSuccess } from '../../utils/apiResponse.js';
import { ConflictError, ValidationError } from '../../utils/appError.js';
import { recordAuditLog } from '../audit/audit.service.js';

const teamSchema = z.object({
  departmentId: z.string().uuid(),
  code: z.string().min(2).max(40).toUpperCase().trim(),
  name: z.string().min(2).max(120).trim(),
  leadEmployeeId: z.string().uuid().nullable().optional(),
});

const reportingSchema = z.object({
  employeeId: z.string().uuid(),
  managerId: z.string().uuid(),
  isPrimary: z.boolean().default(true),
  effectiveFrom: z.coerce.date(),
});

const orgSettingsSchema = z.object({
  name: z.string().min(2).max(160).optional(),
  timezone: z.string().min(2).max(64).optional(),
  currency: z.string().min(3).max(8).optional(),
  workWeekDays: z.array(z.number().int().min(1).max(7)).min(1).max(7).optional(),
  settings: z.record(z.unknown()).optional(),
});

const router = Router();
router.use(authenticate);

router.get(
  '/teams',
  requirePermission('organization:read', 'organization:manage'),
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const teams = await prisma.team.findMany({
        where: { organizationId: req.auth!.organizationId },
        include: {
          department: { select: { id: true, name: true, code: true } },
          _count: { select: { employees: true } },
        },
        orderBy: { name: 'asc' },
      });
      return sendSuccess(res, teams, 'Teams retrieved');
    } catch (err) {
      next(err);
    }
  }
);

router.post(
  '/teams',
  requirePermission('organization:manage'),
  validateBody(teamSchema),
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const created = await prisma.team.create({
        data: {
          organizationId: req.auth!.organizationId,
          ...req.body,
        },
      });
      return sendSuccess(res, created, 'Team created', 201);
    } catch (err) {
      next(err);
    }
  }
);

router.post(
  '/reporting',
  requirePermission('organization:manage'),
  validateBody(reportingSchema),
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const { employeeId, managerId, isPrimary, effectiveFrom } = req.body as {
        employeeId: string;
        managerId: string;
        isPrimary: boolean;
        effectiveFrom: Date;
      };
      if (employeeId === managerId) {
        throw new ValidationError('An employee cannot report to themselves');
      }

      // Check direct cycle: managerId reporting to employeeId
      const reverse = await prisma.reportingRelationship.findFirst({
        where: {
          employeeId: managerId,
          managerId: employeeId,
          effectiveTo: null,
        },
      });
      if (reverse) {
        throw new ConflictError('Reporting cycle detected between employee and manager');
      }

      const rel = await prisma.$transaction(async (tx) => {
        if (isPrimary) {
          await tx.reportingRelationship.updateMany({
            where: { employeeId, isPrimary: true, effectiveTo: null },
            data: { effectiveTo: effectiveFrom },
          });
        }
        return tx.reportingRelationship.create({
          data: { employeeId, managerId, isPrimary, effectiveFrom },
        });
      });

      return sendSuccess(res, rel, 'Reporting relationship assigned', 201);
    } catch (err) {
      next(err);
    }
  }
);

router.get(
  '/chart',
  requirePermission('organization:read', 'organization:manage'),
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const employees = await prisma.employee.findMany({
        where: {
          organizationId: req.auth!.organizationId,
          deletedAt: null,
          employmentStatus: { not: 'TERMINATED' },
        },
        select: {
          id: true,
          employeeCode: true,
          firstName: true,
          lastName: true,
          employmentStatus: true,
          department: { select: { id: true, name: true } },
          designation: { select: { id: true, title: true } },
          managerLinks: {
            where: { effectiveTo: null, isPrimary: true },
            select: { managerId: true },
          },
        },
        orderBy: { firstName: 'asc' },
      });

      const nodes = employees.map((e) => ({
        id: e.id,
        employeeCode: e.employeeCode,
        name: `${e.firstName} ${e.lastName}`,
        department: e.department?.name ?? 'Unassigned',
        designation: e.designation?.title ?? 'Staff',
        status: e.employmentStatus,
        managerId: e.managerLinks[0]?.managerId ?? null,
      }));

      return sendSuccess(res, nodes, 'Organization chart retrieved');
    } catch (err) {
      next(err);
    }
  }
);

router.get(
  '/settings',
  requirePermission('organization:read', 'organization:settings'),
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const org = await prisma.organization.findUnique({
        where: { id: req.auth!.organizationId },
      });
      return sendSuccess(res, org, 'Organization settings retrieved');
    } catch (err) {
      next(err);
    }
  }
);

router.patch(
  '/settings',
  requirePermission('organization:settings'),
  validateBody(orgSettingsSchema),
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const existing = await prisma.organization.findUnique({
        where: { id: req.auth!.organizationId },
      });
      const updated = await prisma.$transaction(async (tx) => {
        const org = await tx.organization.update({
          where: { id: req.auth!.organizationId },
          data: req.body,
        });
        await recordAuditLog(
          {
            organizationId: req.auth!.organizationId,
            actorUserId: req.auth!.userId,
            actorRole: req.auth!.primaryRole,
            action: 'ORGANIZATION_SETTINGS_UPDATED',
            resourceType: 'ORGANIZATION',
            resourceId: org.id,
            requestId: req.requestId ?? 'unknown',
            beforeState: existing,
            afterState: org,
          },
          tx
        );
        return org;
      });
      return sendSuccess(res, updated, 'Organization settings updated');
    } catch (err) {
      next(err);
    }
  }
);

export default router;

import { NextFunction, Request, Response, Router } from 'express';
import { z } from 'zod';
import { CalculationType, ComponentType, Prisma } from '@prisma/client';
import { prisma } from '../../config/database.js';
import { authenticate } from '../../middleware/auth.js';
import { requirePermission } from '../../middleware/rbac.js';
import { validateBody } from '../../middleware/validate.js';
import { sendSuccess } from '../../utils/apiResponse.js';
import { NotFoundError } from '../../utils/appError.js';
import { recordAuditLog } from '../audit/audit.service.js';

const createStructureSchema = z.object({
  code: z.string().min(2).max(40).toUpperCase().trim(),
  name: z.string().min(2).max(120).trim(),
  description: z.string().max(500).optional(),
  components: z
    .array(
      z.object({
        code: z.string().min(1).max(40).toUpperCase().trim(),
        name: z.string().min(1).max(120).trim(),
        componentType: z.nativeEnum(ComponentType),
        calculationType: z.nativeEnum(CalculationType),
        defaultAmount: z.coerce.number().min(0).default(0),
        percentage: z.coerce.number().min(0).max(100).default(0),
        isTaxable: z.boolean().default(true),
        isStatutory: z.boolean().default(false),
      })
    )
    .default([]),
});

const assignSalarySchema = z.object({
  employeeId: z.string().uuid(),
  salaryStructureId: z.string().uuid(),
  baseSalary: z.coerce.number().positive(),
  currency: z.string().min(3).max(8).default('USD'),
  effectiveFrom: z.coerce.date(),
  customOverrides: z.record(z.unknown()).optional(),
});

const router = Router();
router.use(authenticate);

router.get(
  '/structures',
  requirePermission('salary:read_all', 'salary:manage'),
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const structures = await prisma.salaryStructure.findMany({
        where: { organizationId: req.auth!.organizationId },
        include: {
          components: { orderBy: { sortOrder: 'asc' } },
          _count: { select: { employeeAssignments: true } },
        },
        orderBy: { name: 'asc' },
      });
      return sendSuccess(res, structures, 'Salary structures retrieved');
    } catch (err) {
      next(err);
    }
  }
);

router.post(
  '/structures',
  requirePermission('salary:manage'),
  validateBody(createStructureSchema),
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const { code, name, description, components } = req.body as z.infer<
        typeof createStructureSchema
      >;
      const created = await prisma.$transaction(async (tx) => {
        const structure = await tx.salaryStructure.create({
          data: {
            organizationId: req.auth!.organizationId,
            code,
            name,
            description,
            components: {
              create: components.map((c, idx) => ({
                ...c,
                defaultAmount: new Prisma.Decimal(c.defaultAmount.toFixed(2)),
                percentage: new Prisma.Decimal(c.percentage.toFixed(4)),
                sortOrder: idx + 1,
              })),
            },
          },
          include: { components: true },
        });
        await recordAuditLog(
          {
            organizationId: req.auth!.organizationId,
            actorUserId: req.auth!.userId,
            actorRole: req.auth!.primaryRole,
            action: 'SALARY_STRUCTURE_CREATED',
            resourceType: 'SALARY_STRUCTURE',
            resourceId: structure.id,
            requestId: req.requestId ?? 'unknown',
            afterState: { code, name, componentCount: components.length },
          },
          tx
        );
        return structure;
      });
      return sendSuccess(res, created, 'Salary structure created', 201);
    } catch (err) {
      next(err);
    }
  }
);

router.get(
  '/assignments',
  requirePermission('salary:read_all', 'salary:manage'),
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const assignments = await prisma.employeeSalaryAssignment.findMany({
        where: {
          employee: { organizationId: req.auth!.organizationId },
          isActive: true,
        },
        include: {
          employee: {
            select: {
              id: true,
              employeeCode: true,
              firstName: true,
              lastName: true,
              department: { select: { name: true } },
            },
          },
          salaryStructure: {
            include: { components: { orderBy: { sortOrder: 'asc' } } },
          },
        },
        orderBy: { createdAt: 'desc' },
      });
      return sendSuccess(res, assignments, 'Salary assignments retrieved');
    } catch (err) {
      next(err);
    }
  }
);

router.post(
  '/assignments',
  requirePermission('salary:manage'),
  validateBody(assignSalarySchema),
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const { employeeId, salaryStructureId, baseSalary, currency, effectiveFrom, customOverrides } =
        req.body as z.infer<typeof assignSalarySchema>;

      const employee = await prisma.employee.findFirst({
        where: { id: employeeId, organizationId: req.auth!.organizationId },
      });
      if (!employee) throw new NotFoundError('Employee not found');

      const assignment = await prisma.$transaction(async (tx) => {
        const previous = await tx.employeeSalaryAssignment.findFirst({
          where: { employeeId, isActive: true },
        });
        await tx.employeeSalaryAssignment.updateMany({
          where: { employeeId, isActive: true },
          data: { isActive: false, effectiveTo: effectiveFrom },
        });

        const created = await tx.employeeSalaryAssignment.create({
          data: {
            employeeId,
            salaryStructureId,
            baseSalary: new Prisma.Decimal(baseSalary.toFixed(2)),
            currency,
            effectiveFrom,
            customOverrides: (customOverrides ?? {}) as Prisma.InputJsonValue,
            isActive: true,
          },
          include: { salaryStructure: true },
        });

        await recordAuditLog(
          {
            organizationId: authOrg(req),
            actorUserId: req.auth!.userId,
            actorRole: req.auth!.primaryRole,
            action: 'SALARY_ASSIGNMENT_UPDATED',
            resourceType: 'EMPLOYEE',
            resourceId: employeeId,
            requestId: req.requestId ?? 'unknown',
            beforeState: previous ? { baseSalary: previous.baseSalary.toString() } : null,
            afterState: { baseSalary: created.baseSalary.toString(), salaryStructureId },
          },
          tx
        );

        return created;
      });

      return sendSuccess(res, assignment, 'Salary assignment saved', 201);
    } catch (err) {
      next(err);
    }
  }
);

function authOrg(req: Request): string {
  return req.auth!.organizationId;
}

export default router;

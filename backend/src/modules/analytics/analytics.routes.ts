import { NextFunction, Request, Response, Router } from 'express';
import { DateTime } from 'luxon';
import { z } from 'zod';
import { env } from '../../config/env.js';
import { prisma } from '../../config/database.js';
import { authenticate } from '../../middleware/auth.js';
import { requirePermission } from '../../middleware/rbac.js';
import { validateQuery } from '../../middleware/validate.js';
import { sendSuccess } from '../../utils/apiResponse.js';
import { AppError } from '../../utils/appError.js';
import { createInternalServiceHeaders } from '../../utils/crypto.js';

const workforceQuerySchema = z.object({
  startDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
  endDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
  departmentId: z.string().uuid().optional(),
});

const router = Router();
router.use(authenticate);

// Live database-backed dashboard summary (role-aware; payroll summary masked unless payroll permission)
router.get('/dashboard', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const orgId = req.auth!.organizationId;
    const org = await prisma.organization.findUnique({ where: { id: orgId } });
    const tz = org?.timezone ?? 'UTC';
    const todayIso = DateTime.now().setZone(tz).toISODate()!;
    const todayDate = new Date(`${todayIso}T00:00:00.000Z`);
    const thirtyDaysAgo = new Date(todayDate.getTime() - 30 * 86400000);

    const [
      totalEmployees,
      activeEmployees,
      newHires,
      onLeaveToday,
      pendingLeaveApprovals,
      todayAttendance,
      upcomingHolidays,
      latestPayrollRun,
    ] = await Promise.all([
      prisma.employee.count({ where: { organizationId: orgId, deletedAt: null } }),
      prisma.employee.count({
        where: {
          organizationId: orgId,
          deletedAt: null,
          employmentStatus: { in: ['ACTIVE', 'ON_LEAVE', 'ONBOARDING', 'NOTICE_PERIOD'] },
        },
      }),
      prisma.employee.count({
        where: { organizationId: orgId, deletedAt: null, hireDate: { gte: thirtyDaysAgo } },
      }),
      prisma.leaveRequest.count({
        where: {
          employee: { organizationId: orgId },
          status: 'APPROVED',
          startDate: { lte: todayDate },
          endDate: { gte: todayDate },
        },
      }),
      prisma.leaveRequest.count({
        where: {
          employee: { organizationId: orgId },
          status: 'PENDING',
        },
      }),
      prisma.attendanceRecord.groupBy({
        by: ['status'],
        where: {
          employee: { organizationId: orgId },
          attendanceDate: todayDate,
        },
        _count: { _all: true },
      }),
      prisma.holiday.findMany({
        where: {
          calendar: { organizationId: orgId },
          holidayDate: { gte: todayDate },
        },
        orderBy: { holidayDate: 'asc' },
        take: 5,
      }),
      req.auth!.permissions.includes('payroll:read')
        ? prisma.payrollRun.findFirst({
            where: {
              payrollPeriod: { organizationId: orgId },
              status: { not: 'CANCELLED' },
            },
            include: { payrollPeriod: { select: { code: true, name: true, payDate: true } } },
            orderBy: { createdAt: 'desc' },
          })
        : Promise.resolve(null),
    ]);

    const presentCount = todayAttendance
      .filter((a) => ['PRESENT', 'LATE', 'REGULARIZED'].includes(a.status))
      .reduce((s, a) => s + a._count._all, 0);
    const absentCount = todayAttendance
      .filter((a) => a.status === 'ABSENT')
      .reduce((s, a) => s + a._count._all, 0);
    const totalAttToday = todayAttendance.reduce((s, a) => s + a._count._all, 0);
    const attendancePercentage =
      totalAttToday > 0
        ? Number(((presentCount / totalAttToday) * 100).toFixed(1))
        : activeEmployees > 0
          ? Number(((presentCount / activeEmployees) * 100).toFixed(1))
          : 0;
    const absenteeismPercentage =
      totalAttToday > 0 ? Number(((absentCount / totalAttToday) * 100).toFixed(1)) : 0;

    return sendSuccess(
      res,
      {
        totalEmployees,
        activeEmployees,
        newHires,
        employeesOnLeave: onLeaveToday,
        attendancePercentage,
        absenteeismPercentage,
        pendingLeaveApprovals,
        upcomingHolidays,
        payrollSummary: latestPayrollRun
          ? {
              periodCode: latestPayrollRun.payrollPeriod.code,
              periodName: latestPayrollRun.payrollPeriod.name,
              status: latestPayrollRun.status,
              totalGross: latestPayrollRun.totalGross.toString(),
              totalDeductions: latestPayrollRun.totalDeductions.toString(),
              totalNet: latestPayrollRun.totalNet.toString(),
              employeeCount: latestPayrollRun.employeeCount,
            }
          : null,
      },
      'Dashboard metrics retrieved'
    );
  } catch (err) {
    next(err);
  }
});

// Proxies to Python Workforce Analytics FastAPI service
router.get(
  '/workforce',
  requirePermission('analytics:read_all', 'analytics:read_team', 'analytics:read_payroll'),
  validateQuery(workforceQuerySchema),
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const q = req.validatedQuery as z.infer<typeof workforceQuerySchema>;
      const now = DateTime.utc();
      const startDate = q.startDate ?? now.minus({ months: 6 }).toISODate()!;
      const endDate = q.endDate ?? now.toISODate()!;

      const params = new URLSearchParams({
        start_date: startDate,
        end_date: endDate,
        ...(q.departmentId ? { department_id: q.departmentId } : {}),
      });
      const path = `/api/v1/analytics/workforce?${params.toString()}`;
      const url = `${env.ANALYTICS_SERVICE_URL}${path}`;
      const headers = createInternalServiceHeaders('GET', path);

      const response = await fetch(url, {
        method: 'GET',
        headers,
        signal: AbortSignal.timeout(10000),
      });

      if (!response.ok) {
        const text = await response.text().catch(() => '');
        throw new AppError(
          `Workforce analytics service returned ${response.status}: ${text}`,
          502,
          'ANALYTICS_SERVICE_ERROR'
        );
      }

      const data = await response.json();
      return sendSuccess(res, data, 'Workforce analytics retrieved');
    } catch (err) {
      next(err);
    }
  }
);

export default router;

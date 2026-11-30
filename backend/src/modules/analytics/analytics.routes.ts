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

// Live database-backed dashboard summary (role-aware; provides enriched role-specific payloads)
router.get('/dashboard', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const orgId = req.auth!.organizationId;
    const employeeId = req.auth!.employeeId;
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

    // Role-specific extensions
    // 1. Employee Self metrics (for all authenticated employees)
    let employeeData = null;
    if (employeeId) {
      const [todayAtt, leaveBalances, recentLeaves, latestPayslip, shiftAssignment] = await Promise.all([
        prisma.attendanceRecord.findFirst({
          where: { employeeId, attendanceDate: todayDate },
          select: { id: true, status: true, clockInAt: true, clockOutAt: true, workedMinutes: true },
        }),
        prisma.leaveBalance.findMany({
          where: { employeeId, year: todayDate.getUTCFullYear() },
          include: { leaveType: { select: { code: true, name: true, isPaid: true } } },
          orderBy: { leaveType: { code: 'asc' } },
        }),
        prisma.leaveRequest.findMany({
          where: { employeeId },
          include: { leaveType: { select: { code: true, name: true } } },
          orderBy: { createdAt: 'desc' },
          take: 5,
        }),
        prisma.payslip.findFirst({
          where: { employeeId },
          orderBy: { issuedAt: 'desc' },
        }),
        prisma.shiftAssignment.findFirst({
          where: {
            employeeId,
            effectiveFrom: { lte: todayDate },
            OR: [{ effectiveTo: null }, { effectiveTo: { gte: todayDate } }],
          },
          include: { shift: true },
        }),
      ]);

      const formattedBalances = leaveBalances.map((b) => {
        const total = Number(b.allocatedDays) + Number(b.carriedOverDays);
        const available = total - Number(b.usedDays) - Number(b.pendingDays);
        return {
          code: b.leaveType.code,
          name: b.leaveType.name,
          allocated: Number(b.allocatedDays),
          used: Number(b.usedDays),
          available: Number(Math.max(0, available).toFixed(1)),
        };
      });

      const totalAvailableDays = formattedBalances.reduce((acc, b) => acc + b.available, 0);

      employeeData = {
        todayAttendance: todayAtt,
        leaveBalances: formattedBalances,
        totalAvailableLeaveDays: totalAvailableDays,
        recentLeaves: recentLeaves.map((l) => ({
          id: l.id,
          type: l.leaveType.name,
          code: l.leaveType.code,
          startDate: l.startDate,
          endDate: l.endDate,
          daysCount: l.totalDays.toString(),
          status: l.status,
          reason: l.reason,
        })),
        pendingLeavesCount: recentLeaves.filter((l) => l.status === 'PENDING').length,
        latestPayslip: latestPayslip
          ? {
              id: latestPayslip.id,
              payslipNumber: latestPayslip.payslipNumber,
              periodName: latestPayslip.periodCode,
              grossPay: latestPayslip.grossPay.toString(),
              totalDeductions: latestPayslip.totalDeductions.toString(),
              netPay: latestPayslip.netPay.toString(),
              payDate: latestPayslip.payDate,
            }
          : null,
        assignedShift: shiftAssignment?.shift
          ? {
              name: shiftAssignment.shift.name,
              startTime: shiftAssignment.shift.startTime,
              endTime: shiftAssignment.shift.endTime,
            }
          : { name: 'Standard Day Shift', startTime: '09:00', endTime: '17:00' },
      };
    }

    // 2. Manager Team metrics
    let managerData = null;
    const canManageTeam =
      req.auth!.permissions.includes('leave:approve_team') ||
      req.auth!.permissions.includes('employee:read_team');
    if (canManageTeam && employeeId) {
      const links = await prisma.reportingRelationship.findMany({
        where: { managerId: employeeId, effectiveTo: null },
        select: { employeeId: true },
      });
      const subIds = links.map((l) => l.employeeId);

      if (subIds.length > 0) {
        const [teamMembers, teamAttendanceRecords, teamPendingLeaves] = await Promise.all([
          prisma.employee.findMany({
            where: { id: { in: subIds }, deletedAt: null },
            select: {
              id: true,
              employeeCode: true,
              firstName: true,
              lastName: true,
              employmentStatus: true,
              department: { select: { name: true } },
              designation: { select: { title: true } },
            },
          }),
          prisma.attendanceRecord.findMany({
            where: { employeeId: { in: subIds }, attendanceDate: todayDate },
            select: { employeeId: true, status: true, clockInAt: true },
          }),
          prisma.leaveRequest.findMany({
            where: { employeeId: { in: subIds }, status: 'PENDING' },
            include: {
              employee: { select: { id: true, firstName: true, lastName: true, employeeCode: true } },
              leaveType: { select: { name: true, code: true } },
            },
            orderBy: { createdAt: 'desc' },
            take: 10,
          }),
        ]);

        const presentSubIds = new Set(
          teamAttendanceRecords
            .filter((r) => ['PRESENT', 'LATE', 'REGULARIZED'].includes(r.status))
            .map((r) => r.employeeId)
        );

        managerData = {
          teamSize: subIds.length,
          teamPresentToday: presentSubIds.size,
          teamPendingApprovalsCount: teamPendingLeaves.length,
          pendingLeaves: teamPendingLeaves.map((l) => ({
            id: l.id,
            employeeName: `${l.employee.firstName} ${l.employee.lastName}`,
            employeeCode: l.employee.employeeCode,
            leaveType: l.leaveType.name,
            startDate: l.startDate,
            endDate: l.endDate,
            daysCount: l.totalDays.toString(),
            reason: l.reason,
          })),
          teamMembers: teamMembers.map((m) => ({
            id: m.id,
            name: `${m.firstName} ${m.lastName}`,
            code: m.employeeCode,
            department: m.department?.name ?? '—',
            designation: m.designation?.title ?? '—',
            status: m.employmentStatus,
            presentToday: presentSubIds.has(m.id),
          })),
        };
      }
    }

    // 3. HR Operations metrics
    let hrData = null;
    const canHr =
      req.auth!.permissions.includes('onboarding:manage') ||
      req.auth!.permissions.includes('employee:read_all');
    if (canHr) {
      const [onboardingEmployees, recentHires] = await Promise.all([
        prisma.employee.findMany({
          where: { organizationId: orgId, deletedAt: null, employmentStatus: 'ONBOARDING' },
          select: {
            id: true,
            employeeCode: true,
            firstName: true,
            lastName: true,
            hireDate: true,
            department: { select: { name: true } },
            designation: { select: { title: true } },
          },
          take: 5,
        }),
        prisma.employee.findMany({
          where: { organizationId: orgId, deletedAt: null, hireDate: { gte: thirtyDaysAgo } },
          select: {
            id: true,
            employeeCode: true,
            firstName: true,
            lastName: true,
            hireDate: true,
            department: { select: { name: true } },
          },
          orderBy: { hireDate: 'desc' },
          take: 5,
        }),
      ]);

      hrData = {
        onboardingCount: onboardingEmployees.length,
        onboardingEmployees: onboardingEmployees.map((e) => ({
          id: e.id,
          name: `${e.firstName} ${e.lastName}`,
          code: e.employeeCode,
          hireDate: e.hireDate,
          department: e.department?.name ?? '—',
          designation: e.designation?.title ?? '—',
        })),
        recentNewHires: recentHires.map((e) => ({
          id: e.id,
          name: `${e.firstName} ${e.lastName}`,
          code: e.employeeCode,
          hireDate: e.hireDate,
          department: e.department?.name ?? '—',
        })),
      };
    }

    // 4. Administration & Governance metrics
    let adminData = null;
    const canAdmin =
      req.auth!.permissions.includes('user:manage') || req.auth!.permissions.includes('audit:read');
    if (canAdmin) {
      const [totalUsers, totalRoles, totalAudits, recentAudits] = await Promise.all([
        prisma.user.count({ where: { organizationId: orgId } }),
        prisma.role.count(),
        prisma.auditLog.count({ where: { organizationId: orgId } }),
        prisma.auditLog.findMany({
          where: { organizationId: orgId },
          orderBy: { createdAt: 'desc' },
          take: 5,
        }),
      ]);

      adminData = {
        totalUsers,
        totalRoles,
        totalAuditLogs: totalAudits,
        recentAudits: recentAudits.map((a) => ({
          id: a.id,
          action: a.action,
          resourceType: a.resourceType,
          actorRole: a.actorRole,
          ipAddress: a.ipAddress,
          createdAt: a.createdAt,
        })),
        systemHealth: {
          database: 'ok',
          redis: 'disabled',
          payrollEngine: 'ok',
          analyticsEngine: 'ok',
        },
      };
    }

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
              id: latestPayrollRun.id,
              periodCode: latestPayrollRun.payrollPeriod.code,
              periodName: latestPayrollRun.payrollPeriod.name,
              status: latestPayrollRun.status,
              totalGross: latestPayrollRun.totalGross.toString(),
              totalDeductions: latestPayrollRun.totalDeductions.toString(),
              totalNet: latestPayrollRun.totalNet.toString(),
              employeeCount: latestPayrollRun.employeeCount,
            }
          : null,
        employeeData,
        managerData,
        hrData,
        adminData,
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

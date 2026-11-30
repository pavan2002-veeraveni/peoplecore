import { Prisma } from '@prisma/client';
import { DateTime } from 'luxon';
import { prisma } from '../../config/database.js';
import { AuthContext } from '../../types/express.js';
import {
  ConflictError,
  ForbiddenError,
  NotFoundError,
  ValidationError,
} from '../../utils/appError.js';
import { buildPaginationMeta } from '../../utils/pagination.js';
import { recordAuditLog } from '../audit/audit.service.js';
import { getSubordinateEmployeeIds } from '../employees/employees.service.js';
import {
  computeShiftAttendanceMetrics,
  parseUtcDateOnly,
  resolveLocalDateString,
} from './attendance.utils.js';

const DEFAULT_SHIFT = {
  id: null as string | null,
  startTime: '09:00',
  endTime: '17:30',
  isOvernight: false,
  graceMinutes: 15,
  standardWorkMinutes: 480,
  overtimeThresholdMinutes: 480,
};

async function getEmployeeWithOrgAndShift(employeeId: string, onDate: Date) {
  const emp = await prisma.employee.findUnique({
    where: { id: employeeId },
    include: {
      organization: true,
      shiftAssignments: {
        where: {
          effectiveFrom: { lte: onDate },
          OR: [{ effectiveTo: null }, { effectiveTo: { gte: onDate } }],
        },
        include: { shift: true },
        orderBy: { effectiveFrom: 'desc' },
        take: 1,
      },
    },
  });
  if (!emp) throw new NotFoundError('Employee not found');
  return emp;
}

export async function clockIn(
  auth: AuthContext,
  input: {
    employeeId?: string;
    occurredAt?: Date;
    idempotencyKey?: string;
    source: string;
    notes?: string;
  },
  requestId: string
) {
  const targetEmpId = input.employeeId ?? auth.employeeId;
  if (!targetEmpId) throw new ValidationError('No employee profile linked to user');
  if (targetEmpId !== auth.employeeId && !auth.permissions.includes('attendance:read_all')) {
    throw new ForbiddenError('Cannot clock in for another employee');
  }

  const occurredAt = input.occurredAt ?? new Date();
  if (input.idempotencyKey) {
    const dup = await prisma.attendanceEvent.findUnique({
      where: { idempotencyKey: input.idempotencyKey },
    });
    if (dup) {
      throw new ConflictError('Duplicate attendance event detected', 'DUPLICATE_ATTENDANCE_EVENT');
    }
  }

  const emp = await getEmployeeWithOrgAndShift(targetEmpId, occurredAt);
  const timezone = emp.organization.timezone || 'UTC';
  const shift = emp.shiftAssignments[0]?.shift ?? DEFAULT_SHIFT;
  const localDateStr = resolveLocalDateString(occurredAt, timezone);
  const attendanceDate = parseUtcDateOnly(localDateStr);

  // Check for active open clock-in or duplicate clock-in on same shift date
  const existing = await prisma.attendanceRecord.findUnique({
    where: {
      employeeId_attendanceDate: {
        employeeId: targetEmpId,
        attendanceDate,
      },
    },
  });

  if (existing?.clockInAt) {
    throw new ConflictError(
      'Employee already clocked in for this shift date',
      'DUPLICATE_ATTENDANCE_EVENT'
    );
  }

  // Check late minutes at clock-in against shift start
  const [startH, startM] = shift.startTime.split(':').map(Number);
  const shiftStart = DateTime.fromISO(localDateStr, { zone: timezone }).set({
    hour: startH ?? 9,
    minute: startM ?? 0,
    second: 0,
    millisecond: 0,
  });
  const clockInDt = DateTime.fromJSDate(occurredAt, { zone: timezone });
  const rawLate = Math.round(clockInDt.diff(shiftStart, 'minutes').minutes);
  const lateMinutes = rawLate > shift.graceMinutes ? rawLate : 0;

  const record = await prisma.$transaction(async (tx) => {
    const rec = await tx.attendanceRecord.upsert({
      where: {
        employeeId_attendanceDate: {
          employeeId: targetEmpId,
          attendanceDate,
        },
      },
      update: {
        clockInAt: occurredAt,
        shiftId: shift.id,
        lateMinutes,
        status: lateMinutes > 0 ? 'LATE' : 'PRESENT',
        notes: input.notes,
      },
      create: {
        employeeId: targetEmpId,
        shiftId: shift.id,
        attendanceDate,
        clockInAt: occurredAt,
        lateMinutes,
        status: lateMinutes > 0 ? 'LATE' : 'PRESENT',
        notes: input.notes,
      },
    });

    await tx.attendanceEvent.create({
      data: {
        attendanceRecordId: rec.id,
        employeeId: targetEmpId,
        eventType: 'CLOCK_IN',
        occurredAt,
        idempotencyKey: input.idempotencyKey ?? null,
        source: input.source,
      },
    });

    await recordAuditLog(
      {
        organizationId: auth.organizationId,
        actorUserId: auth.userId,
        actorRole: auth.primaryRole,
        action: 'ATTENDANCE_CLOCK_IN',
        resourceType: 'ATTENDANCE_RECORD',
        resourceId: rec.id,
        requestId,
        afterState: { attendanceDate: localDateStr, clockInAt: occurredAt, lateMinutes },
      },
      tx
    );

    return rec;
  });

  return record;
}

export async function clockOut(
  auth: AuthContext,
  input: {
    employeeId?: string;
    occurredAt?: Date;
    idempotencyKey?: string;
    source: string;
    notes?: string;
  },
  requestId: string
) {
  const targetEmpId = input.employeeId ?? auth.employeeId;
  if (!targetEmpId) throw new ValidationError('No employee profile linked to user');
  if (targetEmpId !== auth.employeeId && !auth.permissions.includes('attendance:read_all')) {
    throw new ForbiddenError('Cannot clock out for another employee');
  }

  const occurredAt = input.occurredAt ?? new Date();
  if (input.idempotencyKey) {
    const dup = await prisma.attendanceEvent.findUnique({
      where: { idempotencyKey: input.idempotencyKey },
    });
    if (dup) {
      throw new ConflictError('Duplicate attendance event detected', 'DUPLICATE_ATTENDANCE_EVENT');
    }
  }

  const emp = await getEmployeeWithOrgAndShift(targetEmpId, occurredAt);
  const timezone = emp.organization.timezone || 'UTC';
  const localToday = DateTime.fromJSDate(occurredAt, { zone: timezone }).toISODate()!;
  const localYesterday = DateTime.fromJSDate(occurredAt, { zone: timezone })
    .minus({ days: 1 })
    .toISODate()!;

  // Look for open clock-in today first, then yesterday (supports overnight shifts!)
  let openRecord = await prisma.attendanceRecord.findFirst({
    where: {
      employeeId: targetEmpId,
      attendanceDate: { in: [parseUtcDateOnly(localToday), parseUtcDateOnly(localYesterday)] },
      clockInAt: { not: null },
      clockOutAt: null,
    },
    include: { shift: true },
    orderBy: { attendanceDate: 'desc' },
  });

  if (!openRecord) {
    const todayRecord = await prisma.attendanceRecord.findUnique({
      where: {
        employeeId_attendanceDate: {
          employeeId: targetEmpId,
          attendanceDate: parseUtcDateOnly(localToday),
        },
      },
    });
    if (todayRecord?.clockOutAt) {
      throw new ConflictError(
        'Employee has already clocked out for this shift',
        'DUPLICATE_ATTENDANCE_EVENT'
      );
    }
    throw new ValidationError('No active clock-in found to clock out from');
  }

  if (occurredAt <= openRecord.clockInAt!) {
    throw new ValidationError('Clock-out time must be after clock-in time');
  }

  const shift = openRecord.shift ?? emp.shiftAssignments[0]?.shift ?? DEFAULT_SHIFT;
  const metrics = computeShiftAttendanceMetrics({
    clockInAt: openRecord.clockInAt!,
    clockOutAt: occurredAt,
    breakMinutes: openRecord.breakMinutes,
    attendanceDate: openRecord.attendanceDate,
    timezone,
    shift,
  });

  const updated = await prisma.$transaction(async (tx) => {
    const rec = await tx.attendanceRecord.update({
      where: { id: openRecord!.id },
      data: {
        clockOutAt: occurredAt,
        workedMinutes: metrics.workedMinutes,
        overtimeMinutes: metrics.overtimeMinutes,
        lateMinutes: metrics.lateMinutes,
        earlyDepartureMinutes: metrics.earlyDepartureMinutes,
        status: metrics.status,
        ...(input.notes ? { notes: input.notes } : {}),
      },
    });

    await tx.attendanceEvent.create({
      data: {
        attendanceRecordId: rec.id,
        employeeId: targetEmpId,
        eventType: 'CLOCK_OUT',
        occurredAt,
        idempotencyKey: input.idempotencyKey ?? null,
        source: input.source,
      },
    });

    await recordAuditLog(
      {
        organizationId: auth.organizationId,
        actorUserId: auth.userId,
        actorRole: auth.primaryRole,
        action: 'ATTENDANCE_CLOCK_OUT',
        resourceType: 'ATTENDANCE_RECORD',
        resourceId: rec.id,
        requestId,
        afterState: metrics,
      },
      tx
    );

    return rec;
  });

  return updated;
}

export async function recordBreakEvent(
  auth: AuthContext,
  eventType: 'BREAK_START' | 'BREAK_END',
  input: { occurredAt?: Date; idempotencyKey?: string },
  requestId: string
) {
  if (!auth.employeeId) throw new ValidationError('No employee profile linked to user');
  const occurredAt = input.occurredAt ?? new Date();

  if (input.idempotencyKey) {
    const dup = await prisma.attendanceEvent.findUnique({
      where: { idempotencyKey: input.idempotencyKey },
    });
    if (dup) {
      throw new ConflictError('Duplicate break event detected', 'DUPLICATE_ATTENDANCE_EVENT');
    }
  }

  const openRecord = await prisma.attendanceRecord.findFirst({
    where: {
      employeeId: auth.employeeId,
      clockInAt: { not: null },
      clockOutAt: null,
    },
    include: { events: { orderBy: { occurredAt: 'desc' }, take: 1 } },
    orderBy: { attendanceDate: 'desc' },
  });

  if (!openRecord) {
    throw new ValidationError('Must be clocked in to record a break');
  }

  const lastEvent = openRecord.events[0];
  if (eventType === 'BREAK_START' && lastEvent?.eventType === 'BREAK_START') {
    throw new ConflictError('Break is already active', 'DUPLICATE_ATTENDANCE_EVENT');
  }
  if (eventType === 'BREAK_END' && lastEvent?.eventType !== 'BREAK_START') {
    throw new ValidationError('No active break to end');
  }

  const addedBreak =
    eventType === 'BREAK_END' && lastEvent
      ? Math.max(
          0,
          Math.round((occurredAt.getTime() - lastEvent.occurredAt.getTime()) / 60000)
        )
      : 0;

  const updated = await prisma.$transaction(async (tx) => {
    await tx.attendanceEvent.create({
      data: {
        attendanceRecordId: openRecord.id,
        employeeId: auth.employeeId!,
        eventType,
        occurredAt,
        idempotencyKey: input.idempotencyKey ?? null,
      },
    });
    const rec = await tx.attendanceRecord.update({
      where: { id: openRecord.id },
      data: { breakMinutes: openRecord.breakMinutes + addedBreak },
    });
    await recordAuditLog(
      {
        organizationId: auth.organizationId,
        actorUserId: auth.userId,
        actorRole: auth.primaryRole,
        action: `ATTENDANCE_${eventType}`,
        resourceType: 'ATTENDANCE_RECORD',
        resourceId: rec.id,
        requestId,
        afterState: { breakMinutes: rec.breakMinutes },
      },
      tx
    );
    return rec;
  });

  return updated;
}

export async function listAttendance(
  auth: AuthContext,
  query: {
    page: number;
    limit: number;
    employeeId?: string;
    startDate?: Date;
    endDate?: Date;
    status?: string;
    sortOrder: 'asc' | 'desc';
  }
) {
  const canReadAll = auth.permissions.includes('attendance:read_all');
  const canReadTeam = auth.permissions.includes('attendance:read_team');

  const where: Prisma.AttendanceRecordWhereInput = {
    employee: { organizationId: auth.organizationId },
    ...(query.status ? { status: query.status as never } : {}),
    ...(query.startDate || query.endDate
      ? {
          attendanceDate: {
            ...(query.startDate ? { gte: query.startDate } : {}),
            ...(query.endDate ? { lte: query.endDate } : {}),
          },
        }
      : {}),
  };

  if (canReadAll) {
    if (query.employeeId) where.employeeId = query.employeeId;
  } else if (canReadTeam && auth.employeeId) {
    const subIds = await getSubordinateEmployeeIds(auth.employeeId);
    const allowedIds = [auth.employeeId, ...subIds];
    if (query.employeeId && !allowedIds.includes(query.employeeId)) {
      throw new ForbiddenError('Not authorized to view this employee attendance');
    }
    where.employeeId = query.employeeId ?? { in: allowedIds };
  } else if (auth.employeeId) {
    if (query.employeeId && query.employeeId !== auth.employeeId) {
      throw new ForbiddenError('Not authorized to view another employee attendance');
    }
    where.employeeId = auth.employeeId;
  }

  const [total, items] = await Promise.all([
    prisma.attendanceRecord.count({ where }),
    prisma.attendanceRecord.findMany({
      where,
      skip: (query.page - 1) * query.limit,
      take: query.limit,
      orderBy: { attendanceDate: query.sortOrder },
      include: {
        employee: {
          select: { id: true, employeeCode: true, firstName: true, lastName: true },
        },
        shift: { select: { id: true, code: true, name: true, isOvernight: true } },
        corrections: { orderBy: { createdAt: 'desc' }, take: 3 },
      },
    }),
  ]);

  return {
    items,
    meta: buildPaginationMeta(query.page, query.limit, total),
  };
}

export async function requestCorrection(
  auth: AuthContext,
  input: {
    attendanceRecordId: string;
    requestedClockIn?: Date;
    requestedClockOut?: Date;
    requestedBreakMins?: number;
    reason: string;
  },
  requestId: string
) {
  const record = await prisma.attendanceRecord.findUnique({
    where: { id: input.attendanceRecordId },
    include: { employee: true },
  });
  if (!record || record.employee.organizationId !== auth.organizationId) {
    throw new NotFoundError('Attendance record not found');
  }
  if (
    record.employeeId !== auth.employeeId &&
    !auth.permissions.includes('attendance:approve_correction')
  ) {
    throw new ForbiddenError('Cannot request correction for another employee');
  }

  const correction = await prisma.$transaction(async (tx) => {
    const c = await tx.attendanceCorrection.create({
      data: {
        attendanceRecordId: record.id,
        employeeId: record.employeeId,
        requestedClockIn: input.requestedClockIn,
        requestedClockOut: input.requestedClockOut,
        requestedBreakMins: input.requestedBreakMins,
        reason: input.reason,
      },
    });
    await recordAuditLog(
      {
        organizationId: auth.organizationId,
        actorUserId: auth.userId,
        actorRole: auth.primaryRole,
        action: 'ATTENDANCE_CORRECTION_REQUESTED',
        resourceType: 'ATTENDANCE_CORRECTION',
        resourceId: c.id,
        requestId,
        afterState: input,
      },
      tx
    );
    return c;
  });

  return correction;
}

export async function reviewCorrection(
  auth: AuthContext,
  correctionId: string,
  decision: 'APPROVED' | 'REJECTED',
  reviewComment: string | undefined,
  requestId: string
) {
  const correction = await prisma.attendanceCorrection.findUnique({
    where: { id: correctionId },
    include: {
      attendanceRecord: {
        include: {
          shift: true,
          employee: { include: { organization: true } },
        },
      },
    },
  });
  if (!correction || correction.attendanceRecord.employee.organizationId !== auth.organizationId) {
    throw new NotFoundError('Attendance correction not found');
  }
  if (correction.status !== 'PENDING') {
    throw new ConflictError('Correction has already been reviewed');
  }

  const updated = await prisma.$transaction(async (tx) => {
    const rec = correction.attendanceRecord;
    const beforeState = {
      clockInAt: rec.clockInAt,
      clockOutAt: rec.clockOutAt,
      breakMinutes: rec.breakMinutes,
      workedMinutes: rec.workedMinutes,
      status: rec.status,
    };

    if (decision === 'APPROVED') {
      const nextIn = correction.requestedClockIn ?? rec.clockInAt;
      const nextOut = correction.requestedClockOut ?? rec.clockOutAt;
      const nextBreak = correction.requestedBreakMins ?? rec.breakMinutes;

      let workedMinutes = rec.workedMinutes;
      let overtimeMinutes = rec.overtimeMinutes;
      let lateMinutes = rec.lateMinutes;
      let earlyDepartureMinutes = rec.earlyDepartureMinutes;

      if (nextIn && nextOut) {
        const shift = rec.shift ?? DEFAULT_SHIFT;
        const metrics = computeShiftAttendanceMetrics({
          clockInAt: nextIn,
          clockOutAt: nextOut,
          breakMinutes: nextBreak,
          attendanceDate: rec.attendanceDate,
          timezone: rec.employee.organization.timezone || 'UTC',
          shift,
        });
        workedMinutes = metrics.workedMinutes;
        overtimeMinutes = metrics.overtimeMinutes;
        lateMinutes = metrics.lateMinutes;
        earlyDepartureMinutes = metrics.earlyDepartureMinutes;
      }

      await tx.attendanceRecord.update({
        where: { id: rec.id },
        data: {
          clockInAt: nextIn,
          clockOutAt: nextOut,
          breakMinutes: nextBreak,
          workedMinutes,
          overtimeMinutes,
          lateMinutes,
          earlyDepartureMinutes,
          status: 'REGULARIZED',
        },
      });
    }

    const updatedCorr = await tx.attendanceCorrection.update({
      where: { id: correctionId },
      data: {
        status: decision,
        reviewedByUserId: auth.userId,
        reviewedAt: new Date(),
        reviewComment,
      },
    });

    await recordAuditLog(
      {
        organizationId: auth.organizationId,
        actorUserId: auth.userId,
        actorRole: auth.primaryRole,
        action: `ATTENDANCE_CORRECTION_${decision}`,
        resourceType: 'ATTENDANCE_CORRECTION',
        resourceId: correctionId,
        requestId,
        beforeState,
        afterState: { decision, reviewComment },
      },
      tx
    );

    return updatedCorr;
  });

  return updated;
}

import { ApprovalStatus, Prisma } from '@prisma/client';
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

async function calculateWorkingLeaveDays(
  organizationId: string,
  startDate: Date,
  endDate: Date
): Promise<number> {
  if (endDate < startDate) {
    throw new ValidationError('endDate cannot be earlier than startDate');
  }

  const org = await prisma.organization.findUnique({
    where: { id: organizationId },
    select: { workWeekDays: true },
  });
  const workDays = new Set(org?.workWeekDays ?? [1, 2, 3, 4, 5]);

  const holidays = await prisma.holiday.findMany({
    where: {
      calendar: { organizationId },
      holidayDate: { gte: startDate, lte: endDate },
      isOptional: false,
    },
    select: { holidayDate: true },
  });
  const holidaySet = new Set(
    holidays.map((h) => h.holidayDate.toISOString().slice(0, 10))
  );

  let cursor = DateTime.fromJSDate(startDate, { zone: 'utc' }).startOf('day');
  const end = DateTime.fromJSDate(endDate, { zone: 'utc' }).startOf('day');
  let count = 0;

  while (cursor <= end) {
    const iso = cursor.toISODate()!;
    if (workDays.has(cursor.weekday) && !holidaySet.has(iso)) {
      count += 1;
    }
    cursor = cursor.plus({ days: 1 });
  }

  return count;
}

export async function applyForLeave(
  auth: AuthContext,
  input: { leaveTypeId: string; startDate: Date; endDate: Date; reason: string },
  requestId: string
) {
  if (!auth.employeeId) {
    throw new ValidationError('Employee profile required to apply for leave');
  }

  const employeeId = auth.employeeId;
  const leaveType = await prisma.leaveType.findFirst({
    where: { id: input.leaveTypeId, organizationId: auth.organizationId, isActive: true },
    include: {
      policies: { where: { organizationId: auth.organizationId }, take: 1 },
    },
  });
  if (!leaveType) throw new NotFoundError('Leave type not found');

  const policy = leaveType.policies[0];
  const totalDays = await calculateWorkingLeaveDays(
    auth.organizationId,
    input.startDate,
    input.endDate
  );
  if (totalDays <= 0) {
    throw new ValidationError('Selected date range contains zero working days');
  }

  const year = input.startDate.getUTCFullYear();

  const created = await prisma.$transaction(async (tx) => {
    // Ensure a balance row exists before locking
    await tx.leaveBalance.upsert({
      where: {
        employeeId_leaveTypeId_year: {
          employeeId,
          leaveTypeId: leaveType.id,
          year,
        },
      },
      update: {},
      create: {
        employeeId,
        leaveTypeId: leaveType.id,
        year,
        allocatedDays: policy?.annualAllocation ?? new Prisma.Decimal(0),
      },
    });

    // Row-level pessimistic lock to serialize concurrent balance deductions
    const lockedBalances = await tx.$queryRaw<
      Array<{
        id: string;
        allocated_days: Prisma.Decimal;
        carried_over_days: Prisma.Decimal;
        used_days: Prisma.Decimal;
        pending_days: Prisma.Decimal;
      }>
    >`
      SELECT id, allocated_days, carried_over_days, used_days, pending_days
      FROM leave_balances
      WHERE employee_id = ${employeeId}::uuid
        AND leave_type_id = ${leaveType.id}::uuid
        AND year = ${year}
      FOR UPDATE
    `;
    const bal = lockedBalances[0];
    if (!bal) throw new NotFoundError('Leave balance missing');

    // Lock and verify no overlapping PENDING or APPROVED requests exist
    const overlapping = await tx.$queryRaw<Array<{ id: string }>>`
      SELECT id
      FROM leave_requests
      WHERE employee_id = ${employeeId}::uuid
        AND status IN ('PENDING', 'APPROVED')
        AND start_date <= ${input.endDate}::date
        AND end_date >= ${input.startDate}::date
      FOR UPDATE
    `;
    if (overlapping.length > 0) {
      throw new ConflictError(
        'Requested dates overlap with an existing pending or approved leave request',
        'LEAVE_OVERLAP'
      );
    }

    const allocated = Number(bal.allocated_days) + Number(bal.carried_over_days);
    const available = allocated - Number(bal.used_days) - Number(bal.pending_days);
    const allowNegative = !leaveType.isPaid || Boolean(policy?.allowNegativeBalance);

    if (!allowNegative && available < totalDays) {
      throw new ConflictError(
        `Insufficient leave balance: available ${available}, requested ${totalDays}`,
        'INSUFFICIENT_LEAVE_BALANCE'
      );
    }

    const newPending = Number(bal.pending_days) + totalDays;
    await tx.leaveBalance.update({
      where: { id: bal.id },
      data: { pendingDays: new Prisma.Decimal(newPending.toFixed(2)) },
    });

    const reqRecord = await tx.leaveRequest.create({
      data: {
        employeeId,
        leaveTypeId: leaveType.id,
        startDate: input.startDate,
        endDate: input.endDate,
        totalDays: new Prisma.Decimal(totalDays.toFixed(2)),
        reason: input.reason,
        status: 'PENDING',
      },
    });

    const approvalLevels = policy?.approvalLevels ?? 1;
    // Find employee's primary manager for level 1 approver
    const managerRel = await tx.reportingRelationship.findFirst({
      where: { employeeId, effectiveTo: null, isPrimary: true },
      include: { manager: { select: { userId: true } } },
    });

    for (let lvl = 1; lvl <= approvalLevels; lvl += 1) {
      await tx.leaveApproval.create({
        data: {
          leaveRequestId: reqRecord.id,
          approverUserId: managerRel?.manager.userId ?? auth.userId,
          level: lvl,
          decision: 'PENDING',
        },
      });
    }

    const afterAvailable = allocated - Number(bal.used_days) - newPending;
    await tx.leaveBalanceTransaction.create({
      data: {
        leaveBalanceId: bal.id,
        employeeId,
        leaveRequestId: reqRecord.id,
        transactionType: 'PENDING_HOLD',
        days: new Prisma.Decimal(totalDays.toFixed(2)),
        balanceAfter: new Prisma.Decimal(afterAvailable.toFixed(2)),
        notes: `Pending hold for leave ${leaveType.code}`,
      },
    });

    await recordAuditLog(
      {
        organizationId: auth.organizationId,
        actorUserId: auth.userId,
        actorRole: auth.primaryRole,
        action: 'LEAVE_APPLIED',
        resourceType: 'LEAVE_REQUEST',
        resourceId: reqRecord.id,
        requestId,
        afterState: {
          leaveTypeCode: leaveType.code,
          totalDays,
          startDate: input.startDate,
          endDate: input.endDate,
        },
      },
      tx
    );

    return reqRecord;
  });

  return created;
}

export async function decideLeaveRequest(
  auth: AuthContext,
  leaveRequestId: string,
  decision: 'APPROVED' | 'REJECTED',
  comment: string | undefined,
  requestId: string
) {
  const leaveReq = await prisma.leaveRequest.findUnique({
    where: { id: leaveRequestId },
    include: {
      employee: true,
      leaveType: true,
      approvals: { orderBy: { level: 'asc' } },
    },
  });

  if (!leaveReq || leaveReq.employee.organizationId !== auth.organizationId) {
    throw new NotFoundError('Leave request not found');
  }

  const canApproveAll = auth.permissions.includes('leave:approve_all');
  const canApproveTeam = auth.permissions.includes('leave:approve_team');

  if (!canApproveAll) {
    if (!canApproveTeam || !auth.employeeId) {
      throw new ForbiddenError('Not authorized to approve leave requests');
    }
    if (leaveReq.employeeId === auth.employeeId) {
      throw new ForbiddenError('Cannot approve your own leave request');
    }
    const subIds = await getSubordinateEmployeeIds(auth.employeeId);
    if (!subIds.includes(leaveReq.employeeId)) {
      throw new ForbiddenError('Leave request does not belong to your reporting team');
    }
  }

  if (leaveReq.status !== 'PENDING') {
    throw new ConflictError(`Leave request is already ${leaveReq.status}`);
  }

  const year = leaveReq.startDate.getUTCFullYear();

  const updated = await prisma.$transaction(async (tx) => {
    const lockedBalances = await tx.$queryRaw<
      Array<{
        id: string;
        allocated_days: Prisma.Decimal;
        carried_over_days: Prisma.Decimal;
        used_days: Prisma.Decimal;
        pending_days: Prisma.Decimal;
      }>
    >`
      SELECT id, allocated_days, carried_over_days, used_days, pending_days
      FROM leave_balances
      WHERE employee_id = ${leaveReq.employeeId}::uuid
        AND leave_type_id = ${leaveReq.leaveTypeId}::uuid
        AND year = ${year}
      FOR UPDATE
    `;
    const bal = lockedBalances[0];
    if (!bal) throw new NotFoundError('Leave balance record missing');

    const nextPendingApproval = leaveReq.approvals.find((a) => a.decision === 'PENDING');
    if (nextPendingApproval) {
      await tx.leaveApproval.update({
        where: { id: nextPendingApproval.id },
        data: {
          approverUserId: auth.userId,
          decision,
          comment,
          decidedAt: new Date(),
        },
      });
    }

    const days = Number(leaveReq.totalDays);
    const allocated = Number(bal.allocated_days) + Number(bal.carried_over_days);

    if (decision === 'REJECTED') {
      const nextPending = Math.max(0, Number(bal.pending_days) - days);
      await tx.leaveBalance.update({
        where: { id: bal.id },
        data: { pendingDays: new Prisma.Decimal(nextPending.toFixed(2)) },
      });
      await tx.leaveBalanceTransaction.create({
        data: {
          leaveBalanceId: bal.id,
          employeeId: leaveReq.employeeId,
          leaveRequestId: leaveReq.id,
          transactionType: 'RELEASE',
          days: new Prisma.Decimal(days.toFixed(2)),
          balanceAfter: new Prisma.Decimal(
            (allocated - Number(bal.used_days) - nextPending).toFixed(2)
          ),
          notes: 'Leave rejected; pending balance released',
        },
      });
      const resReq = await tx.leaveRequest.update({
        where: { id: leaveReq.id },
        data: { status: 'REJECTED' },
      });
      await recordAuditLog(
        {
          organizationId: auth.organizationId,
          actorUserId: auth.userId,
          actorRole: auth.primaryRole,
          action: 'LEAVE_REJECTED',
          resourceType: 'LEAVE_REQUEST',
          resourceId: leaveReq.id,
          requestId,
          afterState: { decision, comment },
        },
        tx
      );
      return resReq;
    }

    // Check if there are still higher-level approvals pending
    const remainingPending = await tx.leaveApproval.count({
      where: { leaveRequestId: leaveReq.id, decision: 'PENDING' },
    });
    if (remainingPending > 0) {
      await recordAuditLog(
        {
          organizationId: auth.organizationId,
          actorUserId: auth.userId,
          actorRole: auth.primaryRole,
          action: 'LEAVE_LEVEL_APPROVED',
          resourceType: 'LEAVE_REQUEST',
          resourceId: leaveReq.id,
          requestId,
          afterState: { level: nextPendingApproval?.level, remainingPending },
        },
        tx
      );
      return leaveReq;
    }

    // Final approval: re-check overlap with any already APPROVED leave
    const overlapApproved = await tx.leaveRequest.findFirst({
      where: {
        id: { not: leaveReq.id },
        employeeId: leaveReq.employeeId,
        status: 'APPROVED',
        startDate: { lte: leaveReq.endDate },
        endDate: { gte: leaveReq.startDate },
      },
    });
    if (overlapApproved) {
      throw new ConflictError('Overlapping approved leave already exists', 'LEAVE_OVERLAP');
    }

    const nextPending = Math.max(0, Number(bal.pending_days) - days);
    const nextUsed = Number(bal.used_days) + days;
    await tx.leaveBalance.update({
      where: { id: bal.id },
      data: {
        pendingDays: new Prisma.Decimal(nextPending.toFixed(2)),
        usedDays: new Prisma.Decimal(nextUsed.toFixed(2)),
      },
    });
    await tx.leaveBalanceTransaction.create({
      data: {
        leaveBalanceId: bal.id,
        employeeId: leaveReq.employeeId,
        leaveRequestId: leaveReq.id,
        transactionType: 'DEBIT',
        days: new Prisma.Decimal(days.toFixed(2)),
        balanceAfter: new Prisma.Decimal((allocated - nextUsed - nextPending).toFixed(2)),
        notes: `Leave approved (${leaveReq.leaveType.code})`,
      },
    });

    const approvedReq = await tx.leaveRequest.update({
      where: { id: leaveReq.id },
      data: { status: 'APPROVED' },
    });

    await recordAuditLog(
      {
        organizationId: auth.organizationId,
        actorUserId: auth.userId,
        actorRole: auth.primaryRole,
        action: 'LEAVE_APPROVED',
        resourceType: 'LEAVE_REQUEST',
        resourceId: leaveReq.id,
        requestId,
        afterState: { decision, comment, days },
      },
      tx
    );

    return approvedReq;
  });

  return updated;
}

export async function cancelLeaveRequest(
  auth: AuthContext,
  leaveRequestId: string,
  requestId: string
) {
  const leaveReq = await prisma.leaveRequest.findUnique({
    where: { id: leaveRequestId },
    include: { employee: true },
  });
  if (!leaveReq || leaveReq.employee.organizationId !== auth.organizationId) {
    throw new NotFoundError('Leave request not found');
  }

  const isSelf = auth.employeeId === leaveReq.employeeId;
  const canApproveAll = auth.permissions.includes('leave:approve_all');
  if (!isSelf && !canApproveAll) {
    throw new ForbiddenError('Not authorized to cancel this leave request');
  }
  if (leaveReq.status !== 'PENDING' && leaveReq.status !== 'APPROVED') {
    throw new ConflictError(`Cannot cancel leave with status ${leaveReq.status}`);
  }

  const year = leaveReq.startDate.getUTCFullYear();
  const days = Number(leaveReq.totalDays);

  const cancelled = await prisma.$transaction(async (tx) => {
    const locked = await tx.$queryRaw<
      Array<{
        id: string;
        allocated_days: Prisma.Decimal;
        carried_over_days: Prisma.Decimal;
        used_days: Prisma.Decimal;
        pending_days: Prisma.Decimal;
      }>
    >`
      SELECT id, allocated_days, carried_over_days, used_days, pending_days
      FROM leave_balances
      WHERE employee_id = ${leaveReq.employeeId}::uuid
        AND leave_type_id = ${leaveReq.leaveTypeId}::uuid
        AND year = ${year}
      FOR UPDATE
    `;
    const bal = locked[0];
    if (bal) {
      const nextPending =
        leaveReq.status === 'PENDING'
          ? Math.max(0, Number(bal.pending_days) - days)
          : Number(bal.pending_days);
      const nextUsed =
        leaveReq.status === 'APPROVED'
          ? Math.max(0, Number(bal.used_days) - days)
          : Number(bal.used_days);
      const allocated = Number(bal.allocated_days) + Number(bal.carried_over_days);

      await tx.leaveBalance.update({
        where: { id: bal.id },
        data: {
          pendingDays: new Prisma.Decimal(nextPending.toFixed(2)),
          usedDays: new Prisma.Decimal(nextUsed.toFixed(2)),
        },
      });
      await tx.leaveBalanceTransaction.create({
        data: {
          leaveBalanceId: bal.id,
          employeeId: leaveReq.employeeId,
          leaveRequestId: leaveReq.id,
          transactionType: 'RELEASE',
          days: new Prisma.Decimal(days.toFixed(2)),
          balanceAfter: new Prisma.Decimal((allocated - nextUsed - nextPending).toFixed(2)),
          notes: 'Leave cancelled; balance restored',
        },
      });
    }

    const res = await tx.leaveRequest.update({
      where: { id: leaveReq.id },
      data: { status: 'CANCELLED', cancelledAt: new Date() },
    });

    await recordAuditLog(
      {
        organizationId: auth.organizationId,
        actorUserId: auth.userId,
        actorRole: auth.primaryRole,
        action: 'LEAVE_CANCELLED',
        resourceType: 'LEAVE_REQUEST',
        resourceId: leaveReq.id,
        requestId,
        beforeState: { status: leaveReq.status },
        afterState: { status: 'CANCELLED' },
      },
      tx
    );

    return res;
  });

  return cancelled;
}

export async function listLeaveRequests(
  auth: AuthContext,
  query: {
    page: number;
    limit: number;
    employeeId?: string;
    status?: ApprovalStatus;
    sortOrder: 'asc' | 'desc';
  }
) {
  const canReadAll = auth.permissions.includes('leave:read_all');
  const canReadTeam = auth.permissions.includes('leave:read_team');

  const where: Prisma.LeaveRequestWhereInput = {
    employee: { organizationId: auth.organizationId },
    ...(query.status ? { status: query.status } : {}),
  };

  if (canReadAll) {
    if (query.employeeId) where.employeeId = query.employeeId;
  } else if (canReadTeam && auth.employeeId) {
    const subIds = await getSubordinateEmployeeIds(auth.employeeId);
    const allowedIds = [auth.employeeId, ...subIds];
    where.employeeId = query.employeeId && allowedIds.includes(query.employeeId)
      ? query.employeeId
      : { in: allowedIds };
  } else if (auth.employeeId) {
    where.employeeId = auth.employeeId;
  }

  const [total, items] = await Promise.all([
    prisma.leaveRequest.count({ where }),
    prisma.leaveRequest.findMany({
      where,
      skip: (query.page - 1) * query.limit,
      take: query.limit,
      orderBy: { createdAt: query.sortOrder },
      include: {
        employee: { select: { id: true, employeeCode: true, firstName: true, lastName: true } },
        leaveType: { select: { id: true, code: true, name: true, isPaid: true } },
        approvals: { orderBy: { level: 'asc' } },
      },
    }),
  ]);

  return { items, meta: buildPaginationMeta(query.page, query.limit, total) };
}

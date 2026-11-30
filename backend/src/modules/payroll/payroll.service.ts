import { ComponentType, PayrollRunStatus, Prisma } from '@prisma/client';
import { prisma } from '../../config/database.js';
import { AuthContext } from '../../types/express.js';
import { ConflictError, NotFoundError, ValidationError } from '../../utils/appError.js';
import { recordAuditLog } from '../audit/audit.service.js';
import { dispatchSandboxIntegration } from '../integrations/integrations.service.js';
import { callPayrollEngineCalculate } from './payrollEngine.client.js';

const ALLOWED_TRANSITIONS: Record<PayrollRunStatus, PayrollRunStatus[]> = {
  DRAFT: ['CALCULATING', 'CANCELLED'],
  CALCULATING: ['CALCULATED', 'FAILED'],
  CALCULATED: ['UNDER_REVIEW', 'CANCELLED', 'DRAFT'],
  UNDER_REVIEW: ['APPROVED', 'DRAFT', 'CANCELLED'],
  APPROVED: ['FINALIZED'],
  FINALIZED: [], // Immutable!
  FAILED: ['CALCULATING', 'CANCELLED'],
  CANCELLED: [],
};

export async function createPayrollPeriod(
  auth: AuthContext,
  input: {
    code: string;
    name: string;
    startDate: Date;
    endDate: Date;
    payDate: Date;
    workingDays: number;
  },
  requestId: string
) {
  if (input.endDate < input.startDate) {
    throw new ValidationError('endDate cannot be before startDate');
  }
  const calendarDays =
    Math.floor((input.endDate.getTime() - input.startDate.getTime()) / 86400000) + 1;
  if (input.workingDays > calendarDays) {
    throw new ValidationError(
      `workingDays (${input.workingDays}) exceeds calendar days in period (${calendarDays})`
    );
  }

  const period = await prisma.$transaction(async (tx) => {
    const p = await tx.payrollPeriod.create({
      data: {
        organizationId: auth.organizationId,
        ...input,
      },
    });
    await recordAuditLog(
      {
        organizationId: auth.organizationId,
        actorUserId: auth.userId,
        actorRole: auth.primaryRole,
        action: 'PAYROLL_PERIOD_CREATED',
        resourceType: 'PAYROLL_PERIOD',
        resourceId: p.id,
        requestId,
        afterState: input,
      },
      tx
    );
    return p;
  });

  return period;
}

export async function createOrGetPayrollRun(
  auth: AuthContext,
  input: {
    payrollPeriodId: string;
    idempotencyKey?: string;
    policyConfig?: Record<string, unknown>;
  },
  requestId: string
) {
  const period = await prisma.payrollPeriod.findFirst({
    where: { id: input.payrollPeriodId, organizationId: auth.organizationId },
  });
  if (!period) throw new NotFoundError('Payroll period not found');

  const key = input.idempotencyKey ?? `period-${period.code}`;

  // 1. Check exact idempotency match first
  const sameKey = await prisma.payrollRun.findUnique({
    where: {
      payrollPeriodId_idempotencyKey: {
        payrollPeriodId: period.id,
        idempotencyKey: key,
      },
    },
    include: {
      payrollPeriod: true,
      items: {
        include: {
          employee: { select: { id: true, employeeCode: true, firstName: true, lastName: true } },
        },
      },
    },
  });
  if (sameKey && sameKey.status !== 'CANCELLED') {
    return { run: sameKey, idempotentHit: true };
  }

  // 2. Prevent creating a second non-cancelled run for the same period
  const existingActive = await prisma.payrollRun.findFirst({
    where: {
      payrollPeriodId: period.id,
      status: { not: 'CANCELLED' },
    },
  });
  if (existingActive) {
    throw new ConflictError(
      'An active payroll run already exists for this payroll period',
      'DUPLICATE_PAYROLL_RUN'
    );
  }

  const run = await prisma.$transaction(async (tx) => {
    const created = await tx.payrollRun.create({
      data: {
        payrollPeriodId: period.id,
        idempotencyKey: key,
        status: 'DRAFT',
        policyConfig: (input.policyConfig ?? {
          rounding_precision: 2,
          rounding_mode: 'ROUND_HALF_UP',
          overtime_multiplier: '1.50',
          standard_hours_per_day: '8.00',
          daily_rate_basis: 'BASIC_DIV_WORKING_DAYS',
        }) as Prisma.InputJsonValue,
        initiatedByUserId: auth.userId,
      },
      include: { payrollPeriod: true, items: true },
    });

    await recordAuditLog(
      {
        organizationId: auth.organizationId,
        actorUserId: auth.userId,
        actorRole: auth.primaryRole,
        action: 'PAYROLL_RUN_CREATED',
        resourceType: 'PAYROLL_RUN',
        resourceId: created.id,
        requestId,
        afterState: { payrollPeriodId: period.id, idempotencyKey: key },
      },
      tx
    );
    return created;
  });

  return { run, idempotentHit: false };
}

export async function calculatePayrollRun(
  auth: AuthContext,
  runId: string,
  requestId: string
) {
  const run = await prisma.payrollRun.findFirst({
    where: {
      id: runId,
      payrollPeriod: { organizationId: auth.organizationId },
    },
    include: {
      payrollPeriod: { include: { organization: true } },
      items: {
        include: {
          employee: { select: { id: true, employeeCode: true, firstName: true, lastName: true } },
          earnings: true,
          deductions: true,
        },
      },
    },
  });
  if (!run) throw new NotFoundError('Payroll run not found');

  if (run.status === 'FINALIZED') {
    throw new ConflictError(
      'Finalized payroll is immutable and cannot be recalculated',
      'PAYROLL_IMMUTABLE'
    );
  }
  if (run.status === 'CALCULATED' || run.status === 'UNDER_REVIEW' || run.status === 'APPROVED') {
    return { run, idempotentHit: true };
  }

  // Atomic optimistic lock DRAFT/FAILED -> CALCULATING
  const claimed = await prisma.payrollRun.updateMany({
    where: { id: runId, status: { in: ['DRAFT', 'FAILED'] } },
    data: { status: 'CALCULATING', failureReason: null },
  });
  if (claimed.count === 0) {
    throw new ConflictError('Payroll run is already calculating or not in draft/failed state');
  }

  try {
    const period = run.payrollPeriod;
    const employees = await prisma.employee.findMany({
      where: {
        organizationId: auth.organizationId,
        deletedAt: null,
        employmentStatus: { in: ['ACTIVE', 'ON_LEAVE', 'NOTICE_PERIOD'] },
        hireDate: { lte: period.endDate },
      },
      include: {
        salaryAssignments: {
          where: { isActive: true, effectiveFrom: { lte: period.endDate } },
          include: { salaryStructure: { include: { components: true } } },
          orderBy: { effectiveFrom: 'desc' },
          take: 1,
        },
      },
    });

    const eligibleEmployees = employees.filter((e) => e.salaryAssignments.length > 0);
    if (eligibleEmployees.length === 0) {
      throw new ValidationError('No eligible employees with active salary assignments found');
    }

    const empInputs = await Promise.all(
      eligibleEmployees.map(async (emp) => {
        const sal = emp.salaryAssignments[0]!;
        const attAgg = await prisma.attendanceRecord.aggregate({
          where: {
            employeeId: emp.id,
            attendanceDate: { gte: period.startDate, lte: period.endDate },
          },
          _sum: { overtimeMinutes: true },
        });
        const overtimeHours = ((attAgg._sum.overtimeMinutes ?? 0) / 60).toFixed(2);

        const unpaidLeaves = await prisma.leaveRequest.findMany({
          where: {
            employeeId: emp.id,
            status: 'APPROVED',
            leaveType: { isPaid: false },
            startDate: { lte: period.endDate },
            endDate: { gte: period.startDate },
          },
        });
        const unpaidDays = unpaidLeaves
          .reduce((acc, l) => acc + Number(l.totalDays), 0)
          .toFixed(2);

        return {
          employee_id: emp.id,
          employee_code: emp.employeeCode,
          basic_salary: sal.baseSalary.toString(),
          components: sal.salaryStructure.components.map((c) => ({
            code: c.code,
            name: c.name,
            component_type: c.componentType,
            calculation_type: c.calculationType,
            amount: c.defaultAmount.toString(),
            percentage: c.percentage.toString(),
          })),
          overtime_hours: overtimeHours,
          unpaid_leave_days: unpaidDays,
          attendance_adjustment: '0.00',
        };
      })
    );

    const engineRes = await callPayrollEngineCalculate({
      payroll_period_code: period.code,
      idempotency_key: run.idempotencyKey,
      period_start: period.startDate.toISOString().slice(0, 10),
      period_end: period.endDate.toISOString().slice(0, 10),
      working_days: period.workingDays,
      currency: period.organization.currency || 'USD',
      policy: run.policyConfig,
      employees: empInputs,
    });

    const empMap = new Map(eligibleEmployees.map((e) => [e.id, e]));

    const finalizedCalc = await prisma.$transaction(async (tx) => {
      await tx.payrollRunItem.deleteMany({ where: { payrollRunId: runId } });

      for (const item of engineRes.items) {
        const empInput = empInputs.find((e) => e.employee_id === item.employee_id);
        const createdItem = await tx.payrollRunItem.create({
          data: {
            payrollRunId: runId,
            employeeId: item.employee_id,
            baseSalary: new Prisma.Decimal(item.basic_salary),
            overtimePay: new Prisma.Decimal(item.overtime_pay),
            unpaidLeaveDeduction: new Prisma.Decimal(item.unpaid_leave_deduction),
            totalAllowances: new Prisma.Decimal(item.total_allowances),
            grossPay: new Prisma.Decimal(item.gross_pay),
            totalDeductions: new Prisma.Decimal(item.total_deductions),
            netPay: new Prisma.Decimal(item.net_pay),
            unpaidLeaveDays: new Prisma.Decimal(empInput?.unpaid_leave_days ?? '0.00'),
            overtimeHours: new Prisma.Decimal(empInput?.overtime_hours ?? '0.00'),
            calculationInputs: {
              employeeCode: empMap.get(item.employee_id)?.employeeCode,
              overtimeHours: empInput?.overtime_hours,
              unpaidLeaveDays: empInput?.unpaid_leave_days,
              applicableDailyRate: item.applicable_daily_rate,
              hourlyRate: item.hourly_rate,
            },
          },
        });

        for (const earn of item.earnings) {
          await tx.payrollEarning.create({
            data: {
              payrollRunItemId: createdItem.id,
              code: earn.code,
              name: earn.name,
              amount: new Prisma.Decimal(earn.amount),
            },
          });
        }
        for (const ded of item.deductions) {
          await tx.payrollDeduction.create({
            data: {
              payrollRunItemId: createdItem.id,
              code: ded.code,
              name: ded.name,
              amount: new Prisma.Decimal(ded.amount),
            },
          });
        }
      }

      const updatedRun = await tx.payrollRun.update({
        where: { id: runId },
        data: {
          status: 'CALCULATED',
          totalGross: new Prisma.Decimal(engineRes.total_gross),
          totalDeductions: new Prisma.Decimal(engineRes.total_deductions),
          totalNet: new Prisma.Decimal(engineRes.total_net),
          employeeCount: engineRes.employee_count,
          calculatedAt: new Date(),
          calculationSnapshot: engineRes as unknown as Prisma.InputJsonValue,
        },
        include: {
          payrollPeriod: true,
          items: {
            include: {
              employee: { select: { id: true, employeeCode: true, firstName: true, lastName: true } },
              earnings: true,
              deductions: true,
            },
          },
        },
      });

      await recordAuditLog(
        {
          organizationId: auth.organizationId,
          actorUserId: auth.userId,
          actorRole: auth.primaryRole,
          action: 'PAYROLL_CALCULATED',
          resourceType: 'PAYROLL_RUN',
          resourceId: runId,
          requestId,
          afterState: {
            employeeCount: engineRes.employee_count,
            totalGross: engineRes.total_gross,
            totalNet: engineRes.total_net,
            calculationHash: engineRes.calculation_hash,
          },
        },
        tx
      );

      return updatedRun;
    });

    return { run: finalizedCalc, idempotentHit: false };
  } catch (err) {
    await prisma.payrollRun.update({
      where: { id: runId },
      data: {
        status: 'FAILED',
        failureReason: err instanceof Error ? err.message.slice(0, 490) : 'Calculation error',
      },
    });
    throw err;
  }
}

export async function transitionPayrollRun(
  auth: AuthContext,
  runId: string,
  targetStatus: PayrollRunStatus,
  comment: string | undefined,
  requestId: string
) {
  const run = await prisma.payrollRun.findFirst({
    where: {
      id: runId,
      payrollPeriod: { organizationId: auth.organizationId },
    },
    include: {
      payrollPeriod: { include: { organization: true } },
      items: {
        include: {
          employee: { select: { id: true, employeeCode: true, firstName: true, lastName: true } },
          earnings: true,
          deductions: true,
        },
      },
    },
  });
  if (!run) throw new NotFoundError('Payroll run not found');

  if (run.status === 'FINALIZED') {
    throw new ConflictError(
      'Finalized payroll cannot transition or be overwritten',
      'PAYROLL_IMMUTABLE'
    );
  }

  const allowed = ALLOWED_TRANSITIONS[run.status] ?? [];
  if (!allowed.includes(targetStatus)) {
    throw new ConflictError(
      `Invalid payroll state transition from ${run.status} to ${targetStatus}`,
      'INVALID_PAYROLL_TRANSITION'
    );
  }

  const updated = await prisma.$transaction(async (tx) => {
    const updateData: Prisma.PayrollRunUpdateInput = {
      status: targetStatus,
      ...(targetStatus === 'APPROVED'
        ? { approvedByUserId: auth.userId, approvedAt: new Date() }
        : {}),
      ...(targetStatus === 'FINALIZED'
        ? { finalizedByUserId: auth.userId, finalizedAt: new Date() }
        : {}),
    };

    const nextRun = await tx.payrollRun.update({
      where: { id: runId },
      data: updateData,
    });

    if (targetStatus === 'FINALIZED') {
      for (const item of run.items) {
        const payslipNumber = `PS-${run.payrollPeriod.code}-${item.employee.employeeCode}`;
        const existingSlip = await tx.payslip.findUnique({
          where: {
            payrollRunId_employeeId: {
              payrollRunId: run.id,
              employeeId: item.employeeId,
            },
          },
        });
        if (!existingSlip) {
          const slip = await tx.payslip.create({
            data: {
              payrollRunId: run.id,
              payrollRunItemId: item.id,
              employeeId: item.employeeId,
              payslipNumber,
              periodCode: run.payrollPeriod.code,
              payDate: run.payrollPeriod.payDate,
              currency: run.payrollPeriod.organization.currency || 'USD',
              grossPay: item.grossPay,
              totalDeductions: item.totalDeductions,
              netPay: item.netPay,
              snapshot: {
                employeeCode: item.employee.employeeCode,
                employeeName: `${item.employee.firstName} ${item.employee.lastName}`,
                periodName: run.payrollPeriod.name,
                basicSalary: item.baseSalary.toString(),
                overtimePay: item.overtimePay.toString(),
                unpaidLeaveDeduction: item.unpaidLeaveDeduction.toString(),
              },
            },
          });

          for (const e of item.earnings) {
            await tx.payslipItem.create({
              data: {
                payslipId: slip.id,
                itemType: ComponentType.EARNING,
                code: e.code,
                label: e.name,
                amount: e.amount,
              },
            });
          }
          for (const d of item.deductions) {
            await tx.payslipItem.create({
              data: {
                payslipId: slip.id,
                itemType: ComponentType.DEDUCTION,
                code: d.code,
                label: d.name,
                amount: d.amount,
              },
            });
          }
        }
      }

      await tx.payrollPeriod.update({
        where: { id: run.payrollPeriodId },
        data: { status: 'CLOSED' },
      });
    }

    await recordAuditLog(
      {
        organizationId: auth.organizationId,
        actorUserId: auth.userId,
        actorRole: auth.primaryRole,
        action: `PAYROLL_${targetStatus}`,
        resourceType: 'PAYROLL_RUN',
        resourceId: runId,
        requestId,
        beforeState: { status: run.status },
        afterState: { status: targetStatus, comment },
      },
      tx
    );

    return nextRun;
  });

  return updated;
}

export async function createAdjustment(
  auth: AuthContext,
  runId: string,
  input: {
    employeeId: string;
    adjustmentType: ComponentType;
    amount: number;
    reason: string;
  },
  requestId: string
) {
  const run = await prisma.payrollRun.findFirst({
    where: { id: runId, payrollPeriod: { organizationId: auth.organizationId } },
  });
  if (!run) throw new NotFoundError('Payroll run not found');

  const adj = await prisma.$transaction(async (tx) => {
    const created = await tx.payrollAdjustment.create({
      data: {
        payrollRunId: runId,
        employeeId: input.employeeId,
        adjustmentType: input.adjustmentType,
        amount: new Prisma.Decimal(input.amount.toFixed(2)),
        reason: input.reason,
        createdByUserId: auth.userId,
      },
    });
    await recordAuditLog(
      {
        organizationId: auth.organizationId,
        actorUserId: auth.userId,
        actorRole: auth.primaryRole,
        action: 'PAYROLL_ADJUSTMENT_CREATED',
        resourceType: 'PAYROLL_ADJUSTMENT',
        resourceId: created.id,
        requestId,
        afterState: input,
      },
      tx
    );
    return created;
  });

  return adj;
}

export async function exportMockBankFile(
  auth: AuthContext,
  runId: string,
  requestId: string
) {
  const run = await prisma.payrollRun.findFirst({
    where: { id: runId, payrollPeriod: { organizationId: auth.organizationId } },
    include: {
      payrollPeriod: true,
      items: {
        include: {
          employee: {
            include: { bankDetails: { where: { isPrimary: true }, take: 1 } },
          },
        },
      },
    },
  });
  if (!run) throw new NotFoundError('Payroll run not found');
  if (run.status !== 'APPROVED' && run.status !== 'FINALIZED') {
    throw new ConflictError('Only APPROVED or FINALIZED payroll runs can be exported');
  }

  const lines = [
    '# SYNTHETIC_MOCK_BANK_EXPORT_DO_NOT_TRANSMIT',
    'employee_code,employee_name,bank_name,account_last4,routing_code,net_pay,currency',
    ...run.items.map((item) => {
      const bank = item.employee.bankDetails[0];
      return [
        item.employee.employeeCode,
        `${item.employee.firstName} ${item.employee.lastName}`,
        bank?.bankName ?? 'MOCK_BANK',
        bank?.accountNumberLast4 ?? '0000',
        bank?.routingCode ?? 'MOCK0001',
        item.netPay.toString(),
        'USD',
      ].join(',');
    }),
  ];

  const integrationEvent = await dispatchSandboxIntegration({
    organizationId: auth.organizationId,
    provider: 'BANK_EXPORT_MOCK',
    eventType: 'PAYROLL_MOCK_BANK_EXPORT',
    idempotencyKey: `bank-export-${run.id}`,
    payload: {
      payrollRunId: run.id,
      periodCode: run.payrollPeriod.code,
      totalNet: run.totalNet.toString(),
      employeeCount: run.employeeCount,
      synthetic: true,
    },
  });

  await recordAuditLog({
    organizationId: auth.organizationId,
    actorUserId: auth.userId,
    actorRole: auth.primaryRole,
    action: 'PAYROLL_MOCK_BANK_EXPORTED',
    resourceType: 'PAYROLL_RUN',
    resourceId: run.id,
    requestId,
    afterState: { integrationEventId: integrationEvent.id, employeeCount: run.employeeCount },
  });

  return {
    filename: `peoplecore-mock-bank-${run.payrollPeriod.code}.csv`,
    synthetic: true,
    integrationEventId: integrationEvent.id,
    csvContent: lines.join('\n'),
  };
}

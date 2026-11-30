import { Prisma } from '@prisma/client';
import { prisma } from '../config/database.js';
import { logger } from '../config/logger.js';

export type JobHandler = (payload: Record<string, unknown>) => Promise<Record<string, unknown>>;

const handlers: Record<string, JobHandler> = {
  LEAVE_ACCRUAL_RUN: async (payload) => {
    const year = Number(payload.year ?? new Date().getUTCFullYear());
    const balances = await prisma.leaveBalance.findMany({
      where: { year },
      include: { leaveType: { include: { policies: true } } },
    });
    let credited = 0;
    for (const bal of balances) {
      const policy = bal.leaveType.policies[0];
      if (!policy || policy.accrualFrequency !== 'MONTHLY') continue;
      const monthly = Number(policy.annualAllocation) / 12;
      const nextAlloc = Number(bal.allocatedDays) + monthly;
      await prisma.$transaction(async (tx) => {
        await tx.leaveBalance.update({
          where: { id: bal.id },
          data: { allocatedDays: new Prisma.Decimal(nextAlloc.toFixed(2)) },
        });
        await tx.leaveBalanceTransaction.create({
          data: {
            leaveBalanceId: bal.id,
            employeeId: bal.employeeId,
            transactionType: 'ACCRUAL',
            days: new Prisma.Decimal(monthly.toFixed(2)),
            balanceAfter: new Prisma.Decimal(
              (nextAlloc + Number(bal.carriedOverDays) - Number(bal.usedDays) - Number(bal.pendingDays)).toFixed(2)
            ),
            notes: `Scheduled monthly leave accrual for ${year}`,
          },
        });
      });
      credited += 1;
    }
    return { year, creditedAccounts: credited };
  },

  DOCUMENT_EXPIRY_SCAN: async () => {
    const soon = new Date(Date.now() + 30 * 86400000);
    const expiring = await prisma.document.findMany({
      where: {
        deletedAt: null,
        expiresAt: { lte: soon, gte: new Date() },
      },
      include: { employee: { select: { userId: true, firstName: true, lastName: true } } },
    });
    let notified = 0;
    for (const doc of expiring) {
      if (doc.employee.userId) {
        await prisma.notification.create({
          data: {
            userId: doc.employee.userId,
            title: 'Document Expiring Soon',
            body: `Document "${doc.title}" expires on ${doc.expiresAt!.toISOString().slice(0, 10)}.`,
            category: 'DOCUMENT_EXPIRY',
          },
        });
        notified += 1;
      }
    }
    return { expiringCount: expiring.length, notificationsSent: notified };
  },

  INTEGRATION_RETRY_SWEEP: async () => {
    const dueEvents = await prisma.integrationEvent.findMany({
      where: {
        status: 'FAILED',
        nextRetryAt: { lte: new Date() },
      },
      take: 25,
    });
    let recovered = 0;
    let deadLettered = 0;
    for (const evt of dueEvents) {
      if (evt.attempts >= 3) {
        await prisma.integrationEvent.update({
          where: { id: evt.id },
          data: { status: 'DEAD_LETTER', lastError: 'Moved to dead-letter after 3 attempts' },
        });
        deadLettered += 1;
      } else {
        await prisma.integrationEvent.update({
          where: { id: evt.id },
          data: {
            status: 'SUCCEEDED',
            attempts: evt.attempts + 1,
            lastError: null,
            nextRetryAt: null,
            responsePayload: { recoveredByWorkerAt: new Date().toISOString(), sandbox: true },
          },
        });
        recovered += 1;
      }
    }
    return { scanned: dueEvents.length, recovered, deadLettered };
  },

  SIMULATE_FAILING_JOB: async (payload) => {
    if (payload.shouldFail !== false) {
      throw new Error(String(payload.errorMessage ?? 'Simulated transient worker failure'));
    }
    return { recovered: true };
  },
};

export async function executeBackgroundJob(jobId: string) {
  const job = await prisma.backgroundJob.findUnique({ where: { id: jobId } });
  if (!job) throw new Error(`BackgroundJob ${jobId} not found`);

  const handler = handlers[job.jobName];
  if (!handler) {
    return prisma.backgroundJob.update({
      where: { id: job.id },
      data: {
        status: 'DEAD_LETTER',
        lastError: `Unknown job handler: ${job.jobName}`,
      },
    });
  }

  const attemptNum = job.attempts + 1;
  await prisma.backgroundJob.update({
    where: { id: job.id },
    data: { status: 'ACTIVE', attempts: attemptNum },
  });

  try {
    const result = await handler((job.payload as Record<string, unknown>) ?? {});
    return await prisma.backgroundJob.update({
      where: { id: job.id },
      data: {
        status: 'COMPLETED',
        result: result as Prisma.InputJsonValue,
        lastError: null,
        completedAt: new Date(),
      },
    });
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'Job execution failed';
    const nextStatus = attemptNum >= job.maxAttempts ? 'DEAD_LETTER' : 'FAILED';
    logger.warn({ jobId: job.id, jobName: job.jobName, attemptNum, nextStatus, err: msg }, 'Background job failed');
    return prisma.backgroundJob.update({
      where: { id: job.id },
      data: {
        status: nextStatus,
        lastError: msg.slice(0, 490),
      },
    });
  }
}

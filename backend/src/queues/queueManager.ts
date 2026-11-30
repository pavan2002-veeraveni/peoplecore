import { Queue, Worker } from 'bullmq';
import { Prisma } from '@prisma/client';
import { env } from '../config/env.js';
import { prisma } from '../config/database.js';
import { getRedisConnection } from '../config/redis.js';
import { logger } from '../config/logger.js';
import { executeBackgroundJob } from '../jobs/jobRunner.service.js';

export const PEOPLECORE_QUEUE_NAME = 'peoplecore-jobs';

let bullQueue: Queue | null = null;
let bullWorker: Worker | null = null;

export function getBullQueue(): Queue | null {
  if (!env.REDIS_ENABLED) return null;
  const conn = getRedisConnection();
  if (!conn) return null;

  if (!bullQueue) {
    bullQueue = new Queue(PEOPLECORE_QUEUE_NAME, {
      connection: conn as never,
      defaultJobOptions: {
        attempts: 3,
        backoff: {
          type: 'exponential',
          delay: 2000,
        },
        removeOnComplete: 100,
        removeOnFail: 200,
      },
    });
  }
  return bullQueue;
}

export function startBullWorker(): Worker | null {
  if (!env.REDIS_ENABLED) {
    logger.info('REDIS_ENABLED=false: Background jobs use PostgreSQL durable queue mode');
    return null;
  }
  const conn = getRedisConnection();
  if (!conn) return null;

  if (!bullWorker) {
    bullWorker = new Worker(
      PEOPLECORE_QUEUE_NAME,
      async (job) => {
        const bgId = String((job.data as { backgroundJobId?: string })?.backgroundJobId ?? '');
        if (bgId) {
          const updated = await executeBackgroundJob(bgId);
          if (updated.status === 'FAILED' || updated.status === 'DEAD_LETTER') {
            throw new Error(updated.lastError ?? 'Job failed');
          }
          return updated.result;
        }
        return { skipped: true };
      },
      { connection: conn as never }
    );
    bullWorker.on('failed', (job, err) => {
      logger.error({ jobId: job?.id, err: err.message }, 'BullMQ worker job failed');
    });
  }
  return bullWorker;
}

export async function enqueueJob(params: {
  jobName: string;
  payload?: Record<string, unknown>;
  idempotencyKey?: string;
  maxAttempts?: number;
  runImmediately?: boolean;
}) {
  if (params.idempotencyKey) {
    const existing = await prisma.backgroundJob.findUnique({
      where: { idempotencyKey: params.idempotencyKey },
    });
    if (existing) {
      return { job: existing, idempotentHit: true };
    }
  }

  const jobRecord = await prisma.backgroundJob.create({
    data: {
      queueName: PEOPLECORE_QUEUE_NAME,
      jobName: params.jobName,
      idempotencyKey: params.idempotencyKey ?? null,
      payload: (params.payload ?? {}) as Prisma.InputJsonValue,
      maxAttempts: params.maxAttempts ?? 3,
      status: 'QUEUED',
    },
  });

  const q = getBullQueue();
  if (q) {
    await q.add(params.jobName, { backgroundJobId: jobRecord.id }, {
      jobId: params.idempotencyKey ?? jobRecord.id,
      attempts: params.maxAttempts ?? 3,
    });
    return { job: jobRecord, idempotentHit: false };
  }

  if (params.runImmediately !== false) {
    const executed = await executeBackgroundJob(jobRecord.id);
    return { job: executed, idempotentHit: false };
  }

  return { job: jobRecord, idempotentHit: false };
}

export async function closeQueues(): Promise<void> {
  if (bullWorker) {
    await bullWorker.close().catch(() => undefined);
    bullWorker = null;
  }
  if (bullQueue) {
    await bullQueue.close().catch(() => undefined);
    bullQueue = null;
  }
}

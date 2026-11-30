import { env } from '../config/env.js';
import { logger } from '../config/logger.js';
import { prisma } from '../config/database.js';
import { closeRedis } from '../config/redis.js';
import { closeQueues, enqueueJob, startBullWorker } from '../queues/queueManager.js';

async function bootstrapWorker() {
  logger.info({ redisEnabled: env.REDIS_ENABLED }, 'Starting PeopleCore Background Worker');
  startBullWorker();

  // Periodic sweep every 60 seconds for queued/retryable jobs & integration events
  const interval = setInterval(async () => {
    try {
      await enqueueJob({
        jobName: 'INTEGRATION_RETRY_SWEEP',
        runImmediately: true,
      });
    } catch (err) {
      logger.error({ err }, 'Periodic worker sweep failed');
    }
  }, 60000);

  const shutdown = async () => {
    clearInterval(interval);
    await closeQueues();
    await closeRedis();
    await prisma.$disconnect();
    process.exit(0);
  };

  process.on('SIGINT', shutdown);
  process.on('SIGTERM', shutdown);
}

bootstrapWorker().catch((err) => {
  logger.error({ err }, 'Worker crashed');
  process.exit(1);
});

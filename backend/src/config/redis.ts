import { Redis } from 'ioredis';
import { env } from './env.js';
import { logger } from './logger.js';

let redisClient: Redis | null = null;

export function getRedisConnection(): Redis | null {
  if (!env.REDIS_ENABLED) {
    return null;
  }
  if (!redisClient) {
    redisClient = new Redis({
      host: env.REDIS_HOST,
      port: env.REDIS_PORT,
      password: env.REDIS_PASSWORD || undefined,
      maxRetriesPerRequest: null,
      lazyConnect: true,
    });
    redisClient.on('error', (err) => {
      logger.warn({ err: err.message }, 'Redis connection error');
    });
  }
  return redisClient;
}

export async function checkRedisHealth(): Promise<'disabled' | 'ok' | 'error'> {
  if (!env.REDIS_ENABLED) return 'disabled';
  const client = getRedisConnection();
  if (!client) return 'disabled';
  try {
    if (client.status === 'wait') {
      await client.connect();
    }
    const res = await client.ping();
    return res === 'PONG' ? 'ok' : 'error';
  } catch {
    return 'error';
  }
}

export async function closeRedis(): Promise<void> {
  if (redisClient) {
    await redisClient.quit().catch(() => undefined);
    redisClient = null;
  }
}

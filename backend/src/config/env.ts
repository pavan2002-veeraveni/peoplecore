import path from 'node:path';
import dotenv from 'dotenv';
import { z } from 'zod';

dotenv.config({ path: path.resolve(process.cwd(), '../.env') });
dotenv.config();

const envSchema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  APP_NAME: z.string().default('PeopleCore HRMS'),
  API_PORT: z.coerce.number().int().positive().default(4000),
  CORS_ORIGIN: z.string().default('http://localhost:3000'),
  DATABASE_URL: z.string().min(1),
  TEST_DATABASE_URL: z.string().optional(),
  REDIS_ENABLED: z
    .string()
    .optional()
    .transform((v) => v === 'true'),
  REDIS_URL: z.string().default('redis://127.0.0.1:6379'),
  REDIS_HOST: z.string().default('127.0.0.1'),
  REDIS_PORT: z.coerce.number().int().positive().default(6379),
  REDIS_PASSWORD: z.string().optional().default(''),
  JWT_ACCESS_SECRET: z.string().min(16),
  JWT_REFRESH_SECRET: z.string().min(16),
  JWT_ACCESS_EXPIRES_IN: z.string().default('15m'),
  JWT_REFRESH_EXPIRES_DAYS: z.coerce.number().int().positive().default(7),
  COOKIE_SECURE: z
    .string()
    .optional()
    .transform((v) => v === 'true'),
  PAYROLL_ENGINE_URL: z
    .string()
    .url()
    .default('http://127.0.0.1:8001')
    .transform((u) => u.replace(/\/+$/, '')),
  ANALYTICS_SERVICE_URL: z
    .string()
    .url()
    .default('http://127.0.0.1:8002')
    .transform((u) => u.replace(/\/+$/, '')),
  INTERNAL_SERVICE_SECRET: z.string().min(16),
  DOCUMENT_STORAGE_DRIVER: z.enum(['local', 's3_mock']).default('local'),
  DOCUMENT_STORAGE_PATH: z.string().default('../.local/storage/documents'),
  DOCUMENT_MAX_FILE_SIZE_BYTES: z.coerce.number().int().positive().default(5 * 1024 * 1024),
  INTEGRATION_MODE: z.enum(['sandbox', 'live']).default('sandbox'),
  EMAIL_WEBHOOK_SECRET: z.string().default('peoplecore_sandbox_email_webhook_secret_123'),
  CALENDAR_WEBHOOK_SECRET: z.string().default('peoplecore_sandbox_calendar_webhook_secret_123'),
  BANK_EXPORT_WEBHOOK_SECRET: z.string().default('peoplecore_sandbox_bank_webhook_secret_123'),
});

const parsed = envSchema.safeParse(process.env);
if (!parsed.success) {
  console.error('Invalid environment configuration:', parsed.error.flatten().fieldErrors);
  throw new Error('Environment validation failed');
}

export const env = parsed.data;

import express from 'express';
import cookieParser from 'cookie-parser';
import cors from 'cors';
import helmet from 'helmet';
import pinoHttp from 'pino-http';
import swaggerUi from 'swagger-ui-express';
import { corsOptions } from './config/cors.js';
import { prisma } from './config/database.js';
import { env } from './config/env.js';
import { logger } from './config/logger.js';
import { checkRedisHealth } from './config/redis.js';
import { openApiSpec } from './config/swagger.js';
import { errorHandler, notFoundHandler } from './middleware/errorHandler.js';
import { globalRateLimiter } from './middleware/rateLimiter.js';
import { requestIdMiddleware } from './middleware/requestId.js';
import { sendSuccess } from './utils/apiResponse.js';

import authRoutes from './modules/auth/auth.routes.js';
import usersRoutes from './modules/users/users.routes.js';
import departmentsRoutes from './modules/departments/departments.routes.js';
import designationsRoutes from './modules/designations/designations.routes.js';
import organizationRoutes from './modules/organization/organization.routes.js';
import employeesRoutes from './modules/employees/employees.routes.js';
import onboardingRoutes from './modules/onboarding/onboarding.routes.js';
import shiftsRoutes from './modules/shifts/shifts.routes.js';
import holidaysRoutes from './modules/holidays/holidays.routes.js';
import attendanceRoutes from './modules/attendance/attendance.routes.js';
import leaveRoutes from './modules/leave/leave.routes.js';
import salaryComponentsRoutes from './modules/salary-components/salaryComponents.routes.js';
import payrollRoutes from './modules/payroll/payroll.routes.js';
import payslipsRoutes from './modules/payslips/payslips.routes.js';
import performanceRoutes from './modules/performance/performance.routes.js';
import documentsRoutes from './modules/documents/documents.routes.js';
import auditRoutes from './modules/audit/audit.routes.js';
import notificationsRoutes from './modules/notifications/notifications.routes.js';
import integrationsRoutes from './modules/integrations/integrations.routes.js';
import analyticsRoutes from './modules/analytics/analytics.routes.js';
import jobsRoutes from './jobs/jobs.routes.js';

export function createApp() {
  const app = express();

  app.set('trust proxy', 1);
  app.use(requestIdMiddleware);
  app.use(helmet());
  app.use(cors(corsOptions));
  app.use(globalRateLimiter);
  app.use(express.json({ limit: '2mb' }));
  app.use(express.urlencoded({ extended: true, limit: '2mb' }));
  app.use(cookieParser());

  if (env.NODE_ENV !== 'test') {
    app.use(
      pinoHttp({
        logger,
        genReqId: (req) => (req as express.Request).requestId ?? 'unknown',
      })
    );
  }

  // Health & readiness probes
  app.get('/health', (_req, res) => {
    return sendSuccess(res, { status: 'ok', service: 'peoplecore-backend' }, 'Healthy');
  });
  app.get('/api/v1/health', (_req, res) => {
    return sendSuccess(res, { status: 'ok', service: 'peoplecore-backend' }, 'Healthy');
  });
  app.get('/api/v1/ready', async (_req, res) => {
    let dbStatus = 'error';
    try {
      await prisma.$queryRaw`SELECT 1`;
      dbStatus = 'ok';
    } catch {
      dbStatus = 'error';
    }
    const redisStatus = await checkRedisHealth();
    const ready = dbStatus === 'ok' && (redisStatus === 'ok' || redisStatus === 'disabled');
    return res.status(ready ? 200 : 503).json({
      success: ready,
      message: ready ? 'Ready' : 'Not Ready',
      data: { database: dbStatus, redis: redisStatus },
      meta: null,
      requestId: res.locals.requestId ?? 'unknown',
    });
  });

  // OpenAPI / Swagger UI
  app.get('/api/v1/openapi.json', (_req, res) => res.json(openApiSpec));
  app.use('/api/docs', swaggerUi.serve, swaggerUi.setup(openApiSpec));

  // Domain API v1 Routes
  app.use('/api/v1/auth', authRoutes);
  app.use('/api/v1/users', usersRoutes);
  app.use('/api/v1/departments', departmentsRoutes);
  app.use('/api/v1/designations', designationsRoutes);
  app.use('/api/v1/organization', organizationRoutes);
  app.use('/api/v1/employees', employeesRoutes);
  app.use('/api/v1/onboarding', onboardingRoutes);
  app.use('/api/v1/shifts', shiftsRoutes);
  app.use('/api/v1/holidays', holidaysRoutes);
  app.use('/api/v1/attendance', attendanceRoutes);
  app.use('/api/v1/leave', leaveRoutes);
  app.use('/api/v1/salary', salaryComponentsRoutes);
  app.use('/api/v1/payroll', payrollRoutes);
  app.use('/api/v1/payslips', payslipsRoutes);
  app.use('/api/v1/performance', performanceRoutes);
  app.use('/api/v1/documents', documentsRoutes);
  app.use('/api/v1/audit', auditRoutes);
  app.use('/api/v1/notifications', notificationsRoutes);
  app.use('/api/v1/integrations', integrationsRoutes);
  app.use('/api/v1/analytics', analyticsRoutes);
  app.use('/api/v1/jobs', jobsRoutes);

  app.use(notFoundHandler);
  app.use(errorHandler);

  return app;
}

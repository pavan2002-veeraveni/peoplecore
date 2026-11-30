import { NextFunction, Request, Response } from 'express';
import { Prisma } from '@prisma/client';
import { ZodError } from 'zod';
import { AppError } from '../utils/appError.js';
import { sendError } from '../utils/apiResponse.js';
import { logger } from '../config/logger.js';

export function notFoundHandler(_req: Request, res: Response): Response {
  return sendError(res, 'API route not found', 404, 'ROUTE_NOT_FOUND');
}

export function errorHandler(
  err: unknown,
  req: Request,
  res: Response,
  _next: NextFunction
): Response {
  const requestId = req.requestId ?? 'unknown';

  if (err instanceof AppError) {
    if (err.statusCode >= 500) {
      logger.error({ err, requestId }, err.message);
    }
    return sendError(res, err.message, err.statusCode, err.code, err.errors);
  }

  if (err instanceof ZodError) {
    const formatted = err.errors.map((issue) => ({
      path: issue.path.join('.'),
      message: issue.message,
    }));
    return sendError(res, 'Validation failed', 422, 'VALIDATION_ERROR', formatted);
  }

  if (err instanceof Prisma.PrismaClientKnownRequestError) {
    if (err.code === 'P2002') {
      return sendError(
        res,
        'A record with these unique details already exists',
        409,
        'UNIQUE_CONSTRAINT_VIOLATION',
        [{ target: err.meta?.target }]
      );
    }
    if (err.code === 'P2003') {
      return sendError(
        res,
        'Referenced record does not exist or cannot be removed',
        409,
        'FOREIGN_KEY_VIOLATION'
      );
    }
    if (err.code === 'P2025') {
      return sendError(res, 'Record not found', 404, 'NOT_FOUND');
    }
  }

  logger.error({ err, requestId, path: req.originalUrl, method: req.method }, 'Unhandled error');
  return sendError(
    res,
    'An unexpected internal error occurred',
    500,
    'INTERNAL_SERVER_ERROR'
  );
}

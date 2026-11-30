import { Response } from 'express';

export interface PaginationMeta {
  page: number;
  limit: number;
  total: number;
  totalPages: number;
}

export function sendSuccess<T>(
  res: Response,
  data: T,
  message = 'Operation completed',
  statusCode = 200,
  meta: PaginationMeta | Record<string, unknown> | null = null
): Response {
  return res.status(statusCode).json({
    success: true,
    message,
    data,
    meta,
    requestId: res.locals.requestId ?? 'unknown',
  });
}

export function sendError(
  res: Response,
  message: string,
  statusCode = 400,
  code = 'ERROR',
  errors: unknown[] = []
): Response {
  return res.status(statusCode).json({
    success: false,
    message,
    code,
    errors,
    requestId: res.locals.requestId ?? 'unknown',
  });
}

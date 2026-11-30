import { NextFunction, Request, Response } from 'express';
import { AnyZodObject, ZodSchema } from 'zod';
import { ValidationError } from '../utils/appError.js';

export function validateBody<T>(schema: ZodSchema<T>) {
  return (req: Request, _res: Response, next: NextFunction): void => {
    const result = schema.safeParse(req.body);
    if (!result.success) {
      const issues = result.error.errors.map((i) => ({
        path: i.path.join('.'),
        message: i.message,
      }));
      next(new ValidationError('Request body validation failed', issues));
      return;
    }
    req.body = result.data;
    next();
  };
}

export function validateQuery<T>(schema: ZodSchema<T>) {
  return (req: Request, _res: Response, next: NextFunction): void => {
    const result = schema.safeParse(req.query);
    if (!result.success) {
      const issues = result.error.errors.map((i) => ({
        path: i.path.join('.'),
        message: i.message,
      }));
      next(new ValidationError('Query parameter validation failed', issues));
      return;
    }
    req.validatedQuery = result.data;
    next();
  };
}

export function validateParams(schema: AnyZodObject) {
  return (req: Request, _res: Response, next: NextFunction): void => {
    const result = schema.safeParse(req.params);
    if (!result.success) {
      const issues = result.error.errors.map((i) => ({
        path: i.path.join('.'),
        message: i.message,
      }));
      next(new ValidationError('Route parameter validation failed', issues));
      return;
    }
    req.params = result.data as Record<string, string>;
    next();
  };
}

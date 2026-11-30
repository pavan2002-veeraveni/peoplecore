import { NextFunction, Request, Response, Router } from 'express';
import { prisma } from '../../config/database.js';
import { authenticate } from '../../middleware/auth.js';
import { requirePermission } from '../../middleware/rbac.js';
import { validateBody, validateQuery } from '../../middleware/validate.js';
import { sendSuccess } from '../../utils/apiResponse.js';
import { param } from '../../utils/request.js';
import {
  createEmployeeSchema,
  employeeQuerySchema,
  offboardEmployeeSchema,
  updateEmployeeSchema,
  upsertBankDetailsSchema,
} from './employees.schemas.js';
import * as employeeService from './employees.service.js';

const router = Router();
router.use(authenticate);

router.get(
  '/',
  requirePermission(
    'employee:read_self',
    'employee:read_team',
    'employee:read_all',
    'employee:read_payroll_summary'
  ),
  validateQuery(employeeQuerySchema),
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const q = req.validatedQuery as never;
      const result = await employeeService.listEmployees(req.auth!, q);
      return sendSuccess(res, result.items, 'Employees retrieved', 200, result.meta);
    } catch (err) {
      next(err);
    }
  }
);

router.get(
  '/:id',
  requirePermission(
    'employee:read_self',
    'employee:read_team',
    'employee:read_all',
    'salary:read_all'
  ),
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const emp = await employeeService.getEmployeeById(
        req.auth!,
        param(req, 'id'),
        req.requestId ?? 'unknown'
      );
      return sendSuccess(res, emp, 'Employee retrieved');
    } catch (err) {
      next(err);
    }
  }
);

router.post(
  '/',
  requirePermission('employee:create'),
  validateBody(createEmployeeSchema),
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const emp = await employeeService.createEmployee(
        req.auth!,
        req.body,
        req.requestId ?? 'unknown'
      );
      return sendSuccess(res, emp, 'Employee created', 201);
    } catch (err) {
      next(err);
    }
  }
);

router.patch(
  '/:id',
  requirePermission('employee:update', 'employee:update_self_personal'),
  validateBody(updateEmployeeSchema),
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const emp = await employeeService.updateEmployee(
        req.auth!,
        param(req, 'id'),
        req.body,
        req.requestId ?? 'unknown'
      );
      return sendSuccess(res, emp, 'Employee updated');
    } catch (err) {
      next(err);
    }
  }
);

router.post(
  '/:id/offboard',
  requirePermission('employee:offboard'),
  validateBody(offboardEmployeeSchema),
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const emp = await employeeService.offboardEmployee(
        req.auth!,
        param(req, 'id'),
        req.body,
        req.requestId ?? 'unknown'
      );
      return sendSuccess(res, emp, 'Employee offboarded');
    } catch (err) {
      next(err);
    }
  }
);

router.put(
  '/:id/bank-details',
  requirePermission('salary:manage', 'employee:update_self_personal'),
  validateBody(upsertBankDetailsSchema),
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const bank = await employeeService.upsertBankDetails(
        req.auth!,
        param(req, 'id'),
        req.body,
        req.requestId ?? 'unknown'
      );
      return sendSuccess(res, bank, 'Bank details saved');
    } catch (err) {
      next(err);
    }
  }
);

router.get(
  '/:id/history',
  requirePermission('employee:read_self', 'employee:read_all'),
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      await employeeService.getEmployeeById(req.auth!, param(req, 'id'), req.requestId ?? 'unknown');
      const history = await prisma.employeeEmploymentHistory.findMany({
        where: { employeeId: param(req, 'id') },
        orderBy: { effectiveDate: 'desc' },
      });
      return sendSuccess(res, history, 'Employment history retrieved');
    } catch (err) {
      next(err);
    }
  }
);

export default router;

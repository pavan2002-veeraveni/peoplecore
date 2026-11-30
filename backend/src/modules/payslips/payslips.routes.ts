import { NextFunction, Request, Response, Router } from 'express';
import { prisma } from '../../config/database.js';
import { authenticate } from '../../middleware/auth.js';
import { requirePermission } from '../../middleware/rbac.js';
import { sendSuccess } from '../../utils/apiResponse.js';
import { ForbiddenError, NotFoundError } from '../../utils/appError.js';
import { generatePayslipPdfBuffer } from '../../utils/pdf.js';
import { param } from '../../utils/request.js';
import { recordAuditLog } from '../audit/audit.service.js';

const router = Router();
router.use(authenticate);

router.get(
  '/',
  requirePermission('payslip:read_self', 'payslip:read_all'),
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const canReadAll = req.auth!.permissions.includes('payslip:read_all');
      const payslips = await prisma.payslip.findMany({
        where: {
          employee: { organizationId: req.auth!.organizationId },
          ...(!canReadAll
            ? { employeeId: req.auth!.employeeId ?? '00000000-0000-0000-0000-000000000000' }
            : {}),
        },
        include: {
          employee: { select: { id: true, employeeCode: true, firstName: true, lastName: true } },
          items: true,
        },
        orderBy: { payDate: 'desc' },
      });
      return sendSuccess(res, payslips, 'Payslips retrieved');
    } catch (err) {
      next(err);
    }
  }
);

async function loadAuthorizedPayslip(req: Request) {
  const payslip = await prisma.payslip.findFirst({
    where: {
      id: param(req, 'id'),
      employee: { organizationId: req.auth!.organizationId },
    },
    include: {
      employee: {
        select: {
          id: true,
          employeeCode: true,
          firstName: true,
          lastName: true,
          department: { select: { name: true } },
        },
      },
      items: true,
    },
  });
  if (!payslip) throw new NotFoundError('Payslip not found');

  const isOwner = req.auth!.employeeId === payslip.employeeId;
  const canReadAll = req.auth!.permissions.includes('payslip:read_all');
  if (!isOwner && !canReadAll) {
    await recordAuditLog({
      organizationId: req.auth!.organizationId,
      actorUserId: req.auth!.userId,
      actorRole: req.auth!.primaryRole,
      action: 'PAYSLIP_IDOR_BLOCKED',
      resourceType: 'PAYSLIP',
      resourceId: payslip.id,
      requestId: req.requestId ?? 'unknown',
      ipAddress: req.ip,
      outcome: 'DENIED',
    });
    throw new ForbiddenError('Not authorized to access another employee payslip');
  }
  return payslip;
}

router.get(
  '/:id',
  requirePermission('payslip:read_self', 'payslip:read_all'),
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const payslip = await loadAuthorizedPayslip(req);
      await recordAuditLog({
        organizationId: req.auth!.organizationId,
        actorUserId: req.auth!.userId,
        actorRole: req.auth!.primaryRole,
        action: 'PAYSLIP_VIEWED',
        resourceType: 'PAYSLIP',
        resourceId: payslip.id,
        requestId: req.requestId ?? 'unknown',
        ipAddress: req.ip,
      });
      return sendSuccess(res, payslip, 'Payslip retrieved');
    } catch (err) {
      next(err);
    }
  }
);

router.get(
  '/:id/pdf',
  requirePermission('payslip:read_self', 'payslip:read_all'),
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const payslip = await loadAuthorizedPayslip(req);
      const earnings = payslip.items
        .filter((i) => i.itemType === 'EARNING')
        .map((i) => ({ label: i.label, code: i.code, amount: i.amount.toString() }));
      const deductions = payslip.items
        .filter((i) => i.itemType === 'DEDUCTION')
        .map((i) => ({ label: i.label, code: i.code, amount: i.amount.toString() }));

      const pdfBuffer = await generatePayslipPdfBuffer({
        payslipNumber: payslip.payslipNumber,
        periodCode: payslip.periodCode,
        payDate: payslip.payDate,
        currency: payslip.currency,
        employeeName: `${payslip.employee.firstName} ${payslip.employee.lastName}`,
        employeeCode: payslip.employee.employeeCode,
        departmentName: payslip.employee.department?.name,
        grossPay: payslip.grossPay.toString(),
        totalDeductions: payslip.totalDeductions.toString(),
        netPay: payslip.netPay.toString(),
        earnings,
        deductions,
      });

      await recordAuditLog({
        organizationId: req.auth!.organizationId,
        actorUserId: req.auth!.userId,
        actorRole: req.auth!.primaryRole,
        action: 'PAYSLIP_PDF_DOWNLOADED',
        resourceType: 'PAYSLIP',
        resourceId: payslip.id,
        requestId: req.requestId ?? 'unknown',
        ipAddress: req.ip,
      });

      res.setHeader('Content-Type', 'application/pdf');
      res.setHeader(
        'Content-Disposition',
        `attachment; filename="${payslip.payslipNumber}.pdf"`
      );
      return res.send(pdfBuffer);
    } catch (err) {
      next(err);
    }
  }
);

export default router;

import { Prisma } from '@prisma/client';
import { prisma } from '../../config/database.js';
import { AuthContext } from '../../types/express.js';
import { ForbiddenError, NotFoundError } from '../../utils/appError.js';
import { encryptSensitiveField, hashPassword } from '../../utils/crypto.js';
import { buildPaginationMeta } from '../../utils/pagination.js';
import { recordAuditLog } from '../audit/audit.service.js';

export async function getSubordinateEmployeeIds(managerEmployeeId: string): Promise<string[]> {
  const links = await prisma.reportingRelationship.findMany({
    where: { managerId: managerEmployeeId, effectiveTo: null },
    select: { employeeId: true },
  });
  return links.map((l) => l.employeeId);
}

export async function listEmployees(
  auth: AuthContext,
  query: {
    page: number;
    limit: number;
    search?: string;
    departmentId?: string;
    status?: string;
    sortOrder: 'asc' | 'desc';
  }
) {
  const canReadAll = auth.permissions.includes('employee:read_all');
  const canReadPayrollSummary = auth.permissions.includes('employee:read_payroll_summary');
  const canReadTeam = auth.permissions.includes('employee:read_team');

  const where: Prisma.EmployeeWhereInput = {
    organizationId: auth.organizationId,
    deletedAt: null,
    ...(query.departmentId ? { departmentId: query.departmentId } : {}),
    ...(query.status ? { employmentStatus: query.status as never } : {}),
    ...(query.search
      ? {
          OR: [
            { firstName: { contains: query.search, mode: 'insensitive' } },
            { lastName: { contains: query.search, mode: 'insensitive' } },
            { employeeCode: { contains: query.search, mode: 'insensitive' } },
            { workEmail: { contains: query.search, mode: 'insensitive' } },
          ],
        }
      : {}),
  };

  if (!canReadAll && !canReadPayrollSummary) {
    if (canReadTeam && auth.employeeId) {
      const subIds = await getSubordinateEmployeeIds(auth.employeeId);
      where.id = { in: [auth.employeeId, ...subIds] };
    } else if (auth.employeeId) {
      where.id = auth.employeeId;
    } else {
      where.id = '00000000-0000-0000-0000-000000000000';
    }
  }

  const [total, items] = await Promise.all([
    prisma.employee.count({ where }),
    prisma.employee.findMany({
      where,
      skip: (query.page - 1) * query.limit,
      take: query.limit,
      orderBy: { createdAt: query.sortOrder },
      select: {
        id: true,
        employeeCode: true,
        firstName: true,
        lastName: true,
        workEmail: true,
        employmentType: true,
        employmentStatus: true,
        hireDate: true,
        workLocation: true,
        department: { select: { id: true, code: true, name: true } },
        designation: { select: { id: true, code: true, title: true } },
        team: { select: { id: true, code: true, name: true } },
        managerLinks: {
          where: { effectiveTo: null, isPrimary: true },
          select: {
            manager: { select: { id: true, employeeCode: true, firstName: true, lastName: true } },
          },
        },
      },
    }),
  ]);

  return {
    items,
    meta: buildPaginationMeta(query.page, query.limit, total),
  };
}

export async function getEmployeeById(
  auth: AuthContext,
  employeeId: string,
  requestId: string
) {
  const employee = await prisma.employee.findFirst({
    where: {
      id: employeeId,
      organizationId: auth.organizationId,
      deletedAt: null,
    },
    include: {
      department: true,
      designation: true,
      team: true,
      addresses: true,
      contacts: true,
      emergencyContacts: true,
      employmentHistory: { orderBy: { effectiveDate: 'desc' } },
      managerLinks: {
        where: { effectiveTo: null },
        include: {
          manager: { select: { id: true, employeeCode: true, firstName: true, lastName: true } },
        },
      },
      bankDetails: {
        select: {
          id: true,
          bankName: true,
          accountHolderName: true,
          accountNumberLast4: true,
          routingCode: true,
          isPrimary: true,
        },
      },
      salaryAssignments: {
        where: { isActive: true },
        include: { salaryStructure: { include: { components: true } } },
      },
    },
  });

  if (!employee) throw new NotFoundError('Employee not found');

  const isSelf = auth.employeeId === employee.id;
  const canReadAll = auth.permissions.includes('employee:read_all');
  const canReadSalary = auth.permissions.includes('salary:read_all');
  const canReadTeam = auth.permissions.includes('employee:read_team');

  let isDirectManager = false;
  if (canReadTeam && auth.employeeId) {
    const subIds = await getSubordinateEmployeeIds(auth.employeeId);
    isDirectManager = subIds.includes(employee.id);
  }

  if (!isSelf && !canReadAll && !canReadSalary && !isDirectManager) {
    await recordAuditLog({
      organizationId: auth.organizationId,
      actorUserId: auth.userId,
      actorRole: auth.primaryRole,
      action: 'EMPLOYEE_IDOR_BLOCKED',
      resourceType: 'EMPLOYEE',
      resourceId: employeeId,
      requestId,
      outcome: 'DENIED',
    });
    throw new ForbiddenError('Not authorized to view this employee profile');
  }

  // Strict salary & bank field restriction:
  // Managers and HR Officers without salary:read_all NEVER see salaryAssignments or bankDetails of others!
  const allowSalaryFields = isSelf || canReadSalary;
  const allowBankSummary = isSelf || canReadSalary;

  return {
    ...employee,
    salaryAssignments: allowSalaryFields ? employee.salaryAssignments : undefined,
    bankDetails: allowBankSummary ? employee.bankDetails : undefined,
  };
}

export async function createEmployee(
  auth: AuthContext,
  input: Record<string, unknown>,
  requestId: string
) {
  const created = await prisma.$transaction(async (tx) => {
    let linkedUserId: string | null = null;
    if (input.createUserAccount) {
      const pw = String(input.initialPassword || 'PeopleCore@2026');
      const passwordHash = await hashPassword(pw);
      const empRole = await tx.role.findUnique({ where: { name: 'EMPLOYEE' } });
      const user = await tx.user.create({
        data: {
          organizationId: auth.organizationId,
          email: String(input.workEmail),
          passwordHash,
          isActive: true,
        },
      });
      if (empRole) {
        await tx.userRole.create({ data: { userId: user.id, roleId: empRole.id } });
      }
      linkedUserId = user.id;
    }

    const employee = await tx.employee.create({
      data: {
        organizationId: auth.organizationId,
        userId: linkedUserId,
        employeeCode: String(input.employeeCode),
        firstName: String(input.firstName),
        lastName: String(input.lastName),
        workEmail: String(input.workEmail),
        personalEmail: input.personalEmail ? String(input.personalEmail) : null,
        phone: input.phone ? String(input.phone) : null,
        dateOfBirth: input.dateOfBirth ? (input.dateOfBirth as Date) : null,
        departmentId: input.departmentId ? String(input.departmentId) : null,
        designationId: input.designationId ? String(input.designationId) : null,
        teamId: input.teamId ? String(input.teamId) : null,
        employmentType: input.employmentType as never,
        employmentStatus: input.employmentStatus as never,
        hireDate: input.hireDate as Date,
        workLocation: input.workLocation ? String(input.workLocation) : null,
      },
    });

    if (input.managerId) {
      await tx.reportingRelationship.create({
        data: {
          employeeId: employee.id,
          managerId: String(input.managerId),
          isPrimary: true,
          effectiveFrom: input.hireDate as Date,
        },
      });
    }

    await tx.employeeEmploymentHistory.create({
      data: {
        employeeId: employee.id,
        changeType: 'HIRED',
        newStatus: employee.employmentStatus,
        effectiveDate: employee.hireDate,
        notes: 'Initial hire record created',
        changedByUserId: auth.userId,
      },
    });

    // Provision default annual leave balances for current year
    const currentYear = new Date().getUTCFullYear();
    const policies = await tx.leavePolicy.findMany({
      where: { organizationId: auth.organizationId },
    });
    for (const policy of policies) {
      await tx.leaveBalance.create({
        data: {
          employeeId: employee.id,
          leaveTypeId: policy.leaveTypeId,
          year: currentYear,
          allocatedDays: policy.annualAllocation,
        },
      });
    }

    // Optional onboarding assignment
    if (input.onboardingTemplateId) {
      const template = await tx.onboardingTemplate.findFirst({
        where: { id: String(input.onboardingTemplateId), organizationId: auth.organizationId },
        include: { tasks: { orderBy: { sortOrder: 'asc' } } },
      });
      if (template) {
        const ob = await tx.employeeOnboarding.create({
          data: {
            employeeId: employee.id,
            templateId: template.id,
            joiningDate: employee.hireDate,
            status: 'IN_PROGRESS',
          },
        });
        for (const task of template.tasks) {
          const due = new Date(employee.hireDate);
          due.setUTCDate(due.getUTCDate() + task.dueOffsetDays);
          await tx.onboardingTaskAssignment.create({
            data: {
              employeeOnboardingId: ob.id,
              taskId: task.id,
              title: task.title,
              category: task.category,
              dueDate: due,
              status: 'PENDING',
            },
          });
        }
      }
    }

    await recordAuditLog(
      {
        organizationId: auth.organizationId,
        actorUserId: auth.userId,
        actorRole: auth.primaryRole,
        action: 'EMPLOYEE_CREATED',
        resourceType: 'EMPLOYEE',
        resourceId: employee.id,
        requestId,
        afterState: {
          employeeCode: employee.employeeCode,
          workEmail: employee.workEmail,
          employmentStatus: employee.employmentStatus,
        },
      },
      tx
    );

    return employee;
  });

  return created;
}

export async function updateEmployee(
  auth: AuthContext,
  employeeId: string,
  input: Record<string, unknown>,
  requestId: string
) {
  const existing = await prisma.employee.findFirst({
    where: { id: employeeId, organizationId: auth.organizationId, deletedAt: null },
  });
  if (!existing) throw new NotFoundError('Employee not found');

  const isHrUpdate = auth.permissions.includes('employee:update');
  const isSelfUpdate =
    auth.employeeId === employeeId &&
    auth.permissions.includes('employee:update_self_personal');

  if (!isHrUpdate && !isSelfUpdate) {
    throw new ForbiddenError('Not authorized to modify this employee');
  }

  // Employees updating themselves can only modify permitted personal fields
  const allowedData: Prisma.EmployeeUpdateInput = isHrUpdate
    ? {
        ...(input.firstName !== undefined ? { firstName: String(input.firstName) } : {}),
        ...(input.lastName !== undefined ? { lastName: String(input.lastName) } : {}),
        ...(input.personalEmail !== undefined
          ? { personalEmail: input.personalEmail ? String(input.personalEmail) : null }
          : {}),
        ...(input.phone !== undefined ? { phone: input.phone ? String(input.phone) : null } : {}),
        ...(input.departmentId !== undefined
          ? { department: input.departmentId ? { connect: { id: String(input.departmentId) } } : { disconnect: true } }
          : {}),
        ...(input.designationId !== undefined
          ? { designation: input.designationId ? { connect: { id: String(input.designationId) } } : { disconnect: true } }
          : {}),
        ...(input.teamId !== undefined
          ? { team: input.teamId ? { connect: { id: String(input.teamId) } } : { disconnect: true } }
          : {}),
        ...(input.employmentType !== undefined ? { employmentType: input.employmentType as never } : {}),
        ...(input.employmentStatus !== undefined ? { employmentStatus: input.employmentStatus as never } : {}),
        ...(input.workLocation !== undefined
          ? { workLocation: input.workLocation ? String(input.workLocation) : null }
          : {}),
      }
    : {
        ...(input.personalEmail !== undefined
          ? { personalEmail: input.personalEmail ? String(input.personalEmail) : null }
          : {}),
        ...(input.phone !== undefined ? { phone: input.phone ? String(input.phone) : null } : {}),
      };

  const updated = await prisma.$transaction(async (tx) => {
    const emp = await tx.employee.update({
      where: { id: employeeId },
      data: allowedData,
    });

    if (input.address && typeof input.address === 'object') {
      const addr = input.address as Record<string, string>;
      await tx.employeeAddress.deleteMany({ where: { employeeId, isPrimary: true } });
      await tx.employeeAddress.create({
        data: {
          employeeId,
          line1: addr.line1 ?? '',
          line2: addr.line2,
          city: addr.city ?? '',
          state: addr.state,
          postalCode: addr.postalCode,
          country: addr.country ?? '',
          isPrimary: true,
        },
      });
    }

    if (input.emergencyContact && typeof input.emergencyContact === 'object') {
      const ec = input.emergencyContact as Record<string, string>;
      await tx.employeeEmergencyContact.create({
        data: {
          employeeId,
          name: ec.name ?? '',
          relationship: ec.relationship ?? '',
          phone: ec.phone ?? '',
          email: ec.email,
        },
      });
    }

    if (isHrUpdate && input.employmentStatus && input.employmentStatus !== existing.employmentStatus) {
      await tx.employeeEmploymentHistory.create({
        data: {
          employeeId,
          changeType: 'STATUS_CHANGE',
          previousStatus: existing.employmentStatus,
          newStatus: input.employmentStatus as never,
          effectiveDate: new Date(),
          notes: 'Employment status updated',
          changedByUserId: auth.userId,
        },
      });
    }

    await recordAuditLog(
      {
        organizationId: auth.organizationId,
        actorUserId: auth.userId,
        actorRole: auth.primaryRole,
        action: 'EMPLOYEE_UPDATED',
        resourceType: 'EMPLOYEE',
        resourceId: employeeId,
        requestId,
        beforeState: {
          firstName: existing.firstName,
          lastName: existing.lastName,
          employmentStatus: existing.employmentStatus,
          phone: existing.phone,
        },
        afterState: {
          firstName: emp.firstName,
          lastName: emp.lastName,
          employmentStatus: emp.employmentStatus,
          phone: emp.phone,
        },
      },
      tx
    );
    return emp;
  });

  return updated;
}

export async function offboardEmployee(
  auth: AuthContext,
  employeeId: string,
  input: { terminationDate: Date; notes: string; disableUserAccount: boolean },
  requestId: string
) {
  const existing = await prisma.employee.findFirst({
    where: { id: employeeId, organizationId: auth.organizationId, deletedAt: null },
  });
  if (!existing) throw new NotFoundError('Employee not found');

  const updated = await prisma.$transaction(async (tx) => {
    const emp = await tx.employee.update({
      where: { id: employeeId },
      data: {
        employmentStatus: 'TERMINATED',
        terminationDate: input.terminationDate,
      },
    });
    await tx.employeeEmploymentHistory.create({
      data: {
        employeeId,
        changeType: 'OFFBOARDING',
        previousStatus: existing.employmentStatus,
        newStatus: 'TERMINATED',
        effectiveDate: input.terminationDate,
        notes: input.notes,
        changedByUserId: auth.userId,
      },
    });
    if (input.disableUserAccount && existing.userId) {
      await tx.user.update({
        where: { id: existing.userId },
        data: { isActive: false },
      });
      await tx.refreshToken.updateMany({
        where: { userId: existing.userId, revokedAt: null },
        data: { revokedAt: new Date() },
      });
    }
    await recordAuditLog(
      {
        organizationId: auth.organizationId,
        actorUserId: auth.userId,
        actorRole: auth.primaryRole,
        action: 'EMPLOYEE_OFFBOARDED',
        resourceType: 'EMPLOYEE',
        resourceId: employeeId,
        requestId,
        beforeState: { employmentStatus: existing.employmentStatus },
        afterState: { employmentStatus: 'TERMINATED', terminationDate: input.terminationDate },
      },
      tx
    );
    return emp;
  });

  return updated;
}

export async function upsertBankDetails(
  auth: AuthContext,
  employeeId: string,
  input: { bankName: string; accountHolderName: string; accountNumber: string; routingCode: string },
  requestId: string
) {
  const employee = await prisma.employee.findFirst({
    where: { id: employeeId, organizationId: auth.organizationId, deletedAt: null },
  });
  if (!employee) throw new NotFoundError('Employee not found');

  const isSelf = auth.employeeId === employeeId;
  const canManageSalary = auth.permissions.includes('salary:manage');
  if (!isSelf && !canManageSalary) {
    throw new ForbiddenError('Not authorized to update bank details');
  }

  const last4 = input.accountNumber.slice(-4);
  const enc = encryptSensitiveField(input.accountNumber);

  const bank = await prisma.$transaction(async (tx) => {
    await tx.employeeBankDetail.updateMany({
      where: { employeeId, isPrimary: true },
      data: { isPrimary: false },
    });
    const created = await tx.employeeBankDetail.create({
      data: {
        employeeId,
        bankName: input.bankName,
        accountHolderName: input.accountHolderName,
        accountNumberLast4: last4,
        accountNumberEnc: enc,
        routingCode: input.routingCode,
        isPrimary: true,
      },
      select: {
        id: true,
        bankName: true,
        accountHolderName: true,
        accountNumberLast4: true,
        routingCode: true,
        isPrimary: true,
      },
    });
    await recordAuditLog(
      {
        organizationId: auth.organizationId,
        actorUserId: auth.userId,
        actorRole: auth.primaryRole,
        action: 'EMPLOYEE_BANK_UPDATED',
        resourceType: 'EMPLOYEE',
        resourceId: employeeId,
        requestId,
        afterState: { bankName: input.bankName, last4 },
      },
      tx
    );
    return created;
  });

  return bank;
}

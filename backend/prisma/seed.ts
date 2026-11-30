import path from 'node:path';
import dotenv from 'dotenv';
import {
  CalculationType,
  ComponentType,
  EmploymentStatus,
  EmploymentType,
  Prisma,
  PrismaClient,
  RoleName,
} from '@prisma/client';
import { ALL_PERMISSIONS, ROLE_PERMISSION_MAP } from '../src/config/permissions.js';
import { encryptSensitiveField, hashPassword } from '../src/utils/crypto.js';

dotenv.config({ path: path.resolve(process.cwd(), '../.env') });

const prisma = new PrismaClient();

export async function seedDatabase(targetPrisma: PrismaClient = prisma) {
  // 1. Organization
  const org = await targetPrisma.organization.upsert({
    where: { code: 'PEOPLECORE-SYNTH' },
    update: {},
    create: {
      name: 'PeopleCore Synthetic Enterprises',
      code: 'PEOPLECORE-SYNTH',
      timezone: 'America/New_York',
      currency: 'USD',
      workWeekDays: [1, 2, 3, 4, 5],
      settings: {
        payrollPolicy: {
          rounding_precision: 2,
          rounding_mode: 'ROUND_HALF_UP',
          overtime_multiplier: '1.50',
          standard_hours_per_day: '8.00',
        },
        syntheticDataset: true,
      },
    },
  });

  // 2. Permissions & Roles
  for (const perm of ALL_PERMISSIONS) {
    await targetPrisma.permission.upsert({
      where: { code: perm.code },
      update: { module: perm.module, description: perm.description },
      create: perm,
    });
  }
  const allPerms = await targetPrisma.permission.findMany();
  const permByCode = new Map(allPerms.map((p) => [p.code, p.id]));

  const roleMap = new Map<RoleName, string>();
  const roleDescriptions: Record<RoleName, string> = {
    EMPLOYEE: 'Standard employee self-service role',
    MANAGER: 'Team manager with attendance, leave approval, and review access',
    HR_OFFICER: 'HR lifecycle, onboarding, shifts, policies, and documents officer',
    PAYROLL_SPECIALIST: 'Compensation, payroll runs, approvals, and payslips specialist',
    ADMINISTRATOR: 'System, user, role, audit, and integration administrator',
  };

  for (const roleName of Object.keys(ROLE_PERMISSION_MAP) as RoleName[]) {
    const role = await targetPrisma.role.upsert({
      where: { name: roleName },
      update: { description: roleDescriptions[roleName] },
      create: { name: roleName, description: roleDescriptions[roleName] },
    });
    roleMap.set(roleName, role.id);

    await targetPrisma.rolePermission.deleteMany({ where: { roleId: role.id } });
    for (const permCode of ROLE_PERMISSION_MAP[roleName]) {
      const permId = permByCode.get(permCode);
      if (permId) {
        await targetPrisma.rolePermission.create({
          data: { roleId: role.id, permissionId: permId },
        });
      }
    }
  }

  // 3. Departments, Designations & Teams
  const deptSpecs = [
    { code: 'ENG', name: 'Engineering', description: 'Platform and product engineering' },
    { code: 'HR', name: 'Human Resources', description: 'People operations and talent' },
    { code: 'FIN', name: 'Finance & Payroll', description: 'Payroll and financial controls' },
    { code: 'OPS', name: 'Operations', description: '24x7 support and infrastructure operations' },
    { code: 'SEC', name: 'IT & Security', description: 'Enterprise security and governance' },
  ];
  const depts = new Map<string, string>();
  for (const d of deptSpecs) {
    const dept = await targetPrisma.department.upsert({
      where: { organizationId_code: { organizationId: org.id, code: d.code } },
      update: { name: d.name },
      create: { organizationId: org.id, ...d },
    });
    depts.set(d.code, dept.id);
  }

  const desigSpecs = [
    { code: 'SWE', title: 'Software Engineer', level: 3 },
    { code: 'EM', title: 'Engineering Manager', level: 5 },
    { code: 'HR_SPEC', title: 'HR Operations Officer', level: 4 },
    { code: 'PAY_SPEC', title: 'Payroll Specialist', level: 4 },
    { code: 'SYS_ADMIN', title: 'Platform Administrator', level: 5 },
    { code: 'OPS_ENG', title: 'Night Shift Operations Analyst', level: 3 },
  ];
  const desigs = new Map<string, string>();
  for (const d of desigSpecs) {
    const des = await targetPrisma.designation.upsert({
      where: { organizationId_code: { organizationId: org.id, code: d.code } },
      update: { title: d.title, level: d.level },
      create: { organizationId: org.id, ...d },
    });
    desigs.set(d.code, des.id);
  }

  const teamCore = await targetPrisma.team.upsert({
    where: { organizationId_code: { organizationId: org.id, code: 'CORE-PLAT' } },
    update: {},
    create: {
      organizationId: org.id,
      departmentId: depts.get('ENG')!,
      code: 'CORE-PLAT',
      name: 'Core Platform Team',
    },
  });

  // 4. Users & Employees (all 5 roles + additional synthetic employees)
  const demoPasswordHash = await hashPassword('PeopleCore@2026');
  const employeeSpecs: Array<{
    code: string;
    first: string;
    last: string;
    email: string;
    role: RoleName;
    dept: string;
    desig: string;
    status: EmploymentStatus;
    type: EmploymentType;
    hireDate: string;
    baseSalary: string;
    managerCode?: string;
    teamId?: string;
  }> = [
    {
      code: 'EMP-1001',
      first: 'Elena',
      last: 'Vance',
      email: 'admin@peoplecore.local',
      role: 'ADMINISTRATOR',
      dept: 'SEC',
      desig: 'SYS_ADMIN',
      status: 'ACTIVE',
      type: 'FULL_TIME',
      hireDate: '2024-02-01',
      baseSalary: '9000.00',
    },
    {
      code: 'EMP-1002',
      first: 'Marcus',
      last: 'Chen',
      email: 'hr@peoplecore.local',
      role: 'HR_OFFICER',
      dept: 'HR',
      desig: 'HR_SPEC',
      status: 'ACTIVE',
      type: 'FULL_TIME',
      hireDate: '2024-03-15',
      baseSalary: '6500.00',
    },
    {
      code: 'EMP-1003',
      first: 'Priya',
      last: 'Nair',
      email: 'payroll@peoplecore.local',
      role: 'PAYROLL_SPECIALIST',
      dept: 'FIN',
      desig: 'PAY_SPEC',
      status: 'ACTIVE',
      type: 'FULL_TIME',
      hireDate: '2024-04-10',
      baseSalary: '7200.00',
    },
    {
      code: 'EMP-1004',
      first: 'David',
      last: 'Miller',
      email: 'manager@peoplecore.local',
      role: 'MANAGER',
      dept: 'ENG',
      desig: 'EM',
      status: 'ACTIVE',
      type: 'FULL_TIME',
      hireDate: '2024-05-01',
      baseSalary: '8500.00',
      teamId: teamCore.id,
    },
    {
      code: 'EMP-1005',
      first: 'Aisha',
      last: 'Patel',
      email: 'employee@peoplecore.local',
      role: 'EMPLOYEE',
      dept: 'ENG',
      desig: 'SWE',
      status: 'ACTIVE',
      type: 'FULL_TIME',
      hireDate: '2025-01-10',
      baseSalary: '6000.00',
      managerCode: 'EMP-1004',
      teamId: teamCore.id,
    },
    {
      code: 'EMP-1006',
      first: 'Lucas',
      last: 'Romero',
      email: 'lucas.romero@peoplecore.local',
      role: 'EMPLOYEE',
      dept: 'ENG',
      desig: 'SWE',
      status: 'ACTIVE',
      type: 'FULL_TIME',
      hireDate: '2025-06-15',
      baseSalary: '5800.00',
      managerCode: 'EMP-1004',
      teamId: teamCore.id,
    },
    {
      code: 'EMP-1007',
      first: 'Hannah',
      last: 'Kim',
      email: 'hannah.kim@peoplecore.local',
      role: 'EMPLOYEE',
      dept: 'OPS',
      desig: 'OPS_ENG',
      status: 'ACTIVE',
      type: 'FULL_TIME',
      hireDate: '2026-11-02',
      baseSalary: '5200.00',
      managerCode: 'EMP-1004',
    },
    {
      code: 'EMP-1008',
      first: 'Noah',
      last: 'Bennett',
      email: 'noah.bennett@peoplecore.local',
      role: 'EMPLOYEE',
      dept: 'OPS',
      desig: 'OPS_ENG',
      status: 'ONBOARDING',
      type: 'CONTRACT',
      hireDate: '2026-11-20',
      baseSalary: '4800.00',
      managerCode: 'EMP-1004',
    },
  ];

  const empByCode = new Map<string, string>();
  const userByCode = new Map<string, string>();

  for (const spec of employeeSpecs) {
    const user = await targetPrisma.user.upsert({
      where: { email: spec.email },
      update: { isActive: true },
      create: {
        organizationId: org.id,
        email: spec.email,
        passwordHash: demoPasswordHash,
        isActive: true,
      },
    });
    userByCode.set(spec.code, user.id);

    await targetPrisma.userRole.upsert({
      where: { userId_roleId: { userId: user.id, roleId: roleMap.get(spec.role)! } },
      update: {},
      create: { userId: user.id, roleId: roleMap.get(spec.role)! },
    });

    const emp = await targetPrisma.employee.upsert({
      where: { organizationId_employeeCode: { organizationId: org.id, employeeCode: spec.code } },
      update: {},
      create: {
        organizationId: org.id,
        userId: user.id,
        employeeCode: spec.code,
        firstName: spec.first,
        lastName: spec.last,
        workEmail: spec.email,
        phone: '+1-555-0100',
        departmentId: depts.get(spec.dept)!,
        designationId: desigs.get(spec.desig)!,
        teamId: spec.teamId ?? null,
        employmentType: spec.type,
        employmentStatus: spec.status,
        hireDate: new Date(`${spec.hireDate}T00:00:00.000Z`),
        workLocation: 'New York HQ',
      },
    });
    empByCode.set(spec.code, emp.id);

    const existingHist = await targetPrisma.employeeEmploymentHistory.count({
      where: { employeeId: emp.id },
    });
    if (existingHist === 0) {
      await targetPrisma.employeeEmploymentHistory.create({
        data: {
          employeeId: emp.id,
          changeType: 'HIRED',
          newStatus: spec.status,
          departmentName: spec.dept,
          effectiveDate: new Date(`${spec.hireDate}T00:00:00.000Z`),
          notes: 'Synthetic seed hire record',
        },
      });
    }

    const existingBank = await targetPrisma.employeeBankDetail.count({
      where: { employeeId: emp.id },
    });
    if (existingBank === 0) {
      const acct = `99001122${spec.code.slice(-4)}`;
      await targetPrisma.employeeBankDetail.create({
        data: {
          employeeId: emp.id,
          bankName: 'PeopleCore Synthetic Bank',
          accountHolderName: `${spec.first} ${spec.last}`,
          accountNumberLast4: acct.slice(-4),
          accountNumberEnc: encryptSensitiveField(acct),
          routingCode: 'PCOR0001',
          isPrimary: true,
        },
      });
    }
  }

  for (const spec of employeeSpecs) {
    if (!spec.managerCode) continue;
    const empId = empByCode.get(spec.code)!;
    const mgrId = empByCode.get(spec.managerCode)!;
    await targetPrisma.reportingRelationship.upsert({
      where: {
        employeeId_managerId_effectiveFrom: {
          employeeId: empId,
          managerId: mgrId,
          effectiveFrom: new Date(`${spec.hireDate}T00:00:00.000Z`),
        },
      },
      update: {},
      create: {
        employeeId: empId,
        managerId: mgrId,
        isPrimary: true,
        effectiveFrom: new Date(`${spec.hireDate}T00:00:00.000Z`),
      },
    });
  }

  // 5. Onboarding Template & Assignment for Noah (EMP-1008)
  const obTemplate = await targetPrisma.onboardingTemplate.create({
    data: {
      organizationId: org.id,
      name: 'Standard Employee Onboarding',
      description: 'Default compliance, IT setup, and orientation checklist',
      isDefault: true,
      tasks: {
        create: [
          { title: 'Submit ID & Tax Forms', category: 'COMPLIANCE', dueOffsetDays: 2, sortOrder: 1 },
          { title: 'Provision Workstation & VPN', category: 'IT', dueOffsetDays: 1, sortOrder: 2 },
          { title: 'Complete Security Training', category: 'SECURITY', dueOffsetDays: 7, sortOrder: 3 },
        ],
      },
    },
    include: { tasks: true },
  }).catch(async () => {
    return (await targetPrisma.onboardingTemplate.findFirst({
      where: { organizationId: org.id },
      include: { tasks: true },
    }))!;
  });

  const noahId = empByCode.get('EMP-1008')!;
  if ((await targetPrisma.employeeOnboarding.count({ where: { employeeId: noahId } })) === 0) {
    await targetPrisma.employeeOnboarding.create({
      data: {
        employeeId: noahId,
        templateId: obTemplate.id,
        joiningDate: new Date('2026-11-20T00:00:00.000Z'),
        status: 'IN_PROGRESS',
        taskAssignments: {
          create: obTemplate.tasks.map((t, i) => ({
            taskId: t.id,
            title: t.title,
            category: t.category,
            dueDate: new Date(`2026-11-${21 + i}T00:00:00.000Z`),
            status: i === 0 ? 'COMPLETED' : 'PENDING',
            completedAt: i === 0 ? new Date() : null,
          })),
        },
      },
    });
  }

  // 6. Shifts (Day + Overnight) & Holidays
  const dayShift = await targetPrisma.shift.upsert({
    where: { organizationId_code: { organizationId: org.id, code: 'DAY-STD' } },
    update: {},
    create: {
      organizationId: org.id,
      code: 'DAY-STD',
      name: 'Standard Day Shift (09:00 - 17:30)',
      startTime: '09:00',
      endTime: '17:30',
      isOvernight: false,
      graceMinutes: 15,
      standardWorkMinutes: 480,
      overtimeThresholdMinutes: 480,
      breaks: { create: [{ name: 'Lunch Break', durationMinutes: 30, isPaid: false }] },
    },
  });

  const nightShift = await targetPrisma.shift.upsert({
    where: { organizationId_code: { organizationId: org.id, code: 'NIGHT-OPS' } },
    update: {},
    create: {
      organizationId: org.id,
      code: 'NIGHT-OPS',
      name: 'Overnight Operations Shift (22:00 - 06:00)',
      startTime: '22:00',
      endTime: '06:00',
      isOvernight: true,
      isRotational: true,
      graceMinutes: 15,
      standardWorkMinutes: 450,
      overtimeThresholdMinutes: 450,
      breaks: { create: [{ name: 'Midnight Break', durationMinutes: 30, isPaid: false }] },
    },
  });

  for (const spec of employeeSpecs) {
    const eId = empByCode.get(spec.code)!;
    if ((await targetPrisma.shiftAssignment.count({ where: { employeeId: eId } })) === 0) {
      await targetPrisma.shiftAssignment.create({
        data: {
          employeeId: eId,
          shiftId: spec.dept === 'OPS' ? nightShift.id : dayShift.id,
          effectiveFrom: new Date('2026-01-01T00:00:00.000Z'),
        },
      });
    }
  }

  const cal2026 = await targetPrisma.holidayCalendar.upsert({
    where: {
      organizationId_year_name: {
        organizationId: org.id,
        year: 2026,
        name: '2026 Organization Calendar',
      },
    },
    update: {},
    create: {
      organizationId: org.id,
      year: 2026,
      name: '2026 Organization Calendar',
      isDefault: true,
    },
  });

  for (const h of [
    { date: '2026-01-01', name: 'New Year Day' },
    { date: '2026-07-04', name: 'Independence Day' },
    { date: '2026-12-25', name: 'Winter Holiday' },
  ]) {
    await targetPrisma.holiday.upsert({
      where: {
        calendarId_holidayDate: {
          calendarId: cal2026.id,
          holidayDate: new Date(`${h.date}T00:00:00.000Z`),
        },
      },
      update: {},
      create: {
        calendarId: cal2026.id,
        holidayDate: new Date(`${h.date}T00:00:00.000Z`),
        name: h.name,
      },
    });
  }

  // 7. Leave Types, Policies & 2026 Balances
  const leaveSpecs = [
    { code: 'CL', name: 'Casual Leave', isPaid: true, annual: 12, freq: 'ANNUAL', levels: 1 },
    { code: 'SL', name: 'Sick Leave', isPaid: true, annual: 10, freq: 'ANNUAL', levels: 1 },
    { code: 'EL', name: 'Earned Leave', isPaid: true, annual: 18, freq: 'MONTHLY', levels: 1 },
    { code: 'UL', name: 'Unpaid Leave', isPaid: false, annual: 30, freq: 'ANNUAL', levels: 1 },
  ];
  const leaveTypeMap = new Map<string, string>();
  for (const lt of leaveSpecs) {
    const createdLt = await targetPrisma.leaveType.upsert({
      where: { organizationId_code: { organizationId: org.id, code: lt.code } },
      update: {},
      create: {
        organizationId: org.id,
        code: lt.code,
        name: lt.name,
        isPaid: lt.isPaid,
      },
    });
    leaveTypeMap.set(lt.code, createdLt.id);

    await targetPrisma.leavePolicy.upsert({
      where: {
        organizationId_leaveTypeId: {
          organizationId: org.id,
          leaveTypeId: createdLt.id,
        },
      },
      update: {},
      create: {
        organizationId: org.id,
        leaveTypeId: createdLt.id,
        annualAllocation: new Prisma.Decimal(lt.annual.toFixed(2)),
        accrualFrequency: lt.freq,
        maxCarryForward: new Prisma.Decimal('5.00'),
        allowNegativeBalance: !lt.isPaid,
        approvalLevels: lt.levels,
      },
    });

    for (const empId of empByCode.values()) {
      await targetPrisma.leaveBalance.upsert({
        where: {
          employeeId_leaveTypeId_year: {
            employeeId: empId,
            leaveTypeId: createdLt.id,
            year: 2026,
          },
        },
        update: {},
        create: {
          employeeId: empId,
          leaveTypeId: createdLt.id,
          year: 2026,
          allocatedDays: new Prisma.Decimal(lt.annual.toFixed(2)),
        },
      });
    }
  }

  // 8. Sample Attendance & Pending Leave Request for Manager Demo
  const aishaId = empByCode.get('EMP-1005')!;
  const lucasId = empByCode.get('EMP-1006')!;
  if ((await targetPrisma.attendanceRecord.count({ where: { employeeId: aishaId } })) === 0) {
    await targetPrisma.attendanceRecord.createMany({
      data: [
        {
          employeeId: aishaId,
          shiftId: dayShift.id,
          attendanceDate: new Date('2026-11-26T00:00:00.000Z'),
          clockInAt: new Date('2026-11-26T14:02:00.000Z'),
          clockOutAt: new Date('2026-11-26T22:45:00.000Z'),
          breakMinutes: 30,
          workedMinutes: 493,
          overtimeMinutes: 13,
          status: 'PRESENT',
        },
        {
          employeeId: lucasId,
          shiftId: dayShift.id,
          attendanceDate: new Date('2026-11-26T00:00:00.000Z'),
          clockInAt: new Date('2026-11-26T14:30:00.000Z'),
          clockOutAt: new Date('2026-11-26T22:30:00.000Z'),
          breakMinutes: 30,
          workedMinutes: 450,
          lateMinutes: 30,
          status: 'LATE',
        },
      ],
    });
  }

  // 9. Salary Structure & Employee Salary Assignments
  const stdStructure = await targetPrisma.salaryStructure.upsert({
    where: { organizationId_code: { organizationId: org.id, code: 'STD-CORP-2026' } },
    update: {},
    create: {
      organizationId: org.id,
      code: 'STD-CORP-2026',
      name: 'Standard Salaried Structure (Synthetic)',
      description: 'Basic + 40% HRA + $500 Special Allowance - $200 Health - 5% Retirement',
      components: {
        create: [
          {
            code: 'HRA',
            name: 'House Rent Allowance',
            componentType: ComponentType.EARNING,
            calculationType: CalculationType.PERCENTAGE_OF_BASIC,
            percentage: new Prisma.Decimal('40.0000'),
            sortOrder: 1,
          },
          {
            code: 'SPECIAL',
            name: 'Special Allowance',
            componentType: ComponentType.EARNING,
            calculationType: CalculationType.FIXED,
            defaultAmount: new Prisma.Decimal('500.00'),
            sortOrder: 2,
          },
          {
            code: 'HEALTH_INS',
            name: 'Health Plan Deduction',
            componentType: ComponentType.DEDUCTION,
            calculationType: CalculationType.FIXED,
            defaultAmount: new Prisma.Decimal('200.00'),
            isStatutory: false,
            sortOrder: 3,
          },
          {
            code: 'RETIREMENT',
            name: 'Retirement Savings Plan',
            componentType: ComponentType.DEDUCTION,
            calculationType: CalculationType.PERCENTAGE_OF_BASIC,
            percentage: new Prisma.Decimal('5.0000'),
            isStatutory: false,
            sortOrder: 4,
          },
        ],
      },
    },
  });

  for (const spec of employeeSpecs) {
    const empId = empByCode.get(spec.code)!;
    if ((await targetPrisma.employeeSalaryAssignment.count({ where: { employeeId: empId } })) === 0) {
      await targetPrisma.employeeSalaryAssignment.create({
        data: {
          employeeId: empId,
          salaryStructureId: stdStructure.id,
          baseSalary: new Prisma.Decimal(spec.baseSalary),
          currency: 'USD',
          effectiveFrom: new Date('2026-01-01T00:00:00.000Z'),
          isActive: true,
        },
      });
    }
  }

  // 10. Seed one finalized Oct 2026 Payroll Period + Run + Payslips + open Nov 2026 period
  const octPeriod = await targetPrisma.payrollPeriod.upsert({
    where: { organizationId_code: { organizationId: org.id, code: '2026-10' } },
    update: {},
    create: {
      organizationId: org.id,
      code: '2026-10',
      name: 'October 2026 Payroll',
      startDate: new Date('2026-10-01T00:00:00.000Z'),
      endDate: new Date('2026-10-31T00:00:00.000Z'),
      payDate: new Date('2026-10-31T00:00:00.000Z'),
      workingDays: 22,
      status: 'CLOSED',
    },
  });

  await targetPrisma.payrollPeriod.upsert({
    where: { organizationId_code: { organizationId: org.id, code: '2026-11' } },
    update: {},
    create: {
      organizationId: org.id,
      code: '2026-11',
      name: 'November 2026 Payroll',
      startDate: new Date('2026-11-01T00:00:00.000Z'),
      endDate: new Date('2026-11-30T00:00:00.000Z'),
      payDate: new Date('2026-11-30T00:00:00.000Z'),
      workingDays: 21,
      status: 'OPEN',
    },
  });

  const existingOctRun = await targetPrisma.payrollRun.findFirst({
    where: { payrollPeriodId: octPeriod.id, status: { not: 'CANCELLED' } },
  });
  if (!existingOctRun) {
    const payrollUserId = userByCode.get('EMP-1003')!;
    const aishaBasic = 6000;
    const aishaHra = 2400;
    const aishaSpecial = 500;
    const aishaGross = 8900;
    const aishaDed = 500; // 200 + 300
    const aishaNet = 8400;

    const octRun = await targetPrisma.payrollRun.create({
      data: {
        payrollPeriodId: octPeriod.id,
        idempotencyKey: 'seed-2026-10',
        status: 'FINALIZED',
        totalGross: new Prisma.Decimal('8900.00'),
        totalDeductions: new Prisma.Decimal('500.00'),
        totalNet: new Prisma.Decimal('8400.00'),
        employeeCount: 1,
        initiatedByUserId: payrollUserId,
        approvedByUserId: payrollUserId,
        finalizedByUserId: payrollUserId,
        calculatedAt: new Date('2026-10-29T12:00:00.000Z'),
        approvedAt: new Date('2026-10-30T12:00:00.000Z'),
        finalizedAt: new Date('2026-10-31T12:00:00.000Z'),
      },
    });

    const item = await targetPrisma.payrollRunItem.create({
      data: {
        payrollRunId: octRun.id,
        employeeId: aishaId,
        baseSalary: new Prisma.Decimal(aishaBasic.toFixed(2)),
        totalAllowances: new Prisma.Decimal((aishaHra + aishaSpecial).toFixed(2)),
        grossPay: new Prisma.Decimal(aishaGross.toFixed(2)),
        totalDeductions: new Prisma.Decimal(aishaDed.toFixed(2)),
        netPay: new Prisma.Decimal(aishaNet.toFixed(2)),
      },
    });

    const slip = await targetPrisma.payslip.create({
      data: {
        payrollRunId: octRun.id,
        payrollRunItemId: item.id,
        employeeId: aishaId,
        payslipNumber: 'PS-2026-10-EMP-1005',
        periodCode: '2026-10',
        payDate: new Date('2026-10-31T00:00:00.000Z'),
        currency: 'USD',
        grossPay: new Prisma.Decimal(aishaGross.toFixed(2)),
        totalDeductions: new Prisma.Decimal(aishaDed.toFixed(2)),
        netPay: new Prisma.Decimal(aishaNet.toFixed(2)),
        items: {
          create: [
            { itemType: 'EARNING', code: 'BASIC', label: 'Basic Salary', amount: new Prisma.Decimal('6000.00') },
            { itemType: 'EARNING', code: 'HRA', label: 'House Rent Allowance', amount: new Prisma.Decimal('2400.00') },
            { itemType: 'EARNING', code: 'SPECIAL', label: 'Special Allowance', amount: new Prisma.Decimal('500.00') },
            { itemType: 'DEDUCTION', code: 'HEALTH_INS', label: 'Health Plan Deduction', amount: new Prisma.Decimal('200.00') },
            { itemType: 'DEDUCTION', code: 'RETIREMENT', label: 'Retirement Savings Plan', amount: new Prisma.Decimal('300.00') },
          ],
        },
      },
    });
    void slip;
  }

  // 11. Performance Cycle & Goal
  if ((await targetPrisma.performanceCycle.count({ where: { organizationId: org.id } })) === 0) {
    const cycle = await targetPrisma.performanceCycle.create({
      data: {
        organizationId: org.id,
        name: 'H2 2026 Performance Review Cycle',
        startDate: new Date('2026-07-01T00:00:00.000Z'),
        endDate: new Date('2026-12-31T00:00:00.000Z'),
        status: 'ACTIVE',
      },
    });
    await targetPrisma.performanceGoal.create({
      data: {
        cycleId: cycle.id,
        employeeId: aishaId,
        title: 'API Reliability & P95 Latency < 120ms',
        kpiMetric: 'Service SLA %',
        targetValue: new Prisma.Decimal('99.90'),
        currentValue: new Prisma.Decimal('99.50'),
        weightage: new Prisma.Decimal('50.00'),
      },
    });
  }

  // 12. Document Categories & Sandbox Integrations
  for (const cat of [
    { code: 'ID_KYC', name: 'Identity & KYC', description: 'Government IDs and verification records' },
    { code: 'CONTRACTS', name: 'Employment Contracts', description: 'Offer letters and agreements' },
    { code: 'TAX_FORMS', name: 'Tax & Compliance', description: 'Synthetic tax forms' },
  ]) {
    await targetPrisma.documentCategory.upsert({
      where: { organizationId_code: { organizationId: org.id, code: cat.code } },
      update: {},
      create: { organizationId: org.id, ...cat },
    });
  }

  for (const provider of [
    'EMAIL_SANDBOX',
    'CALENDAR_SANDBOX',
    'STORAGE_LOCAL',
    'BANK_EXPORT_MOCK',
  ] as const) {
    await targetPrisma.integrationConfig.upsert({
      where: { organizationId_provider: { organizationId: org.id, provider } },
      update: {},
      create: {
        organizationId: org.id,
        provider,
        isEnabled: true,
        mode: 'SANDBOX',
        config: { note: 'Synthetic sandbox configuration' },
      },
    });
  }

  return org;
}

if (process.argv[1]?.endsWith('seed.ts')) {
  seedDatabase()
    .then((org) => {
      console.log(`Seeded PeopleCore database for organization ${org.name} (${org.code})`);
    })
    .catch((err) => {
      console.error('Seed failed:', err);
      process.exit(1);
    })
    .finally(async () => {
      await prisma.$disconnect();
    });
}

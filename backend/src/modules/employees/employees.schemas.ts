import { z } from 'zod';
import { EmploymentStatus, EmploymentType } from '@prisma/client';
import { paginationQuerySchema } from '../../utils/pagination.js';

export const employeeQuerySchema = paginationQuerySchema.extend({
  departmentId: z.string().uuid().optional(),
  status: z.nativeEnum(EmploymentStatus).optional(),
});

export const createEmployeeSchema = z.object({
  employeeCode: z.string().min(2).max(40).toUpperCase().trim(),
  firstName: z.string().min(1).max(80).trim(),
  lastName: z.string().min(1).max(80).trim(),
  workEmail: z.string().email().toLowerCase().trim(),
  personalEmail: z.string().email().toLowerCase().trim().optional(),
  phone: z.string().max(40).optional(),
  dateOfBirth: z.coerce.date().optional(),
  departmentId: z.string().uuid().optional(),
  designationId: z.string().uuid().optional(),
  teamId: z.string().uuid().optional(),
  managerId: z.string().uuid().optional(),
  employmentType: z.nativeEnum(EmploymentType).default('FULL_TIME'),
  employmentStatus: z.nativeEnum(EmploymentStatus).default('ONBOARDING'),
  hireDate: z.coerce.date(),
  workLocation: z.string().max(120).optional(),
  createUserAccount: z.boolean().default(false),
  initialPassword: z.string().min(8).optional(),
  onboardingTemplateId: z.string().uuid().optional(),
});

export const updateEmployeeSchema = z.object({
  firstName: z.string().min(1).max(80).trim().optional(),
  lastName: z.string().min(1).max(80).trim().optional(),
  personalEmail: z.string().email().toLowerCase().trim().nullable().optional(),
  phone: z.string().max(40).nullable().optional(),
  departmentId: z.string().uuid().nullable().optional(),
  designationId: z.string().uuid().nullable().optional(),
  teamId: z.string().uuid().nullable().optional(),
  employmentType: z.nativeEnum(EmploymentType).optional(),
  employmentStatus: z.nativeEnum(EmploymentStatus).optional(),
  workLocation: z.string().max(120).nullable().optional(),
  address: z
    .object({
      line1: z.string().min(2).max(200),
      line2: z.string().max(200).optional(),
      city: z.string().min(1).max(100),
      state: z.string().max(100).optional(),
      postalCode: z.string().max(30).optional(),
      country: z.string().min(2).max(80),
    })
    .optional(),
  emergencyContact: z
    .object({
      name: z.string().min(2).max(120),
      relationship: z.string().min(2).max(60),
      phone: z.string().min(4).max(40),
      email: z.string().email().optional(),
    })
    .optional(),
});

export const offboardEmployeeSchema = z.object({
  terminationDate: z.coerce.date(),
  notes: z.string().min(3).max(500),
  disableUserAccount: z.boolean().default(true),
});

export const upsertBankDetailsSchema = z.object({
  bankName: z.string().min(2).max(120),
  accountHolderName: z.string().min(2).max(120),
  accountNumber: z.string().min(6).max(34),
  routingCode: z.string().min(4).max(40),
});

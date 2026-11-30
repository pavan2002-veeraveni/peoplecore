import { z } from 'zod';
import { RoleName } from '@prisma/client';

export const createUserSchema = z.object({
  email: z.string().email().toLowerCase().trim(),
  password: z.string().min(8),
  roles: z.array(z.nativeEnum(RoleName)).min(1),
  isActive: z.boolean().default(true),
});

export const updateUserRolesSchema = z.object({
  roles: z.array(z.nativeEnum(RoleName)).min(1),
});

export const updateUserStatusSchema = z.object({
  isActive: z.boolean(),
});

export const updateRolePermissionsSchema = z.object({
  permissionCodes: z.array(z.string().min(1)),
});

import jwt from 'jsonwebtoken';
import { v4 as uuidv4 } from 'uuid';
import { env } from '../../config/env.js';
import { prisma } from '../../config/database.js';
import {
  generateOpaqueToken,
  hashPassword,
  sha256Hex,
  verifyPassword,
} from '../../utils/crypto.js';
import { AppError, NotFoundError, UnauthorizedError } from '../../utils/appError.js';
import { recordAuditLog } from '../audit/audit.service.js';

export interface LoginMetadata {
  ipAddress?: string;
  userAgent?: string;
  requestId: string;
}

function issueAccessToken(user: {
  id: string;
  organizationId: string;
  email: string;
}): string {
  return jwt.sign(
    {
      sub: user.id,
      orgId: user.organizationId,
      email: user.email,
      type: 'access',
    },
    env.JWT_ACCESS_SECRET,
    { expiresIn: env.JWT_ACCESS_EXPIRES_IN as jwt.SignOptions['expiresIn'] }
  );
}

export async function loginUser(
  email: string,
  password: string,
  meta: LoginMetadata
) {
  const user = await prisma.user.findUnique({
    where: { email },
    include: {
      employee: {
        select: {
          id: true,
          employeeCode: true,
          firstName: true,
          lastName: true,
          departmentId: true,
          employmentStatus: true,
        },
      },
      userRoles: {
        include: {
          role: {
            include: {
              rolePermissions: { include: { permission: true } },
            },
          },
        },
      },
    },
  });

  if (!user || !user.isActive) {
    throw new UnauthorizedError('Invalid email or password', 'INVALID_CREDENTIALS');
  }

  if (user.lockedUntil && user.lockedUntil > new Date()) {
    throw new AppError(
      'Account temporarily locked due to repeated failed attempts',
      423,
      'ACCOUNT_LOCKED'
    );
  }

  const valid = await verifyPassword(user.passwordHash, password);
  if (!valid) {
    const attempts = user.failedLoginAttempts + 1;
    const lockUntil = attempts >= 5 ? new Date(Date.now() + 15 * 60 * 1000) : null;
    await prisma.user.update({
      where: { id: user.id },
      data: {
        failedLoginAttempts: attempts,
        lockedUntil: lockUntil,
      },
    });
    await recordAuditLog({
      organizationId: user.organizationId,
      actorUserId: user.id,
      actorRole: user.userRoles[0]?.role.name ?? 'EMPLOYEE',
      action: 'AUTH_LOGIN_FAILED',
      resourceType: 'USER',
      resourceId: user.id,
      requestId: meta.requestId,
      ipAddress: meta.ipAddress,
      outcome: 'FAILURE',
    });
    throw new UnauthorizedError('Invalid email or password', 'INVALID_CREDENTIALS');
  }

  const roles = user.userRoles.map((ur) => ur.role.name);
  const permissions = Array.from(
    new Set(
      user.userRoles.flatMap((ur) =>
        ur.role.rolePermissions.map((rp) => rp.permission.code)
      )
    )
  );

  const rawRefreshToken = generateOpaqueToken(48);
  const tokenHash = sha256Hex(rawRefreshToken);
  const familyId = uuidv4();
  const expiresAt = new Date(
    Date.now() + env.JWT_REFRESH_EXPIRES_DAYS * 24 * 60 * 60 * 1000
  );

  await prisma.$transaction(async (tx) => {
    await tx.user.update({
      where: { id: user.id },
      data: {
        failedLoginAttempts: 0,
        lockedUntil: null,
        lastLoginAt: new Date(),
      },
    });
    await tx.refreshToken.create({
      data: {
        userId: user.id,
        familyId,
        tokenHash,
        expiresAt,
        ipAddress: meta.ipAddress ?? null,
        userAgent: meta.userAgent?.slice(0, 255) ?? null,
      },
    });
    await recordAuditLog(
      {
        organizationId: user.organizationId,
        actorUserId: user.id,
        actorRole: roles[0] ?? 'EMPLOYEE',
        action: 'AUTH_LOGIN',
        resourceType: 'USER',
        resourceId: user.id,
        requestId: meta.requestId,
        ipAddress: meta.ipAddress,
      },
      tx
    );
  });

  const accessToken = issueAccessToken(user);

  return {
    accessToken,
    refreshToken: rawRefreshToken,
    user: {
      id: user.id,
      email: user.email,
      organizationId: user.organizationId,
      roles,
      permissions,
      employee: user.employee,
    },
  };
}

export async function rotateRefreshToken(
  rawRefreshToken: string,
  meta: LoginMetadata
) {
  const tokenHash = sha256Hex(rawRefreshToken);
  const existing = await prisma.refreshToken.findUnique({
    where: { tokenHash },
    include: {
      user: {
        include: {
          employee: {
            select: {
              id: true,
              employeeCode: true,
              firstName: true,
              lastName: true,
              departmentId: true,
            },
          },
          userRoles: {
            include: {
              role: {
                include: {
                  rolePermissions: { include: { permission: true } },
                },
              },
            },
          },
        },
      },
    },
  });

  if (!existing) {
    throw new UnauthorizedError('Invalid refresh token', 'INVALID_REFRESH_TOKEN');
  }

  // Reuse detection: if token was already revoked, compromise is suspected -> revoke whole family!
  if (existing.revokedAt) {
    await prisma.$transaction(async (tx) => {
      await tx.refreshToken.updateMany({
        where: { familyId: existing.familyId, revokedAt: null },
        data: { revokedAt: new Date() },
      });
      await recordAuditLog(
        {
          organizationId: existing.user.organizationId,
          actorUserId: existing.userId,
          actorRole: existing.user.userRoles[0]?.role.name ?? 'EMPLOYEE',
          action: 'AUTH_REFRESH_TOKEN_REUSE_DETECTED',
          resourceType: 'REFRESH_TOKEN_FAMILY',
          resourceId: existing.familyId,
          requestId: meta.requestId,
          ipAddress: meta.ipAddress,
          outcome: 'DENIED',
        },
        tx
      );
    });
    throw new UnauthorizedError(
      'Refresh token reuse detected; session family revoked',
      'TOKEN_REUSE_DETECTED'
    );
  }

  if (existing.expiresAt <= new Date() || !existing.user.isActive) {
    throw new UnauthorizedError('Refresh token expired or user inactive', 'REFRESH_EXPIRED');
  }

  const nextRaw = generateOpaqueToken(48);
  const nextHash = sha256Hex(nextRaw);
  const nextExpires = new Date(
    Date.now() + env.JWT_REFRESH_EXPIRES_DAYS * 24 * 60 * 60 * 1000
  );

  await prisma.$transaction(async (tx) => {
    const updated = await tx.refreshToken.updateMany({
      where: { id: existing.id, revokedAt: null },
      data: { revokedAt: new Date() },
    });
    if (updated.count === 0) {
      await tx.refreshToken.updateMany({
        where: { familyId: existing.familyId, revokedAt: null },
        data: { revokedAt: new Date() },
      });
      throw new UnauthorizedError('Refresh token already consumed', 'TOKEN_REUSE_DETECTED');
    }

    const created = await tx.refreshToken.create({
      data: {
        userId: existing.userId,
        familyId: existing.familyId,
        tokenHash: nextHash,
        expiresAt: nextExpires,
        ipAddress: meta.ipAddress ?? null,
        userAgent: meta.userAgent?.slice(0, 255) ?? null,
      },
    });

    await tx.refreshToken.update({
      where: { id: existing.id },
      data: { replacedByTokenId: created.id },
    });
  });

  const roles = existing.user.userRoles.map((ur) => ur.role.name);
  const permissions = Array.from(
    new Set(
      existing.user.userRoles.flatMap((ur) =>
        ur.role.rolePermissions.map((rp) => rp.permission.code)
      )
    )
  );

  return {
    accessToken: issueAccessToken(existing.user),
    refreshToken: nextRaw,
    user: {
      id: existing.user.id,
      email: existing.user.email,
      organizationId: existing.user.organizationId,
      roles,
      permissions,
      employee: existing.user.employee,
    },
  };
}

export async function logoutSession(rawRefreshToken: string | undefined, requestId: string) {
  if (!rawRefreshToken) return;
  const tokenHash = sha256Hex(rawRefreshToken);
  const token = await prisma.refreshToken.findUnique({
    where: { tokenHash },
    include: { user: true },
  });
  if (!token) return;
  await prisma.$transaction(async (tx) => {
    await tx.refreshToken.updateMany({
      where: { familyId: token.familyId, revokedAt: null },
      data: { revokedAt: new Date() },
    });
    await recordAuditLog(
      {
        organizationId: token.user.organizationId,
        actorUserId: token.userId,
        actorRole: 'USER',
        action: 'AUTH_LOGOUT',
        resourceType: 'REFRESH_TOKEN_FAMILY',
        resourceId: token.familyId,
        requestId,
      },
      tx
    );
  });
}

export async function revokeAllUserSessions(
  userId: string,
  actorUserId: string,
  actorRole: string,
  requestId: string
) {
  const user = await prisma.user.findUnique({ where: { id: userId } });
  if (!user) throw new NotFoundError('User not found');

  const result = await prisma.$transaction(async (tx) => {
    const updated = await tx.refreshToken.updateMany({
      where: { userId, revokedAt: null },
      data: { revokedAt: new Date() },
    });
    await recordAuditLog(
      {
        organizationId: user.organizationId,
        actorUserId,
        actorRole,
        action: 'AUTH_SESSIONS_REVOKED',
        resourceType: 'USER',
        resourceId: userId,
        requestId,
        afterState: { revokedCount: updated.count },
      },
      tx
    );
    return updated.count;
  });

  return { revokedCount: result };
}

export async function requestPasswordReset(email: string, requestId: string) {
  const user = await prisma.user.findUnique({ where: { email } });
  if (!user || !user.isActive) {
    return { sent: true };
  }

  const rawToken = generateOpaqueToken(32);
  const tokenHash = sha256Hex(rawToken);
  const expiresAt = new Date(Date.now() + 60 * 60 * 1000);

  await prisma.$transaction(async (tx) => {
    await tx.passwordResetToken.create({
      data: {
        userId: user.id,
        tokenHash,
        expiresAt,
      },
    });
    await recordAuditLog(
      {
        organizationId: user.organizationId,
        actorUserId: user.id,
        actorRole: 'SELF',
        action: 'AUTH_PASSWORD_RESET_REQUESTED',
        resourceType: 'USER',
        resourceId: user.id,
        requestId,
      },
      tx
    );
  });

  // Return sandboxPreviewToken only outside production so tests & sandbox UI can verify reset flow
  return {
    sent: true,
    ...(env.NODE_ENV !== 'production' ? { sandboxResetToken: rawToken } : {}),
  };
}

export async function resetPassword(
  rawToken: string,
  newPassword: string,
  requestId: string
) {
  const tokenHash = sha256Hex(rawToken);
  const record = await prisma.passwordResetToken.findUnique({
    where: { tokenHash },
    include: { user: true },
  });

  if (!record || record.usedAt || record.expiresAt <= new Date()) {
    throw new UnauthorizedError('Invalid or expired password reset token', 'INVALID_RESET_TOKEN');
  }

  const newHash = await hashPassword(newPassword);

  await prisma.$transaction(async (tx) => {
    await tx.passwordResetToken.update({
      where: { id: record.id },
      data: { usedAt: new Date() },
    });
    await tx.user.update({
      where: { id: record.userId },
      data: {
        passwordHash: newHash,
        failedLoginAttempts: 0,
        lockedUntil: null,
      },
    });
    await tx.refreshToken.updateMany({
      where: { userId: record.userId, revokedAt: null },
      data: { revokedAt: new Date() },
    });
    await recordAuditLog(
      {
        organizationId: record.user.organizationId,
        actorUserId: record.userId,
        actorRole: 'SELF',
        action: 'AUTH_PASSWORD_RESET_COMPLETED',
        resourceType: 'USER',
        resourceId: record.userId,
        requestId,
      },
      tx
    );
  });

  return { reset: true };
}

export async function getCurrentUserProfile(userId: string) {
  const user = await prisma.user.findUnique({
    where: { id: userId },
    select: {
      id: true,
      email: true,
      organizationId: true,
      lastLoginAt: true,
      organization: {
        select: { id: true, name: true, code: true, timezone: true, currency: true },
      },
      employee: {
        select: {
          id: true,
          employeeCode: true,
          firstName: true,
          lastName: true,
          workEmail: true,
          employmentStatus: true,
          department: { select: { id: true, name: true, code: true } },
          designation: { select: { id: true, title: true } },
        },
      },
      userRoles: {
        include: {
          role: {
            include: {
              rolePermissions: { include: { permission: true } },
            },
          },
        },
      },
    },
  });

  if (!user) throw new NotFoundError('User not found');

  const roles = user.userRoles.map((ur) => ur.role.name);
  const permissions = Array.from(
    new Set(
      user.userRoles.flatMap((ur) =>
        ur.role.rolePermissions.map((rp) => rp.permission.code)
      )
    )
  );

  return {
    id: user.id,
    email: user.email,
    organizationId: user.organizationId,
    organization: user.organization,
    lastLoginAt: user.lastLoginAt,
    roles,
    permissions,
    employee: user.employee,
  };
}

import { NextFunction, Request, Response } from 'express';
import jwt from 'jsonwebtoken';
import { RoleName } from '@prisma/client';
import { env } from '../config/env.js';
import { prisma } from '../config/database.js';
import { UnauthorizedError } from '../utils/appError.js';

export interface AccessTokenPayload {
  sub: string;
  orgId: string;
  email: string;
  type: 'access';
}

export async function authenticate(
  req: Request,
  _res: Response,
  next: NextFunction
): Promise<void> {
  try {
    const authHeader = req.header('authorization');
    let token: string | undefined;

    if (authHeader?.startsWith('Bearer ')) {
      token = authHeader.slice(7).trim();
    } else if (req.cookies?.access_token) {
      token = String(req.cookies.access_token);
    }

    if (!token) {
      throw new UnauthorizedError('Missing authentication token', 'MISSING_TOKEN');
    }

    let decoded: AccessTokenPayload;
    try {
      decoded = jwt.verify(token, env.JWT_ACCESS_SECRET) as AccessTokenPayload;
    } catch {
      throw new UnauthorizedError('Invalid or expired access token', 'INVALID_TOKEN');
    }

    if (decoded.type !== 'access' || !decoded.sub) {
      throw new UnauthorizedError('Invalid token type', 'INVALID_TOKEN');
    }

    const user = await prisma.user.findUnique({
      where: { id: decoded.sub },
      select: {
        id: true,
        email: true,
        organizationId: true,
        isActive: true,
        employee: { select: { id: true } },
        userRoles: {
          include: {
            role: {
              include: {
                rolePermissions: {
                  include: { permission: true },
                },
              },
            },
          },
        },
      },
    });

    if (!user || !user.isActive) {
      throw new UnauthorizedError('User account is inactive or unavailable', 'USER_INACTIVE');
    }

    const roles = user.userRoles.map((ur) => ur.role.name as RoleName);
    const permSet = new Set<string>();
    for (const ur of user.userRoles) {
      for (const rp of ur.role.rolePermissions) {
        permSet.add(rp.permission.code);
      }
    }

    req.auth = {
      userId: user.id,
      organizationId: user.organizationId,
      employeeId: user.employee?.id ?? null,
      email: user.email,
      roles,
      permissions: Array.from(permSet),
      primaryRole: roles[0] ?? 'EMPLOYEE',
    };

    next();
  } catch (err) {
    next(err);
  }
}

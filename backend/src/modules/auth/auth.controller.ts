import { NextFunction, Request, Response } from 'express';
import { env } from '../../config/env.js';
import { sendSuccess } from '../../utils/apiResponse.js';
import { UnauthorizedError } from '../../utils/appError.js';
import { param } from '../../utils/request.js';
import * as authService from './auth.service.js';

function setRefreshCookie(res: Response, token: string): void {
  res.cookie('refresh_token', token, {
    httpOnly: true,
    sameSite: 'lax',
    secure: env.COOKIE_SECURE,
    maxAge: env.JWT_REFRESH_EXPIRES_DAYS * 24 * 60 * 60 * 1000,
    path: '/api/v1/auth',
  });
}

export async function login(req: Request, res: Response, next: NextFunction) {
  try {
    const result = await authService.loginUser(req.body.email, req.body.password, {
      ipAddress: req.ip,
      userAgent: req.header('user-agent'),
      requestId: req.requestId ?? 'unknown',
    });
    setRefreshCookie(res, result.refreshToken);
    return sendSuccess(res, result, 'Authenticated successfully');
  } catch (err) {
    next(err);
  }
}

export async function refresh(req: Request, res: Response, next: NextFunction) {
  try {
    const token = req.body?.refreshToken || req.cookies?.refresh_token;
    if (!token) {
      throw new UnauthorizedError('Refresh token is required', 'MISSING_REFRESH_TOKEN');
    }
    const result = await authService.rotateRefreshToken(String(token), {
      ipAddress: req.ip,
      userAgent: req.header('user-agent'),
      requestId: req.requestId ?? 'unknown',
    });
    setRefreshCookie(res, result.refreshToken);
    return sendSuccess(res, result, 'Token rotated successfully');
  } catch (err) {
    next(err);
  }
}

export async function logout(req: Request, res: Response, next: NextFunction) {
  try {
    const token = req.body?.refreshToken || req.cookies?.refresh_token;
    await authService.logoutSession(token, req.requestId ?? 'unknown');
    res.clearCookie('refresh_token', { path: '/api/v1/auth' });
    return sendSuccess(res, { loggedOut: true }, 'Logged out');
  } catch (err) {
    next(err);
  }
}

export async function revokeSessions(req: Request, res: Response, next: NextFunction) {
  try {
    const targetUserId = req.params.userId ? param(req, 'userId') : req.auth!.userId;
    const result = await authService.revokeAllUserSessions(
      targetUserId,
      req.auth!.userId,
      req.auth!.primaryRole,
      req.requestId ?? 'unknown'
    );
    return sendSuccess(res, result, 'Active sessions revoked');
  } catch (err) {
    next(err);
  }
}

export async function forgotPassword(req: Request, res: Response, next: NextFunction) {
  try {
    const result = await authService.requestPasswordReset(
      req.body.email,
      req.requestId ?? 'unknown'
    );
    return sendSuccess(res, result, 'If the account exists, reset instructions were generated');
  } catch (err) {
    next(err);
  }
}

export async function resetPassword(req: Request, res: Response, next: NextFunction) {
  try {
    const result = await authService.resetPassword(
      req.body.token,
      req.body.newPassword,
      req.requestId ?? 'unknown'
    );
    return sendSuccess(res, result, 'Password reset completed');
  } catch (err) {
    next(err);
  }
}

export async function me(req: Request, res: Response, next: NextFunction) {
  try {
    const profile = await authService.getCurrentUserProfile(req.auth!.userId);
    return sendSuccess(res, profile, 'Profile retrieved');
  } catch (err) {
    next(err);
  }
}

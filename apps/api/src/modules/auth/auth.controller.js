import { getRolePermissions, NAVIGATION_MODULES } from '@devcrew/shared-types';
import { env } from '../../config/env.js';
import { successResponse } from '../../utils/apiResponse.js';
import { authService } from './auth.service.js';

export const REFRESH_COOKIE_NAME = 'devcrew_refresh_token';

function buildRequestContext(req) {
  return {
    ipAddress: req.ip || '',
    userAgent: req.get('user-agent') || '',
  };
}

function buildRefreshCookieOptions() {
  const sameSite = env.cookieSameSite || 'lax';
  const secure = sameSite === 'none' ? true : Boolean(env.cookieSecure);
  return {
    httpOnly: true,
    secure,
    sameSite,
    path: '/api/v1/auth',
  };
}

function setRefreshCookie(res, refreshToken) {
  res.cookie(REFRESH_COOKIE_NAME, refreshToken, {
    ...buildRefreshCookieOptions(),
    maxAge: 7 * 24 * 60 * 60 * 1000,
  });
}

function clearRefreshCookie(res) {
  res.clearCookie(REFRESH_COOKIE_NAME, buildRefreshCookieOptions());
}

export async function register(req, res, next) {
  try {
    const result = await authService.registerUser(req.body, buildRequestContext(req));
    setRefreshCookie(res, result.refreshToken);

    return successResponse(res, {
      statusCode: 201,
      message: 'Account registered successfully',
      data: result,
    });
  } catch (error) {
    return next(error);
  }
}

export async function login(req, res, next) {
  try {
    const result = await authService.loginUser(req.body, buildRequestContext(req));
    setRefreshCookie(res, result.refreshToken);

    return successResponse(res, {
      statusCode: 200,
      message: 'Authenticated successfully',
      data: result,
    });
  } catch (error) {
    return next(error);
  }
}

export async function refresh(req, res, next) {
  try {
    const token = req.cookies?.[REFRESH_COOKIE_NAME] || req.body?.refreshToken;
    const result = await authService.refreshSession(token, buildRequestContext(req));
    setRefreshCookie(res, result.refreshToken);

    return successResponse(res, {
      statusCode: 200,
      message: 'Session refreshed',
      data: result,
    });
  } catch (error) {
    clearRefreshCookie(res);
    return next(error);
  }
}

export async function logout(req, res, next) {
  try {
    const token = req.cookies?.[REFRESH_COOKIE_NAME] || req.body?.refreshToken;
    await authService.logoutSession(token, req.user?.id || null, buildRequestContext(req));
    clearRefreshCookie(res);

    return successResponse(res, {
      statusCode: 200,
      message: 'Logged out successfully',
      data: { loggedOut: true },
    });
  } catch (error) {
    return next(error);
  }
}

export async function getMe(req, res, next) {
  try {
    const user = await authService.getCurrentUser(req.user.id);
    return successResponse(res, {
      statusCode: 200,
      message: 'Profile retrieved',
      data: { user },
    });
  } catch (error) {
    return next(error);
  }
}

export async function updateMe(req, res, next) {
  try {
    const user = await authService.updateCurrentUserProfile(
      req.user.id,
      req.body,
      buildRequestContext(req)
    );
    return successResponse(res, {
      statusCode: 200,
      message: 'Profile updated',
      data: { user },
    });
  } catch (error) {
    return next(error);
  }
}

export async function forgotPassword(req, res, next) {
  try {
    await authService.requestPasswordReset(req.body.email, buildRequestContext(req));
    return successResponse(res, {
      statusCode: 200,
      message: 'If an account matches this email, password reset instructions have been issued',
      data: { accepted: true },
    });
  } catch (error) {
    return next(error);
  }
}

export async function resetPassword(req, res, next) {
  try {
    await authService.resetPassword(req.body, buildRequestContext(req));
    clearRefreshCookie(res);
    return successResponse(res, {
      statusCode: 200,
      message: 'Password reset completed',
      data: { reset: true },
    });
  } catch (error) {
    return next(error);
  }
}

export function getMyPermissions(req, res) {
  const role = req.user.role;
  const permissions = getRolePermissions(role);
  const accessibleModules = NAVIGATION_MODULES.filter((mod) =>
    mod.allowedRoles.includes(role)
  ).map((mod) => ({
    key: mod.key,
    label: mod.label,
    path: mod.path,
    phase: mod.phase,
    implemented: mod.implemented,
  }));

  return successResponse(res, {
    statusCode: 200,
    message: 'Role permissions retrieved',
    data: {
      role,
      permissions,
      modules: accessibleModules,
    },
  });
}

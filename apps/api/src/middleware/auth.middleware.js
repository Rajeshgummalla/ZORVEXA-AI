import rateLimit from 'express-rate-limit';
import { hasPermission } from '@devcrew/shared-types';
import { env } from '../config/env.js';
import { User } from '../modules/users/user.model.js';
import { AppError } from '../utils/appError.js';
import { verifyAccessToken } from '../utils/authTokens.js';

export function extractBearerToken(authorizationHeader) {
  if (!authorizationHeader || typeof authorizationHeader !== 'string') {
    return null;
  }
  const [scheme, token] = authorizationHeader.split(' ');
  if (scheme !== 'Bearer' || !token) {
    return null;
  }
  return token.trim();
}

export function createAuthenticateMiddleware({ userModel = User } = {}) {
  return async (req, _res, next) => {
    try {
      const token = extractBearerToken(req.headers.authorization);
      if (!token) {
        return next(new AppError('Authentication token is required', 401, 'UNAUTHORIZED'));
      }

      const payload = verifyAccessToken(token);
      const user = await userModel.findById(payload.sub);

      if (!user) {
        return next(new AppError('User account no longer exists', 401, 'UNAUTHORIZED'));
      }

      if (!user.isActive) {
        return next(new AppError('User account is deactivated', 403, 'ACCOUNT_DISABLED'));
      }

      req.user = {
        id: String(user._id),
        email: user.email,
        name: user.name,
        role: user.role,
      };

      return next();
    } catch (error) {
      return next(error);
    }
  };
}

export const authenticate = createAuthenticateMiddleware();

/**
 * Role-based access control middleware.
 */
export function authorize(...allowedRoles) {
  return (req, _res, next) => {
    if (!req.user) {
      return next(new AppError('Authentication required', 401, 'UNAUTHORIZED'));
    }

    if (!allowedRoles.includes(req.user.role)) {
      return next(
        new AppError(
          'You do not have permission to perform this action',
          403,
          'FORBIDDEN'
        )
      );
    }

    return next();
  };
}

/**
 * Permission-based access control middleware backed by @devcrew/shared-types.
 */
export function requirePermission(...requiredPermissions) {
  return (req, _res, next) => {
    if (!req.user) {
      return next(new AppError('Authentication required', 401, 'UNAUTHORIZED'));
    }

    const granted = requiredPermissions.every((perm) => hasPermission(req.user.role, perm));
    if (!granted) {
      return next(
        new AppError(
          'Your role lacks the required permission for this resource',
          403,
          'FORBIDDEN'
        )
      );
    }

    return next();
  };
}

export const authRateLimiter = env.isTest
  ? (_req, _res, next) => next()
  : rateLimit({
      windowMs: 15 * 60 * 1000,
      max: 25,
      standardHeaders: true,
      legacyHeaders: false,
      message: {
        success: false,
        error: {
          code: 'RATE_LIMIT_EXCEEDED',
          message: 'Too many authentication attempts. Please try again later.',
        },
      },
    });

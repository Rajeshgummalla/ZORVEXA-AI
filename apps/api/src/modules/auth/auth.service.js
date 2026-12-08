import jwt from 'jsonwebtoken';
import { AUDIT_ACTIONS, USER_ROLES } from '@devcrew/shared-types';
import { User } from '../users/user.model.js';
import { recordAuditLog } from '../audit/audit.service.js';
import { subscriptionsService } from '../subscriptions/subscriptions.service.js';
import { AppError } from '../../utils/appError.js';
import {
  generateOpaqueToken,
  hashToken,
  signAccessToken,
  signRefreshToken,
  verifyRefreshToken,
} from '../../utils/authTokens.js';
import { hashPassword, verifyPassword } from '../../utils/password.js';

const MAX_ACTIVE_SESSIONS = 5;
const PASSWORD_RESET_TTL_MS = 15 * 60 * 1000;

function pruneAndAppendSession(existingTokens, newRefreshToken, reqContext = {}) {
  const now = new Date();
  const decoded = jwt.decode(newRefreshToken);
  const expiresAt = decoded?.exp
    ? new Date(decoded.exp * 1000)
    : new Date(Date.now() + 7 * 24 * 60 * 60 * 1000);

  const active = (existingTokens || []).filter(
    (entry) => entry.expiresAt && new Date(entry.expiresAt) > now
  );

  const updated = [
    ...active,
    {
      tokenHash: hashToken(newRefreshToken),
      expiresAt,
      createdAt: now,
      ipAddress: reqContext.ipAddress || '',
      userAgent: reqContext.userAgent || '',
    },
  ];

  return updated.slice(-MAX_ACTIVE_SESSIONS);
}

function sanitizeUser(user) {
  return typeof user.toJSON === 'function' ? user.toJSON() : user;
}

export function createAuthService({
  userModel = User,
  auditLogger = recordAuditLog,
  subscriptionAssigner = (userId, ctx) => subscriptionsService.assignFreePlanToUser(userId, ctx),
} = {}) {
  async function registerUser(input, reqContext = {}) {
    const existing = await userModel.findOne({ email: input.email });
    if (existing) {
      throw new AppError('An account with this email already exists', 409, 'EMAIL_ALREADY_EXISTS');
    }

    const passwordHash = await hashPassword(input.password);
    const user = new userModel({
      name: input.name,
      email: input.email,
      passwordHash,
      role: USER_ROLES.DEVELOPER,
      jobTitle: input.jobTitle || '',
    });

    const accessToken = signAccessToken(user);
    const refreshToken = signRefreshToken(user);
    user.refreshTokens = pruneAndAppendSession([], refreshToken, reqContext);
    user.lastLoginAt = new Date();

    await user.save();

    await Promise.resolve(subscriptionAssigner(user._id, reqContext)).catch(() => {});

    await auditLogger({
      actorId: user._id,
      action: AUDIT_ACTIONS.AUTH_REGISTER,
      resourceType: 'user',
      resourceId: user._id,
      status: 'success',
      ...reqContext,
    });

    return {
      user: sanitizeUser(user),
      accessToken,
      refreshToken,
    };
  }

  async function loginUser({ email, password }, reqContext = {}) {
    const user = await userModel
      .findOne({ email })
      .select('+passwordHash +refreshTokens');

    if (!user) {
      await auditLogger({
        action: AUDIT_ACTIONS.AUTH_LOGIN_FAILED,
        resourceType: 'auth',
        status: 'failure',
        ...reqContext,
        metadata: { reason: 'user_not_found' },
      });
      throw new AppError('Invalid email or password', 401, 'INVALID_CREDENTIALS');
    }

    if (!user.isActive) {
      await auditLogger({
        actorId: user._id,
        action: AUDIT_ACTIONS.AUTH_LOGIN_FAILED,
        resourceType: 'user',
        resourceId: user._id,
        status: 'failure',
        ...reqContext,
        metadata: { reason: 'account_disabled' },
      });
      throw new AppError('User account is deactivated', 403, 'ACCOUNT_DISABLED');
    }

    const validPassword = await verifyPassword(password, user.passwordHash);
    if (!validPassword) {
      await auditLogger({
        actorId: user._id,
        action: AUDIT_ACTIONS.AUTH_LOGIN_FAILED,
        resourceType: 'user',
        resourceId: user._id,
        status: 'failure',
        ...reqContext,
        metadata: { reason: 'invalid_password' },
      });
      throw new AppError('Invalid email or password', 401, 'INVALID_CREDENTIALS');
    }

    const accessToken = signAccessToken(user);
    const refreshToken = signRefreshToken(user);
    user.refreshTokens = pruneAndAppendSession(user.refreshTokens, refreshToken, reqContext);
    user.lastLoginAt = new Date();
    await user.save();

    await auditLogger({
      actorId: user._id,
      action: AUDIT_ACTIONS.AUTH_LOGIN,
      resourceType: 'user',
      resourceId: user._id,
      status: 'success',
      ...reqContext,
    });

    return {
      user: sanitizeUser(user),
      accessToken,
      refreshToken,
    };
  }

  async function refreshSession(refreshToken, reqContext = {}) {
    if (!refreshToken) {
      throw new AppError('Refresh token is required', 401, 'REFRESH_TOKEN_MISSING');
    }

    const payload = verifyRefreshToken(refreshToken);
    const user = await userModel.findById(payload.sub).select('+refreshTokens');

    if (!user || !user.isActive) {
      throw new AppError('Invalid or inactive user session', 401, 'UNAUTHORIZED');
    }

    const incomingHash = hashToken(refreshToken);
    const now = new Date();
    const matchedEntry = (user.refreshTokens || []).find(
      (entry) => entry.tokenHash === incomingHash && new Date(entry.expiresAt) > now
    );

    if (!matchedEntry) {
      // Refresh token reuse detection: revoke all active sessions for this account.
      user.refreshTokens = [];
      await user.save();
      throw new AppError('Refresh token has been revoked or reused', 401, 'REFRESH_TOKEN_REUSED');
    }

    const remainingTokens = (user.refreshTokens || []).filter(
      (entry) => entry.tokenHash !== incomingHash
    );
    const newAccessToken = signAccessToken(user);
    const newRefreshToken = signRefreshToken(user);

    user.refreshTokens = pruneAndAppendSession(remainingTokens, newRefreshToken, reqContext);
    await user.save();

    await auditLogger({
      actorId: user._id,
      action: AUDIT_ACTIONS.AUTH_REFRESH,
      resourceType: 'user',
      resourceId: user._id,
      status: 'success',
      ...reqContext,
    });

    return {
      user: sanitizeUser(user),
      accessToken: newAccessToken,
      refreshToken: newRefreshToken,
    };
  }

  async function logoutSession(refreshToken, actorId = null, reqContext = {}) {
    if (!refreshToken && !actorId) {
      return;
    }

    if (refreshToken) {
      try {
        const payload = verifyRefreshToken(refreshToken);
        const user = await userModel.findById(payload.sub).select('+refreshTokens');
        if (user) {
          const targetHash = hashToken(refreshToken);
          user.refreshTokens = (user.refreshTokens || []).filter(
            (entry) => entry.tokenHash !== targetHash
          );
          await user.save();
          actorId = actorId || user._id;
        }
      } catch {
        // Logout remains idempotent even if the refresh token is already expired/invalid.
      }
    }

    if (actorId) {
      await auditLogger({
        actorId,
        action: AUDIT_ACTIONS.AUTH_LOGOUT,
        resourceType: 'user',
        resourceId: actorId,
        status: 'success',
        ...reqContext,
      });
    }
  }

  async function getCurrentUser(userId) {
    const user = await userModel.findById(userId);
    if (!user) {
      throw new AppError('User not found', 404, 'USER_NOT_FOUND');
    }
    return sanitizeUser(user);
  }

  async function updateCurrentUserProfile(userId, updates, reqContext = {}) {
    const allowedUpdates = {};
    if (updates.name !== undefined) allowedUpdates.name = updates.name;
    if (updates.jobTitle !== undefined) allowedUpdates.jobTitle = updates.jobTitle;
    if (updates.avatarUrl !== undefined) allowedUpdates.avatarUrl = updates.avatarUrl;

    const user = await userModel.findByIdAndUpdate(
      userId,
      { $set: allowedUpdates },
      { new: true, runValidators: true }
    );

    if (!user) {
      throw new AppError('User not found', 404, 'USER_NOT_FOUND');
    }

    await auditLogger({
      actorId: user._id,
      action: AUDIT_ACTIONS.USER_PROFILE_UPDATED,
      resourceType: 'user',
      resourceId: user._id,
      status: 'success',
      ...reqContext,
      metadata: { updatedFields: Object.keys(allowedUpdates) },
    });

    return sanitizeUser(user);
  }

  async function requestPasswordReset(email, reqContext = {}) {
    const user = await userModel.findOne({ email });
    if (!user || !user.isActive) {
      return { accepted: true };
    }

    const rawResetToken = generateOpaqueToken();
    user.passwordResetTokenHash = hashToken(rawResetToken);
    user.passwordResetExpiresAt = new Date(Date.now() + PASSWORD_RESET_TTL_MS);
    await user.save();

    await auditLogger({
      actorId: user._id,
      action: AUDIT_ACTIONS.AUTH_PASSWORD_RESET_REQUESTED,
      resourceType: 'user',
      resourceId: user._id,
      status: 'success',
      ...reqContext,
    });

    return { accepted: true };
  }

  async function resetPassword({ token, newPassword }, reqContext = {}) {
    const tokenHash = hashToken(token);
    const user = await userModel
      .findOne({
        passwordResetTokenHash: tokenHash,
        passwordResetExpiresAt: { $gt: new Date() },
      })
      .select('+passwordHash +refreshTokens +passwordResetTokenHash +passwordResetExpiresAt');

    if (!user) {
      throw new AppError('Invalid or expired password reset token', 400, 'INVALID_RESET_TOKEN');
    }

    user.passwordHash = await hashPassword(newPassword);
    user.passwordResetTokenHash = null;
    user.passwordResetExpiresAt = null;
    user.refreshTokens = [];
    await user.save();

    await auditLogger({
      actorId: user._id,
      action: AUDIT_ACTIONS.AUTH_PASSWORD_RESET,
      resourceType: 'user',
      resourceId: user._id,
      status: 'success',
      ...reqContext,
    });

    return { reset: true };
  }

  return {
    registerUser,
    loginUser,
    refreshSession,
    logoutSession,
    getCurrentUser,
    updateCurrentUserProfile,
    requestPasswordReset,
    resetPassword,
  };
}

export const authService = createAuthService();

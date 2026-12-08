import crypto from 'node:crypto';
import axios from 'axios';
import jwt from 'jsonwebtoken';
import { Router } from 'express';
import { z } from 'zod';
import { AUDIT_ACTIONS, PERMISSIONS, USER_ROLES } from '@devcrew/shared-types';
import { env } from '../../config/env.js';
import { authenticate, requirePermission } from '../../middleware/auth.middleware.js';
import { validateRequest } from '../../middleware/validate.js';
import { User } from '../users/user.model.js';
import {
  fetchAuthenticatedGitHubUser,
  fetchUserGitHubRepos,
} from '../../integrations/github.client.js';
import {
  decryptSecret,
  encryptSecret,
  signOAuthState,
  verifyOAuthState,
} from '../../utils/crypto.js';
import { hashToken, signRefreshToken } from '../../utils/authTokens.js';
import { hashPassword } from '../../utils/password.js';
import { REFRESH_COOKIE_NAME } from '../auth/auth.controller.js';
import { successResponse } from '../../utils/apiResponse.js';
import { AppError } from '../../utils/appError.js';
import { recordAuditLog } from '../audit/audit.service.js';
import { subscriptionsService } from '../subscriptions/subscriptions.service.js';

const router = Router();

const connectGitHubBodySchema = z.object({
  accessToken: z.string().trim().min(10, 'GitHub personal access token is required').max(300),
});

function isOAuthConfigured() {
  return Boolean(env.GITHUB_CLIENT_ID && env.GITHUB_CLIENT_SECRET);
}

function buildGitHubAuthorizeUrl(stateToken, scope = 'repo read:user user:email') {
  const params = new URLSearchParams({
    client_id: env.GITHUB_CLIENT_ID,
    redirect_uri: env.GITHUB_OAUTH_CALLBACK_URL,
    scope,
    state: stateToken,
  });
  return `https://github.com/login/oauth/authorize?${params.toString()}`;
}

function getRedirectOrigin() {
  return env.corsOrigins[0] || 'http://localhost:5173';
}

router.get('/oauth/config', (_req, res) => {
  return successResponse(res, {
    statusCode: 200,
    message: 'GitHub OAuth configuration status',
    data: {
      configured: isOAuthConfigured(),
      callbackUrl: env.GITHUB_OAUTH_CALLBACK_URL,
    },
  });
});

router.get('/oauth/login-url', (_req, res) => {
  if (!isOAuthConfigured()) {
    return successResponse(res, {
      statusCode: 200,
      message: 'GitHub OAuth app credentials are not configured',
      data: {
        configured: false,
        url: null,
        callbackUrl: env.GITHUB_OAUTH_CALLBACK_URL,
      },
    });
  }

  const stateToken = signOAuthState({ intent: 'login' });
  return successResponse(res, {
    statusCode: 200,
    message: 'GitHub OAuth login URL generated',
    data: {
      configured: true,
      url: buildGitHubAuthorizeUrl(stateToken),
    },
  });
});

router.get('/oauth/callback', async (req, res) => {
  const origin = getRedirectOrigin();
  const { code, state, error: ghError, error_description: ghErrorDesc } = req.query;

  if (ghError) {
    const msg = encodeURIComponent(String(ghErrorDesc || ghError));
    return res.redirect(`${origin}/login?oauth_error=${msg}`);
  }

  if (!code || !state || !isOAuthConfigured()) {
    return res.redirect(`${origin}/login?oauth_error=${encodeURIComponent('Invalid GitHub OAuth callback')}`);
  }

  const verifiedState = verifyOAuthState(String(state));
  if (!verifiedState) {
    return res.redirect(`${origin}/login?oauth_error=${encodeURIComponent('Expired or invalid OAuth state token')}`);
  }

  try {
    const tokenRes = await axios.post(
      'https://github.com/login/oauth/access_token',
      {
        client_id: env.GITHUB_CLIENT_ID,
        client_secret: env.GITHUB_CLIENT_SECRET,
        code: String(code),
        redirect_uri: env.GITHUB_OAUTH_CALLBACK_URL,
      },
      { headers: { Accept: 'application/json' }, proxy: false, timeout: 10000 }
    );

    const accessToken = tokenRes.data?.access_token;
    if (!accessToken) {
      return res.redirect(`${origin}/login?oauth_error=${encodeURIComponent('GitHub did not return an access token')}`);
    }

    const ghUser = await fetchAuthenticatedGitHubUser(accessToken);
    const connectionPayload = {
      connected: true,
      githubUserId: ghUser.githubUserId,
      username: ghUser.username,
      avatarUrl: ghUser.avatarUrl,
      profileUrl: ghUser.profileUrl,
      encryptedAccessToken: encryptSecret(accessToken),
      connectedAt: new Date(),
    };

    if (verifiedState.intent === 'connect' && verifiedState.userId) {
      await User.findByIdAndUpdate(verifiedState.userId, {
        $set: { githubConnection: connectionPayload },
      });

      await recordAuditLog({
        actorId: verifiedState.userId,
        action: 'github.oauth_connected',
        resourceType: 'user',
        resourceId: verifiedState.userId,
        status: 'success',
        metadata: { githubUsername: ghUser.username },
      });

      return res.redirect(`${origin}/repositories?github=connected`);
    }

    // OAuth 2.0 Sign-In / Registration Flow
    let user = await User.findOne({
      $or: [
        { 'githubConnection.githubUserId': ghUser.githubUserId },
        ...(ghUser.email ? [{ email: ghUser.email }] : []),
      ],
    }).select('+refreshTokens');

    if (!user) {
      const resolvedEmail = ghUser.email || `${ghUser.username}@users.noreply.github.com`;
      const randomPassword = crypto.randomBytes(32).toString('hex');
      user = new User({
        name: ghUser.name || ghUser.username,
        email: resolvedEmail,
        passwordHash: await hashPassword(randomPassword),
        role: USER_ROLES.DEVELOPER,
        avatarUrl: ghUser.avatarUrl,
        githubConnection: connectionPayload,
      });
    } else {
      if (!user.isActive) {
        return res.redirect(`${origin}/login?oauth_error=${encodeURIComponent('Account is deactivated')}`);
      }
      user.githubConnection = connectionPayload;
      if (!user.avatarUrl && ghUser.avatarUrl) {
        user.avatarUrl = ghUser.avatarUrl;
      }
    }

    const refreshToken = signRefreshToken(user);
    const decoded = jwt.decode(refreshToken);
    const expiresAt = decoded?.exp
      ? new Date(decoded.exp * 1000)
      : new Date(Date.now() + 7 * 24 * 60 * 60 * 1000);

    const activeSessions = (user.refreshTokens || []).filter(
      (entry) => entry.expiresAt && new Date(entry.expiresAt) > new Date()
    );
    user.refreshTokens = [
      ...activeSessions.slice(-4),
      {
        tokenHash: hashToken(refreshToken),
        expiresAt,
        createdAt: new Date(),
        ipAddress: req.ip || '',
        userAgent: req.get('user-agent') || '',
      },
    ];
    user.lastLoginAt = new Date();
    await user.save();

    await subscriptionsService.assignFreePlanToUser(user._id, {
      ipAddress: req.ip || '',
      userAgent: req.get('user-agent') || '',
    }).catch(() => {});

    await recordAuditLog({
      actorId: user._id,
      action: AUDIT_ACTIONS.AUTH_LOGIN,
      resourceType: 'user',
      resourceId: user._id,
      status: 'success',
      ipAddress: req.ip || '',
      userAgent: req.get('user-agent') || '',
      metadata: { provider: 'github_oauth2', githubUsername: ghUser.username },
    });

    res.cookie(REFRESH_COOKIE_NAME, refreshToken, {
      httpOnly: true,
      secure: env.isProduction,
      sameSite: 'lax',
      path: '/api/v1/auth',
      maxAge: 7 * 24 * 60 * 60 * 1000,
    });

    return res.redirect(`${origin}/overview`);
  } catch (error) {
    return res.redirect(
      `${origin}/login?oauth_error=${encodeURIComponent(error.message || 'GitHub OAuth failed')}`
    );
  }
});

router.use(authenticate);

router.get('/status', async (req, res, next) => {
  try {
    const user = await User.findById(req.user.id);
    const conn = user?.githubConnection || {};

    return successResponse(res, {
      statusCode: 200,
      message: 'GitHub connection status retrieved',
      data: {
        connected: Boolean(conn.connected),
        username: conn.username || '',
        avatarUrl: conn.avatarUrl || '',
        profileUrl: conn.profileUrl || '',
        connectedAt: conn.connectedAt || null,
        oauthConfigured: isOAuthConfigured(),
        callbackUrl: env.GITHUB_OAUTH_CALLBACK_URL,
      },
    });
  } catch (error) {
    return next(error);
  }
});

router.get('/oauth/url', requirePermission(PERMISSIONS.REPOSITORIES_WRITE), (req, res) => {
  if (!isOAuthConfigured()) {
    return successResponse(res, {
      statusCode: 200,
      message: 'GitHub OAuth app credentials are not configured',
      data: {
        configured: false,
        url: null,
        callbackUrl: env.GITHUB_OAUTH_CALLBACK_URL,
      },
    });
  }

  const stateToken = signOAuthState({ intent: 'connect', userId: req.user.id });
  return successResponse(res, {
    statusCode: 200,
    message: 'GitHub OAuth URL generated',
    data: {
      configured: true,
      url: buildGitHubAuthorizeUrl(stateToken),
    },
  });
});

router.post(
  '/connect',
  requirePermission(PERMISSIONS.REPOSITORIES_WRITE),
  validateRequest({ body: connectGitHubBodySchema }),
  async (req, res, next) => {
    try {
      const ghUser = await fetchAuthenticatedGitHubUser(req.body.accessToken);
      const encrypted = encryptSecret(req.body.accessToken);

      await User.findByIdAndUpdate(req.user.id, {
        $set: {
          githubConnection: {
            connected: true,
            githubUserId: ghUser.githubUserId,
            username: ghUser.username,
            avatarUrl: ghUser.avatarUrl,
            profileUrl: ghUser.profileUrl,
            encryptedAccessToken: encrypted,
            connectedAt: new Date(),
          },
        },
      });

      await recordAuditLog({
        actorId: req.user.id,
        action: 'github.account_connected',
        resourceType: 'user',
        resourceId: req.user.id,
        status: 'success',
        ipAddress: req.ip || '',
        userAgent: req.get('user-agent') || '',
        metadata: { githubUsername: ghUser.username },
      });

      return successResponse(res, {
        statusCode: 200,
        message: `Connected GitHub account @${ghUser.username}`,
        data: {
          connected: true,
          username: ghUser.username,
          avatarUrl: ghUser.avatarUrl,
          profileUrl: ghUser.profileUrl,
        },
      });
    } catch (error) {
      return next(error);
    }
  }
);

router.delete(
  '/disconnect',
  requirePermission(PERMISSIONS.REPOSITORIES_WRITE),
  async (req, res, next) => {
    try {
      await User.findByIdAndUpdate(req.user.id, {
        $set: {
          githubConnection: {
            connected: false,
            githubUserId: '',
            username: '',
            avatarUrl: '',
            profileUrl: '',
            encryptedAccessToken: '',
            connectedAt: null,
          },
        },
      });

      return successResponse(res, {
        statusCode: 200,
        message: 'GitHub account disconnected',
        data: { connected: false },
      });
    } catch (error) {
      return next(error);
    }
  }
);

router.get('/repos', requirePermission(PERMISSIONS.REPOSITORIES_READ), async (req, res, next) => {
  try {
    const user = await User.findById(req.user.id).select('+githubConnection.encryptedAccessToken');
    const encrypted = user?.githubConnection?.encryptedAccessToken;
    if (!user?.githubConnection?.connected || !encrypted) {
      return next(
        new AppError('Connect your GitHub account first to browse repositories', 400, 'GITHUB_NOT_CONNECTED')
      );
    }

    const token = decryptSecret(encrypted);
    const repos = await fetchUserGitHubRepos(token);

    return successResponse(res, {
      statusCode: 200,
      message: 'GitHub repositories retrieved',
      data: repos,
    });
  } catch (error) {
    return next(error);
  }
});

export default router;

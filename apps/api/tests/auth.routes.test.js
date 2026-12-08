import request from 'supertest';
import express from 'express';
import cookieParser from 'cookie-parser';
import { PERMISSIONS, USER_ROLES } from '@devcrew/shared-types';
import { createApp } from '../src/app.js';
import {
  createAuthenticateMiddleware,
  authorize,
  requirePermission,
} from '../src/middleware/auth.middleware.js';
import { getMyPermissions } from '../src/modules/auth/auth.controller.js';
import { errorHandler } from '../src/middleware/errorHandler.js';
import { signAccessToken } from '../src/utils/authTokens.js';

describe('Auth & RBAC Routes', () => {
  const app = createApp();

  test('POST /api/v1/auth/register rejects weak password and invalid email with 400', async () => {
    const response = await request(app).post('/api/v1/auth/register').send({
      name: 'A',
      email: 'not-an-email',
      password: 'weak',
    });

    expect(response.status).toBe(400);
    expect(response.body.success).toBe(false);
    expect(response.body.error.code).toBe('VALIDATION_ERROR');
    expect(Array.isArray(response.body.error.details)).toBe(true);
  });

  test('GET /api/v1/auth/me requires Bearer token', async () => {
    const response = await request(app).get('/api/v1/auth/me');

    expect(response.status).toBe(401);
    expect(response.body.success).toBe(false);
    expect(response.body.error.code).toBe('UNAUTHORIZED');
  });

  test('GET /api/v1/users enforces authentication and admin RBAC', async () => {
    const unauthRes = await request(app).get('/api/v1/users');
    expect(unauthRes.status).toBe(401);

    const mockUsers = {
      '507f1f77bcf86cd799439011': {
        _id: '507f1f77bcf86cd799439011',
        email: 'dev@devcrew.ai',
        name: 'Developer',
        role: USER_ROLES.DEVELOPER,
        isActive: true,
      },
      '507f1f77bcf86cd799439012': {
        _id: '507f1f77bcf86cd799439012',
        email: 'admin@devcrew.ai',
        name: 'Admin',
        role: USER_ROLES.ADMIN,
        isActive: true,
      },
    };

    const rbacApp = express();
    rbacApp.use(cookieParser());
    const authMw = createAuthenticateMiddleware({
      userModel: { findById: async (id) => mockUsers[id] || null },
    });

    rbacApp.get('/rbac-admin', authMw, authorize(USER_ROLES.ADMIN), (req, res) => {
      res.status(200).json({ success: true, user: req.user });
    });
    rbacApp.use(errorHandler);

    const devToken = signAccessToken(mockUsers['507f1f77bcf86cd799439011']);
    const adminToken = signAccessToken(mockUsers['507f1f77bcf86cd799439012']);

    const devRes = await request(rbacApp)
      .get('/rbac-admin')
      .set('Authorization', `Bearer ${devToken}`);
    expect(devRes.status).toBe(403);
    expect(devRes.body.error.code).toBe('FORBIDDEN');

    const adminRes = await request(rbacApp)
      .get('/rbac-admin')
      .set('Authorization', `Bearer ${adminToken}`);
    expect(adminRes.status).toBe(200);
    expect(adminRes.body.user.role).toBe(USER_ROLES.ADMIN);

    rbacApp.get('/rbac-agents', authMw, requirePermission(PERMISSIONS.AGENTS_READ), (req, res) => {
      res.status(200).json({ success: true });
    });
    rbacApp.get('/permissions', authMw, getMyPermissions);

    const viewerUser = {
      _id: '507f1f77bcf86cd799439013',
      email: 'viewer@devcrew.ai',
      name: 'Viewer',
      role: USER_ROLES.VIEWER,
      isActive: true,
    };
    mockUsers[viewerUser._id] = viewerUser;
    const viewerToken = signAccessToken(viewerUser);

    const viewerAgentsRes = await request(rbacApp)
      .get('/rbac-agents')
      .set('Authorization', `Bearer ${viewerToken}`);
    expect(viewerAgentsRes.status).toBe(403);

    const devPermsRes = await request(rbacApp)
      .get('/permissions')
      .set('Authorization', `Bearer ${devToken}`);
    expect(devPermsRes.status).toBe(200);
    expect(devPermsRes.body.data.modules.map((m) => m.key)).toContain('agents');
  });
});

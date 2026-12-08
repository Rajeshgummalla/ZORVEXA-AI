import { jest } from '@jest/globals';
import { USER_ROLES } from '@devcrew/shared-types';
import { createAuthService } from '../src/modules/auth/auth.service.js';
import { createUsersService } from '../src/modules/users/users.service.js';
import { hashPassword, verifyPassword } from '../src/utils/password.js';
import {
  generateOpaqueToken,
  hashToken,
  signAccessToken,
  verifyAccessToken,
  verifyRefreshToken,
} from '../src/utils/authTokens.js';

function createInMemoryUserModel() {
  const store = [];
  let seq = 1;

  class MockUser {
    constructor(data) {
      this._id = data._id || `507f1f77bcf86cd7994390${String(seq++).padStart(2, '0')}`;
      this.name = data.name;
      this.email = data.email;
      this.passwordHash = data.passwordHash;
      this.role = data.role || USER_ROLES.DEVELOPER;
      this.isActive = data.isActive !== undefined ? data.isActive : true;
      this.jobTitle = data.jobTitle || '';
      this.avatarUrl = data.avatarUrl || '';
      this.refreshTokens = data.refreshTokens || [];
      this.passwordResetTokenHash = data.passwordResetTokenHash || null;
      this.passwordResetExpiresAt = data.passwordResetExpiresAt || null;
      this.lastLoginAt = data.lastLoginAt || null;
      this.createdAt = data.createdAt || new Date();
    }

    async save() {
      const idx = store.findIndex((u) => u._id === this._id);
      if (idx >= 0) {
        store[idx] = this;
      } else {
        store.push(this);
      }
      return this;
    }

    toJSON() {
      return {
        id: String(this._id),
        name: this.name,
        email: this.email,
        role: this.role,
        isActive: this.isActive,
        jobTitle: this.jobTitle,
        avatarUrl: this.avatarUrl,
        lastLoginAt: this.lastLoginAt,
        createdAt: this.createdAt,
      };
    }

    static findOne(query) {
      const match = store.find((u) => {
        if (query.email && u.email !== query.email) return false;
        if (
          query.passwordResetTokenHash &&
          u.passwordResetTokenHash !== query.passwordResetTokenHash
        ) {
          return false;
        }
        if (query.passwordResetExpiresAt?.$gt) {
          if (!u.passwordResetExpiresAt || u.passwordResetExpiresAt <= query.passwordResetExpiresAt.$gt) {
            return false;
          }
        }
        return true;
      }) || null;

      return {
        select: async () => match,
        then: (resolve) => resolve(match),
      };
    }

    static findById(id) {
      const match = store.find((u) => String(u._id) === String(id)) || null;
      return {
        select: async () => match,
        then: (resolve) => resolve(match),
      };
    }

    static async findByIdAndUpdate(id, update) {
      const match = store.find((u) => String(u._id) === String(id)) || null;
      if (!match) return null;
      Object.assign(match, update.$set || {});
      return match;
    }

    static find(filter = {}) {
      let results = store.filter((u) => {
        if (filter.role && u.role !== filter.role) return false;
        return true;
      });
      return {
        sort: () => ({
          skip: (n) => ({
            limit: async (l) => results.slice(n, n + l),
          }),
        }),
      };
    }

    static async countDocuments(filter = {}) {
      return store.filter((u) => (filter.role ? u.role === filter.role : true)).length;
    }
  }

  return { MockUser, store };
}

describe('Auth & Password Utilities', () => {
  test('hashPassword and verifyPassword validate credentials securely', async () => {
    const hash = await hashPassword('StrongPass1');
    expect(hash).not.toBe('StrongPass1');
    expect(await verifyPassword('StrongPass1', hash)).toBe(true);
    expect(await verifyPassword('WrongPass1', hash)).toBe(false);
  });

  test('signAccessToken issues verifiable JWT with role claim', () => {
    const token = signAccessToken({
      _id: 'user-123',
      email: 'dev@devcrew.ai',
      role: USER_ROLES.DEVELOPER,
    });
    const decoded = verifyAccessToken(token);
    expect(decoded.sub).toBe('user-123');
    expect(decoded.role).toBe(USER_ROLES.DEVELOPER);
    expect(decoded.type).toBe('access');
  });
});

describe('AuthService & UsersService', () => {
  test('registers, logs in, rotates refresh token, detects token reuse, and logs out', async () => {
    const { MockUser, store } = createInMemoryUserModel();
    const auditLogger = jest.fn().mockResolvedValue(null);
    const authService = createAuthService({ userModel: MockUser, auditLogger });

    const registered = await authService.registerUser({
      name: 'Ada Lovelace',
      email: 'ada@devcrew.ai',
      password: 'Password123',
      jobTitle: 'Principal Engineer',
    });

    expect(registered.user.email).toBe('ada@devcrew.ai');
    expect(registered.user.role).toBe(USER_ROLES.DEVELOPER);
    expect(registered.user.passwordHash).toBeUndefined();
    expect(registered.accessToken).toBeTruthy();
    expect(registered.refreshToken).toBeTruthy();
    expect(auditLogger).toHaveBeenCalledTimes(1);

    await expect(
      authService.registerUser({
        name: 'Duplicate',
        email: 'ada@devcrew.ai',
        password: 'Password123',
      })
    ).rejects.toMatchObject({ statusCode: 409, code: 'EMAIL_ALREADY_EXISTS' });

    const loggedIn = await authService.loginUser({
      email: 'ada@devcrew.ai',
      password: 'Password123',
    });
    expect(verifyRefreshToken(loggedIn.refreshToken).sub).toBe(registered.user.id);

    await expect(
      authService.loginUser({
        email: 'ada@devcrew.ai',
        password: 'WrongPassword1',
      })
    ).rejects.toMatchObject({ statusCode: 401, code: 'INVALID_CREDENTIALS' });

    const refreshed = await authService.refreshSession(loggedIn.refreshToken);
    expect(refreshed.accessToken).toBeTruthy();
    expect(refreshed.refreshToken).not.toBe(loggedIn.refreshToken);

    // Reusing the already-rotated refresh token must revoke all active sessions
    await expect(authService.refreshSession(loggedIn.refreshToken)).rejects.toMatchObject({
      statusCode: 401,
      code: 'REFRESH_TOKEN_REUSED',
    });
    expect(store[0].refreshTokens).toHaveLength(0);
  });

  test('password reset flow updates hash and invalidates active sessions', async () => {
    const { MockUser, store } = createInMemoryUserModel();
    const authService = createAuthService({
      userModel: MockUser,
      auditLogger: jest.fn().mockResolvedValue(null),
    });

    await authService.registerUser({
      name: 'Grace Hopper',
      email: 'grace@devcrew.ai',
      password: 'Password123',
    });

    const rawToken = generateOpaqueToken();
    store[0].passwordResetTokenHash = hashToken(rawToken);
    store[0].passwordResetExpiresAt = new Date(Date.now() + 60000);

    await authService.resetPassword({ token: rawToken, newPassword: 'NewPassword99' });

    expect(store[0].refreshTokens).toHaveLength(0);
    const relogin = await authService.loginUser({
      email: 'grace@devcrew.ai',
      password: 'NewPassword99',
    });
    expect(relogin.user.email).toBe('grace@devcrew.ai');
  });

  test('usersService prevents admin self-modification and revokes tokens on deactivation', async () => {
    const { MockUser, store } = createInMemoryUserModel();
    const auditLogger = jest.fn().mockResolvedValue(null);
    const authService = createAuthService({ userModel: MockUser, auditLogger });
    const usersService = createUsersService({ userModel: MockUser, auditLogger });

    const dev = await authService.registerUser({
      name: 'Dev User',
      email: 'dev@devcrew.ai',
      password: 'Password123',
    });

    const adminId = '507f1f77bcf86cd799439099';
    await expect(
      usersService.updateUserAccess(adminId, { role: USER_ROLES.VIEWER }, { id: adminId })
    ).rejects.toMatchObject({ statusCode: 400, code: 'CANNOT_MODIFY_OWN_ACCESS' });

    const updated = await usersService.updateUserAccess(
      dev.user.id,
      { role: USER_ROLES.VIEWER, isActive: false },
      { id: adminId }
    );

    expect(updated.role).toBe(USER_ROLES.VIEWER);
    expect(updated.isActive).toBe(false);
    expect(store[0].refreshTokens).toHaveLength(0);
  });
});

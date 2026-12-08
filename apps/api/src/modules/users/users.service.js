import { AUDIT_ACTIONS } from '@devcrew/shared-types';
import { User } from './user.model.js';
import { recordAuditLog } from '../audit/audit.service.js';
import { AppError } from '../../utils/appError.js';

function escapeRegex(value) {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

export function createUsersService({ userModel = User, auditLogger = recordAuditLog } = {}) {
  async function listUsers({ page = 1, limit = 20, role, search }) {
    const filter = {};
    if (role) {
      filter.role = role;
    }
    if (search) {
      const safePattern = new RegExp(escapeRegex(search), 'i');
      filter.$or = [{ name: safePattern }, { email: safePattern }];
    }

    const skip = (page - 1) * limit;
    const [items, total] = await Promise.all([
      userModel.find(filter).sort({ createdAt: -1 }).skip(skip).limit(limit),
      userModel.countDocuments(filter),
    ]);

    return {
      items: items.map((item) => (typeof item.toJSON === 'function' ? item.toJSON() : item)),
      pagination: {
        page,
        limit,
        total,
        totalPages: Math.max(1, Math.ceil(total / limit)),
      },
    };
  }

  async function getUserById(userId) {
    const user = await userModel.findById(userId);
    if (!user) {
      throw new AppError('User not found', 404, 'USER_NOT_FOUND');
    }
    return typeof user.toJSON === 'function' ? user.toJSON() : user;
  }

  async function updateUserAccess(targetUserId, updates, actor, reqContext = {}) {
    if (String(targetUserId) === String(actor.id)) {
      throw new AppError(
        'Administrators cannot modify their own role or active status',
        400,
        'CANNOT_MODIFY_OWN_ACCESS'
      );
    }

    const user = await userModel.findById(targetUserId).select('+refreshTokens');
    if (!user) {
      throw new AppError('User not found', 404, 'USER_NOT_FOUND');
    }

    if (updates.role !== undefined) {
      user.role = updates.role;
    }
    if (updates.isActive !== undefined) {
      user.isActive = updates.isActive;
      if (!updates.isActive) {
        user.refreshTokens = [];
      }
    }

    await user.save();

    await auditLogger({
      actorId: actor.id,
      action: AUDIT_ACTIONS.USER_ROLE_UPDATED,
      resourceType: 'user',
      resourceId: user._id,
      status: 'success',
      ...reqContext,
      metadata: updates,
    });

    return typeof user.toJSON === 'function' ? user.toJSON() : user;
  }

  return {
    listUsers,
    getUserById,
    updateUserAccess,
  };
}

export const usersService = createUsersService();

import mongoose from 'mongoose';
import { logger } from '../../utils/logger.js';
import { AuditLog } from './auditLog.model.js';

/**
 * Persist an immutable security/audit event when MongoDB is connected.
 */
export async function recordAuditLog({
  actorId = null,
  action,
  resourceType,
  resourceId = null,
  status = 'success',
  ipAddress = '',
  userAgent = '',
  metadata = {},
}) {
  if (mongoose.connection.readyState !== 1) {
    return null;
  }

  try {
    return await AuditLog.create({
      actorId,
      action,
      resourceType,
      resourceId: resourceId ? String(resourceId) : null,
      status,
      ipAddress,
      userAgent,
      metadata,
    });
  } catch (error) {
    logger.warn({ err: error.message, action }, 'Failed to persist audit log entry');
    return null;
  }
}

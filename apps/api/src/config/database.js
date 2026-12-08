import mongoose from 'mongoose';
import { SERVICE_STATUS } from '@devcrew/shared-types';
import { env } from './env.js';
import { logger } from '../utils/logger.js';

const READY_STATES = {
  0: 'disconnected',
  1: 'connected',
  2: 'connecting',
  3: 'disconnecting',
};

/**
 * Establish the MongoDB connection if MONGODB_URI is configured.
 * Does not crash startup in development if MongoDB is temporarily unreachable.
 */
export async function connectDatabase() {
  if (!env.MONGODB_URI) {
    logger.warn('MONGODB_URI is not configured; skipping database connection');
    return false;
  }

  try {
    mongoose.set('strictQuery', true);
    await mongoose.connect(env.MONGODB_URI, {
      serverSelectionTimeoutMS: 5000,
    });
    logger.info('Connected to MongoDB');
    return true;
  } catch (error) {
    logger.error({ err: error.message }, 'Failed to connect to MongoDB');
    return false;
  }
}

export async function disconnectDatabase() {
  if (mongoose.connection.readyState !== 0) {
    await mongoose.disconnect();
    logger.info('Disconnected from MongoDB');
  }
}

export async function getDatabaseHealth() {
  if (!env.MONGODB_URI) {
    return {
      status: SERVICE_STATUS.NOT_CONFIGURED,
      state: 'not_configured',
    };
  }

  const readyState = mongoose.connection.readyState;
  const state = READY_STATES[readyState] || 'unknown';

  if (readyState !== 1 || !mongoose.connection.db) {
    return {
      status: SERVICE_STATUS.UNAVAILABLE,
      state,
    };
  }

  const startedAt = Date.now();
  try {
    await mongoose.connection.db.admin().ping();
    return {
      status: SERVICE_STATUS.HEALTHY,
      state,
      latencyMs: Date.now() - startedAt,
    };
  } catch (error) {
    return {
      status: SERVICE_STATUS.UNAVAILABLE,
      state,
      error: error.message,
    };
  }
}
